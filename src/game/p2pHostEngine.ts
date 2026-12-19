import type { Difficulty, GadgetId, WeaponId } from './types';
import type { OnlinePhase, OnlineRoomMode, OnlineRoomState } from './onlineClient';

type Team = 'blue' | 'red' | 'solo';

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
const MAX_PLAYERS_PER_MODE: Record<OnlineRoomMode, number> = { ffa: 4, team: 6, 'ar-live': 8 };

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

interface ParticipantInternal {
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
}

function sanitizeName(raw: unknown, fallback: string): string {
  const s = typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ') : '';
  return (s || fallback).slice(0, 18);
}

function getDiffMul(diff: Difficulty) {
  if (diff === 'easy') return { hp: 0.85, rate: 0.72, dmg: 0.7 };
  if (diff === 'hard') return { hp: 1.25, rate: 1.32, dmg: 1.25 };
  return { hp: 1, rate: 1, dmg: 1 };
}

export class P2PHostEngine {
  public code: string;
  public hostId: string;
  private mode: OnlineRoomMode;
  private durationSec: number;
  private difficulty: Difficulty;
  private fillBots: boolean;
  private isPublic: boolean;
  private phase: OnlinePhase = 'lobby';
  private timeLeft: number;
  private blueScore = 0;
  private redScore = 0;
  private participants = new Map<string, ParticipantInternal>();
  private lastTickAt = Date.now();
  private tickTimer: number | null = null;
  private onBroadcast: (payload: Record<string, unknown>) => void;
  private onSendTo: (clientId: string, payload: Record<string, unknown>) => void;

  constructor(opts: {
    code: string;
    hostId: string;
    hostName: string;
    mode: OnlineRoomMode;
    difficulty: Difficulty;
    durationSec: number;
    fillBots: boolean;
    isPublic: boolean;
    weapon: WeaponId;
    weaponLevel: number;
    visorColor: string;
    onBroadcast: (payload: Record<string, unknown>) => void;
    onSendTo: (clientId: string, payload: Record<string, unknown>) => void;
  }) {
    this.code = opts.code;
    this.hostId = opts.hostId;
    this.mode = opts.mode;
    this.difficulty = opts.difficulty;
    this.durationSec = [60, 90, 120, 180].includes(opts.durationSec)
      ? opts.durationSec
      : opts.mode === 'ar-live'
      ? 180
      : 90;
    this.timeLeft = this.durationSec;
    this.fillBots = opts.mode === 'ar-live' ? false : opts.fillBots;
    this.isPublic = opts.isPublic;
    this.onBroadcast = opts.onBroadcast;
    this.onSendTo = opts.onSendTo;

    const vest = this.assignVestColor();
    this.participants.set(opts.hostId, {
      id: opts.hostId,
      name: sanitizeName(opts.hostName, "O'yinchi"),
      isBot: false,
      team: opts.mode === 'team' ? 'blue' : 'solo',
      weapon: opts.weapon,
      weaponLevel: Math.max(1, Math.min(6, opts.weaponLevel || 1)),
      visorColor: opts.visorColor || 'sky',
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
    });

    this.syncBots();
    this.startLoop();
  }

  private assignVestColor(): { hex: string; name: string } {
    const used = new Set(
      Array.from(this.participants.values()).map((p) => p.vestColorHex.toUpperCase())
    );
    const free = VEST_PALETTE.find((c) => !used.has(c.hex.toUpperCase()));
    return free ?? VEST_PALETTE[this.participants.size % VEST_PALETTE.length];
  }

  public serializeRoom(now = Date.now()): OnlineRoomState {
    return {
      code: this.code,
      hostId: this.hostId,
      mode: this.mode,
      durationSec: this.durationSec,
      difficulty: this.difficulty,
      fillBots: this.fillBots,
      isPublic: this.isPublic,
      phase: this.phase,
      timeLeft: Math.max(0, Math.ceil(this.timeLeft)),
      blueScore: this.blueScore,
      redScore: this.redScore,
      maxPlayers: MAX_PLAYERS_PER_MODE[this.mode],
      participants: Array.from(this.participants.values()).map((p) => ({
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
      })),
    };
  }

  public broadcastState() {
    this.onBroadcast({ type: 'room:state', room: this.serializeRoom() });
  }

