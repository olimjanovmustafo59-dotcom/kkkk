import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocket, WebSocketServer } from 'ws';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

type RoomMode = 'ffa' | 'team' | 'ar-live';
type Team = 'blue' | 'red' | 'solo';
type WeaponId = 'pulse' | 'scatter' | 'rail';
type GadgetId = 'cooldown' | 'flashbang' | 'shield';
type Difficulty = 'easy' | 'normal' | 'hard';
type RoomPhase = 'lobby' | 'playing' | 'ended';

interface ServerWeaponStats {
  damage: number;
  critMultiplier: number;
  fireIntervalMs: number;
  pellets: number;
  spread: number;
  color: string;
}

const WEAPON_STATS: Record<WeaponId, ServerWeaponStats> = {
  pulse: { damage: 28, critMultiplier: 1.85, fireIntervalMs: 140, pellets: 1, spread: 0.008, color: '#38bdf8' },
  scatter: { damage: 16, critMultiplier: 1.65, fireIntervalMs: 360, pellets: 5, spread: 0.055, color: '#f59e0b' },
  rail: { damage: 78, critMultiplier: 2.15, fireIntervalMs: 520, pellets: 1, spread: 0.001, color: '#22d3ee' },
};

const BOT_NAMES = ['Sardor', 'Dilshod', 'Aziza', 'Bekzod', 'Madina', 'Jasur', 'Nilufar'];
const TARGET_SCORE_TEAM = 18;
const TARGET_SCORE_FFA = 15;
const TARGET_SCORE_AR_LIVE = 10;
const MAX_PLAYERS_PER_MODE: Record<RoomMode, number> = { ffa: 4, team: 6, 'ar-live': 8 };

const VEST_PALETTE: { hex: string; name: string }[] = [
  { hex: '#0EA5E9', name: 'Moviy' },
  { hex: '#F43F5E', name: 'Qizil' },
  { hex: '#10B981', name: 'Yashil' },
  { hex: '#F59E0B', name: 'Sariq' },
  { hex: '#A855F7', name: 'Binafsha' },
  { hex: '#F97316', name: "To'q sariq" },
  { hex: '#EC4899', name: 'Pushti' },
  { hex: '#14B8A6', name: 'Firuza' },
];

function assignVestColor(room: GameRoom): { hex: string; name: string } {
  const used = new Set(Array.from(room.participants.values()).map((p) => p.vestColorHex.toUpperCase()));
  const free = VEST_PALETTE.find((c) => !used.has(c.hex.toUpperCase()));
  return free ?? VEST_PALETTE[room.participants.size % VEST_PALETTE.length];
}

interface RoomParticipant {
  id: string;
  name: string;
  isBot: boolean;
  team: Team;
  weapon: WeaponId;
  weaponLevel: number;
  visorColor: string;
  vestColorHex: string;
  vestColorName: string;
  ready: boolean;
  // Combat state
  x: number;
  y: number;
  vx: number;
  vy: number;
  hp: number;
  maxHp: number;
  kills: number;
  deaths: number;
  crits: number;
  score: number;
  streak: number;
  bestStreak: number;
  shotsFired: number;
  shotsHit: number;
  shieldUntil: number;
  stunUntil: number;
  respawnAt: number;
  lastShotAt: number;
  botFireAt: number;
  bobPhase: number;
  ws?: WebSocket;
}

interface GameRoom {
  code: string;
  hostId: string;
  mode: RoomMode;
  durationSec: number;
  difficulty: Difficulty;
  fillBots: boolean;
  isPublic: boolean;
  phase: RoomPhase;
  timeLeft: number;
  blueScore: number;
  redScore: number;
  participants: Map<string, RoomParticipant>;
  createdAt: number;
  lastTickAt: number;
}

interface WsClientMeta {
  clientId: string;
  roomCode: string | null;
}

interface GlobalLeaderboardRow {
  id: string;
  name: string;
  mode: RoomMode | 'solo';
  score: number;
  kills: number;
  wins: number;
  accuracy: number;
  level: number;
  updatedAt: string;
}

const rooms = new Map<string, GameRoom>();
const clientMeta = new WeakMap<WebSocket, WsClientMeta>();
const globalLeaderboard = new Map<string, GlobalLeaderboardRow>();

