import type {
  CrateRarity,
  Difficulty,
  GadgetId,
  GadgetSpec,
  GameMode,
  VisorColor,
  WeaponId,
  WeaponSpec,
} from './types';

export const GAME_ASSETS = {
  arenaIndoor: '/src/assets/images/arena_tactical_indoor_1797671238913.jpg',
  arenaCourtyard: '/src/assets/images/arena_urban_courtyard_1797671239704.jpg',
  heroShowcase: '/src/assets/images/hero_blaster_showcase_1797671238976.jpg',
  droneScout: '/src/assets/images/drone_enemy_scout_1797671239436.jpg',
  lootCrate: '/src/assets/images/loot_crate_epic_1797671240122.jpg',
} as const;

export const WEAPONS: Record<WeaponId, WeaponSpec> = {
  pulse: {
    id: 'pulse',
    name: 'Impuls Lazer',
    subtitle: 'Muvozanatli tezkor nur',
    damage: 28,
    critMultiplier: 1.85,
    heatPerShot: 9.5,
    cooldownRate: 30,
    fireIntervalMs: 165,
    pellets: 1,
    spread: 0.008,
    beamColor: '#38bdf8',
    unlockLevel: 1,
    upgradeBaseCost: 120,
  },
  scatter: {
    id: 'scatter',
    name: 'Plazma Miltiq',
    subtitle: '5 ta tarqaluvchi zarba',
    damage: 16,
    critMultiplier: 1.65,
    heatPerShot: 24,
    cooldownRate: 26,
    fireIntervalMs: 420,
    pellets: 5,
    spread: 0.055,
    beamColor: '#f59e0b',
    unlockLevel: 1,
    upgradeBaseCost: 160,
  },
  rail: {
    id: 'rail',
    name: 'Snayper Nuri',
    subtitle: 'Aniq kuchli optik zarba',
    damage: 78,
    critMultiplier: 2.15,
    heatPerShot: 34,
    cooldownRate: 24,
    fireIntervalMs: 590,
    pellets: 1,
    spread: 0.001,
    beamColor: '#22d3ee',
    unlockLevel: 1,
    upgradeBaseCost: 200,
  },
};

export const WEAPON_LIST: WeaponSpec[] = [WEAPONS.pulse, WEAPONS.scatter, WEAPONS.rail];

export const GADGETS: Record<GadgetId, GadgetSpec> = {
  cooldown: {
    id: 'cooldown',
    name: 'Sovutgich',
    shortLabel: 'Sovutish',
    description: 'Qurol haroratini darhol 0% ga tushiradi va 3 soniya tez sovutadi.',
    keyHint: '1',
    cooldownMs: 7000,
    buyCost: 60,
    maxCharges: 12,
  },
  flashbang: {
    id: 'flashbang',
    name: "Yorug'lik Granatasi",
    shortLabel: 'Chaqnash',
    description: 'Arenadagi barcha raqib va dronlarni 3.5 soniyaga karaxt qiladi.',
    keyHint: '2',
    cooldownMs: 11000,
    buyCost: 85,
    maxCharges: 10,
  },
  shield: {
    id: 'shield',
    name: 'Energiya Qalqoni',
    shortLabel: 'Qalqon',
    description: "4 soniya davomida kelayotgan lazer zarbalarini to'liq qaytaradi.",
    keyHint: '3',
    cooldownMs: 12000,
    buyCost: 90,
    maxCharges: 10,
  },
};

export const GADGET_LIST: GadgetSpec[] = [GADGETS.cooldown, GADGETS.flashbang, GADGETS.shield];

export const VISOR_THEMES: Record<
  VisorColor,
  { name: string; hex: string; soft: string; ringClass: string }
> = {
  sky: {
    name: 'Moviy Optik',
    hex: '#38bdf8',
    soft: 'rgba(56, 189, 248, 0.22)',
    ringClass: 'ring-sky-400',
  },
  emerald: {
    name: 'Zumrad Taktik',
    hex: '#10b981',
    soft: 'rgba(16, 185, 129, 0.22)',
    ringClass: 'ring-emerald-400',
  },
  amber: {
    name: 'Oltin Qahrabo',
    hex: '#f59e0b',
    soft: 'rgba(245, 158, 11, 0.22)',
    ringClass: 'ring-amber-400',
  },
  rose: {
    name: 'Marjon Signal',
    hex: '#fb7185',
    soft: 'rgba(251, 113, 133, 0.22)',
    ringClass: 'ring-rose-400',
  },
};

export const CRATE_META: Record<
  CrateRarity,
  {
    name: string;
    accentHex: string;
    textClass: string;
    borderClass: string;
    coinsRange: [number, number];
    xpRange: [number, number];
    gadgetCount: number;
  }
