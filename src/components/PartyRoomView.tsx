import { Check, Copy, Play, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import {
  DEFAULT_RIVAL_NAMES,
  DIFFICULTY_META,
  MODE_META,
  generateRoomCode,
} from '../game/config';
import type { ArenaBackdrop, Difficulty, GameMode, MatchConfig } from '../game/types';

interface PartyRoomViewProps {
  config: MatchConfig;
  onUpdateConfig: (next: MatchConfig) => void;
  onStartMatch: () => void;
}

export function PartyRoomView({ config, onUpdateConfig, onStartMatch }: PartyRoomViewProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard?.writeText(config.roomCode).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  const handleRivalChange = (idx: number, val: string) => {
    const next = [...(config.customRivals.length >= 5 ? config.customRivals : DEFAULT_RIVAL_NAMES)];
    next[idx] = val.slice(0, 14);
    onUpdateConfig({ ...config, customRivals: next });
  };

  const rivals = config.customRivals.length >= 5 ? config.customRivals : DEFAULT_RIVAL_NAMES;

  return (
    <section className="mx-auto max-w-[1000px] px-4 py-8 sm:px-6 lg:px-8 space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/10 pb-5">
        <div>
          <h1 className="font-display text-4xl sm:text-5xl font-extrabold text-white tracking-tight">
            Maxsus party xona
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Rejim, davomiylik, qiyinlik va raqib ismlarini o'zingizga moslab sozlang.
          </p>
        </div>

        <div className="flex items-center gap-2 rounded-lg border border-white/15 bg-[#101923] px-3 py-2">
          <span className="font-mono text-base font-bold text-sky-300 tracking-wider">
            {config.roomCode}
          </span>
          <button
            type="button"
            onClick={handleCopy}
            aria-label="Kodni nusxalash"
            className="p-1.5 text-slate-300 hover:text-white cursor-pointer"
          >
            {copied ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={() => onUpdateConfig({ ...config, roomCode: generateRoomCode() })}
            aria-label="Yangi kod yaratish"
            className="p-1.5 text-slate-300 hover:text-white cursor-pointer"
          >
            <RefreshCw className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Mode Selection */}
      <div className="space-y-3">
        <h2 className="text-sm font-semibold text-slate-300">O'yin rejimi</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {(['solo', 'ffa', 'team'] as GameMode[]).map((mode) => {
            const meta = MODE_META[mode];
            const active = config.mode === mode;
            return (
              <button
                key={mode}
                type="button"
                onClick={() => onUpdateConfig({ ...config, mode })}
                className={`rounded-xl border p-4 text-left transition-colors cursor-pointer ${
                  active
                    ? 'border-sky-400/70 bg-[#131F2C]'
                    : 'border-white/10 bg-[#101923] hover:border-white/25'
                }`}
              >
                <p className="font-display text-2xl font-bold text-white">{meta.name}</p>
                <p className="mt-0.5 text-xs text-sky-300">{meta.playersLabel}</p>
                <p className="mt-2 text-xs text-slate-400 leading-relaxed">{meta.description}</p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Difficulty, Duration, Backdrop */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 rounded-xl border border-white/10 bg-[#101923] p-5">
        <div>
          <label className="text-xs font-medium text-slate-400">Qiyinlik darajasi</label>
          <div className="mt-2 grid grid-cols-3 gap-1 rounded-lg bg-slate-950 p-1">
            {(['easy', 'normal', 'hard'] as Difficulty[]).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => onUpdateConfig({ ...config, difficulty: d })}
                className={`rounded-md py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  config.difficulty === d
                    ? 'bg-sky-400 text-slate-950'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {DIFFICULTY_META[d].name}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="text-xs font-medium text-slate-400">Davomiyligi</label>
          <div className="mt-2 grid grid-cols-3 gap-1 rounded-lg bg-slate-950 p-1">
            {[60, 90, 120].map((sec) => (
              <button
                key={sec}
                type="button"
                onClick={() => onUpdateConfig({ ...config, durationSec: sec })}
                className={`rounded-md py-1.5 text-xs font-mono font-semibold tabular-nums transition-colors cursor-pointer ${
                  config.durationSec === sec
                    ? 'bg-sky-400 text-slate-950'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {sec}s
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="text-xs font-medium text-slate-400">Arena ko'rinishi</label>
          <div className="mt-2 grid grid-cols-3 gap-1 rounded-lg bg-slate-950 p-1">
            {(
              [
                { id: 'indoor', label: 'Arena' },
                { id: 'courtyard', label: 'Hovli' },
                { id: 'camera', label: 'Kamera' },
              ] as { id: ArenaBackdrop; label: string }[]
            ).map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() => onUpdateConfig({ ...config, backdrop: b.id })}
                className={`rounded-md py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  config.backdrop === b.id
                    ? 'bg-sky-400 text-slate-950'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {b.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Custom Rival/Teammate Names */}
      {config.mode !== 'solo' && (
        <div className="space-y-3">
          <h2 className="text-sm font-semibold text-slate-300">
            Ishtirokchilar ismlari (AI party jamoasi)
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            {rivals.slice(0, 5).map((name, idx) => (
              <div key={idx}>
                <label className="text-[11px] text-slate-400">
                  {idx < 3 ? `Raqib ${idx + 1}` : `Jamoadosh ${idx - 2}`}
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => handleRivalChange(idx, e.target.value)}
                  className="mt-1 h-9 w-full rounded-md border border-white/15 bg-slate-950 px-2.5 text-sm text-white focus:border-sky-400 focus:outline-none"
                />
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="flex justify-end pt-2">
        <button
          type="button"
          onClick={onStartMatch}
          className="flex items-center gap-2 rounded-md bg-sky-400 px-6 py-3 text-base font-bold text-slate-950 hover:bg-sky-300 transition-colors cursor-pointer"
        >
          <Play className="h-5 w-5" />
          <span>Xonani boshlash</span>
        </button>
      </div>
    </section>
  );
}
