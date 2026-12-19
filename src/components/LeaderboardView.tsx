import { Globe, RefreshCw, User } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { MODE_META, getRankTitle, getXpForNextLevel } from '../game/config';
import { fetchGlobalLeaderboard, type GlobalLeaderboardRow } from '../game/onlineClient';
import type { GameMode, PlayerProfile } from '../game/types';

interface LeaderboardViewProps {
  profile: PlayerProfile;
  onUpdateCallsign: (name: string) => void;
}

export function LeaderboardView({ profile, onUpdateCallsign }: LeaderboardViewProps) {
  const [scope, setScope] = useState<'global' | 'local'>('global');
  const [filterMode, setFilterMode] = useState<'all' | GameMode>('all');
  const [nameInput, setNameInput] = useState(profile.callsign);
  const [globalRows, setGlobalRows] = useState<GlobalLeaderboardRow[]>([]);
  const [loading, setLoading] = useState(false);

  const loadGlobal = useCallback(async () => {
    setLoading(true);
    const list = await fetchGlobalLeaderboard(filterMode);
    setGlobalRows(list);
    setLoading(false);
  }, [filterMode]);

  useEffect(() => {
    if (scope === 'global') {
      loadGlobal();
      const timer = window.setInterval(loadGlobal, 12000);
      return () => clearInterval(timer);
    }
  }, [loadGlobal, scope]);

  const filteredLocal = profile.leaderboard.filter((entry) =>
    filterMode === 'all' ? true : entry.mode === filterMode
  );

  const xpNeeded = getXpForNextLevel(profile.level);
  const rankTitle = getRankTitle(profile.level);
  const winRate =
    profile.totalMatches > 0 ? Math.round((profile.totalWins / profile.totalMatches) * 100) : 0;

  const handleSaveName = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = nameInput.trim().slice(0, 18);
    if (cleaned) onUpdateCallsign(cleaned);
  };

  return (
    <section className="mx-auto max-w-[1200px] px-4 py-6 sm:py-8 sm:px-6 lg:px-8 space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/10 pb-5">
        <div>
          <p className="text-xs font-medium text-sky-300">
            {rankTitle} · Daraja {profile.level}
          </p>
          <h1 className="mt-1 font-display text-4xl sm:text-5xl font-extrabold text-white tracking-tight">
            Reyting jadvali
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Jonli global natijalar (lightwarsar.com uslubida) va shaxsiy janglar tarixi.
          </p>
        </div>

        <form onSubmit={handleSaveName} className="flex items-center gap-2">
          <input
            type="text"
            value={nameInput}
            onChange={(e) => setNameInput(e.target.value)}
            maxLength={18}
            aria-label="O'yinchi nomi"
            className="h-11 rounded-lg border border-white/15 bg-slate-950 px-3 text-sm text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
          />
          <button
            type="submit"
            className="h-11 rounded-lg bg-white/10 px-4 text-sm font-medium text-white hover:bg-white/20 transition-colors cursor-pointer"
          >
            Saqlash
          </button>
        </form>
      </div>

      {/* Career summary strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-white/10 bg-[#101923] p-5">
          <p className="text-xs text-slate-400">Unvon · Daraja</p>
          <p className="mt-1 font-display text-2xl sm:text-3xl font-extrabold text-white">
            {rankTitle}
          </p>
          <p className="mt-1 font-mono text-xs text-sky-300 tabular-nums">
            LVL {profile.level} · {profile.xp}/{xpNeeded} XP
          </p>
        </div>
        <div className="rounded-2xl border border-white/10 bg-[#101923] p-5">
          <p className="text-xs text-slate-400">Jami o'yinlar</p>
          <p className="mt-1 font-display text-3xl font-extrabold text-white tabular-nums">
            {profile.totalMatches}
          </p>
          <p className="mt-1 text-xs text-slate-400 tabular-nums">{winRate}% g'alaba</p>
        </div>
        <div className="rounded-2xl border border-white/10 bg-[#101923] p-5">
          <p className="text-xs text-slate-400">Jami zarbalar</p>
          <p className="mt-1 font-display text-3xl font-extrabold text-white tabular-nums">
            {profile.totalKills}
          </p>
          <p className="mt-1 text-xs text-slate-400">Yo'q qilingan nishonlar</p>
        </div>
        <div className="rounded-2xl border border-white/10 bg-[#101923] p-5">
          <p className="text-xs text-slate-400">Eng yuqori ball</p>
          <p className="mt-1 font-display text-3xl font-extrabold text-amber-300 tabular-nums">
            {profile.bestScore}
          </p>
          <p className="mt-1 text-xs text-slate-400">Rekord natija</p>
        </div>
      </div>

      {/* Scope & Mode controls */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 rounded-xl bg-[#101923] p-1 border border-white/10">
            <button
              type="button"
              onClick={() => setScope('global')}
              className={`flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold cursor-pointer transition-colors ${
                scope === 'global' ? 'bg-sky-400 text-slate-950' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Globe className="h-3.5 w-3.5" />
              <span>Global</span>
            </button>
            <button
              type="button"
              onClick={() => setScope('local')}
              className={`flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold cursor-pointer transition-colors ${
                scope === 'local' ? 'bg-sky-400 text-slate-950' : 'text-slate-400 hover:text-white'
              }`}
            >
              <User className="h-3.5 w-3.5" />
              <span>Shaxsiy tarix</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 rounded-xl bg-[#101923] p-1 border border-white/10">
              {(
                [
                  { id: 'all', label: 'Barchasi' },
                  { id: 'ar-live', label: 'Kamera' },
                  { id: 'solo', label: 'Yakka' },
                  { id: 'ffa', label: 'FFA' },
                  { id: 'team', label: '3v3' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilterMode(tab.id)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    filterMode === tab.id
                      ? 'bg-white/15 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {scope === 'global' && (
              <button
                type="button"
                onClick={loadGlobal}
                aria-label="Yangilash"
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-[#101923] text-slate-300 hover:text-white cursor-pointer"
              >
                <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              </button>
            )}
          </div>
        </div>

        {/* Table */}
        {scope === 'global' ? (
          globalRows.length === 0 ? (
            <div className="rounded-2xl border border-white/10 bg-[#101923] px-6 py-12 text-center">
              <p className="text-base font-medium text-slate-200">
                Global reyting hali bo'sh
              </p>
              <p className="mt-1 text-sm text-slate-400">
                Jang o'ynab yakunlang — natijangiz avtomatik ravishda global jadvalda paydo bo'ladi.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-white/10 bg-[#101923]">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-white/10 text-xs text-slate-400">
                  <tr>
                    <th className="px-4 py-3 font-medium w-12">#</th>
                    <th className="px-4 py-3 font-medium">O'yinchi · Unvon</th>
                    <th className="px-4 py-3 font-medium">Rejim</th>
                    <th className="px-4 py-3 font-medium text-right">G'alaba</th>
                    <th className="px-4 py-3 font-medium text-right">Zarba</th>
                    <th className="px-4 py-3 font-medium text-right">Aniqlik</th>
                    <th className="px-4 py-3 font-medium text-right">Ball</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {globalRows.map((entry, idx) => (
                    <tr
                      key={entry.id}
                      className={`hover:bg-white/[0.02] ${
                        entry.name.toLowerCase() === profile.callsign.toLowerCase()
                          ? 'bg-sky-400/[0.06]'
                          : ''
                      }`}
                    >
                      <td className="px-4 py-3 font-mono text-xs text-slate-400 tabular-nums">
                        {idx + 1}
                      </td>
                      <td className="px-4 py-3">
                        <span className="font-semibold text-white">{entry.name}</span>
                        <span className="ml-2 text-xs text-sky-300">
                          · {getRankTitle(entry.level)}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-300">{MODE_META[entry.mode].shortName}</td>
                      <td className="px-4 py-3 text-right font-mono text-emerald-300 tabular-nums">
                        {entry.wins}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-slate-200 tabular-nums">
                        {entry.kills}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-slate-300 tabular-nums">
                        {entry.accuracy}%
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-bold text-amber-300 tabular-nums">
                        {entry.score}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : filteredLocal.length === 0 ? (
          <div className="rounded-2xl border border-white/10 bg-[#101923] px-6 py-12 text-center">
            <p className="text-base font-medium text-slate-200">Hali saqlangan natijalar yo'q</p>
            <p className="mt-1 text-sm text-slate-400">
              Birinchi laser tag jangini o'ynab shaxsiy tarixingizni boshlang.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-white/10 bg-[#101923]">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-white/10 text-xs text-slate-400">
                <tr>
                  <th className="px-4 py-3 font-medium w-12">#</th>
                  <th className="px-4 py-3 font-medium">O'yinchi</th>
                  <th className="px-4 py-3 font-medium">Rejim</th>
                  <th className="px-4 py-3 font-medium text-right">Zarba</th>
                  <th className="px-4 py-3 font-medium text-right">Aniqlik</th>
                  <th className="px-4 py-3 font-medium text-right">Ball</th>
                  <th className="px-4 py-3 font-medium text-right">Sana</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {filteredLocal.map((entry, idx) => (
                  <tr key={entry.id} className="hover:bg-white/[0.02]">
                    <td className="px-4 py-3 font-mono text-xs text-slate-400 tabular-nums">
                      {idx + 1}
                    </td>
                    <td className="px-4 py-3 font-medium text-white">{entry.name}</td>
                    <td className="px-4 py-3 text-slate-300">{MODE_META[entry.mode].shortName}</td>
                    <td className="px-4 py-3 text-right font-mono text-slate-200 tabular-nums">
                      {entry.kills}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-slate-300 tabular-nums">
                      {entry.accuracy}%
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-bold text-sky-300 tabular-nums">
                      {entry.score}
                    </td>
                    <td className="px-4 py-3 text-right text-xs text-slate-400 tabular-nums">
                      {entry.date}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
