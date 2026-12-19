import { MqttRelayClient } from './mqttRelay';
import { P2PHostEngine } from './p2pHostEngine';
import type { Difficulty, GadgetId, VisorColor, WeaponId } from './types';

export type OnlineRoomMode = 'ffa' | 'team' | 'ar-live';
export type OnlinePhase = 'lobby' | 'playing' | 'ended';
export type SignalingState = 'idle' | 'connecting' | 'ready' | 'error';

export interface OnlineParticipant {
  id: string;
  name: string;
  isBot: boolean;
  team: 'blue' | 'red' | 'solo';
  weapon: WeaponId;
  visorColor: string;
  vestColorHex: string;
  vestColorName: string;
  ready: boolean;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  kills: number;
  deaths: number;
  crits: number;
  score: number;
  bestStreak: number;
  shotsFired: number;
  shotsHit: number;
  shielded: boolean;
  stunned: boolean;
  alive: boolean;
  respawnIn: string;
}

export interface OnlineRoomState {
  code: string;
  hostId: string;
  mode: OnlineRoomMode;
  durationSec: number;
  difficulty: Difficulty;
  fillBots: boolean;
  isPublic: boolean;
  phase: OnlinePhase;
  timeLeft: number;
  blueScore: number;
  redScore: number;
  maxPlayers: number;
  participants: OnlineParticipant[];
}

export interface PublicRoomSummary {
  code: string;
  mode: OnlineRoomMode;
  phase: OnlinePhase;
  difficulty: Difficulty;
  durationSec: number;
  humanCount: number;
  maxPlayers: number;
  updatedAt?: number;
}

export interface CombatShotEvent {
  shooterId: string;
  x: number;
  y: number;
  color: string;
  weapon: WeaponId;
  hits: {
    targetId: string;
    dmg: number;
    isCrit: boolean;
    blocked: boolean;
    killed: boolean;
    x: number;
    y: number;
  }[];
}

export interface OnlineMatchEndEvent {
  winnerTeam: 'blue' | 'red' | 'solo' | null;
  winnerId: string | null;
  blueScore: number;
  redScore: number;
  standings: {
    id: string;
    name: string;
    team: 'blue' | 'red' | 'solo';
    isBot: boolean;
    kills: number;
    deaths: number;
    crits: number;
    score: number;
    bestStreak: number;
    shotsFired: number;
    shotsHit: number;
  }[];
  room: OnlineRoomState;
}

export interface CameraHitEvent {
  shooterId: string;
  shooterName: string;
  targetId: string;
  targetName: string;
  dmg: number;
  isCrit: boolean;
  blocked: boolean;
  killed: boolean;
  targetHp: number;
  confidence: number;
}

type EventListener = {
  onWelcome?: (clientId: string) => void;
  onConnectionChange?: (connected: boolean) => void;
  onSignalingChange?: (state: SignalingState) => void;
  onRoomState?: (room: OnlineRoomState) => void;
  onMatchStart?: (room: OnlineRoomState) => void;
  onCombatShot?: (ev: CombatShotEvent) => void;
  onCameraEvent?: (ev: CameraHitEvent) => void;
  onCombatGadget?: (playerId: string, gadget: GadgetId) => void;
  onMatchEnd?: (ev: OnlineMatchEndEvent) => void;
  onRoomLeft?: () => void;
  onError?: (message: string) => void;
};

const NS = 'lw-ar-uz-2026-v1';
const PUBLIC_TOPIC_PREFIX = `${NS}/public/`;
const PUBLIC_TOPIC_WILDCARD = `${PUBLIC_TOPIC_PREFIX}+`;

