import { Camera, Crosshair, Package, Trophy, Zap } from 'lucide-react';
import type { AppTab } from '../game/types';

interface BottomNavProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  crateCount: number;
}

const ITEMS: { id: AppTab; label: string; Icon: typeof Crosshair }[] = [
  { id: 'arena', label: 'Asosiy', Icon: Crosshair },
  { id: 'room', label: 'Kamera', Icon: Camera },
  { id: 'arsenal', label: 'Qurollar', Icon: Zap },
  { id: 'crates', label: 'Sandiq', Icon: Package },
  { id: 'leaderboard', label: 'Reyting', Icon: Trophy },
];

export function BottomNav({ activeTab, onSelectTab, crateCount }: BottomNavProps) {
  return (
    <nav
      aria-label="Mobil navigatsiya"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-[#0B1219]/95 backdrop-blur-lg md:hidden pb-[env(safe-area-inset-bottom)]"
    >
      <div className="grid grid-cols-5 h-16 items-center">
        {ITEMS.map(({ id, label, Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelectTab(id)}
              className={`relative flex min-h-[48px] flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer ${
                active ? 'text-sky-400' : 'text-slate-400'
              }`}
            >
              <div className="relative">
                <Icon className="h-5 w-5" strokeWidth={active ? 2.4 : 1.9} />
                {id === 'crates' && crateCount > 0 && (
                  <span className="absolute -right-2 -top-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-amber-400 px-1 font-mono text-[10px] font-bold text-slate-950 tabular-nums">
                    {crateCount}
                  </span>
                )}
              </div>
              <span className="text-[11px] font-medium leading-none">{label}</span>
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 inset-x-3 h-[2px] rounded-b-full bg-sky-400"
                />
              )}
            </button>
          );
        })}
      </div>
    </nav>
  );
}