function upsertLeaderboard(entry: {
  name: string;
  mode: RoomMode | 'solo';
  score: number;
  kills: number;
  victory?: boolean;
  accuracy: number;
  level?: number;
}) {
  const cleanName = sanitizeName(entry.name, "O'yinchi");
  const key = `${cleanName.toLowerCase()}::${entry.mode}`;
  const prev = globalLeaderboard.get(key);
  const nowStr = new Date().toLocaleDateString('uz-UZ', { day: '2-digit', month: 'short' });
  const score = Math.max(0, Math.min(500000, Math.round(Number(entry.score) || 0)));
  const kills = Math.max(0, Math.min(500, Math.round(Number(entry.kills) || 0)));
  const accuracy = Math.max(0, Math.min(100, Math.round(Number(entry.accuracy) || 0)));
  const level = Math.max(1, Math.min(100, Math.round(Number(entry.level) || 1)));

  if (!prev) {
    globalLeaderboard.set(key, {
      id: key,
      name: cleanName,
      mode: entry.mode,
      score,
      kills,
      wins: entry.victory ? 1 : 0,
      accuracy,
      level,
      updatedAt: nowStr,
    });
  } else {
    globalLeaderboard.set(key, {
      ...prev,
      name: cleanName,
      score: Math.max(prev.score, score),
      kills: prev.kills + kills,
      wins: prev.wins + (entry.victory ? 1 : 0),
      accuracy: Math.max(prev.accuracy, accuracy),
      level: Math.max(prev.level, level),
      updatedAt: nowStr,
    });
  }
}

function sanitizeName(raw: unknown, fallback: string): string {
  const s = typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ') : '';
  return (s || fallback).slice(0, 18);
}

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 25; attempt++) {
    let code = 'LW-';
    for (let i = 0; i < 4; i++) code += chars[Math.floor(Math.random() * chars.length)];
    if (!rooms.has(code)) return code;
  }
  return `LW-${Date.now().toString(36).slice(-4).toUpperCase()}`;
}

function normalizeCode(raw: unknown): string {
  const clean = typeof raw === 'string' ? raw.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '') : '';
  if (!clean) return '';
  return clean.startsWith('LW-') ? clean : `LW-${clean.slice(0, 4)}`;
}

function serializeParticipant(p: RoomParticipant, now: number) {
  return {
    id: p.id,
    name: p.name,
    isBot: p.isBot,
    team: p.team,
    weapon: p.weapon,
    visorColor: p.visorColor,
    vestColorHex: p.vestColorHex,
    vestColorName: p.vestColorName,
    ready: p.ready,
    x: +p.x.toFixed(4),
    y: +p.y.toFixed(4),
    hp: Math.max(0, Math.round(p.hp)),
    maxHp: p.maxHp,
    kills: p.kills,
    deaths: p.deaths,
    crits: p.crits,
    score: p.score,
    bestStreak: p.bestStreak,
    shotsFired: p.shotsFired,
    shotsHit: p.shotsHit,
    shielded: p.shieldUntil > now,
    stunned: p.stunUntil > now,
    alive: p.respawnAt <= now,
    respawnIn: p.respawnAt > now ? Math.max(0, +(p.respawnAt - now) / 1000).toFixed(1) : '0',
  };
}

function serializeRoom(room: GameRoom, now = Date.now()) {
  return {
    code: room.code,
    hostId: room.hostId,
    mode: room.mode,
    durationSec: room.durationSec,
    difficulty: room.difficulty,
    fillBots: room.fillBots,
    isPublic: room.isPublic,
    phase: room.phase,
    timeLeft: Math.max(0, Math.ceil(room.timeLeft)),
    blueScore: room.blueScore,
    redScore: room.redScore,
    maxPlayers: MAX_PLAYERS_PER_MODE[room.mode],
    participants: Array.from(room.participants.values()).map((p) => serializeParticipant(p, now)),
  };
}

function sendJson(ws: WebSocket | undefined, payload: unknown) {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  ws.send(JSON.stringify(payload));
}

function broadcast(room: GameRoom, payload: unknown) {
  const msg = JSON.stringify(payload);
  for (const p of room.participants.values()) {
    if (!p.isBot && p.ws && p.ws.readyState === WebSocket.OPEN) {
      p.ws.send(msg);
    }
  }
}

function getDiffMul(diff: Difficulty) {
  if (diff === 'easy') return { hp: 0.85, rate: 0.72, dmg: 0.7 };
  if (diff === 'hard') return { hp: 1.25, rate: 1.32, dmg: 1.25 };
  return { hp: 1, rate: 1, dmg: 1 };
}

