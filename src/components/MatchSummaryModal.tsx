import { Award, Package, RotateCcw, Trophy } from 'lucide-react';
import { CRATE_META, MODE_META } from '../game/config';
import type { MatchResult } from '../game/types';

interface MatchSummaryModalProps {
  result: MatchResult;
  onPlayAgain: () => void;
  onOpenCrates: () => void;
  onReturnMenu: () => void;
}

export function MatchSummaryModal({
  result,
  onPlayAgain,
  onOpenCrates,
  onReturnMenu,
}: MatchSummaryModalProps) {
  const accuracy =
    result.shotsFired > 0 ? Math.round((result.shotsHit / result.shotsFired) * 100) : 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/82 p-4 backdrop-blur-md">
      <div className="w-full max-w-2xl rounded-xl border border-white/15 bg-[#101923] p-6 sm:p-8 shadow-2xl animate-fade-in-up max-h-[92vh] overflow-y-auto">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-slate-400">
              {MODE_META[result.mode].name} · {result.playedAt}
            </p>
            <h2
              className={`mt-1 font-display text-4xl sm:text-5xl font-extrabold tracking-tight ${
                result.victory ? 'text-sky-400' : 'text-rose-400'
              }`}
            >
              {result.victory ? "G'alaba!" : 'Jang yakunlandi'}
            </h2>
          </div>

          <div className="text-right">
            <p className="text-xs text-slate-400">Umumiy ball</p>
            <p className="font-display text-4xl font-extrabold text-white tabular-nums">
              {result.score}
            </p>
          </div>
        </div>

        {/* Core metrics strip */}
        <div className="mt-6 grid grid-cols-2 sm:grid-cols-4 gap-3 border-y border-white/10 py-4">
          <div>
            <p className="text-xs text-slate-400">Zarbalar</p>
            <p className="mt-0.5 font-mono text-xl font-bold text-white tabular-nums">
              {result.kills}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-400">Aniqlik</p>
            <p className="mt-0.5 font-mono text-xl font-bold text-white tabular-nums">
              {accuracy}%
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-400">Kritik zarba</p>
            <p className="mt-0.5 font-mono text-xl font-bold text-amber-300 tabular-nums">
              {result.crits}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-400">Eng uzun seriya</p>
            <p className="mt-0.5 font-mono text-xl font-bold text-sky-300 tabular-nums">
              ×{result.bestStreak}
            </p>
          </div>
        </div>

        {/* Earned Rewards */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-4 rounded-lg bg-slate-900/70 px-4 py-3.5 border border-white/10">
          <div className="flex items-center gap-5 text-sm">
            <div className="flex items-center gap-2">
              <Award className="h-4 w-4 text-sky-400" />
              <span className="font-mono font-bold text-white tabular-nums">
                +{result.xpEarned} XP
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Trophy className="h-4 w-4 text-amber-400" />
              <span className="font-mono font-bold text-white tabular-nums">
                +{result.coinsEarned} tanga
              </span>
            </div>
          </div>

          {result.crateEarned && (
            <button
              type="button"
              onClick={onOpenCrates}
              className="flex items-center gap-2 text-sm font-semibold text-amber-300 hover:text-amber-200 cursor-pointer"
            >
              <Package className="h-4 w-4" />
              <span>{CRATE_META[result.crateEarned].name} sandiq tushdi</span>
            </button>
          )}
        </div>

        {/* Standings table */}
        {result.standings.length > 1 && (
          <div className="mt-5">
            <h3 className="text-xs font-semibold text-slate-400">Uchrashuv natijalari</h3>
            <div className="mt-2 divide-y divide-white/10 border-t border-white/10">
              {result.standings.map((row, idx) => (
                <div
                  key={`${row.name}-${idx}`}
                  className={`flex items-center justify-between py-2 text-sm ${
                    row.isPlayer ? 'text-white font-semibold' : 'text-slate-300'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-xs text-slate-400 tabular-nums w-5">
                      {idx + 1}.
                    </span>
                    <span>{row.name}</span>
                    {row.team !== 'solo' && (
                      <span className="text-xs text-slate-400">
                        · {row.team === 'blue' ? "Ko'k" : 'Qizil'}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-5 font-mono text-xs tabular-nums">
                    <span>{row.kills} zarba</span>
                    <span className="w-16 text-right">{row.score}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Actions */}
        <div className="mt-7 flex flex-wrap items-center justify-end gap-3">
          <button
            type="button"
            onClick={onReturnMenu}
            className="rounded-md border border-white/15 px-4 py-2.5 text-sm font-medium text-slate-200 hover:bg-white/10 transition-colors cursor-pointer"
          >
            Menyuga qaytish
          </button>
          <button
            type="button"
            onClick={onPlayAgain}
            className="flex items-center gap-2 rounded-md bg-sky-400 px-5 py-2.5 text-sm font-semibold text-slate-950 hover:bg-sky-300 transition-colors cursor-pointer"
          >
            <RotateCcw className="h-4 w-4" />
            <span>Qayta o'ynash</span>
          </button>
        </div>
      </div>
    </div>
  );
}