  private syncBots() {
    for (const [id, p] of Array.from(this.participants.entries())) {
      if (p.isBot) this.participants.delete(id);
    }
    if (!this.fillBots || this.mode === 'ar-live') return;

    const humans = Array.from(this.participants.values()).filter((p) => !p.isBot);
    const needed = Math.max(0, MAX_PLAYERS_PER_MODE[this.mode] - humans.length);
    const usedNames = new Set(humans.map((h) => h.name.toLowerCase()));
    let botIdx = 0;
    const diffMul = getDiffMul(this.difficulty);

    for (let i = 0; i < needed; i++) {
      let name = BOT_NAMES[botIdx % BOT_NAMES.length];
      while (usedNames.has(name.toLowerCase()) && botIdx < 30) {
        botIdx++;
        name = `${BOT_NAMES[botIdx % BOT_NAMES.length]} ${Math.floor(botIdx / BOT_NAMES.length) + 1}`;
      }
      usedNames.add(name.toLowerCase());
      botIdx++;

      let team: Team = 'solo';
      if (this.mode === 'team') {
        const blueCount = Array.from(this.participants.values()).filter((p) => p.team === 'blue').length;
        const redCount = Array.from(this.participants.values()).filter((p) => p.team === 'red').length;
        team = blueCount <= redCount ? 'blue' : 'red';
      }

      const maxHp = Math.round(105 * diffMul.hp);
      const botId = `bot-${i + 1}`;
      this.participants.set(botId, {
        id: botId,
        name,
        isBot: true,
        team,
        weapon: i % 3 === 1 ? 'scatter' : 'pulse',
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

  private resetForMatch() {
    const now = Date.now();
    const diffMul = getDiffMul(this.difficulty);
    this.phase = 'playing';
    this.timeLeft = this.durationSec;
    this.blueScore = 0;
    this.redScore = 0;
    this.lastTickAt = now;

    this.syncBots();

    let idx = 0;
    const total = this.participants.size;
    for (const p of this.participants.values()) {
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
      if (this.mode === 'ffa' || this.mode === 'ar-live') p.team = 'solo';
      idx++;
    }
  }

  private endMatch(winnerTeam: Team | null, winnerId: string | null) {
    if (this.phase !== 'playing') return;
    this.phase = 'ended';
    const now = Date.now();
    const standings = Array.from(this.participants.values())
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

    this.onBroadcast({
      type: 'match:end',
      winnerTeam,
      winnerId,
      blueScore: this.blueScore,
      redScore: this.redScore,
      standings,
      room: this.serializeRoom(now),
    });
  }

  private handleShot(shooter: ParticipantInternal, targetX: number, targetY: number, now: number) {
    if (this.phase !== 'playing') return;
    if (shooter.respawnAt > now || shooter.stunUntil > now) return;

    const stats = WEAPON_STATS[shooter.weapon] ?? WEAPON_STATS.pulse;
    if (now - shooter.lastShotAt < stats.fireIntervalMs * 0.85) return;
    shooter.lastShotAt = now;

    const levelBonus = 1 + Math.max(0, Math.min(5, shooter.weaponLevel - 1)) * 0.12;
    const baseDmg = Math.round(stats.damage * levelBonus);
    const txClamped = Math.max(0.02, Math.min(0.98, targetX));
    const tyClamped = Math.max(0.02, Math.min(0.98, targetY));
    const hits: {
      targetId: string;
      dmg: number;
      isCrit: boolean;
      blocked: boolean;
      killed: boolean;
      x: number;
      y: number;
    }[] = [];

    for (let p = 0; p < stats.pellets; p++) {
      shooter.shotsFired += 1;
      const sx = (Math.random() - 0.5) * stats.spread * (p === 0 ? 0.2 : 1.3);
      const sy = (Math.random() - 0.5) * stats.spread * (p === 0 ? 0.2 : 1.3);
      const bx = Math.max(0.02, Math.min(0.98, txClamped + sx));
      const by = Math.max(0.02, Math.min(0.98, tyClamped + sy));

      let hitTarget: ParticipantInternal | null = null;
      let isCrit = false;
      for (const candidate of this.participants.values()) {
        if (candidate.id === shooter.id) continue;
        if (this.mode === 'team' && candidate.team === shooter.team) continue;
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
            if (this.mode === 'team') {
              if (shooter.team === 'blue') this.blueScore += 1;
              else this.redScore += 1;
            }
          }
          hits.push({ targetId: hitTarget.id, dmg, isCrit, blocked: false, killed, x: hitTarget.x, y: hitTarget.y });
          if (killed) {
            if (this.mode === 'team' && this.blueScore >= TARGET_SCORE_TEAM) {
              this.onBroadcast({ type: 'combat:shot', shooterId: shooter.id, x: bx, y: by, color: stats.color, weapon: shooter.weapon, hits });
              this.endMatch('blue', shooter.id);
              return;
            }
            if (this.mode === 'team' && this.redScore >= TARGET_SCORE_TEAM) {
              this.onBroadcast({ type: 'combat:shot', shooterId: shooter.id, x: bx, y: by, color: stats.color, weapon: shooter.weapon, hits });
              this.endMatch('red', shooter.id);
              return;
            }
            if (this.mode === 'ffa' && shooter.kills >= TARGET_SCORE_FFA) {
              this.onBroadcast({ type: 'combat:shot', shooterId: shooter.id, x: bx, y: by, color: stats.color, weapon: shooter.weapon, hits });
              this.endMatch(null, shooter.id);
              return;
            }
          }
        }
      }
    }

    this.onBroadcast({
      type: 'combat:shot',
      shooterId: shooter.id,
      x: txClamped,
      y: tyClamped,
      color: stats.color,
      weapon: shooter.weapon,
      hits,
    });
  }

  public addGuest(
    guestId: string,
    msg: Record<string, unknown>
  ): { ok: boolean; error?: string } {
    const humans = Array.from(this.participants.values()).filter((p) => !p.isBot);
    if (humans.length >= MAX_PLAYERS_PER_MODE[this.mode]) {
      return { ok: false, error: "Xona to'la!" };
    }
    let team: Team = 'solo';
    if (this.mode === 'team') {
      const blueCount = humans.filter((h) => h.team === 'blue').length;
      const redCount = humans.filter((h) => h.team === 'red').length;
      team = blueCount <= redCount ? 'blue' : 'red';
    }
    const weapon: WeaponId =
      msg.weapon === 'scatter' || msg.weapon === 'rail' ? msg.weapon : 'pulse';
    const vest = this.assignVestColor();

    this.participants.set(guestId, {
      id: guestId,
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
    });

    if (this.phase === 'lobby') {
      this.syncBots();
    } else {
      const bot = Array.from(this.participants.values()).find((p) => p.isBot);
      if (bot) this.participants.delete(bot.id);
    }
    this.broadcastState();
    return { ok: true };
  }

  public removeParticipant(clientId: string) {
    if (!this.participants.delete(clientId)) return;
    if (this.phase === 'lobby') this.syncBots();
    this.broadcastState();
  }

  public handleMessage(senderId: string, msg: Record<string, unknown>) {
    const type = String(msg.type || '');
    const me = this.participants.get(senderId);

    if (type === 'room:join') {
      const res = this.addGuest(senderId, msg);
      if (!res.ok) {
        this.onSendTo(senderId, { type: 'error', message: res.error || "Xonaga qo'shilib bo'lmadi" });
      }
      return;
    }

    if (!me) return;

    if (type === 'room:leave') {
      this.removeParticipant(senderId);
      return;
    }

    if (type === 'room:settings' && senderId === this.hostId && this.phase !== 'playing') {
      if (msg.mode === 'ffa' || msg.mode === 'team' || msg.mode === 'ar-live') this.mode = msg.mode;
      if (msg.difficulty === 'easy' || msg.difficulty === 'normal' || msg.difficulty === 'hard') {
        this.difficulty = msg.difficulty;
      }
      if ([60, 90, 120, 180].includes(Number(msg.durationSec))) {
        this.durationSec = Number(msg.durationSec);
        this.timeLeft = this.durationSec;
      }
      if (this.mode === 'ar-live') {
        this.fillBots = false;
      } else if (typeof msg.fillBots === 'boolean') {
        this.fillBots = msg.fillBots;
      }
      if (typeof msg.isPublic === 'boolean') this.isPublic = msg.isPublic;
      for (const p of this.participants.values()) {
        if (!p.isBot) {
          if (this.mode === 'ffa' || this.mode === 'ar-live') p.team = 'solo';
          else if (p.team === 'solo') p.team = 'blue';
        }
      }
      this.syncBots();
      this.broadcastState();
      return;
    }

    if (type === 'player:vestColor') {
      const hex =
        typeof msg.hex === 'string' && /^#[0-9A-Fa-f]{6}$/.test(msg.hex)
          ? msg.hex.toUpperCase()
          : null;
      if (hex) {
        me.vestColorHex = hex;
        me.vestColorName = sanitizeName(msg.colorName, 'Maxsus');
        this.broadcastState();
      }
      return;
    }

    if (type === 'player:team' && this.mode === 'team' && this.phase !== 'playing') {
      if (msg.team === 'blue' || msg.team === 'red') {
        me.team = msg.team;
        this.syncBots();
        this.broadcastState();
      }
      return;
    }

    if (type === 'player:weapon') {
      if (msg.weapon === 'pulse' || msg.weapon === 'scatter' || msg.weapon === 'rail') {
        me.weapon = msg.weapon;
      }
      return;
    }

    if (type === 'room:start' && senderId === this.hostId && this.phase !== 'playing') {
      this.resetForMatch();
      this.onBroadcast({ type: 'match:start', room: this.serializeRoom() });
      return;
    }

    if (type === 'room:returnLobby' && senderId === this.hostId) {
      this.phase = 'lobby';
      this.syncBots();
      this.broadcastState();
      return;
    }

    if (type === 'player:move' && this.phase === 'playing') {
      const nx = Number(msg.x);
      const ny = Number(msg.y);
      if (Number.isFinite(nx) && Number.isFinite(ny)) {
        me.x = Math.max(0.08, Math.min(0.92, nx));
        me.y = Math.max(0.16, Math.min(0.72, ny));
      }
      return;
    }

    if (type === 'player:shoot' && this.phase === 'playing') {
      const tx = Number(msg.x);
      const ty = Number(msg.y);
      if (Number.isFinite(tx) && Number.isFinite(ty)) {
        this.handleShot(me, tx, ty, Date.now());
      }
      return;
    }

    if (type === 'camera:miss' && this.phase === 'playing') {
      me.shotsFired += 1;
      return;
    }

    if (type === 'camera:hit' && this.phase === 'playing') {
      const now = Date.now();
      if (me.respawnAt > now || me.stunUntil > now) return;

      const targetId = String(msg.targetId || '');
      const target = this.participants.get(targetId);
      if (!target || target.id === me.id || target.isBot) return;
      if (target.respawnAt > now) return;
      if (this.mode === 'team' && target.team === me.team) return;

      const stats = WEAPON_STATS[me.weapon] ?? WEAPON_STATS.pulse;
      if (now - me.lastShotAt < stats.fireIntervalMs * 0.8) return;
      me.lastShotAt = now;
      me.shotsFired += 1;
      me.shotsHit += 1;

      const confidence = Math.max(50, Math.min(100, Number(msg.confidence) || 65));
      const isCrit = Boolean(msg.isCrit) && confidence >= 72;

      if (target.shieldUntil > now) {
        this.onBroadcast({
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

      this.onBroadcast({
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

      this.broadcastState();

      if (killed && this.mode === 'ar-live' && me.kills >= TARGET_SCORE_AR_LIVE) {
        this.endMatch(null, me.id);
      }
      return;
    }

    if (type === 'player:gadget' && this.phase === 'playing') {
      const g = msg.gadget as GadgetId;
      const now = Date.now();
      if (g === 'shield') {
        me.shieldUntil = now + 4200;
        this.onBroadcast({ type: 'combat:gadget', playerId: me.id, gadget: 'shield' });
      } else if (g === 'flashbang') {
        for (const other of this.participants.values()) {
          if (other.id === me.id) continue;
          if (this.mode === 'team' && other.team === me.team) continue;
          other.stunUntil = now + 3200;
        }
        this.onBroadcast({ type: 'combat:gadget', playerId: me.id, gadget: 'flashbang' });
      }
    }
  }

  private startLoop() {
    let lastStateEmit = 0;
    this.tickTimer = window.setInterval(() => {
      if (this.phase !== 'playing') return;
      const now = Date.now();
      const dt = Math.min(0.1, (now - this.lastTickAt) / 1000);
      this.lastTickAt = now;
      this.timeLeft = Math.max(0, this.timeLeft - dt);
      const diffMul = getDiffMul(this.difficulty);
      let stateDirty = false;

      for (const p of this.participants.values()) {
        if (p.respawnAt > 0 && p.respawnAt <= now) {
          p.respawnAt = 0;
          p.hp = p.maxHp;
          p.x = 0.14 + Math.random() * 0.72;
          p.y = 0.25 + Math.random() * 0.34;
          p.stunUntil = 0;
          stateDirty = true;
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

        if (now >= p.botFireAt) {
          p.botFireAt = now + (2200 + Math.random() * 2100) / diffMul.rate;
          const enemies = Array.from(this.participants.values()).filter(
            (o) =>
              o.id !== p.id &&
              o.respawnAt <= now &&
              (this.mode === 'ffa' || o.team !== p.team)
          );
          if (enemies.length > 0) {
            const target = enemies[Math.floor(Math.random() * enemies.length)];
            const jitter = this.difficulty === 'hard' ? 0.05 : this.difficulty === 'easy' ? 0.11 : 0.075;
            this.handleShot(
              p,
              target.x + (Math.random() - 0.5) * jitter,
              target.y + (Math.random() - 0.5) * jitter,
              now
            );
          }
        }
      }

      if (this.timeLeft <= 0) {
        if (this.mode === 'team') {
          const winnerTeam: Team | null =
            this.blueScore > this.redScore ? 'blue' : this.redScore > this.blueScore ? 'red' : null;
          this.endMatch(winnerTeam, null);
        } else {
          const top = Array.from(this.participants.values()).sort(
            (a, b) => b.score - a.score || b.kills - a.kills
          )[0];
          this.endMatch(null, top?.id ?? null);
        }
      } else {
        const minInterval = this.mode === 'ar-live' ? 1000 : 125;
        if (stateDirty || now - lastStateEmit >= minInterval) {
          lastStateEmit = now;
          this.broadcastState();
        }
      }
    }, 50);
  }

  public destroy() {
    if (this.tickTimer !== null) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
  }
}
