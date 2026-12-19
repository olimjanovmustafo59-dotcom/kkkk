import type { Difficulty, GadgetId, VisorColor, WeaponId } from './types';

export type OnlineRoomMode = 'ffa' | 'team' | 'ar-live';
export type OnlinePhase = 'lobby' | 'playing' | 'ended';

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
  onRoomState?: (room: OnlineRoomState) => void;
  onMatchStart?: (room: OnlineRoomState) => void;
  onCombatShot?: (ev: CombatShotEvent) => void;
  onCameraEvent?: (ev: CameraHitEvent) => void;
  onCombatGadget?: (playerId: string, gadget: GadgetId) => void;
  onMatchEnd?: (ev: OnlineMatchEndEvent) => void;
  onError?: (message: string) => void;
};

class OnlineGameClient {
  private ws: WebSocket | null = null;
  private listeners: Set<EventListener> = new Set();
  private reconnectTimer: number | null = null;
  private manuallyClosed = false;
  public clientId: string | null = null;
  public connected = false;

  public subscribe(listener: EventListener): () => void {
    this.listeners.add(listener);
    if (this.clientId) listener.onWelcome?.(this.clientId);
    listener.onConnectionChange?.(this.connected);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public connect() {
    if (typeof window === 'undefined') return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    this.manuallyClosed = false;
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
    this.ws = ws;

    ws.onopen = () => {
      this.connected = true;
      this.listeners.forEach((l) => l.onConnectionChange?.(true));
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(String(event.data));
        if (msg.type === 'welcome') {
          this.clientId = msg.clientId;
          this.listeners.forEach((l) => l.onWelcome?.(msg.clientId));
        } else if (msg.type === 'room:state') {
          this.listeners.forEach((l) => l.onRoomState?.(msg.room));
        } else if (msg.type === 'match:start') {
          this.listeners.forEach((l) => l.onMatchStart?.(msg.room));
        } else if (msg.type === 'combat:shot') {
          this.listeners.forEach((l) => l.onCombatShot?.(msg));
        } else if (msg.type === 'camera:event') {
          this.listeners.forEach((l) => l.onCameraEvent?.(msg));
        } else if (msg.type === 'combat:gadget') {
          this.listeners.forEach((l) => l.onCombatGadget?.(msg.playerId, msg.gadget));
        } else if (msg.type === 'match:end') {
          this.listeners.forEach((l) => l.onMatchEnd?.(msg));
        } else if (msg.type === 'error') {
          this.listeners.forEach((l) => l.onError?.(msg.message || 'Xatolik yuz berdi'));
        }
      } catch {
        // Ignore malformed server payload
      }
    };

    ws.onclose = () => {
      this.connected = false;
      this.ws = null;
      this.listeners.forEach((l) => l.onConnectionChange?.(false));
      if (!this.manuallyClosed) {
        this.reconnectTimer = window.setTimeout(() => this.connect(), 1800);
      }
    };
  }

  public disconnect() {
    this.manuallyClosed = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.ws?.close();
    this.ws = null;
  }

  private send(payload: Record<string, unknown>) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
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
    this.connect();
    this.send({ type: 'room:create', ...opts });
  }

  public joinRoom(opts: {
    code: string;
    name: string;
    weapon: WeaponId;
    weaponLevel: number;
    visorColor: VisorColor;
  }) {
    this.connect();
    this.send({ type: 'room:join', ...opts });
  }

  public leaveRoom() {
    this.send({ type: 'room:leave' });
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

export async function fetchPublicRooms(): Promise<PublicRoomSummary[]> {
  try {
    const res = await fetch('/api/rooms');
    if (!res.ok) return [];
    const data = (await res.json()) as { rooms?: PublicRoomSummary[] };
    return Array.isArray(data.rooms) ? data.rooms : [];
  } catch {
    return [];
  }
}

export async function fetchGlobalLeaderboard(
  mode: 'all' | 'solo' | 'ffa' | 'team' | 'ar-live' = 'all'
): Promise<GlobalLeaderboardRow[]> {
  try {
    const res = await fetch(`/api/leaderboard?mode=${encodeURIComponent(mode)}`);
    if (!res.ok) return [];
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
    // Ignore transient network errors
  }
}
