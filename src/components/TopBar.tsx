import type { AppTab } from '../game/types';

interface TopBarProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  onQuickPlay: () => void;
}

const NAV_ITEMS: { id: AppTab; label: string }[] = [
  { id: 'arena', label: 'Arena' },
  { id: 'arsenal', label: 'Qurollar' },
  { id: 'crates', label: 'Sandiqlar' },
  { id: 'leaderboard', label: 'Reyting' },
  { id: 'room', label: 'Onlayn' },
];

export function TopBar({ activeTab, onSelectTab, onQuickPlay }: TopBarProps) {
  return (
    <header className="sticky top-0 z-40 h-14 md:h-16 border-b border-white/10 bg-[#0B1219]/92 backdrop-blur-md">
      <div className="mx-auto flex h-full max-w-[1280px] items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
        <button
          type="button"
          onClick={() => onSelectTab('arena')}
          className="font-display text-2xl font-extrabold tracking-wide text-white whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 rounded-sm"
        >
          Light Wars AR
        </button>

        <nav
          aria-label="Asosiy bo'limlar"
          className="hidden md:flex items-center gap-6"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`relative py-2 text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 rounded-sm ${
                  isActive ? 'text-white' : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {item.label}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 -bottom-[17px] h-[2px] bg-sky-400"
                  />
                )}
              </button>
            );
          })}
        </nav>

        <button
          type="button"
          onClick={onQuickPlay}
          className="px-4 py-2 text-sm font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 active:scale-[0.98] transition-all rounded-md whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
        >
          Boshlash
        </button>
      </div>
    </header>
  );
}