> = {
  common: {
    name: 'Oddiy',
    accentHex: '#94a3b8',
    textClass: 'text-slate-300',
    borderClass: 'border-slate-500/40',
    coinsRange: [70, 120],
    xpRange: [50, 90],
    gadgetCount: 1,
  },
  rare: {
    name: 'Nodir',
    accentHex: '#38bdf8',
    textClass: 'text-sky-300',
    borderClass: 'border-sky-400/50',
    coinsRange: [130, 220],
    xpRange: [100, 160],
    gadgetCount: 2,
  },
  epic: {
    name: 'Epik',
    accentHex: '#f59e0b',
    textClass: 'text-amber-300',
    borderClass: 'border-amber-400/60',
    coinsRange: [240, 380],
    xpRange: [180, 270],
    gadgetCount: 3,
  },
  legendary: {
    name: 'Afsonaviy',
    accentHex: '#fb7185',
    textClass: 'text-rose-300',
    borderClass: 'border-rose-400/70',
    coinsRange: [420, 620],
    xpRange: [300, 440],
    gadgetCount: 4,
  },
};

export const MODE_META: Record<
  GameMode,
  { name: string; shortName: string; playersLabel: string; description: string }
> = {
  'ar-live': {
    name: 'Kamera jangi (Real)',
    shortName: 'Kamera',
    playersLabel: 'Faqat ulangan telefonlar · Botsiz',
    description:
      "Uy yoki ofisning xohlagan xonasiga o'tib pistirma qiling — faqat kamerada ko'ringan ulangan raqibga otish mumkin.",
  },
  solo: {
    name: 'Yakka rejim',
    shortName: 'Yakka',
    playersLabel: "1 o'yinchi · Dron to'lqinlari",
    description: "To'lqin-to'lqin hujum qiluvchi dronlar va boss yadro bilan jang qiling.",
  },
  ffa: {
    name: 'Barcha hammaga',
    shortName: 'FFA',
    playersLabel: "4 o'yinchi · Har kim o'zi uchun",
    description: "3 ta chaqqon raqibga qarshi eng ko'p ball va zarba to'plang.",
  },
  team: {
    name: 'Jamoaviy 3v3',
    shortName: '3v3',
    playersLabel: "6 o'yinchi · Ko'k vs Qizil",
    description: "2 ta jamoadosh bilan qizil jamoaga qarshi 3v3 laser tag jangi.",
  },
};

export const DIFFICULTY_META: Record<
  Difficulty,
  { name: string; enemyHpMul: number; fireRateMul: number; enemyDmgMul: number; rewardMul: number }
> = {
  easy: {
    name: 'Oson',
    enemyHpMul: 0.8,
    fireRateMul: 0.72,
    enemyDmgMul: 0.75,
    rewardMul: 0.9,
  },
  normal: {
    name: "O'rtacha",
    enemyHpMul: 1,
    fireRateMul: 1,
    enemyDmgMul: 1,
    rewardMul: 1,
  },
  hard: {
    name: 'Qiyin',
    enemyHpMul: 1.3,
    fireRateMul: 1.32,
    enemyDmgMul: 1.25,
    rewardMul: 1.35,
  },
};

export const DEFAULT_RIVAL_NAMES = ['Sardor', 'Dilshod', 'Aziza', 'Bekzod', 'Madina'];

export function getEffectiveWeaponStats(weaponId: WeaponId, level: number) {
  const base = WEAPONS[weaponId];
  const bonus = Math.max(0, level - 1);
  return {
    ...base,
    damage: Math.round(base.damage * (1 + bonus * 0.14)),
    heatPerShot: Math.max(4, +(base.heatPerShot * (1 - bonus * 0.055)).toFixed(1)),
    cooldownRate: +(base.cooldownRate * (1 + bonus * 0.08)).toFixed(1),
    upgradeCost: Math.round(base.upgradeBaseCost * Math.pow(1.45, bonus)),
    isMaxed: level >= 6,
  };
}

export function getXpForNextLevel(level: number): number {
  return Math.round(180 + (level - 1) * 95);
}

export function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = 'LW-';
  for (let i = 0; i < 4; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

export function getRankTitle(level: number): string {
  if (level >= 20) return 'Afsona';
  if (level >= 15) return 'General';
  if (level >= 11) return 'Kapitan';
  if (level >= 8) return 'Taktik';
  if (level >= 5) return 'Snayper';
  if (level >= 3) return 'Skaut';
  return 'Yangi Jangchi';
}

export const DAILY_REWARDS_SCHEDULE: {
  day: number;
  coins: number;
  crate: CrateRarity;
  gadget: GadgetId;
  label: string;
}[] = [
  { day: 1, coins: 80, crate: 'common', gadget: 'cooldown', label: '+80 tanga' },
  { day: 2, coins: 110, crate: 'common', gadget: 'flashbang', label: '+110 tanga' },
  { day: 3, coins: 140, crate: 'rare', gadget: 'shield', label: 'Nodir sandiq' },
  { day: 4, coins: 170, crate: 'rare', gadget: 'cooldown', label: '+170 tanga' },
  { day: 5, coins: 220, crate: 'epic', gadget: 'flashbang', label: 'Epik sandiq' },
  { day: 6, coins: 260, crate: 'epic', gadget: 'shield', label: '+260 tanga' },
  { day: 7, coins: 380, crate: 'legendary', gadget: 'cooldown', label: 'Afsonaviy sandiq' },
];
