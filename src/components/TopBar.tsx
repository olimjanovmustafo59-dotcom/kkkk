import { Maximize2, Minimize2 } from 'lucide-react';
import { useFullscreen } from '../game/fullscreen';
import type { AppTab } from '../game/types';

interface TopBarProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  onQuickPlay: () => void;
}

const NAV_ITEMS: { id: AppTab; label: string }[] = [
  { id: 'arena', label: 'Asosiy' },
  { id: 'room', label: 'Kamera' },
  { id: 'arsenal', label: 'Qurollar' },
  { id: 'crates', label: 'Sandiq' },
  { id: 'leaderboard', label: 'Reyting' },
];

export function TopBar({ activeTab, onSelectTab, onQuickPlay }: TopBarProps) {
  const { isFullscreen, supported, toggle } = useFullscreen();

  return (
    <header className="sticky top-0 z-40 h-14 border-b border-white/10 bg-[#0B1219]/95 backdrop-blur-md">
      <div className="mx-auto flex h-full max-w-[1120px] items-center justify-between gap-8 px-4 sm:px-6">
        <button
          type="button"
          onClick={() => onSelectTab('arena')}
          className="font-display text-2xl font-extrabold tracking-wide text-white whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 rounded-sm"
        >
          Light Wars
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
                    className="absolute inset-x-0 -bottom-[15px] h-[2px] bg-sky-400"
                  />
                )}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          {supported ? (
            <button
              type="button"
              onClick={toggle}
              title={isFullscreen ? "To'liq ekrandan chiqish" : "To'liq ekran"}
              aria-label={isFullscreen ? "To'liq ekrandan chiqish" : "To'liq ekran"}
              className={`flex h-11 w-11 md:h-9 md:w-9 items-center justify-center rounded-xl md:rounded-lg border transition-colors cursor-pointer ${
                isFullscreen
                  ? 'border-sky-400/70 bg-sky-400/20 text-sky-300'
                  : 'border-white/10 bg-white/5 text-slate-200 hover:text-white'
              }`}
            >
              {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </button>
          ) : (
            <button
              type="button"
              onClick={onQuickPlay}
              className="hidden md:inline-flex px-4 py-2 text-sm font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 transition-colors rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
            >
              Boshlash
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