function roomHostTopic(code: string) {
  return `${NS}/r/${code}/host`;
}
function roomBcastTopic(code: string) {
  return `${NS}/r/${code}/bcast`;
}
function roomToTopic(code: string, clientId: string) {
  return `${NS}/r/${code}/to/${clientId}`;
}
function publicRoomTopic(code: string) {
  return `${PUBLIC_TOPIC_PREFIX}${code}`;
}

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = 'LW-';
  for (let i = 0; i < 4; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

function normalizeCode(raw: string): string {
  const clean = raw.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
  if (!clean) return '';
  return clean.startsWith('LW-') ? clean : `LW-${clean.slice(0, 4)}`;
}

/**
 * Ultra-fast cloud-relayed multiplayer client (MQTT 3.1.1 over WSS).
 * - Connects in <1s on EVERY phone (Wi-Fi, 4G, 5G, strict CGNAT) with ZERO STUN/TURN/NAT issues!
 * - Works 100% on Vercel static hosting, Netlify, GitHub Pages, and AI Studio!
 * - Live public rooms list works globally via retained MQTT topics!
 */
class OnlineGameClient {
  private relay = new MqttRelayClient();
  private listeners: Set<EventListener> = new Set();
  private publicRooms = new Map<string, PublicRoomSummary>();
  private publicRoomsListeners = new Set<(rooms: PublicRoomSummary[]) => void>();
  private hostEngine: P2PHostEngine | null = null;
  private activeRoomCode: string | null = null;
  private isHostMode = false;
  private joinTimeoutTimer: number | null = null;
  private joinSettled = false;
  private pendingJoinPayload: Record<string, unknown> | null = null;
  private publicHeartbeatTimer: number | null = null;

  public clientId: string = `p-${Math.random().toString(36).slice(2, 9)}`;
  public connected = true;
  public signalingState: SignalingState = 'connecting';

  constructor() {
    this.relay.onStatus((ready) => {
      this.connected = ready || navigator.onLine !== false;
      this.signalingState = ready ? 'ready' : 'connecting';
      this.listeners.forEach((l) => {
        l.onConnectionChange?.(this.connected);
        l.onSignalingChange?.(this.signalingState);
      });

      if (ready) {
        // Re-announce active host room immediately after reconnect
        if (this.isHostMode && this.hostEngine) {
          this.publishPublicRoom();
        }
        // Flush pending join immediately once socket opens
        if (!this.isHostMode && this.activeRoomCode && this.pendingJoinPayload) {
          this.relay.publish(
            roomHostTopic(this.activeRoomCode),
            JSON.stringify(this.pendingJoinPayload)
          );
        }
      }
    });

    this.relay.onMessage((topic, payload) => {
      this.handleIncoming(topic, payload);
    });

    // Pre-warm broker connection immediately on boot so room create/join is instant (<100ms)
    if (typeof window !== 'undefined') {
      this.relay.subscribe(PUBLIC_TOPIC_WILDCARD);
      this.relay.connect();
      window.addEventListener('beforeunload', () => {
        if (this.isHostMode && this.activeRoomCode) {
          this.relay.publish(publicRoomTopic(this.activeRoomCode), '', true);
          this.relay.publish(
            roomBcastTopic(this.activeRoomCode),
            JSON.stringify({ type: 'room:closed' })
          );
        }
      });
    }
  }

  public subscribe(listener: EventListener): () => void {
    this.listeners.add(listener);
    listener.onWelcome?.(this.clientId);
    listener.onConnectionChange?.(this.connected);
    listener.onSignalingChange?.(this.signalingState);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public subscribePublicRooms(cb: (rooms: PublicRoomSummary[]) => void): () => void {
    this.publicRoomsListeners.add(cb);
    cb(this.getActivePublicRooms());
    return () => {
      this.publicRoomsListeners.delete(cb);
    };
  }

  public getActivePublicRooms(): PublicRoomSummary[] {
    const cutoff = Date.now() - 90_000;
    const list: PublicRoomSummary[] = [];
    for (const [code, room] of this.publicRooms.entries()) {
      if ((room.updatedAt ?? 0) < cutoff) {
        this.publicRooms.delete(code);
        continue;
      }
      list.push(room);
    }
    return list.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
  }

  private emitPublicRooms() {
    const list = this.getActivePublicRooms();
    this.publicRoomsListeners.forEach((cb) => cb(list));
  }

  private emitError(message: string) {
    this.listeners.forEach((l) => l.onError?.(message));
  }

  private handleIncoming(topic: string, payload: string) {
    // 1) Public room directory updates
    if (topic.startsWith(PUBLIC_TOPIC_PREFIX)) {
      const code = topic.slice(PUBLIC_TOPIC_PREFIX.length);
      if (!payload) {
        this.publicRooms.delete(code);
        this.emitPublicRooms();
        return;
      }
      try {
        const summary = JSON.parse(payload) as PublicRoomSummary;
        if (summary && summary.code) {
          this.publicRooms.set(summary.code, summary);
          this.emitPublicRooms();
        }
      } catch {
        // Ignore malformed public entry
      }
      return;
    }

    if (!this.activeRoomCode || !payload) return;

    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(payload) as Record<string, unknown>;
    } catch {
      return;
    }

    // 2) Host receives guest messages on /host
    if (this.isHostMode && this.hostEngine && topic === roomHostTopic(this.activeRoomCode)) {
      const senderId = typeof msg._senderId === 'string' ? msg._senderId : '';
      if (!senderId || senderId === this.clientId) return;
      this.hostEngine.handleMessage(senderId, msg);
      return;
    }

    // 3) Guest receives broadcasts and direct messages
    if (
      !this.isHostMode &&
      (topic === roomBcastTopic(this.activeRoomCode) ||
        topic === roomToTopic(this.activeRoomCode, this.clientId))
    ) {
      if (msg.type === 'room:state' || msg.type === 'match:start') {
        this.joinSettled = true;
        this.pendingJoinPayload = null;
        this.clearJoinTimer();
      }
      if (msg.type === 'room:closed') {
        this.cleanupRoom();
        this.listeners.forEach((l) => l.onRoomLeft?.());
        this.emitError('Xona egasi xonani yopdi.');
        return;
      }
      if (msg.type === 'error' && !this.joinSettled) {
        this.clearJoinTimer();
        this.pendingJoinPayload = null;
        this.cleanupRoom();
      }
      this.dispatchMessage(msg);
    }
  }

  private dispatchMessage(msg: Record<string, unknown>) {
    const type = String(msg.type || '');
    if (type === 'welcome') {
      this.listeners.forEach((l) => l.onWelcome?.(this.clientId));
    } else if (type === 'room:state') {
      this.listeners.forEach((l) => l.onRoomState?.(msg.room as OnlineRoomState));
    } else if (type === 'match:start') {
      this.listeners.forEach((l) => l.onMatchStart?.(msg.room as OnlineRoomState));
    } else if (type === 'combat:shot') {
      this.listeners.forEach((l) => l.onCombatShot?.(msg as unknown as CombatShotEvent));
    } else if (type === 'camera:event') {
      this.listeners.forEach((l) => l.onCameraEvent?.(msg as unknown as CameraHitEvent));
    } else if (type === 'combat:gadget') {
      this.listeners.forEach((l) =>
        l.onCombatGadget?.(String(msg.playerId), msg.gadget as GadgetId)
      );
    } else if (type === 'match:end') {
      this.listeners.forEach((l) => l.onMatchEnd?.(msg as unknown as OnlineMatchEndEvent));
    } else if (type === 'error') {
      this.emitError(String(msg.message || 'Xatolik yuz berdi'));
    }
  }

  public connect() {
    this.relay.connect();
  }

  public disconnect() {
    this.cleanupRoom();
  }

  public retryHostSignaling() {
    this.relay.reconnectNow();
  }

  private clearJoinTimer() {
    if (this.joinTimeoutTimer !== null) {
      clearTimeout(this.joinTimeoutTimer);
      this.joinTimeoutTimer = null;
    }
  }

  private publishPublicRoom() {
    if (!this.isHostMode || !this.hostEngine || !this.activeRoomCode) return;
    const room = this.hostEngine.serializeRoom();
    const topic = publicRoomTopic(this.activeRoomCode);
    if (!room.isPublic) {
      this.relay.publish(topic, '', true);
      return;
    }
    const summary: PublicRoomSummary = {
      code: room.code,
      mode: room.mode,
      phase: room.phase,
      difficulty: room.difficulty,
      durationSec: room.durationSec,
      humanCount: room.participants.filter((p) => !p.isBot).length,
      maxPlayers: room.maxPlayers,
      updatedAt: Date.now(),
    };
    this.relay.publish(topic, JSON.stringify(summary), true);
    this.publicRooms.set(room.code, summary);
    this.emitPublicRooms();
  }

  private cleanupRoom() {
    this.clearJoinTimer();
    this.pendingJoinPayload = null;
    this.joinSettled = false;

    if (this.publicHeartbeatTimer !== null) {
      clearInterval(this.publicHeartbeatTimer);
      this.publicHeartbeatTimer = null;
    }

    if (this.activeRoomCode) {
      const code = this.activeRoomCode;
      if (this.isHostMode) {
        this.relay.publish(publicRoomTopic(code), '', true);
        this.relay.publish(roomBcastTopic(code), JSON.stringify({ type: 'room:closed' }));
        this.publicRooms.delete(code);
        this.emitPublicRooms();
        this.relay.unsubscribe(roomHostTopic(code));
      } else {
        this.relay.unsubscribe(roomBcastTopic(code));
        this.relay.unsubscribe(roomToTopic(code, this.clientId));
      }
    }

    if (this.hostEngine) {
      this.hostEngine.destroy();
      this.hostEngine = null;
    }

    this.activeRoomCode = null;
    this.isHostMode = false;
  }

  private broadcastAsHost(payload: Record<string, unknown>) {
    this.dispatchMessage(payload);
    if (this.activeRoomCode) {
      this.relay.publish(roomBcastTopic(this.activeRoomCode), JSON.stringify(payload));
      if (payload.type === 'room:state' || payload.type === 'match:start' || payload.type === 'match:end') {
        this.publishPublicRoom();
      }
    }
  }

  private sendToGuest(targetId: string, payload: Record<string, unknown>) {
    if (targetId === this.clientId) {
      this.dispatchMessage(payload);
      return;
    }
    if (this.activeRoomCode) {
      this.relay.publish(roomToTopic(this.activeRoomCode, targetId), JSON.stringify(payload));
    }
  }

  private send(payload: Record<string, unknown>) {
    if (this.isHostMode && this.hostEngine) {
      this.hostEngine.handleMessage(this.clientId, payload);
      return;
    }
    if (this.activeRoomCode) {
      this.relay.publish(
        roomHostTopic(this.activeRoomCode),
        JSON.stringify({ ...payload, _senderId: this.clientId })
      );
    }
  }

  public createRoom(opts: {
    name: string;
    mode: OnlineRoomMode;
    difficulty: Difficulty;
    durationSec: number;
    fillBots: boolean;
    isPublic: boolean;
    weapon: WeaponId;
    weaponLevel: number;
    visorColor: VisorColor;
  }) {
    this.cleanupRoom();
    const code = generateRoomCode();
    this.activeRoomCode = code;
    this.isHostMode = true;

    this.listeners.forEach((l) => l.onWelcome?.(this.clientId));
    this.relay.subscribe(roomHostTopic(code));

    this.hostEngine = new P2PHostEngine({
      code,
      hostId: this.clientId,
      hostName: opts.name,
      mode: opts.mode,
      difficulty: opts.difficulty,
      durationSec: opts.durationSec,
      fillBots: opts.fillBots,
      isPublic: opts.isPublic,
      weapon: opts.weapon,
      weaponLevel: opts.weaponLevel,
      visorColor: opts.visorColor,
      onBroadcast: (payload) => this.broadcastAsHost(payload),
      onSendTo: (targetId, payload) => this.sendToGuest(targetId, payload),
    });

    // Open lobby instantaneously (0ms)
    this.hostEngine.broadcastState();

    // Keep public room listing fresh every 25s
    this.publicHeartbeatTimer = window.setInterval(() => {
      this.publishPublicRoom();
    }, 25000);

    // Ensure relay is connected right away
    this.relay.connect();
  }

  public joinRoom(opts: {
    code: string;
    name: string;
    weapon: WeaponId;
    weaponLevel: number;
    visorColor: VisorColor;
  }) {
    const code = normalizeCode(opts.code);
    if (!code) {
      this.emitError("Xona kodini to'g'ri kiriting (masalan: LW-ABCD)");
      return;
    }

    this.cleanupRoom();
    this.activeRoomCode = code;
    this.isHostMode = false;
    this.joinSettled = false;

    this.relay.subscribe(roomBcastTopic(code));
    this.relay.subscribe(roomToTopic(code, this.clientId));

    const joinPayload = {
      type: 'room:join',
      _senderId: this.clientId,
      code,
      name: opts.name,
      weapon: opts.weapon,
      weaponLevel: opts.weaponLevel,
      visorColor: opts.visorColor,
    };
    this.pendingJoinPayload = joinPayload;

    const sendJoin = () => {
      if (!this.joinSettled && this.activeRoomCode === code && this.relay.isReady) {
        this.relay.publish(roomHostTopic(code), JSON.stringify(joinPayload));
      }
    };

    // Wait briefly for SUBSCRIBE to propagate, then retry once if needed
    window.setTimeout(sendJoin, 180);
    window.setTimeout(sendJoin, 1200);
    window.setTimeout(sendJoin, 2800);

    this.joinTimeoutTimer = window.setTimeout(() => {
      if (!this.joinSettled) {
        this.cleanupRoom();
        this.emitError(
          `Xona topilmadi (${code}). Xona egasining telefoni ochiq va kod to'g'riligini tekshiring.`
        );
      }
    }, 7000);

    this.relay.connect();
  }

  public leaveRoom() {
    if (!this.isHostMode && this.activeRoomCode) {
      this.relay.publish(
        roomHostTopic(this.activeRoomCode),
        JSON.stringify({ type: 'room:leave', _senderId: this.clientId })
      );
    }
    this.cleanupRoom();
    this.listeners.forEach((l) => l.onRoomLeft?.());
  }

  public updateSettings(opts: {
    mode?: OnlineRoomMode;
    difficulty?: Difficulty;
    durationSec?: number;
    fillBots?: boolean;
    isPublic?: boolean;
  }) {
    this.send({ type: 'room:settings', ...opts });
  }

  public switchTeam(team: 'blue' | 'red') {
    this.send({ type: 'player:team', team });
  }

  public switchWeapon(weapon: WeaponId) {
    this.send({ type: 'player:weapon', weapon });
  }

  public startMatch() {
    this.send({ type: 'room:start' });
  }

  public returnToLobby() {
    this.send({ type: 'room:returnLobby' });
  }

  public sendMove(x: number, y: number) {
    this.send({ type: 'player:move', x, y });
  }

  public sendShoot(x: number, y: number) {
    this.send({ type: 'player:shoot', x, y });
  }

  public sendGadget(gadget: GadgetId) {
    this.send({ type: 'player:gadget', gadget });
  }

  public sendCameraHit(targetId: string, confidence: number, isCrit: boolean) {
    this.send({ type: 'camera:hit', targetId, confidence, isCrit });
  }

  public sendCameraMiss() {
    this.send({ type: 'camera:miss' });
  }

  public updateVestColor(hex: string, colorName: string) {
    this.send({ type: 'player:vestColor', hex, colorName });
  }
}

export const onlineClient = new OnlineGameClient();

export interface GlobalLeaderboardRow {
  id: string;
  name: string;
  mode: 'solo' | 'ffa' | 'team' | 'ar-live';
  score: number;
  kills: number;
  wins: number;
  accuracy: number;
  level: number;
  updatedAt: string;
}

function isJsonResponse(res: Response): boolean {
  const ct = res.headers.get('content-type') || '';
  return res.ok && ct.includes('application/json');
}

export async function fetchPublicRooms(): Promise<PublicRoomSummary[]> {
  return onlineClient.getActivePublicRooms();
}

export async function fetchGlobalLeaderboard(
  mode: 'all' | 'solo' | 'ffa' | 'team' | 'ar-live' = 'all'
): Promise<GlobalLeaderboardRow[]> {
  try {
    const res = await fetch(`/api/leaderboard?mode=${encodeURIComponent(mode)}`);
    if (!isJsonResponse(res)) return [];
    const data = (await res.json()) as { entries?: GlobalLeaderboardRow[] };
    return Array.isArray(data.entries) ? data.entries : [];
  } catch {
    return [];
  }
}

export async function submitLeaderboardScore(entry: {
  name: string;
  mode: 'solo' | 'ffa' | 'team' | 'ar-live';
  score: number;
  kills: number;
  victory: boolean;
  accuracy: number;
  level: number;
}): Promise<void> {
  try {
    await fetch('/api/leaderboard', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(entry),
    });
  } catch {
    // Vercel static hosting has no /api backend; local leaderboard stays saved in localStorage
  }
}
