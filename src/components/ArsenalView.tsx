import { Check, Shield, Snowflake, Sparkles } from 'lucide-react';
import {
  GADGET_LIST,
  VISOR_THEMES,
  WEAPON_LIST,
  getEffectiveWeaponStats,
} from '../game/config';
import type { GadgetId, PlayerProfile, VisorColor, WeaponId } from '../game/types';

interface ArsenalViewProps {
  profile: PlayerProfile;
  onSelectWeapon: (id: WeaponId) => void;
  onUpgradeWeapon: (id: WeaponId) => void;
  onBuyGadget: (id: GadgetId) => void;
  onSelectVisor: (color: VisorColor) => void;
}

const GADGET_ICONS = {
  cooldown: Snowflake,
  flashbang: Sparkles,
  shield: Shield,
} as const;

export function ArsenalView({
  profile,
  onSelectWeapon,
  onUpgradeWeapon,
  onBuyGadget,
  onSelectVisor,
}: ArsenalViewProps) {
  return (
    <section className="mx-auto max-w-[1200px] px-4 py-8 sm:px-6 lg:px-8 space-y-10">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/10 pb-5">
        <div>
          <h1 className="font-display text-4xl sm:text-5xl font-extrabold text-white tracking-tight">
            Qurollar va jihozlar
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Lazer blasterlarni kuchaytiring, taktik qurilmalarni to'ldiring va nishon rangini tanlang.
          </p>
        </div>
        <div className="text-right">
          <p className="text-xs text-slate-400">Mavjud balans</p>
          <p className="font-mono text-2xl font-bold text-amber-300 tabular-nums">
            {profile.coins} tanga
          </p>
        </div>
      </div>

      {/* Weapons grid */}
      <div>
        <h2 className="font-display text-2xl font-bold text-white">Blasterlar</h2>
        <div className="mt-4 grid grid-cols-1 md:grid-cols-3 gap-5">
          {WEAPON_LIST.map((base) => {
            const level = profile.weaponLevels[base.id] ?? 1;
            const stats = getEffectiveWeaponStats(base.id, level);
            const selected = profile.selectedWeapon === base.id;
            const canAfford = profile.coins >= stats.upgradeCost && !stats.isMaxed;

            return (
              <article
                key={base.id}
                className={`flex flex-col justify-between rounded-xl border p-5 transition-colors ${
                  selected
                    ? 'border-sky-400/70 bg-[#131F2C]'
                    : 'border-white/10 bg-[#101923] hover:border-white/25'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs text-slate-400">
                        Daraja {level}/6 · {base.subtitle}
                      </p>
                      <h3 className="mt-1 font-display text-2xl font-bold text-white">
                        {base.name}
                      </h3>
                    </div>
                    {selected && (
                      <span className="flex items-center gap-1 text-xs font-semibold text-sky-300">
                        <Check className="h-3.5 w-3.5" />
                        Tanlangan
                      </span>
                    )}
                  </div>

                  {/* Key stat bars */}
                  <div className="mt-5 space-y-3 text-xs">
                    <div>
                      <div className="flex justify-between text-slate-300">
                        <span>Zarar (har o'q)</span>
                        <span className="font-mono font-bold text-white tabular-nums">
                          {stats.damage}
                          {stats.pellets > 1 ? ` ×${stats.pellets}` : ''}
                        </span>
                      </div>
                      <div className="mt-1 h-1.5 rounded-full bg-slate-800 overflow-hidden">
                        <div
                          className="h-full bg-sky-400"
                          style={{ width: `${Math.min(100, (stats.damage * stats.pellets) / 1.3)}%` }}
                        />
                      </div>
                    </div>

                    <div>
                      <div className="flex justify-between text-slate-300">
                        <span>Qizish darajasi</span>
                        <span className="font-mono font-bold text-white tabular-nums">
                          {stats.heatPerShot}%
                        </span>
                      </div>
                      <div className="mt-1 h-1.5 rounded-full bg-slate-800 overflow-hidden">
                        <div
                          className="h-full bg-amber-400"
                          style={{ width: `${Math.min(100, stats.heatPerShot * 2.4)}%` }}
                        />
                      </div>
                    </div>

                    <div className="flex justify-between text-slate-300 pt-1 border-t border-white/10">
                      <span>Kritik koeffitsient</span>
                      <span className="font-mono font-bold text-amber-300 tabular-nums">
                        ×{stats.critMultiplier.toFixed(2)}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="mt-6 flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => onSelectWeapon(base.id)}
                    disabled={selected}
                    className={`flex-1 rounded-md px-3 py-2 text-sm font-semibold transition-colors cursor-pointer ${
                      selected
                        ? 'bg-white/10 text-slate-300 cursor-default'
                        : 'bg-sky-400 text-slate-950 hover:bg-sky-300'
                    }`}
                  >
                    {selected ? 'Faol' : 'Tanlash'}
                  </button>

                  <button
                    type="button"
                    disabled={!canAfford}
                    onClick={() => onUpgradeWeapon(base.id)}
                    className={`rounded-md border px-3 py-2 text-xs font-semibold tabular-nums whitespace-nowrap transition-colors cursor-pointer ${
                      stats.isMaxed
                        ? 'border-white/10 text-slate-500 cursor-default'
                        : canAfford
                        ? 'border-amber-400/50 bg-amber-400/10 text-amber-200 hover:bg-amber-400/20'
                        : 'border-white/10 text-slate-500 cursor-not-allowed'
                    }`}
                  >
                    {stats.isMaxed ? 'Maksimal' : `Kuchaytirish · ${stats.upgradeCost}`}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </div>

      {/* Tactical Gadgets */}
      <div>
        <h2 className="font-display text-2xl font-bold text-white">Taktik qurilmalar</h2>
        <div className="mt-4 grid grid-cols-1 md:grid-cols-3 gap-5">
          {GADGET_LIST.map((g) => {
            const Icon = GADGET_ICONS[g.id];
            const charges = profile.gadgetCharges[g.id];
            const isFull = charges >= g.maxCharges;
            const canBuy = !isFull && profile.coins >= g.buyCost;

            return (
              <div
                key={g.id}
                className="flex flex-col justify-between rounded-xl border border-white/10 bg-[#101923] p-5"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <Icon className="h-5 w-5 text-sky-400" />
                      <h3 className="font-display text-xl font-bold text-white">{g.name}</h3>
                    </div>
                    <span className="font-mono text-sm font-bold text-slate-200 tabular-nums">
                      {charges}/{g.maxCharges}
                    </span>
                  </div>
                  <p className="mt-2.5 text-sm leading-relaxed text-slate-400">{g.description}</p>
                  <p className="mt-3 text-xs text-slate-500">
                    Tezkor tugma: {g.keyHint} · Qayta tiklanish: {g.cooldownMs / 1000}s
                  </p>
                </div>

                <button
                  type="button"
                  disabled={!canBuy}
                  onClick={() => onBuyGadget(g.id)}
                  className={`mt-5 w-full rounded-md border px-4 py-2 text-sm font-semibold tabular-nums transition-colors cursor-pointer ${
                    isFull
                      ? 'border-white/10 text-slate-500 cursor-default'
                      : canBuy
                      ? 'border-sky-400/50 bg-sky-400/10 text-sky-200 hover:bg-sky-400/20'
                      : 'border-white/10 text-slate-500 cursor-not-allowed'
                  }`}
                >
                  {isFull ? "To'la zaxira" : `+1 dona sotib olish · ${g.buyCost} tanga`}
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Visor reticle theme */}
      <div className="border-t border-white/10 pt-8">
        <h2 className="font-display text-2xl font-bold text-white">Nishon va nur rangi</h2>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          {(Object.keys(VISOR_THEMES) as VisorColor[]).map((color) => {
            const theme = VISOR_THEMES[color];
            const active = profile.visorColor === color;
            return (
              <button
                key={color}
                type="button"
                onClick={() => onSelectVisor(color)}
                className={`flex items-center gap-2.5 rounded-lg border px-4 py-2.5 text-sm font-medium transition-colors cursor-pointer ${
                  active
                    ? 'border-white/40 bg-[#152230] text-white'
                    : 'border-white/10 bg-[#101923] text-slate-300 hover:border-white/25'
                }`}
              >
                <span
                  aria-hidden="true"
                  className="h-3.5 w-3.5 rounded-full"
                  style={{ backgroundColor: theme.hex }}
                />
                <span>{theme.name}</span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