function syncRoomBots(room: GameRoom) {
  const targetSize = MAX_PLAYERS_PER_MODE[room.mode];
  const humans = Array.from(room.participants.values()).filter((p) => !p.isBot);

  // Remove excess bots first
  for (const [id, p] of Array.from(room.participants.entries())) {
    if (p.isBot) room.participants.delete(id);
  }

  // Never spawn bots in real-life phone camera mode (ar-live)
  if (!room.fillBots || room.mode === 'ar-live') return;

  const needed = Math.max(0, targetSize - humans.length);
  const usedNames = new Set(humans.map((h) => h.name.toLowerCase()));
  let botIdx = 0;

  for (let i = 0; i < needed; i++) {
    let name = BOT_NAMES[botIdx % BOT_NAMES.length];
    while (usedNames.has(name.toLowerCase()) && botIdx < 30) {
      botIdx++;
      name = `${BOT_NAMES[botIdx % BOT_NAMES.length]} ${Math.floor(botIdx / BOT_NAMES.length) + 1}`;
    }
    usedNames.add(name.toLowerCase());
    botIdx++;

    let team: Team = 'solo';
    if (room.mode === 'team') {
      const blueCount = Array.from(room.participants.values()).filter((p) => p.team === 'blue').length;
      const redCount = Array.from(room.participants.values()).filter((p) => p.team === 'red').length;
      team = blueCount <= redCount ? 'blue' : 'red';
    }

    const diffMul = getDiffMul(room.difficulty);
    const maxHp = Math.round(105 * diffMul.hp);
    const botId = `bot-${i + 1}`;
    room.participants.set(botId, {
      id: botId,
      name,
      isBot: true,
      team,
      weapon: i % 3 === 0 ? 'pulse' : i % 3 === 1 ? 'scatter' : 'pulse',
      weaponLevel: 1,
      visorColor: team === 'red' ? 'rose' : 'sky',
      vestColorHex: team === 'red' ? '#F43F5E' : '#0EA5E9',
      vestColorName: team === 'red' ? 'Qizil' : 'Moviy',
      ready: true,
      x: 0.18 + ((i + 0.5) / Math.max(1, needed)) * 0.64,
      y: 0.28 + (i % 2) * 0.16,
      vx: (i % 2 === 0 ? 1 : -1) * (0.095 + Math.random() * 0.045),
      vy: (Math.random() > 0.5 ? 1 : -1) * 0.032,
      hp: maxHp,
      maxHp,
      kills: 0,
      deaths: 0,
      crits: 0,
      score: 0,
      streak: 0,
      bestStreak: 0,
      shotsFired: 0,
      shotsHit: 0,
      shieldUntil: 0,
      stunUntil: 0,
      respawnAt: 0,
      lastShotAt: 0,
      botFireAt: Date.now() + 1400 + Math.random() * 1800,
      bobPhase: Math.random() * Math.PI * 2,
    });
  }
}

function resetRoomForMatch(room: GameRoom) {
  const now = Date.now();
  const diffMul = getDiffMul(room.difficulty);
  room.phase = 'playing';
  room.timeLeft = room.durationSec;
  room.blueScore = 0;
  room.redScore = 0;
  room.lastTickAt = now;

  syncRoomBots(room);

  let idx = 0;
  const total = room.participants.size;
  for (const p of room.participants.values()) {
    p.maxHp = p.isBot ? Math.round(105 * diffMul.hp) : 100;
    p.hp = p.maxHp;
    p.kills = 0;
    p.deaths = 0;
    p.crits = 0;
    p.score = 0;
    p.streak = 0;
    p.bestStreak = 0;
    p.shotsFired = 0;
    p.shotsHit = 0;
    p.shieldUntil = 0;
    p.stunUntil = 0;
    p.respawnAt = 0;
    p.x = 0.16 + ((idx + 0.5) / Math.max(1, total)) * 0.68;
    p.y = 0.3 + (idx % 2) * 0.15;
    p.botFireAt = now + 1500 + Math.random() * 1800;
    if (room.mode === 'ffa') p.team = 'solo';
    idx++;
  }
}

function endMatch(room: GameRoom, winnerTeam: Team | null, winnerId: string | null) {
  if (room.phase !== 'playing') return;
  room.phase = 'ended';
  const now = Date.now();
  const standings = Array.from(room.participants.values())
    .map((p) => ({
      id: p.id,
      name: p.name,
      team: p.team,
      isBot: p.isBot,
      kills: p.kills,
      deaths: p.deaths,
      crits: p.crits,
      score: p.score,
      bestStreak: p.bestStreak,
      shotsFired: p.shotsFired,
      shotsHit: p.shotsHit,
    }))
    .sort((a, b) => b.score - a.score || b.kills - a.kills);

  // Publish live online match scores to global leaderboard
  for (const s of standings) {
    if (s.isBot) continue;
    const victory = room.mode === 'team' ? s.team === winnerTeam : s.id === winnerId;
    const acc = s.shotsFired > 0 ? Math.round((s.shotsHit / s.shotsFired) * 100) : 0;
    upsertLeaderboard({
      name: s.name,
      mode: room.mode,
      score: s.score,
      kills: s.kills,
      victory,
      accuracy: acc,
      level: 1,
    });
  }

  broadcast(room, {
    type: 'match:end',
    winnerTeam,
    winnerId,
    blueScore: room.blueScore,
    redScore: room.redScore,
    standings,
    room: serializeRoom(room, now),
  });
}

