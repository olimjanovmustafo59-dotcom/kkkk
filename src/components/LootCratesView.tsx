import { Check, Gift, PackageOpen, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { CRATE_META, DAILY_REWARDS_SCHEDULE, GAME_ASSETS, WEAPONS } from '../game/config';
import { getTodayKey } from '../game/storage';
import type { CrateRarity, CrateReward, PlayerProfile } from '../game/types';

interface LootCratesViewProps {
  profile: PlayerProfile;
  onOpenCrate: (rarity: CrateRarity) => CrateReward | null;
  onClaimDaily: () => boolean;
}

const RARITIES: CrateRarity[] = ['common', 'rare', 'epic', 'legendary'];

export function LootCratesView({ profile, onOpenCrate, onClaimDaily }: LootCratesViewProps) {
  const [opening, setOpening] = useState<CrateRarity | null>(null);
  const [lastReward, setLastReward] = useState<CrateReward | null>(null);
  const [dailyClaimedMsg, setDailyClaimedMsg] = useState<string | null>(null);

  const canClaimDaily = profile.lastDailyClaim !== getTodayKey();
  const nextDayIndex = (profile.dailyStreak % 7) + 1;
  const upcomingReward = DAILY_REWARDS_SCHEDULE[nextDayIndex - 1];

  const handleOpen = (rarity: CrateRarity) => {
    if (opening || profile.crates[rarity] <= 0) return;
    setOpening(rarity);
    setLastReward(null);
    window.setTimeout(() => {
      const reward = onOpenCrate(rarity);
      setOpening(null);
      if (reward) setLastReward(reward);
    }, 680);
  };

  const handleDaily = () => {
    const ok = onClaimDaily();
    if (ok && upcomingReward) {
      setDailyClaimedMsg(
        `${upcomingReward.day}-kun bonusi olindi: +${upcomingReward.coins} tanga va ${CRATE_META[upcomingReward.crate].name} sandiq!`
      );
    }
  };

  return (
    <section className="mx-auto max-w-[1200px] px-4 py-6 sm:py-8 sm:px-6 lg:px-8 space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/10 pb-5">
        <div>
          <h1 className="font-display text-4xl sm:text-5xl font-extrabold text-white tracking-tight">
            Sandiqlar va kunlik bonus
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            7 kunlik kirish seriyasini to'ldiring va 4 xil noyoblikdagi sandiqlarni oching.
          </p>
        </div>
        <div className="text-right">
          <p className="text-xs text-slate-400">Kunlik seriya</p>
          <p className="font-mono text-2xl font-bold text-sky-300 tabular-nums">
            {profile.dailyStreak} kun
          </p>
        </div>
      </div>

      {/* 7-Day Daily Reward Track */}
      <div className="rounded-2xl border border-white/10 bg-[#101923] p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-400/15 text-amber-300">
              <Gift className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-2xl font-bold text-white">
                7 kunlik bonus taqvimi
              </h2>
              <p className="mt-0.5 text-sm text-slate-400">
                {dailyClaimedMsg ??
                  (canClaimDaily
                    ? `Bugungi sovg'a: ${nextDayIndex}-kun · +${upcomingReward.coins} tanga va ${CRATE_META[upcomingReward.crate].name} sandiq`
                    : "Bugungi bonus allaqachon olingan. Ertaga qaytib keling!")}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={!canClaimDaily}
            onClick={handleDaily}
            className={`min-h-[44px] rounded-xl px-5 py-2.5 text-sm font-bold whitespace-nowrap transition-colors cursor-pointer ${
              canClaimDaily
                ? 'bg-amber-400 text-slate-950 hover:bg-amber-300'
                : 'bg-white/10 text-slate-400 cursor-default'
            }`}
          >
            {canClaimDaily ? 'Bonusni olish' : 'Bugun olingan'}
          </button>
        </div>

        <div className="grid grid-cols-4 sm:grid-cols-7 gap-2.5">
          {DAILY_REWARDS_SCHEDULE.map((item) => {
            const completedCount = profile.dailyStreak % 7;
            const isClaimed =
              !canClaimDaily && completedCount === 0
                ? true
                : item.day <= completedCount;
            const isToday = canClaimDaily && item.day === nextDayIndex;
            const crateMeta = CRATE_META[item.crate];

            return (
              <div
                key={item.day}
                className={`rounded-xl border p-2.5 text-center transition-colors ${
                  isToday
                    ? 'border-amber-400/80 bg-amber-400/12'
                    : isClaimed
                    ? 'border-emerald-400/35 bg-emerald-500/10'
                    : 'border-white/10 bg-slate-950/60'
                }`}
              >
                <p className="font-mono text-[11px] font-bold text-slate-300">{item.day}-kun</p>
                <div className="my-2 flex justify-center">
                  {isClaimed ? (
                    <Check className="h-5 w-5 text-emerald-400" />
                  ) : (
                    <span
                      aria-hidden="true"
                      className="h-3 w-3 rounded-full"
                      style={{ backgroundColor: crateMeta.accentHex }}
                    />
                  )}
                </div>
                <p className="text-[10px] font-medium text-slate-300 leading-tight">
                  {item.label}
                </p>
              </div>
            );
          })}
        </div>
      </div>

      {/* Reward Reveal Box */}
      {(opening || lastReward) && (
        <div className="rounded-2xl border border-sky-400/40 bg-[#131F2C] p-6 flex flex-col sm:flex-row items-center gap-6 animate-fade-in-up">
          <img
            src={GAME_ASSETS.lootCrate}
            alt="Taktik sandiq"
            referrerPolicy="no-referrer"
            className={`h-28 w-28 rounded-xl object-cover bg-slate-950 ${
              opening ? 'animate-crate-shake' : ''
            }`}
          />
          {opening ? (
            <div>
              <h3 className="font-display text-2xl font-bold text-white">
                {CRATE_META[opening].name} sandiq ochilmoqda...
              </h3>
              <p className="mt-1 text-sm text-slate-400">Mukofotlar hisoblanmoqda.</p>
            </div>
          ) : (
            lastReward && (
              <div className="flex-1 text-center sm:text-left">
                <div className="flex items-center justify-center sm:justify-start gap-2 text-xs font-semibold text-amber-300">
                  <Sparkles className="h-4 w-4" />
                  <span>{CRATE_META[lastReward.rarity].name} sandiq mukofoti</span>
                </div>
                <h3 className="mt-1 font-display text-3xl font-extrabold text-white tabular-nums">
                  +{lastReward.coins} tanga · +{lastReward.xp} XP
                </h3>
                <p className="mt-1.5 text-sm text-slate-300">{lastReward.summaryText}</p>
                {lastReward.weaponLevelBoost && (
                  <p className="mt-1.5 text-sm font-semibold text-sky-300">
                    Bonus qurol darajasi: {WEAPONS[lastReward.weaponLevelBoost].name} +1 daraja!
                  </p>
                )}
              </div>
            )
          )}
        </div>
      )}

      {/* 4 Rarity Crates Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5">
        {RARITIES.map((rarity) => {
          const meta = CRATE_META[rarity];
          const count = profile.crates[rarity] ?? 0;
          const isOpeningThis = opening === rarity;

          return (
            <article
              key={rarity}
              className={`flex flex-col justify-between rounded-2xl border bg-[#101923] overflow-hidden ${meta.borderClass}`}
            >
              <div className="relative h-44 bg-slate-950 overflow-hidden">
                <img
                  src={GAME_ASSETS.lootCrate}
                  alt={`${meta.name} sandiq`}
                  referrerPolicy="no-referrer"
                  className={`h-full w-full object-cover transition-transform duration-300 ${
                    isOpeningThis ? 'animate-crate-shake scale-105' : 'hover:scale-105'
                  }`}
                />
                <div
                  aria-hidden="true"
                  className="absolute inset-0 bg-gradient-to-t from-[#101923] via-transparent to-transparent"
                />
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 top-0 h-1"
                  style={{ backgroundColor: meta.accentHex }}
                />
              </div>

              <div className="p-5 flex flex-col flex-1 justify-between">
                <div>
                  <div className="flex items-baseline justify-between gap-2">
                    <h3 className={`font-display text-2xl font-bold ${meta.textClass}`}>
                      {meta.name}
                    </h3>
                    <span className="font-mono text-lg font-bold text-white tabular-nums">
                      ×{count}
                    </span>
                  </div>
                  <p className="mt-2 text-xs text-slate-400 tabular-nums">
                    {meta.coinsRange[0]}–{meta.coinsRange[1]} tanga · {meta.gadgetCount} ta qurilma
                  </p>
                </div>

                <button
                  type="button"
                  disabled={count <= 0 || opening !== null}
                  onClick={() => handleOpen(rarity)}
                  className={`mt-5 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-colors cursor-pointer ${
                    count > 0 && opening === null
                      ? 'bg-sky-400 text-slate-950 hover:bg-sky-300'
                      : 'bg-white/5 text-slate-500 cursor-not-allowed'
                  }`}
                >
                  <PackageOpen className="h-4 w-4" />
                  <span>{count > 0 ? 'Ochish' : 'Mavjud emas'}</span>
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
