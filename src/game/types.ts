export type AppTab = 'arena' | 'arsenal' | 'crates' | 'leaderboard' | 'room';

export type GameState = 'TITLE_MENU' | 'PLAYING' | 'PAUSED' | 'MATCH_SUMMARY';

export type GameMode = 'solo' | 'ffa' | 'team' | 'ar-live';

export type WeaponId = 'pulse' | 'scatter' | 'rail';

export type GadgetId = 'cooldown' | 'flashbang' | 'shield';

export type ArenaBackdrop = 'indoor' | 'courtyard' | 'camera';

export type Difficulty = 'easy' | 'normal' | 'hard';

export type VisorColor = 'sky' | 'emerald' | 'amber' | 'rose';

export type CrateRarity = 'common' | 'rare' | 'epic' | 'legendary';

export interface WeaponSpec {
  id: WeaponId;
  name: string;
  subtitle: string;
  damage: number;
  critMultiplier: number;
  heatPerShot: number;
  cooldownRate: number; // heat/sec
  fireIntervalMs: number;
  pellets: number;
  spread: number; // normalized fraction of canvas width
  beamColor: string;
  unlockLevel: number;
  upgradeBaseCost: number;
}

export interface GadgetSpec {
  id: GadgetId;
  name: string;
  shortLabel: string;
  description: string;
  keyHint: string;
  cooldownMs: number;
  buyCost: number;
  maxCharges: number;
}

export interface MatchConfig {
  mode: GameMode;
  durationSec: number;
  difficulty: Difficulty;
  backdrop: ArenaBackdrop;
  roomCode: string;
  customRivals: string[];
}

export interface MatchResult {
  mode: GameMode;
  victory: boolean;
  score: number;
  blueScore: number;
  redScore: number;
  kills: number;
  deaths: number;
  waveReached: number;
  shotsFired: number;
  shotsHit: number;
  crits: number;
  bestStreak: number;
  xpEarned: number;
  coinsEarned: number;
  crateEarned: CrateRarity | null;
  standings: StandingRow[];
  playedAt: string;
}

export interface StandingRow {
  name: string;
  team: 'blue' | 'red' | 'solo';
  kills: number;
  score: number;
  isPlayer: boolean;
}

export interface CrateReward {
  rarity: CrateRarity;
  coins: number;
  xp: number;
  gadgets: Partial<Record<GadgetId, number>>;
  weaponLevelBoost?: WeaponId;
  summaryText: string;
}

export interface LeaderboardEntry {
  id: string;
  name: string;
  mode: GameMode;
  score: number;
  kills: number;
  accuracy: number;
  date: string;
  isPlayer: boolean;
}

export interface PlayerProfile {
  callsign: string;
  level: number;
  xp: number;
  coins: number;
  selectedWeapon: WeaponId;
  weaponLevels: Record<WeaponId, number>;
  gadgetCharges: Record<GadgetId, number>;
  crates: Record<CrateRarity, number>;
  visorColor: VisorColor;
  soundEnabled: boolean;
  dailyStreak: number;
  lastDailyClaim: string | null;
  totalMatches: number;
  totalWins: number;
  totalKills: number;
  bestScore: number;
  matchHistory: MatchResult[];
  leaderboard: LeaderboardEntry[];
}