function handleShot(
  room: GameRoom,
  shooter: RoomParticipant,
  targetX: number,
  targetY: number,
  now: number
) {
  if (room.phase !== 'playing') return;
  if (shooter.respawnAt > now || shooter.stunUntil > now) return;

  const stats = WEAPON_STATS[shooter.weapon] ?? WEAPON_STATS.pulse;
  if (now - shooter.lastShotAt < stats.fireIntervalMs * 0.85) return;
  shooter.lastShotAt = now;

  const levelBonus = 1 + Math.max(0, Math.min(5, shooter.weaponLevel - 1)) * 0.12;
  const baseDmg = Math.round(stats.damage * levelBonus);

  const txClamped = Math.max(0.02, Math.min(0.98, targetX));
  const tyClamped = Math.max(0.02, Math.min(0.98, targetY));

  const hits: { targetId: string; dmg: number; isCrit: boolean; blocked: boolean; killed: boolean; x: number; y: number }[] = [];

  for (let p = 0; p < stats.pellets; p++) {
    shooter.shotsFired += 1;
    const sx = (Math.random() - 0.5) * stats.spread * (p === 0 ? 0.2 : 1.3);
    const sy = (Math.random() - 0.5) * stats.spread * (p === 0 ? 0.2 : 1.3);
    const bx = Math.max(0.02, Math.min(0.98, txClamped + sx));
    const by = Math.max(0.02, Math.min(0.98, tyClamped + sy));

    // Check hits on valid opponents
    let hitTarget: RoomParticipant | null = null;
    let isCrit = false;

    for (const candidate of room.participants.values()) {
      if (candidate.id === shooter.id) continue;
      if (room.mode === 'team' && candidate.team === shooter.team) continue;
      if (candidate.respawnAt > now) continue;

      const dist = Math.hypot(bx - candidate.x, (by - candidate.y) * 0.86);
      const hitRadius = candidate.isBot ? 0.072 : 0.076;
      if (dist <= hitRadius) {
        hitTarget = candidate;
        isCrit = dist <= hitRadius * 0.36;
        break;
      }
    }

    if (hitTarget) {
      shooter.shotsHit += 1;
      if (hitTarget.shieldUntil > now) {
        hits.push({ targetId: hitTarget.id, dmg: 0, isCrit: false, blocked: true, killed: false, x: hitTarget.x, y: hitTarget.y });
      } else {
        const dmg = Math.round(baseDmg * (isCrit ? stats.critMultiplier : 1));
        if (isCrit) shooter.crits += 1;
        hitTarget.hp -= dmg;

        let killed = false;
        if (hitTarget.hp <= 0) {
          killed = true;
          hitTarget.hp = 0;
          hitTarget.deaths += 1;
          hitTarget.streak = 0;
          hitTarget.respawnAt = now + 2600;
          shooter.kills += 1;
          shooter.streak += 1;
          if (shooter.streak > shooter.bestStreak) shooter.bestStreak = shooter.streak;
          shooter.score += 120 + (isCrit ? 35 : 0) + (shooter.streak >= 3 ? 40 : 0);

          if (room.mode === 'team') {
            if (shooter.team === 'blue') room.blueScore += 1;
            else room.redScore += 1;
          }
        }
        hits.push({ targetId: hitTarget.id, dmg, isCrit, blocked: false, killed, x: hitTarget.x, y: hitTarget.y });

        if (killed) {
          if (room.mode === 'team' && room.blueScore >= TARGET_SCORE_TEAM) {
            broadcast(room, { type: 'combat:shot', shooterId: shooter.id, x: bx, y: by, color: stats.color, weapon: shooter.weapon, hits });
            endMatch(room, 'blue', shooter.id);
            return;
          }
          if (room.mode === 'team' && room.redScore >= TARGET_SCORE_TEAM) {
            broadcast(room, { type: 'combat:shot', shooterId: shooter.id, x: bx, y: by, color: stats.color, weapon: shooter.weapon, hits });
            endMatch(room, 'red', shooter.id);
            return;
          }
          if (room.mode === 'ffa' && shooter.kills >= TARGET_SCORE_FFA) {
            broadcast(room, { type: 'combat:shot', shooterId: shooter.id, x: bx, y: by, color: stats.color, weapon: shooter.weapon, hits });
            endMatch(room, null, shooter.id);
            return;
          }
        }
      }
    }
  }

  broadcast(room, {
    type: 'combat:shot',
    shooterId: shooter.id,
    x: txClamped,
    y: tyClamped,
    color: stats.color,
    weapon: shooter.weapon,
    hits,
  });
}

