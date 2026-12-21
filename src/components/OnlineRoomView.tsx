import {
  Camera,
  Check,
  ChevronDown,
  Copy,
  Crown,
  Link2,
  LogOut,
  Play,
  RefreshCw,
  SlidersHorizontal,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { DIFFICULTY_META, MODE_META } from '../game/config';
import { requestAppFullscreen } from '../game/fullscreen';
import {
  fetchPublicRooms,
  onlineClient,
  type OnlineRoomMode,
  type OnlineRoomState,
  type PublicRoomSummary,
  type SignalingState,
} from '../game/onlineClient';
import type { ArenaBackdrop, Difficulty, PlayerProfile } from '../game/types';

interface OnlineRoomViewProps {
  profile: PlayerProfile;
  backdrop: ArenaBackdrop;
  onSelectBackdrop: (b: ArenaBackdrop) => void;
  room: OnlineRoomState | null;
  clientId: string | null;
  connected: boolean;
  errorMsg: string | null;
  onClearError: () => void;
  onCreateOfflineRoom: () => void;
}

export function OnlineRoomView({
  profile,
  backdrop,
  onSelectBackdrop,
  room,
  clientId,
  errorMsg,
  onClearError,
  onCreateOfflineRoom,
}: OnlineRoomViewProps) {
  const [joinCode, setJoinCode] = useState(() => {
    if (typeof window === 'undefined') return '';
    const params = new URLSearchParams(window.location.search);
    return (params.get('room') || '').toUpperCase();
  });
  const [createMode, setCreateMode] = useState<OnlineRoomMode>('ar-live');
  const [createDiff, setCreateDiff] = useState<Difficulty>('normal');
  const [createDur, setCreateDur] = useState<number>(180);
  const [fillBots, setFillBots] = useState(false);
  const [isPublic, setIsPublic] = useState(true);
  const [showSettings, setShowSettings] = useState(false);
  const [showLobbySettings, setShowLobbySettings] = useState(false);
  const [publicRooms, setPublicRooms] = useState<PublicRoomSummary[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [signalingState, setSignalingState] = useState<SignalingState>(onlineClient.signalingState);
  const [joining, setJoining] = useState(false);

  const loadRooms = useCallback(async () => {
    setLoadingRooms(true);
    const list = await fetchPublicRooms();
    setPublicRooms(list);
    setLoadingRooms(false);
  }, []);

  useEffect(() => {
    onlineClient.connect();
    const unsubRooms = onlineClient.subscribePublicRooms((list) => {
      setPublicRooms(list);
    });
    const unsub = onlineClient.subscribe({
      onSignalingChange: (st) => {
        setSignalingState(st);
        if (st === 'error' || st === 'idle') setJoining(false);
      },
      onRoomState: () => setJoining(false),
      onError: () => setJoining(false),
    });
    return () => {
      unsubRooms();
      unsub();
    };
  }, []);

  const handleCreate = () => {
    onClearError();
    onlineClient.createRoom({
      name: profile.callsign,
      mode: createMode,
      difficulty: createDiff,
      durationSec: createDur,
      fillBots,
      isPublic,
      weapon: profile.selectedWeapon,
      weaponLevel: profile.weaponLevels[profile.selectedWeapon] ?? 1,
      visorColor: profile.visorColor,
    });
  };

  const handleJoin = (codeOverride?: string) => {
    const code = (codeOverride ?? joinCode).trim();
    if (!code) return;
    onClearError();
    setJoining(true);
    onlineClient.joinRoom({
      code,
      name: profile.callsign,
      weapon: profile.selectedWeapon,
      weaponLevel: profile.weaponLevels[profile.selectedWeapon] ?? 1,
      visorColor: profile.visorColor,
    });
  };

  const copyRoomCode = () => {
    if (!room) return;
    navigator.clipboard?.writeText(room.code).catch(() => {});
    setCopiedCode(true);
    window.setTimeout(() => setCopiedCode(false), 1500);
  };

  const copyInviteLink = () => {
    if (!room) return;
    const url = `${window.location.origin}${window.location.pathname}?room=${room.code}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopiedLink(true);
    window.setTimeout(() => setCopiedLink(false), 1500);
  };

  // Active room lobby — clean native-app screen
  if (room) {
    const isHost = clientId === room.hostId;
    const humanCount = room.participants.filter((p) => !p.isBot).length;

    return (
      <section className="mx-auto max-w-[760px] px-4 py-5 sm:py-8 sm:px-6 space-y-5">
        {/* Room code centerpiece */}
        <div className="rounded-3xl bg-[#101923] p-5 sm:p-6 text-center space-y-3">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>{MODE_META[room.mode].shortName} · {room.durationSec}s</span>
            <button
              type="button"
              onClick={() => onlineClient.leaveRoom()}
              className="flex items-center gap-1 text-rose-300 hover:text-rose-200 cursor-pointer min-h-[36px] px-2"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Chiqish</span>
            </button>
          </div>

          <div>
            <p className="text-xs text-slate-400">Xona kodi</p>
            <h1 className="mt-1 font-mono text-4xl sm:text-5xl font-extrabold tracking-wider text-white">
              {room.code}
            </h1>
            <p className="mt-1.5 text-xs text-slate-400 flex items-center justify-center gap-1.5">
              {signalingState === 'ready' ? (
                <>
                  <Wifi className="h-3.5 w-3.5 text-emerald-400" />
                  <span className="text-emerald-300">Ulanish tayyor</span>
                </>
              ) : signalingState === 'connecting' ? (
                <>
                  <RefreshCw className="h-3.5 w-3.5 text-amber-300 animate-spin" />
                  <span className="text-amber-300">Ulanmoqda...</span>
                </>
              ) : (
                <>
                  <WifiOff className="h-3.5 w-3.5 text-rose-300" />
                  <span className="text-rose-300">Ulanish uzildi</span>
                  {isHost && (
                    <button
                      type="button"
                      onClick={() => {
                        onClearError();
                        onlineClient.retryHostSignaling();
                      }}
                      className="underline text-rose-100 cursor-pointer"
                    >
                      Qayta ulash
                    </button>
                  )}
                </>
              )}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <button
              type="button"
              onClick={copyRoomCode}
              className="flex h-11 items-center justify-center gap-2 rounded-xl bg-white/8 text-sm font-semibold text-white hover:bg-white/12 active:scale-[0.98] cursor-pointer"
            >
              {copiedCode ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
              <span>{copiedCode ? 'Nusxalandi' : 'Kodni olish'}</span>
            </button>
            <button
              type="button"
              onClick={copyInviteLink}
              className="flex h-11 items-center justify-center gap-2 rounded-xl bg-sky-400/15 text-sm font-semibold text-sky-200 hover:bg-sky-400/25 active:scale-[0.98] cursor-pointer"
            >
              {copiedLink ? <Check className="h-4 w-4 text-emerald-400" /> : <Link2 className="h-4 w-4" />}
              <span>{copiedLink ? 'Tayyor' : 'Havola'}</span>
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="rounded-2xl bg-rose-500/15 border border-rose-400/40 px-4 py-3 text-sm text-rose-200 flex items-center justify-between gap-3">
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={onClearError}
              className="text-xs font-semibold text-rose-100 underline cursor-pointer shrink-0"
            >
              Yopish
            </button>
          </div>
        )}

        {/* Primary Launch Action */}
        {isHost ? (
          <button
            type="button"
            onClick={() => {
              void requestAppFullscreen();
              onlineClient.startMatch();
            }}
            className="flex h-14 w-full items-center justify-center gap-2.5 rounded-2xl bg-sky-400 text-base font-bold text-slate-950 shadow-lg shadow-sky-400/15 hover:bg-sky-300 active:scale-[0.98] transition-all cursor-pointer"
          >
            <Play className="h-5 w-5" />
            <span>Boshlash</span>
          </button>
        ) : (
          <div className="rounded-2xl bg-[#101923] px-4 py-3.5 text-center text-sm text-slate-300">
            Xona egasi boshlashini kutyapsiz...
          </div>
        )}

        {/* Players list */}
        <div className="space-y-2">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-sm font-semibold text-slate-300 tabular-nums">
              O'yinchilar ({humanCount}/{room.maxPlayers})
            </h2>
            {room.mode === 'ar-live' && (
              <span className="text-xs text-sky-300">Botsiz · Pistirma</span>
            )}
          </div>

          <div className="overflow-hidden rounded-2xl bg-[#101923] divide-y divide-white/8">
            {room.participants.map((p) => {
              const isMe = p.id === clientId;
              const isRoomHost = p.id === room.hostId;
              return (
                <div
                  key={p.id}
                  className={`flex min-h-[56px] items-center justify-between gap-3 px-4 ${
                    isMe ? 'bg-sky-400/8' : ''
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className="h-3.5 w-3.5 rounded-full shrink-0 border border-white/25"
                      style={{
                        backgroundColor:
                          room.mode === 'ar-live'
                            ? p.vestColorHex
                            : room.mode === 'team'
                            ? p.team === 'blue'
                              ? '#38bdf8'
                              : '#fb7185'
                            : p.isBot
                            ? '#64748b'
                            : '#10b981',
                      }}
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white truncate flex items-center gap-1.5">
                        <span>
                          {p.name}
                          {isMe ? ' (Siz)' : ''}
                        </span>
                        {isRoomHost && <Crown className="h-3.5 w-3.5 text-amber-400 shrink-0" />}
                      </p>
                      <p className="text-xs text-slate-400">
                        {p.isBot
                          ? 'Bot'
                          : room.mode === 'ar-live'
                          ? `${p.vestColorName} nishon`
                          : room.mode === 'team'
                          ? p.team === 'blue'
                            ? "Ko'k jamoa"
                            : 'Qizil jamoa'
                          : 'Telefon'}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Team switcher if team mode */}
        {room.mode === 'team' && (
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => onlineClient.switchTeam('blue')}
              className="h-11 rounded-xl bg-sky-500/15 text-sm font-semibold text-sky-200 hover:bg-sky-500/25 cursor-pointer"
            >
              Ko'k jamoa
            </button>
            <button
              type="button"
              onClick={() => onlineClient.switchTeam('red')}
              className="h-11 rounded-xl bg-rose-500/15 text-sm font-semibold text-rose-200 hover:bg-rose-500/25 cursor-pointer"
            >
              Qizil jamoa
            </button>
          </div>
        )}

        {/* Collapsible Lobby Settings */}
        <div className="rounded-2xl bg-[#101923] overflow-hidden">
          <button
            type="button"
            onClick={() => setShowLobbySettings((s) => !s)}
            className="flex h-12 w-full items-center justify-between px-4 text-sm font-medium text-slate-300 hover:bg-white/5 cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <SlidersHorizontal className="h-4 w-4 text-slate-400" />
              <span>Sozlamalar</span>
            </span>
            <ChevronDown
              className={`h-4 w-4 text-slate-500 transition-transform ${
                showLobbySettings ? 'rotate-180' : ''
              }`}
            />
          </button>

          {showLobbySettings && (
            <div className="border-t border-white/8 p-4 space-y-4">
              <div>
                <p className="text-xs text-slate-400 mb-2">Rejim</p>
                <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-950 p-1">
                  {(['ar-live', 'team', 'ffa'] as OnlineRoomMode[]).map((m) => (
                    <button
                      key={m}
                      type="button"
                      disabled={!isHost}
                      onClick={() => onlineClient.updateSettings({ mode: m })}
                      className={`rounded-lg py-2 text-xs font-semibold ${
                        room.mode === m ? 'bg-sky-400 text-slate-950' : 'text-slate-400'
                      } ${isHost ? 'cursor-pointer' : 'opacity-70 cursor-default'}`}
                    >
                      {MODE_META[m].shortName}
                    </button>
                  ))}
                </div>
              </div>

              {room.mode !== 'ar-live' && (
                <>
                  <button
                    type="button"
                    disabled={!isHost}
                    onClick={() => onlineClient.updateSettings({ fillBots: !room.fillBots })}
                    className={`w-full rounded-xl py-2.5 text-xs font-semibold ${
                      room.fillBots
                        ? 'bg-emerald-500/15 text-emerald-200'
                        : 'bg-slate-950 text-slate-400'
                    } ${isHost ? 'cursor-pointer' : 'opacity-70 cursor-default'}`}
                  >
                    {room.fillBots ? 'Botlar yoqilgan' : "Botlar o'chirilgan"}
                  </button>

                  <div>
                    <p className="text-xs text-slate-400 mb-2">Fon</p>
                    <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-950 p-1">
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
                          onClick={() => onSelectBackdrop(b.id)}
                          className={`rounded-lg py-2 text-xs font-semibold cursor-pointer ${
                            backdrop === b.id ? 'bg-white/20 text-white' : 'text-slate-400'
                          }`}
                        >
                          {b.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </section>
    );
  }

  // Not in a room yet — super clean Create / Join app screen
  return (
    <section className="mx-auto max-w-[760px] px-4 py-5 sm:py-8 sm:px-6 space-y-5">
      <div className="flex items-center justify-between gap-3 px-0.5">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-white">
            Kamera jangi
          </h1>
          <p className="text-xs text-slate-400">
            Faqat ulangan telefonlar · Pistirma
          </p>
        </div>
        <div className="flex items-center gap-1.5 text-xs text-slate-400 shrink-0">
          {signalingState === 'ready' ? (
            <>
              <Wifi className="h-4 w-4 text-emerald-400" />
              <span className="text-emerald-300">Tayyor</span>
            </>
          ) : (
            <>
              <RefreshCw className="h-4 w-4 text-amber-400 animate-spin" />
              <span>Ulanmoqda</span>
            </>
          )}
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-2xl bg-rose-500/15 border border-rose-400/40 px-4 py-3 text-sm text-rose-200 flex items-center justify-between gap-3">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={onClearError}
            className="text-xs font-semibold text-rose-100 underline cursor-pointer shrink-0"
          >
            Yopish
          </button>
        </div>
      )}

      {/* Primary Action Card */}
      <div className="space-y-3">
        <button
          type="button"
          onClick={handleCreate}
          className="flex h-14 w-full items-center justify-center gap-2.5 rounded-2xl bg-sky-400 text-base font-bold text-slate-950 shadow-lg shadow-sky-400/15 hover:bg-sky-300 active:scale-[0.98] transition-all cursor-pointer"
        >
          <Camera className="h-5 w-5" />
          <span>Xona yaratish</span>
        </button>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleJoin();
          }}
          className="flex gap-2"
        >
          <input
            type="text"
            value={joinCode}
            onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
            placeholder="Kod: LW-XXXX"
            maxLength={8}
            aria-label="Xona kodi"
            className="h-12 flex-1 rounded-2xl border border-white/10 bg-[#101923] px-4 font-mono text-sm font-bold text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
          />
          <button
            type="submit"
            disabled={joining || !joinCode.trim()}
            className={`h-12 rounded-2xl px-6 text-sm font-bold whitespace-nowrap transition-colors ${
              !joining && joinCode.trim()
                ? 'bg-emerald-400 text-slate-950 hover:bg-emerald-300 cursor-pointer'
                : 'bg-white/10 text-slate-500 cursor-not-allowed'
            }`}
          >
            {joining ? '...' : 'Kirish'}
          </button>
        </form>
      </div>

      {/* Live Public Rooms List */}
      <div className="space-y-2">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-sm font-semibold text-slate-300">Ochiq xonalar</h2>
          <button
            type="button"
            onClick={loadRooms}
            className="flex items-center gap-1 text-xs text-sky-300 hover:text-sky-200 cursor-pointer min-h-[32px] px-1"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingRooms ? 'animate-spin' : ''}`} />
            <span>Yangilash</span>
          </button>
        </div>

        <div className="overflow-hidden rounded-2xl bg-[#101923] divide-y divide-white/8">
          {publicRooms.length === 0 ? (
            <p className="px-4 py-6 text-center text-xs text-slate-400">
              Hozircha ochiq xona yo'q. "Xona yaratish" tugmasini bosing.
            </p>
          ) : (
            publicRooms.map((r) => (
              <div
                key={r.code}
                className="flex min-h-[60px] items-center justify-between gap-3 px-4"
              >
                <div>
                  <p className="font-mono text-sm font-bold text-white">{r.code}</p>
                  <p className="text-xs text-slate-400 tabular-nums">
                    {MODE_META[r.mode].shortName} · {r.humanCount}/{r.maxPlayers} ·{' '}
                    {r.phase === 'playing' ? 'Jangda' : 'Kutmoqda'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleJoin(r.code)}
                  className="h-9 rounded-xl bg-sky-400 px-4 text-xs font-bold text-slate-950 hover:bg-sky-300 cursor-pointer"
                >
                  Kirish
                </button>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Collapsible Advanced Options */}
      <div className="rounded-2xl bg-[#101923] overflow-hidden">
        <button
          type="button"
          onClick={() => setShowSettings((s) => !s)}
          className="flex h-12 w-full items-center justify-between px-4 text-sm font-medium text-slate-300 hover:bg-white/5 cursor-pointer"
        >
          <span className="flex items-center gap-2">
            <SlidersHorizontal className="h-4 w-4 text-slate-400" />
            <span>Qo'shimcha sozlamalar</span>
          </span>
          <ChevronDown
            className={`h-4 w-4 text-slate-500 transition-transform ${
              showSettings ? 'rotate-180' : ''
            }`}
          />
        </button>

        {showSettings && (
          <div className="border-t border-white/8 p-4 space-y-4">
            <div>
              <p className="text-xs text-slate-400 mb-2">Rejim</p>
              <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-950 p-1">
                {(['ar-live', 'team', 'ffa'] as OnlineRoomMode[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      setCreateMode(m);
                      if (m === 'ar-live') {
                        setFillBots(false);
                        setCreateDur(180);
                      } else {
                        setFillBots(true);
                        setCreateDur(90);
                      }
                    }}
                    className={`rounded-lg py-2 text-xs font-semibold cursor-pointer ${
                      createMode === m ? 'bg-sky-400 text-slate-950' : 'text-slate-400'
                    }`}
                  >
                    {MODE_META[m].shortName}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="text-xs text-slate-400 mb-2">Vaqt</p>
              <div className="grid grid-cols-4 gap-1 rounded-xl bg-slate-950 p-1">
                {[60, 90, 120, 180].map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => setCreateDur(sec)}
                    className={`rounded-lg py-2 text-xs font-mono font-semibold tabular-nums cursor-pointer ${
                      createDur === sec ? 'bg-sky-400 text-slate-950' : 'text-slate-400'
                    }`}
                  >
                    {sec}s
                  </button>
                ))}
              </div>
            </div>

            {createMode !== 'ar-live' && (
              <>
                <div>
                  <p className="text-xs text-slate-400 mb-2">Botlar qiyinligi</p>
                  <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-950 p-1">
                    {(['easy', 'normal', 'hard'] as Difficulty[]).map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => setCreateDiff(d)}
                        className={`rounded-lg py-2 text-xs font-semibold cursor-pointer ${
                          createDiff === d ? 'bg-sky-400 text-slate-950' : 'text-slate-400'
                        }`}
                      >
                        {DIFFICULTY_META[d].name}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="flex items-center justify-between gap-3 rounded-xl bg-slate-950 px-3.5 py-2.5 text-xs text-slate-200 cursor-pointer">
                  <span>Botlar bilan to'ldirish</span>
                  <input
                    type="checkbox"
                    checked={fillBots}
                    onChange={(e) => setFillBots(e.target.checked)}
                    className="h-4 w-4 accent-sky-400"
                  />
                </label>
              </>
            )}

            <label className="flex items-center justify-between gap-3 rounded-xl bg-slate-950 px-3.5 py-2.5 text-xs text-slate-200 cursor-pointer">
              <span>Ochiq xona (ro'yxatda ko'rinsin)</span>
              <input
                type="checkbox"
                checked={isPublic}
                onChange={(e) => setIsPublic(e.target.checked)}
                className="h-4 w-4 accent-sky-400"
              />
            </label>

            <button
              type="button"
              onClick={onCreateOfflineRoom}
              className="w-full rounded-xl border border-white/10 py-2.5 text-xs font-semibold text-slate-300 hover:bg-white/5 cursor-pointer"
            >
              Oflayn botlar xonasi
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
