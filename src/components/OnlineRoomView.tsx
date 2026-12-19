import { Check, Copy, Crown, Link2, LogOut, Play, RefreshCw, Users, Wifi, WifiOff } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { DIFFICULTY_META, MODE_META } from '../game/config';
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
  connected,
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

  // Inside active online lobby
  if (room) {
    const isHost = clientId === room.hostId;
    const humanCount = room.participants.filter((p) => !p.isBot).length;
    const botCount = room.participants.filter((p) => p.isBot).length;

    return (
      <section className="mx-auto max-w-[1040px] px-4 py-8 sm:px-6 lg:px-8 space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/10 pb-5">
          <div>
            <div className="flex items-center gap-2 text-xs text-sky-300">
              <span>{MODE_META[room.mode].name}</span>
              <span aria-hidden="true">·</span>
              <span>{DIFFICULTY_META[room.difficulty].name}</span>
              <span aria-hidden="true">·</span>
              <span>{room.durationSec}s</span>
            </div>
            <h1 className="mt-1 font-display text-4xl font-extrabold text-white tracking-tight">
              Onlayn xona: {room.code}
            </h1>
            <p className="mt-1 text-sm text-slate-400">
              {humanCount} ta o'yinchi · {botCount} ta bot · Jami {room.participants.length}/{room.maxPlayers}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
              {signalingState === 'ready' ? (
                <span className="inline-flex items-center gap-1.5 text-emerald-300 font-medium">
                  <Wifi className="h-3.5 w-3.5" />
                  <span>Tezkor onlayn ulanish faol</span>
                </span>
              ) : signalingState === 'connecting' ? (
                <span className="inline-flex items-center gap-1.5 text-amber-300 font-medium">
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  <span>Serverga ulanmoqda...</span>
                </span>
              ) : signalingState === 'error' ? (
                <span className="inline-flex items-center gap-2 text-rose-300 font-medium">
                  <WifiOff className="h-3.5 w-3.5" />
                  <span>Ulanish uzildi</span>
                  {isHost && (
                    <button
                      type="button"
                      onClick={() => {
                        onClearError();
                        onlineClient.retryHostSignaling();
                      }}
                      className="rounded border border-rose-400/50 px-2 py-0.5 text-[11px] font-semibold text-rose-100 hover:bg-rose-500/20 cursor-pointer"
                    >
                      Qayta ulash
                    </button>
                  )}
                </span>
              ) : null}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={copyRoomCode}
              className="flex h-10 items-center gap-2 rounded-md border border-white/15 bg-[#101923] px-3.5 text-sm font-medium text-white hover:bg-slate-800 cursor-pointer"
            >
              {copiedCode ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
              <span>Kodni nusxalash</span>
            </button>
            <button
              type="button"
              onClick={copyInviteLink}
              className="flex h-10 items-center gap-2 rounded-md border border-sky-400/40 bg-sky-400/10 px-3.5 text-sm font-medium text-sky-200 hover:bg-sky-400/20 cursor-pointer"
            >
              {copiedLink ? <Check className="h-4 w-4 text-emerald-400" /> : <Link2 className="h-4 w-4" />}
              <span>Taklif havolasi</span>
            </button>
            <button
              type="button"
              onClick={() => onlineClient.leaveRoom()}
              className="flex h-10 items-center gap-1.5 rounded-md border border-white/10 px-3 text-sm text-slate-400 hover:text-white hover:bg-white/5 cursor-pointer"
            >
              <LogOut className="h-4 w-4" />
              <span>Chiqish</span>
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="rounded-lg border border-rose-400/50 bg-rose-500/15 px-4 py-3 text-sm text-rose-200 flex items-center justify-between gap-4">
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={onClearError}
              className="text-xs font-semibold text-rose-100 underline cursor-pointer"
            >
              Yopish
            </button>
          </div>
        )}

        {/* Arena backdrop & host settings */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 rounded-xl border border-white/10 bg-[#101923] p-5">
          <div>
            <p className="text-xs font-medium text-slate-400">O'yin rejimi</p>
            <div className="mt-2 grid grid-cols-3 gap-1 rounded-lg bg-slate-950 p-1">
              {(['ar-live', 'ffa', 'team'] as OnlineRoomMode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  disabled={!isHost}
                  onClick={() => onlineClient.updateSettings({ mode: m })}
                  className={`rounded-md py-1.5 text-xs font-semibold transition-colors ${
                    room.mode === m
                      ? 'bg-sky-400 text-slate-950'
                      : 'text-slate-400 hover:text-white'
                  } ${!isHost ? 'cursor-default opacity-80' : 'cursor-pointer'}`}
                >
                  {MODE_META[m].shortName}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="text-xs font-medium text-slate-400">
              {room.mode === 'ar-live' ? 'Real kamera qoidasi' : "Bo'sh joylarni botlar to'ldirsin"}
            </p>
            {room.mode === 'ar-live' ? (
              <div className="mt-2 w-full rounded-lg border border-sky-400/40 bg-sky-500/12 px-3 py-2 text-xs font-semibold text-sky-200">
                Pistirma · Faqat ko'ringan raqibga otish
              </div>
            ) : (
              <button
                type="button"
                disabled={!isHost}
                onClick={() => onlineClient.updateSettings({ fillBots: !room.fillBots })}
                className={`mt-2 w-full rounded-lg border py-2 text-xs font-semibold transition-colors ${
                  room.fillBots
                    ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200'
                    : 'border-white/10 bg-slate-950 text-slate-400'
                } ${!isHost ? 'cursor-default opacity-80' : 'cursor-pointer'}`}
              >
                {room.fillBots ? "Yoqilgan (Botlar qo'shiladi)" : "O'chirilgan (Faqat do'stlar)"}
              </button>
            )}
          </div>

          <div>
            <p className="text-xs font-medium text-slate-400">Sizning arena ko'rinishingiz</p>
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
                  onClick={() => onSelectBackdrop(b.id)}
                  className={`rounded-md py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                    backdrop === b.id
                      ? 'bg-white/20 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {b.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Participants list */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-2xl font-bold text-white">Xonadagi ishtirokchilar</h2>
            {room.mode === 'team' && (
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => onlineClient.switchTeam('blue')}
                  className="rounded-md border border-sky-400/50 bg-sky-400/10 px-3 py-1.5 font-semibold text-sky-200 hover:bg-sky-400/20 cursor-pointer"
                >
                  Ko'k jamoa
                </button>
                <button
                  type="button"
                  onClick={() => onlineClient.switchTeam('red')}
                  className="rounded-md border border-rose-400/50 bg-rose-400/10 px-3 py-1.5 font-semibold text-rose-200 hover:bg-rose-400/20 cursor-pointer"
                >
                  Qizil jamoa
                </button>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {room.participants.map((p) => {
              const isMe = p.id === clientId;
              const isRoomHost = p.id === room.hostId;
              return (
                <div
                  key={p.id}
                  className={`flex items-center justify-between rounded-xl border px-4 py-3.5 ${
                    isMe
                      ? 'border-sky-400/60 bg-[#13202E]'
                      : 'border-white/10 bg-[#101923]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      {isRoomHost && <Crown className="h-4 w-4 text-amber-400 shrink-0" />}
                      <span className="truncate font-semibold text-white">
                        {p.name}
                        {isMe ? ' (Siz)' : ''}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-400 flex items-center gap-1.5">
                      <span>{p.isBot ? 'AI Bot' : 'Ulangan telefon'}</span>
                      {room.mode === 'ar-live' && (
                        <span>· {p.vestColorName} nishon</span>
                      )}
                      {room.mode === 'team' && (
                        <span>· {p.team === 'blue' ? "Ko'k" : 'Qizil'}</span>
                      )}
                    </p>
                  </div>
                  <span
                    className="h-4 w-4 rounded-full shrink-0 border border-white/30"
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
                </div>
              );
            })}
          </div>
        </div>

        {/* Start Action */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-white/10 pt-5">
          <p className="text-sm text-slate-400">
            {isHost
              ? room.mode === 'ar-live'
                ? "Hamma telefonlar ulangach boshlang: uy/ofis bo'ylab yurib pistirma qiling, faqat kamerada ko'ringan raqibga otish ochiladi."
                : "Do'stlaringiz qo'shilishi bilan jangni boshlang — xohlasangiz hoziroq botlar bilan ham boshlash mumkin."
              : 'Xona egasi jangni boshlashini kutyapsiz...'}
          </p>

          {isHost && (
            <button
              type="button"
              onClick={() => onlineClient.startMatch()}
              className="flex items-center gap-2 rounded-md bg-sky-400 px-6 py-3 text-base font-bold text-slate-950 hover:bg-sky-300 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Play className="h-5 w-5" />
              <span>Jangni boshlash</span>
            </button>
          )}
        </div>
      </section>
    );
  }

  // Not in a room yet: Create or Join
  return (
    <section className="mx-auto max-w-[1120px] px-4 py-8 sm:px-6 lg:px-8 space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/10 pb-5">
        <div>
          <h1 className="font-display text-4xl sm:text-5xl font-extrabold text-white tracking-tight">
            Onlayn xonalar
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Do'stlaringiz bilan real vaqtda xona yarating yoki kod orqali qo'shiling. Bo'sh joylarni botlar to'ldiradi.
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-300">
          {signalingState === 'ready' ? (
            <>
              <Wifi className="h-4 w-4 text-emerald-400" />
              <span>Serverga ulangan</span>
            </>
          ) : (
            <>
              <RefreshCw className="h-4 w-4 text-amber-400 animate-spin" />
              <span>Ulanmoqda...</span>
            </>
          )}
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-rose-400/50 bg-rose-500/15 px-4 py-3 text-sm text-rose-200 flex items-center justify-between gap-4">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={onClearError}
            className="text-xs font-semibold text-rose-100 underline cursor-pointer"
          >
            Yopish
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Create Room */}
        <div className="lg:col-span-7 flex flex-col justify-between rounded-xl border border-white/10 bg-[#101923] p-6 space-y-6">
          <div className="space-y-5">
            <h2 className="font-display text-2xl font-bold text-white">Yangi onlayn xona yaratish</h2>

            <div className="grid grid-cols-1 gap-4">
              <div>
                <p className="text-xs font-medium text-slate-400">Rejim</p>
                <div className="mt-2 grid grid-cols-3 gap-1 rounded-lg bg-slate-950 p-1">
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
                      className={`rounded-md py-2 text-xs font-semibold cursor-pointer ${
                        createMode === m ? 'bg-sky-400 text-slate-950' : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {MODE_META[m].shortName}
                    </button>
                  ))}
                </div>
                <p className="mt-2 text-xs text-slate-400">
                  {MODE_META[createMode].description}
                </p>
              </div>

              <div>
                <p className="text-xs font-medium text-slate-400">Davomiyligi</p>
                <div className="mt-2 grid grid-cols-4 gap-1 rounded-lg bg-slate-950 p-1">
                  {[60, 90, 120, 180].map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => setCreateDur(sec)}
                      className={`rounded-md py-2 text-xs font-mono font-semibold tabular-nums cursor-pointer ${
                        createDur === sec ? 'bg-sky-400 text-slate-950' : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {sec}s
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <p className="text-xs font-medium text-slate-400">Botlar qiyinligi</p>
                <div className="mt-2 grid grid-cols-3 gap-1 rounded-lg bg-slate-950 p-1">
                  {(['easy', 'normal', 'hard'] as Difficulty[]).map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setCreateDiff(d)}
                      className={`rounded-md py-2 text-xs font-semibold cursor-pointer ${
                        createDiff === d ? 'bg-sky-400 text-slate-950' : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {DIFFICULTY_META[d].name}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-col justify-end gap-2">
                {createMode === 'ar-live' ? (
                  <div className="rounded-lg border border-sky-400/35 bg-sky-500/10 px-3 py-2 text-xs text-sky-200">
                    Botsiz · Pistirma va ko'ringan raqibga otish
                  </div>
                ) : (
                  <label className="flex items-center justify-between gap-3 rounded-lg border border-white/10 bg-slate-950 px-3 py-2 text-xs text-slate-200 cursor-pointer">
                    <span>Botlar bilan to'ldirish</span>
                    <input
                      type="checkbox"
                      checked={fillBots}
                      onChange={(e) => setFillBots(e.target.checked)}
                      className="h-4 w-4 accent-sky-400"
                    />
                  </label>
                )}
                <label className="flex items-center justify-between gap-3 rounded-lg border border-white/10 bg-slate-950 px-3 py-2 text-xs text-slate-200 cursor-pointer">
                  <span>Ochiq xona (ro'yxatda ko'rinsin)</span>
                  <input
                    type="checkbox"
                    checked={isPublic}
                    onChange={(e) => setIsPublic(e.target.checked)}
                    className="h-4 w-4 accent-sky-400"
                  />
                </label>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleCreate}
              className="flex flex-1 items-center justify-center gap-2 rounded-md bg-sky-400 px-5 py-3 text-sm font-bold text-slate-950 hover:bg-sky-300 transition-colors cursor-pointer"
            >
              <Users className="h-4 w-4" />
              <span>Onlayn xona yaratish</span>
            </button>
            <button
              type="button"
              onClick={onCreateOfflineRoom}
              className="rounded-md border border-white/15 px-4 py-3 text-sm font-medium text-slate-200 hover:bg-white/10 cursor-pointer whitespace-nowrap"
            >
              Oflayn botlar bilan
            </button>
          </div>
        </div>

        {/* Join by code */}
        <div className="lg:col-span-5 flex flex-col justify-between rounded-xl border border-white/10 bg-[#101923] p-6 space-y-5">
          <div>
            <h2 className="font-display text-2xl font-bold text-white">Kod orqali qo'shilish</h2>
            <p className="mt-1 text-sm text-slate-400">
              Do'stingiz yuborgan LW-XXXX kodni kiriting va darhol jangga kiring.
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleJoin();
              }}
              className="mt-4 flex gap-2"
            >
              <input
                type="text"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                placeholder="LW-ABCD"
                maxLength={8}
                className="h-11 flex-1 rounded-md border border-white/15 bg-slate-950 px-3 font-mono text-base font-bold text-white placeholder:text-slate-600 focus:border-sky-400 focus:outline-none"
              />
              <button
                type="submit"
                disabled={joining || !joinCode.trim()}
                className={`h-11 rounded-md px-5 text-sm font-bold whitespace-nowrap transition-colors ${
                  !joining && joinCode.trim()
                    ? 'bg-emerald-400 text-slate-950 hover:bg-emerald-300 cursor-pointer'
                    : 'bg-white/10 text-slate-500 cursor-not-allowed'
                }`}
              >
                {joining ? 'Ulanmoqda...' : 'Kirish'}
              </button>
            </form>
          </div>

          <div className="border-t border-white/10 pt-4">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-400">Faol ochiq xonalar</h3>
              <button
                type="button"
                onClick={loadRooms}
                className="flex items-center gap-1 text-xs text-sky-300 hover:text-sky-200 cursor-pointer"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingRooms ? 'animate-spin' : ''}`} />
                <span>Yangilash</span>
              </button>
            </div>

            {publicRooms.length === 0 ? (
              <p className="mt-3 text-xs text-slate-500">
                Hozircha ochiq xonalar yo'q. Xona yarating — u Vercel va barcha telefonlarda darhol shu ro'yxatda ko'rinadi.
              </p>
            ) : (
              <div className="mt-3 space-y-2 max-h-48 overflow-y-auto">
                {publicRooms.map((r) => (
                  <div
                    key={r.code}
                    className="flex items-center justify-between rounded-lg border border-white/10 bg-slate-950 px-3 py-2.5"
                  >
                    <div>
                      <p className="font-mono text-sm font-bold text-white">{r.code}</p>
                      <p className="text-[11px] text-slate-400 tabular-nums">
                        {MODE_META[r.mode].shortName} · {r.humanCount}/{r.maxPlayers} o'yinchi ·{' '}
                        {r.phase === 'playing' ? 'Jangda' : 'Kutmoqda'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleJoin(r.code)}
                      className="rounded-md bg-sky-400 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-sky-300 cursor-pointer"
                    >
                      Qo'shilish
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