function leaveCurrentRoom(ws: WebSocket) {
  const meta = clientMeta.get(ws);
  if (!meta || !meta.roomCode) return;
  const room = rooms.get(meta.roomCode);
  meta.roomCode = null;
  if (!room) return;

  room.participants.delete(meta.clientId);

  const humans = Array.from(room.participants.values()).filter((p) => !p.isBot);
  if (humans.length === 0) {
    rooms.delete(room.code);
    return;
  }

  // Migrate host if needed
  if (room.hostId === meta.clientId) {
    room.hostId = humans[0].id;
  }

  if (room.phase === 'lobby') {
    syncRoomBots(room);
  }
  broadcast(room, { type: 'room:state', room: serializeRoom(room) });
}

// Server-authoritative 20 Hz simulation tick
setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    if (room.phase !== 'playing') continue;
    const dt = Math.min(0.1, (now - room.lastTickAt) / 1000);
    room.lastTickAt = now;

    room.timeLeft = Math.max(0, room.timeLeft - dt);
    const diffMul = getDiffMul(room.difficulty);

    // Respawns & AI bot movement/combat
    for (const p of room.participants.values()) {
      if (p.respawnAt > 0 && p.respawnAt <= now) {
        p.respawnAt = 0;
        p.hp = p.maxHp;
        p.x = 0.14 + Math.random() * 0.72;
        p.y = 0.25 + Math.random() * 0.34;
        p.stunUntil = 0;
      }

      if (!p.isBot || p.respawnAt > now || p.stunUntil > now) continue;

      p.bobPhase += dt * 2.4;
      p.x += p.vx * dt;
      p.y += p.vy * dt + Math.sin(p.bobPhase) * 0.015 * dt;
      if (p.x < 0.11) {
        p.x = 0.11;
        p.vx = Math.abs(p.vx);
      } else if (p.x > 0.89) {
        p.x = 0.89;
        p.vx = -Math.abs(p.vx);
      }
      if (p.y < 0.2) {
        p.y = 0.2;
        p.vy = Math.abs(p.vy);
      } else if (p.y > 0.62) {
        p.y = 0.62;
        p.vy = -Math.abs(p.vy);
      }

      // Bot shooting at valid opponents
      if (now >= p.botFireAt) {
        p.botFireAt = now + (2200 + Math.random() * 2100) / diffMul.rate;
        const enemies = Array.from(room.participants.values()).filter(
          (o) =>
            o.id !== p.id &&
            o.respawnAt <= now &&
            (room.mode === 'ffa' || o.team !== p.team)
        );
        if (enemies.length > 0) {
          const target = enemies[Math.floor(Math.random() * enemies.length)];
          const jitter = room.difficulty === 'hard' ? 0.05 : room.difficulty === 'easy' ? 0.11 : 0.075;
          handleShot(
            room,
            p,
            target.x + (Math.random() - 0.5) * jitter,
            target.y + (Math.random() - 0.5) * jitter,
            now
          );
        }
      }
    }

    if (room.timeLeft <= 0) {
      if (room.mode === 'team') {
        const winnerTeam: Team | null =
          room.blueScore > room.redScore ? 'blue' : room.redScore > room.blueScore ? 'red' : null;
        endMatch(room, winnerTeam, null);
      } else {
        const top = Array.from(room.participants.values()).sort(
          (a, b) => b.score - a.score || b.kills - a.kills
        )[0];
        endMatch(room, null, top?.id ?? null);
      }
    } else {
      broadcast(room, { type: 'room:state', room: serializeRoom(room, now) });
    }
  }
}, 50);

