import { CRATE_META, GADGETS, getXpForNextLevel } from './config';
import type { CrateRarity, CrateReward, GadgetId, PlayerProfile, WeaponId } from './types';

const STORAGE_KEY = 'light_wars_ar_profile_v1';

export function getTodayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

export function createDefaultProfile(): PlayerProfile {
  return {
    callsign: "O'yinchi",
    level: 1,
    xp: 0,
    coins: 280,
    selectedWeapon: 'pulse',
    weaponLevels: {
      pulse: 1,
      scatter: 1,
      rail: 1,
    },
    gadgetCharges: {
      cooldown: 4,
      flashbang: 3,
      shield: 3,
    },
    crates: {
      common: 1,
      rare: 1,
      epic: 0,
      legendary: 0,
    },
    visorColor: 'sky',
    soundEnabled: true,
    dailyStreak: 0,
    lastDailyClaim: null,
    totalMatches: 0,
    totalWins: 0,
    totalKills: 0,
    bestScore: 0,
    matchHistory: [],
    leaderboard: [],
  };
}

export function loadProfile(): PlayerProfile {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createDefaultProfile();
    const parsed = JSON.parse(raw) as Partial<PlayerProfile>;
    const base = createDefaultProfile();
    return {
      ...base,
      ...parsed,
      weaponLevels: { ...base.weaponLevels, ...(parsed.weaponLevels ?? {}) },
      gadgetCharges: { ...base.gadgetCharges, ...(parsed.gadgetCharges ?? {}) },
      crates: { ...base.crates, ...(parsed.crates ?? {}) },
      matchHistory: Array.isArray(parsed.matchHistory) ? parsed.matchHistory.slice(0, 20) : [],
      leaderboard: Array.isArray(parsed.leaderboard) ? parsed.leaderboard.slice(0, 25) : [],
    };
  } catch {
    return createDefaultProfile();
  }
}

export function saveProfile(profile: PlayerProfile): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage quota errors in restricted browsing contexts
  }
}

export function applyXpGain(profile: PlayerProfile, xpGain: number): PlayerProfile {
  let xp = profile.xp + xpGain;
  let level = profile.level;
  let needed = getXpForNextLevel(level);
  while (xp >= needed) {
    xp -= needed;
    level += 1;
    needed = getXpForNextLevel(level);
  }
  return { ...profile, xp, level };
}

export function rollCrateReward(rarity: CrateRarity): CrateReward {
  const meta = CRATE_META[rarity];
  const [minC, maxC] = meta.coinsRange;
  const [minX, maxX] = meta.xpRange;
  const coins = Math.floor(minC + Math.random() * (maxC - minC + 1));
  const xp = Math.floor(minX + Math.random() * (maxX - minX + 1));
  const gadgetKeys: GadgetId[] = ['cooldown', 'flashbang', 'shield'];
  const gadgets: Partial<Record<GadgetId, number>> = {};

  for (let i = 0; i < meta.gadgetCount; i++) {
    const pick = gadgetKeys[Math.floor(Math.random() * gadgetKeys.length)];
    gadgets[pick] = (gadgets[pick] ?? 0) + 1;
  }

  let weaponLevelBoost: WeaponId | undefined;
  const boostChance =
    rarity === 'legendary' ? 0.85 : rarity === 'epic' ? 0.45 : rarity === 'rare' ? 0.18 : 0;
  if (Math.random() < boostChance) {
    const weapons: WeaponId[] = ['pulse', 'scatter', 'rail'];
    weaponLevelBoost = weapons[Math.floor(Math.random() * weapons.length)];
  }

  const gadgetSummary = Object.entries(gadgets)
    .map(([id, count]) => `${GADGETS[id as GadgetId].name} +${count}`)
    .join(' · ');

  return {
    rarity,
    coins,
    xp,
    gadgets,
    weaponLevelBoost,
    summaryText: gadgetSummary,
  };
}