async function startServer() {
  const app = express();
  app.use(express.json());

  app.get('/api/rooms', (_req, res) => {
    const list = Array.from(rooms.values())
      .filter((r) => r.isPublic)
      .map((r) => ({
        code: r.code,
        mode: r.mode,
        phase: r.phase,
        difficulty: r.difficulty,
        durationSec: r.durationSec,
        humanCount: Array.from(r.participants.values()).filter((p) => !p.isBot).length,
        maxPlayers: MAX_PLAYERS_PER_MODE[r.mode],
      }));
    res.json({ rooms: list });
  });

  app.get('/api/leaderboard', (req, res) => {
    const modeFilter = String(req.query.mode || 'all');
    const entries = Array.from(globalLeaderboard.values())
      .filter((row) => (modeFilter === 'all' ? true : row.mode === modeFilter))
      .sort((a, b) => b.score - a.score || b.kills - a.kills)
      .slice(0, 50);
    res.json({ entries });
  });

  app.post('/api/leaderboard', (req, res) => {
    const body = req.body as Record<string, unknown> | undefined;
    if (!body) {
      res.status(400).json({ error: 'Invalid payload' });
      return;
    }
    const modeRaw = body.mode;
    const mode: RoomMode | 'solo' =
      modeRaw === 'ar-live'
        ? 'ar-live'
        : modeRaw === 'team'
        ? 'team'
        : modeRaw === 'ffa'
        ? 'ffa'
        : 'solo';
    upsertLeaderboard({
      name: String(body.name || "O'yinchi"),
      mode,
      score: Number(body.score) || 0,
      kills: Number(body.kills) || 0,
      victory: Boolean(body.victory),
      accuracy: Number(body.accuracy) || 0,
      level: Number(body.level) || 1,
    });
    res.json({ ok: true });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    const clientId = `p-${Math.random().toString(36).slice(2, 9)}`;
    clientMeta.set(ws, { clientId, roomCode: null });
    sendJson(ws, { type: 'welcome', clientId });

    ws.on('message', (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        return;
      }

      const meta = clientMeta.get(ws);
      if (!meta) return;
      const type = String(msg.type || '');

      if (type === 'room:create') {
        leaveCurrentRoom(ws);
        const mode: RoomMode =
          msg.mode === 'ar-live' ? 'ar-live' : msg.mode === 'team' ? 'team' : 'ffa';
        const difficulty: Difficulty =
          msg.difficulty === 'easy' || msg.difficulty === 'hard' ? msg.difficulty : 'normal';
        const durationSec = [60, 90, 120, 180].includes(Number(msg.durationSec))
          ? Number(msg.durationSec)
          : mode === 'ar-live'
          ? 180
          : 90;
        const fillBots = mode === 'ar-live' ? false : msg.fillBots !== false;
        const isPublic = msg.isPublic !== false;
        const code = generateRoomCode();
        const weapon: WeaponId =
          msg.weapon === 'scatter' || msg.weapon === 'rail' ? msg.weapon : 'pulse';

        const room: GameRoom = {
          code,
          hostId: meta.clientId,
          mode,
          durationSec,
          difficulty,
          fillBots,
          isPublic,
          phase: 'lobby',
          timeLeft: durationSec,
          blueScore: 0,
          redScore: 0,
          participants: new Map(),
          createdAt: Date.now(),
          lastTickAt: Date.now(),
        };

        const vest = assignVestColor(room);
        room.participants.set(meta.clientId, {
          id: meta.clientId,
          name: sanitizeName(msg.name, "O'yinchi"),
          isBot: false,
          team: mode === 'team' ? 'blue' : 'solo',
          weapon,
          weaponLevel: Math.max(1, Math.min(6, Number(msg.weaponLevel) || 1)),
          visorColor: typeof msg.visorColor === 'string' ? msg.visorColor : 'sky',
          vestColorHex: vest.hex,
          vestColorName: vest.name,
          ready: true,
          x: 0.5,
          y: 0.45,
          vx: 0,
          vy: 0,
          hp: 100,
          maxHp: 100,
          kills: 0,
          deaths: 0,
          crits: 0,
          score: 0,
          streak: 0,
          bestStreak: 0,
          shotsFired: 0,
          shotsHit: 0,
          shieldUntil: 0,
          stunUntil: 0,
          respawnAt: 0,
          lastShotAt: 0,
          botFireAt: 0,
          bobPhase: 0,
          ws,
        });

        syncRoomBots(room);
        rooms.set(code, room);
        meta.roomCode = code;
        broadcast(room, { type: 'room:state', room: serializeRoom(room) });
        return;
      }

      if (type === 'room:join') {
        const code = normalizeCode(msg.code);
        const room = rooms.get(code);
        if (!room) {
          sendJson(ws, { type: 'error', message: `Xona topilmadi: ${code || '?'}` });
          return;
        }
        const humans = Array.from(room.participants.values()).filter((p) => !p.isBot);
        if (humans.length >= MAX_PLAYERS_PER_MODE[room.mode]) {
          sendJson(ws, { type: 'error', message: "Xona to'la!" });
          return;
        }

        leaveCurrentRoom(ws);

        let team: Team = 'solo';
        if (room.mode === 'team') {
          const blueCount = humans.filter((h) => h.team === 'blue').length;
          const redCount = humans.filter((h) => h.team === 'red').length;
          team = blueCount <= redCount ? 'blue' : 'red';
        }
        const weapon: WeaponId =
          msg.weapon === 'scatter' || msg.weapon === 'rail' ? msg.weapon : 'pulse';

        const vest = assignVestColor(room);
        room.participants.set(meta.clientId, {
          id: meta.clientId,
          name: sanitizeName(msg.name, "O'yinchi"),
          isBot: false,
          team,
          weapon,
          weaponLevel: Math.max(1, Math.min(6, Number(msg.weaponLevel) || 1)),
          visorColor: typeof msg.visorColor === 'string' ? msg.visorColor : 'sky',
          vestColorHex: vest.hex,
          vestColorName: vest.name,
          ready: true,
          x: 0.5,
          y: 0.45,
          vx: 0,
          vy: 0,
          hp: 100,
          maxHp: 100,
          kills: 0,
          deaths: 0,
          crits: 0,
          score: 0,
          streak: 0,
          bestStreak: 0,
          shotsFired: 0,
          shotsHit: 0,
          shieldUntil: 0,
          stunUntil: 0,
          respawnAt: 0,
          lastShotAt: 0,
          botFireAt: 0,
          bobPhase: 0,
          ws,
        });

        meta.roomCode = code;
        if (room.phase === 'lobby') {
          syncRoomBots(room);
        } else {
          // Remove one bot if joining mid-game
          const botEntry = Array.from(room.participants.values()).find((p) => p.isBot);
          if (botEntry) room.participants.delete(botEntry.id);
        }
        broadcast(room, { type: 'room:state', room: serializeRoom(room) });
        return;
      }

      if (type === 'room:leave') {
        leaveCurrentRoom(ws);
        return;
      }

      if (!meta.roomCode) return;
      const room = rooms.get(meta.roomCode);
      if (!room) return;
      const me = room.participants.get(meta.clientId);
      if (!me) return;

      if (type === 'room:settings' && room.hostId === meta.clientId && room.phase !== 'playing') {
        if (msg.mode === 'ffa' || msg.mode === 'team' || msg.mode === 'ar-live') room.mode = msg.mode;
        if (msg.difficulty === 'easy' || msg.difficulty === 'normal' || msg.difficulty === 'hard') {
          room.difficulty = msg.difficulty;
        }
        if ([60, 90, 120, 180].includes(Number(msg.durationSec))) {
          room.durationSec = Number(msg.durationSec);
          room.timeLeft = room.durationSec;
        }
        if (room.mode === 'ar-live') {
          room.fillBots = false;
        } else if (typeof msg.fillBots === 'boolean') {
          room.fillBots = msg.fillBots;
        }
        if (typeof msg.isPublic === 'boolean') room.isPublic = msg.isPublic;
        for (const p of room.participants.values()) {
          if (!p.isBot) {
            if (room.mode === 'ffa' || room.mode === 'ar-live') p.team = 'solo';
            else if (p.team === 'solo') p.team = 'blue';
          }
        }
        syncRoomBots(room);
        broadcast(room, { type: 'room:state', room: serializeRoom(room) });
        return;
      }

      if (type === 'player:vestColor') {
        const hex = typeof msg.hex === 'string' && /^#[0-9A-Fa-f]{6}$/.test(msg.hex) ? msg.hex.toUpperCase() : null;
        if (hex) {
          me.vestColorHex = hex;
          me.vestColorName = sanitizeName(msg.colorName, 'Maxsus');
          broadcast(room, { type: 'room:state', room: serializeRoom(room) });
        }
        return;
      }

      if (type === 'player:team' && room.mode === 'team' && room.phase !== 'playing') {
        if (msg.team === 'blue' || msg.team === 'red') {
          me.team = msg.team;
          syncRoomBots(room);
          broadcast(room, { type: 'room:state', room: serializeRoom(room) });
        }
        return;
      }

      if (type === 'player:weapon') {
        if (msg.weapon === 'pulse' || msg.weapon === 'scatter' || msg.weapon === 'rail') {
          me.weapon = msg.weapon;
        }
        return;
      }

      if (type === 'room:start' && room.hostId === meta.clientId && room.phase !== 'playing') {
        resetRoomForMatch(room);
        broadcast(room, { type: 'match:start', room: serializeRoom(room) });
        return;
      }

      if (type === 'room:returnLobby' && room.hostId === meta.clientId) {
        room.phase = 'lobby';
        syncRoomBots(room);
        broadcast(room, { type: 'room:state', room: serializeRoom(room) });
        return;
      }

      if (type === 'player:move' && room.phase === 'playing') {
        const nx = Number(msg.x);
        const ny = Number(msg.y);
        if (Number.isFinite(nx) && Number.isFinite(ny)) {
          me.x = Math.max(0.08, Math.min(0.92, nx));
          me.y = Math.max(0.16, Math.min(0.72, ny));
        }
        return;
      }

      if (type === 'player:shoot' && room.phase === 'playing') {
        const tx = Number(msg.x);
        const ty = Number(msg.y);
        if (Number.isFinite(tx) && Number.isFinite(ty)) {
          handleShot(room, me, tx, ty, Date.now());
        }
        return;
      }

      if (type === 'camera:miss' && room.phase === 'playing') {
        me.shotsFired += 1;
        return;
      }

      if (type === 'camera:hit' && room.phase === 'playing') {
        const now = Date.now();
        if (me.respawnAt > now || me.stunUntil > now) return;

        const targetId = String(msg.targetId || '');
        const target = room.participants.get(targetId);
        if (!target || target.id === me.id || target.isBot) return;
        if (target.respawnAt > now) return;
        if (room.mode === 'team' && target.team === me.team) return;

        const stats = WEAPON_STATS[me.weapon] ?? WEAPON_STATS.pulse;
        if (now - me.lastShotAt < stats.fireIntervalMs * 0.8) return;
        me.lastShotAt = now;
        me.shotsFired += 1;
        me.shotsHit += 1;

        const confidence = Math.max(50, Math.min(100, Number(msg.confidence) || 65));
        const isCrit = Boolean(msg.isCrit) && confidence >= 72;

        if (target.shieldUntil > now) {
          broadcast(room, {
            type: 'camera:event',
            shooterId: me.id,
            shooterName: me.name,
            targetId: target.id,
            targetName: target.name,
            dmg: 0,
            isCrit: false,
            blocked: true,
            killed: false,
            targetHp: Math.max(0, Math.round(target.hp)),
            confidence,
          });
          return;
        }

        const levelBonus = 1 + Math.max(0, Math.min(5, me.weaponLevel - 1)) * 0.1;
        const dmg = Math.round(stats.damage * levelBonus * (isCrit ? stats.critMultiplier : 1));
        if (isCrit) me.crits += 1;
        target.hp -= dmg;

        let killed = false;
        if (target.hp <= 0) {
          killed = true;
          target.hp = 0;
          target.deaths += 1;
          target.streak = 0;
          target.respawnAt = now + 4500;
          me.kills += 1;
          me.streak += 1;
          if (me.streak > me.bestStreak) me.bestStreak = me.streak;
          me.score += 150 + (isCrit ? 40 : 0) + (me.streak >= 3 ? 50 : 0);
        }

        broadcast(room, {
          type: 'camera:event',
          shooterId: me.id,
          shooterName: me.name,
          targetId: target.id,
          targetName: target.name,
          dmg,
          isCrit,
          blocked: false,
          killed,
          targetHp: Math.max(0, Math.round(target.hp)),
          confidence,
        });

        broadcast(room, { type: 'room:state', room: serializeRoom(room, now) });

        if (killed && room.mode === 'ar-live' && me.kills >= TARGET_SCORE_AR_LIVE) {
          endMatch(room, null, me.id);
        }
        return;
      }

      if (type === 'player:gadget' && room.phase === 'playing') {
        const g = msg.gadget as GadgetId;
        const now = Date.now();
        if (g === 'shield') {
          me.shieldUntil = now + 4200;
          broadcast(room, { type: 'combat:gadget', playerId: me.id, gadget: 'shield' });
        } else if (g === 'flashbang') {
          for (const other of room.participants.values()) {
            if (other.id === me.id) continue;
            if (room.mode === 'team' && other.team === me.team) continue;
            other.stunUntil = now + 3200;
          }
          broadcast(room, { type: 'combat:gadget', playerId: me.id, gadget: 'flashbang' });
        }
      }
    });

    ws.on('close', () => {
      leaveCurrentRoom(ws);
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  server.listen(port, '0.0.0.0', () => {
    console.log(`Light Wars AR server listening on http://localhost:${port}`);
  });
}

startServer();
