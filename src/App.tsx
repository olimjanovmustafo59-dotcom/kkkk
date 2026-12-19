import { Camera, Crosshair, Play, Shield, Users, Zap } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { ArArena } from './components/ArArena';
import { ArsenalView } from './components/ArsenalView';
import { BottomNav } from './components/BottomNav';
import { LeaderboardView } from './components/LeaderboardView';
import { LootCratesView } from './components/LootCratesView';
import { MatchSummaryModal } from './components/MatchSummaryModal';
import { OnlineArArena } from './components/OnlineArArena';
import { OnlineRoomView } from './components/OnlineRoomView';
import { PartyRoomView } from './components/PartyRoomView';
import { RealCameraArena } from './components/RealCameraArena';
import { TopBar } from './components/TopBar';
import { soundEngine } from './game/audio';
import {
  onlineClient,
  submitLeaderboardScore,
  type OnlineMatchEndEvent,
  type OnlineRoomState,
} from './game/onlineClient';
import {
  DAILY_REWARDS_SCHEDULE,
  DEFAULT_RIVAL_NAMES,
  DIFFICULTY_META,
  GAME_ASSETS,
  GADGETS,
  MODE_META,
  WEAPONS,
  generateRoomCode,
  getEffectiveWeaponStats,
  getRankTitle,
  getXpForNextLevel,
} from './game/config';
import {
  applyXpGain,
  getTodayKey,
  loadProfile,
  rollCrateReward,
  saveProfile,
} from './game/storage';
import type {
  AppTab,
  ArenaBackdrop,
  CrateRarity,
  CrateReward,
  GadgetId,
  GameMode,
  GameState,
  MatchConfig,
  MatchResult,
  PlayerProfile,
  VisorColor,
  WeaponId,
} from './game/types';

export default function App() {
  const [profile, setProfile] = useState<PlayerProfile>(() => loadProfile());
  const [activeTab, setActiveTab] = useState<AppTab>('arena');
  const [gameState, setGameState] = useState<GameState>('TITLE_MENU');
  const [lastResult, setLastResult] = useState<MatchResult | null>(null);
  const [matchKey, setMatchKey] = useState(0);
  const [roomMode, setRoomMode] = useState<'online' | 'offline'>('online');
  const [onlineRoom, setOnlineRoom] = useState<OnlineRoomState | null>(null);
  const [onlineClientId, setOnlineClientId] = useState<string | null>(null);
  const [onlineConnected, setOnlineConnected] = useState(false);
  const [onlineError, setOnlineError] = useState<string | null>(null);
  const [inOnlineMatch, setInOnlineMatch] = useState(false);

  const [matchConfig, setMatchConfig] = useState<MatchConfig>(() => ({
    mode: 'solo',
    durationSec: 90,
    difficulty: 'normal',
    backdrop: 'indoor',
    roomCode: generateRoomCode(),
    customRivals: [...DEFAULT_RIVAL_NAMES],
  }));

  useEffect(() => {
    saveProfile(profile);
    soundEngine.setEnabled(profile.soundEnabled);
  }, [profile]);

  const startMatch = useCallback((overrideMode?: GameMode) => {
    if (overrideMode) {
      setMatchConfig((prev) => ({ ...prev, mode: overrideMode }));
    }
    setLastResult(null);
    setMatchKey((k) => k + 1);
    setGameState('PLAYING');
  }, []);

  const handleMatchEnd = useCallback((result: MatchResult) => {
    setLastResult(result);
    setGameState('MATCH_SUMMARY');

    setProfile((prev) => {
      const accuracy =
        result.shotsFired > 0 ? Math.round((result.shotsHit / result.shotsFired) * 100) : 0;

      // Sync completed match score to live global leaderboard
      submitLeaderboardScore({
        name: prev.callsign,
        mode: result.mode,
        score: result.score,
        kills: result.kills,
        victory: result.victory,
        accuracy,
        level: prev.level,
      });

      const updatedCrates = { ...prev.crates };
      if (result.crateEarned) {
        updatedCrates[result.crateEarned] = (updatedCrates[result.crateEarned] ?? 0) + 1;
      }

      const newEntry = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: prev.callsign,
        mode: result.mode,
        score: result.score,
        kills: result.kills,
        accuracy,
        date: new Date().toLocaleDateString('uz-UZ', { day: '2-digit', month: 'short' }),
        isPlayer: true,
      };

      const leaderboard = [...prev.leaderboard, newEntry]
        .sort((a, b) => b.score - a.score)
        .slice(0, 25);

      const withXp = applyXpGain(prev, result.xpEarned);

      return {
        ...withXp,
        coins: prev.coins + result.coinsEarned,
        crates: updatedCrates,
        totalMatches: prev.totalMatches + 1,
        totalWins: prev.totalWins + (result.victory ? 1 : 0),
        totalKills: prev.totalKills + result.kills,
        bestScore: Math.max(prev.bestScore, result.score),
        matchHistory: [result, ...prev.matchHistory].slice(0, 20),
        leaderboard,
      };
    });
  }, []);

  // Subscribe to real-time multiplayer WebSocket events
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('room')) {
      setActiveTab('room');
      setRoomMode('online');
    }

    const unsub = onlineClient.subscribe({
      onWelcome: (id) => setOnlineClientId(id),
      onConnectionChange: (ok) => setOnlineConnected(ok),
      onError: (msg) => setOnlineError(msg),
      onRoomLeft: () => {
        setOnlineRoom(null);
        setInOnlineMatch(false);
      },
      onRoomState: (r) => {
        setOnlineRoom(r);
        if (r.phase === 'playing') {
          setInOnlineMatch(true);
        } else if (r.phase === 'lobby') {
          setInOnlineMatch(false);
        }
      },
      onMatchStart: (r) => {
        setOnlineRoom(r);
        setLastResult(null);
        setInOnlineMatch(true);
        setGameState('TITLE_MENU');
      },
      onMatchEnd: (ev: OnlineMatchEndEvent) => {
        setOnlineRoom(ev.room);
        setInOnlineMatch(false);
        const meId = onlineClient.clientId;
        const me = ev.standings.find((s) => s.id === meId);
        const victory =
          ev.room.mode === 'team'
            ? me?.team === ev.winnerTeam
            : ev.winnerId === meId;

        if (victory) soundEngine.playVictory();
        else soundEngine.playDefeat();

        const kills = me?.kills ?? 0;
        const shotsFired = me?.shotsFired ?? 0;
        const shotsHit = me?.shotsHit ?? 0;
        const acc = shotsFired > 0 ? shotsHit / shotsFired : 0;
        const xpEarned = Math.round(90 + kills * 24 + (victory ? 100 : 30) + acc * 45);
        const coinsEarned = Math.round(65 + kills * 18 + (victory ? 110 : 25));
        const crateRoll = Math.random();
        const crateEarned: CrateRarity | null = victory
          ? crateRoll > 0.88
            ? 'legendary'
            : crateRoll > 0.56
            ? 'epic'
            : crateRoll > 0.2
            ? 'rare'
            : 'common'
          : kills >= 2
          ? 'common'
          : null;

        handleMatchEnd({
          mode: ev.room.mode,
          victory,
          score: me?.score ?? 0,
          blueScore: ev.blueScore,
          redScore: ev.redScore,
          kills,
          deaths: me?.deaths ?? 0,
          waveReached: 1,
          shotsFired,
          shotsHit,
          crits: me?.crits ?? 0,
          bestStreak: me?.bestStreak ?? 0,
          xpEarned,
          coinsEarned,
          crateEarned,
          standings: ev.standings.map((s) => ({
            name: s.isBot ? `${s.name} · Bot` : s.name,
            team: s.team,
            kills: s.kills,
            score: s.score,
            isPlayer: s.id === meId,
          })),
          playedAt: new Date().toLocaleTimeString('uz-UZ', {
            hour: '2-digit',
            minute: '2-digit',
          }),
        });
      },
    });
    return unsub;
  }, [handleMatchEnd]);

  const handleConsumeGadget = useCallback((gadgetId: GadgetId): boolean => {
    let consumed = false;
    setProfile((prev) => {
      if (prev.gadgetCharges[gadgetId] <= 0) return prev;
      consumed = true;
      return {
        ...prev,
        gadgetCharges: {
          ...prev.gadgetCharges,
          [gadgetId]: prev.gadgetCharges[gadgetId] - 1,
        },
      };
    });
    return consumed;
  }, []);

  const handleUpgradeWeapon = useCallback((id: WeaponId) => {
    setProfile((prev) => {
      const level = prev.weaponLevels[id] ?? 1;
      const stats = getEffectiveWeaponStats(id, level);
      if (stats.isMaxed || prev.coins < stats.upgradeCost) return prev;
      soundEngine.playCooldown();
      return {
        ...prev,
        coins: prev.coins - stats.upgradeCost,
        weaponLevels: { ...prev.weaponLevels, [id]: level + 1 },
      };
    });
  }, []);

  const handleBuyGadget = useCallback((id: GadgetId) => {
    const spec = GADGETS[id];
    setProfile((prev) => {
      if (prev.gadgetCharges[id] >= spec.maxCharges || prev.coins < spec.buyCost) return prev;
      soundEngine.playCooldown();
      return {
        ...prev,
        coins: prev.coins - spec.buyCost,
        gadgetCharges: {
          ...prev.gadgetCharges,
          [id]: prev.gadgetCharges[id] + 1,
        },
      };
    });
  }, []);

  const handleOpenCrate = useCallback(
    (rarity: CrateRarity): CrateReward | null => {
      if ((profile.crates[rarity] ?? 0) <= 0) return null;
      const reward = rollCrateReward(rarity);
      soundEngine.playCrateOpen();

      setProfile((prev) => {
        if ((prev.crates[rarity] ?? 0) <= 0) return prev;
        const nextGadgets = { ...prev.gadgetCharges };
        (Object.keys(reward.gadgets) as GadgetId[]).forEach((g) => {
          const add = reward.gadgets[g] ?? 0;
          nextGadgets[g] = Math.min(GADGETS[g].maxCharges, nextGadgets[g] + add);
        });

        const nextWeaponLevels = { ...prev.weaponLevels };
        if (reward.weaponLevelBoost) {
          nextWeaponLevels[reward.weaponLevelBoost] = Math.min(
            6,
            (nextWeaponLevels[reward.weaponLevelBoost] ?? 1) + 1
          );
        }

        const withXp = applyXpGain(prev, reward.xp);
        return {
          ...withXp,
          coins: prev.coins + reward.coins,
          crates: {
            ...prev.crates,
            [rarity]: Math.max(0, prev.crates[rarity] - 1),
          },
          gadgetCharges: nextGadgets,
          weaponLevels: nextWeaponLevels,
        };
      });

      return reward;
    },
    [profile.crates]
  );

  const handleClaimDaily = useCallback((): boolean => {
    const today = getTodayKey();
    if (profile.lastDailyClaim === today) return false;
    soundEngine.playCrateOpen();

    setProfile((prev) => {
      const dayIdx = prev.dailyStreak % DAILY_REWARDS_SCHEDULE.length;
      const reward = DAILY_REWARDS_SCHEDULE[dayIdx];
      return {
        ...prev,
        lastDailyClaim: today,
        dailyStreak: prev.dailyStreak + 1,
        coins: prev.coins + reward.coins,
        crates: { ...prev.crates, [reward.crate]: (prev.crates[reward.crate] ?? 0) + 1 },
        gadgetCharges: {
          ...prev.gadgetCharges,
          [reward.gadget]: Math.min(
            GADGETS[reward.gadget].maxCharges,
            prev.gadgetCharges[reward.gadget] + 1
          ),
        },
      };
    });
    return true;
  }, [profile.lastDailyClaim]);

  // Active live online multiplayer match screen (real camera phone-vs-phone OR arena bots)
  if (inOnlineMatch && onlineRoom && onlineClientId) {
    if (onlineRoom.mode === 'ar-live') {
      return (
        <RealCameraArena
          profile={profile}
          room={onlineRoom}
          clientId={onlineClientId}
          onConsumeGadget={handleConsumeGadget}
          onSwitchWeapon={(w) => setProfile((prev) => ({ ...prev, selectedWeapon: w }))}
          onToggleSound={() => setProfile((prev) => ({ ...prev, soundEnabled: !prev.soundEnabled }))}
          onLeave={() => {
            onlineClient.leaveRoom();
            setInOnlineMatch(false);
            setOnlineRoom(null);
            setActiveTab('room');
          }}
        />
      );
    }
    return (
      <OnlineArArena
        profile={profile}
        backdrop={matchConfig.backdrop}
        room={onlineRoom}
        clientId={onlineClientId}
        onConsumeGadget={handleConsumeGadget}
        onSwitchWeapon={(w) => setProfile((prev) => ({ ...prev, selectedWeapon: w }))}
        onToggleSound={() => setProfile((prev) => ({ ...prev, soundEnabled: !prev.soundEnabled }))}
        onLeave={() => {
          onlineClient.leaveRoom();
          setInOnlineMatch(false);
          setOnlineRoom(null);
          setActiveTab('room');
        }}
      />
    );
  }

  // Active full-viewport gameplay screen (Solo / Bots)
  if (gameState === 'PLAYING' || gameState === 'PAUSED') {
    return (
      <ArArena
        key={matchKey}
        profile={profile}
        config={matchConfig}
        isPaused={gameState === 'PAUSED'}
        onTogglePause={() => setGameState((s) => (s === 'PAUSED' ? 'PLAYING' : 'PAUSED'))}
        onExit={() => {
          setGameState('TITLE_MENU');
          setActiveTab('arena');
        }}
        onMatchEnd={handleMatchEnd}
        onConsumeGadget={handleConsumeGadget}
        onSwitchWeapon={(w) => setProfile((prev) => ({ ...prev, selectedWeapon: w }))}
        onToggleSound={() => setProfile((prev) => ({ ...prev, soundEnabled: !prev.soundEnabled }))}
      />
    );
  }

  const totalCrates = Object.values(profile.crates).reduce((a, b) => a + b, 0);
  const xpNeeded = getXpForNextLevel(profile.level);
  const activeWeapon = WEAPONS[profile.selectedWeapon];

  return (
    <div className="min-h-screen bg-[#0B1219] text-slate-100 flex flex-col">
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onQuickPlay={() => startMatch()}
      />

      <main className="flex-1 pb-20 md:pb-0">
        {activeTab === 'arena' && (
          <div className="mx-auto max-w-[1280px] px-4 py-6 sm:py-8 sm:px-6 lg:px-8 space-y-8 sm:space-y-10">
            {/* Hero 2-column balanced split */}
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
              {/* Left: Primary Headline, Mode Selector & Launch Action */}
              <div className="lg:col-span-5 flex flex-col justify-between rounded-2xl border border-white/10 bg-[#101923] p-6 sm:p-8">
                <div>
                  <p className="text-xs font-medium text-sky-300">
                    {profile.callsign} · {getRankTitle(profile.level)} (LVL {profile.level}) · {profile.coins} tanga
                  </p>
                  <h1 className="mt-3 font-display text-4xl sm:text-5xl font-extrabold leading-[1.05] text-white text-balance">
                    Haqiqiy laser tag jangi sizning kamerangizda
                  </h1>
                  <p className="mt-3 text-sm sm:text-base leading-relaxed text-slate-400">
                    Dron to'lqinlariga, FFA raqiblariga yoki 3v3 jamoaga qarshi AR kamera yoxud
                    simulyatsiya arenasida jang qiling.
                  </p>

                  {/* Mode selector buttons */}
                  <div className="mt-6">
                    <p className="text-xs font-medium text-slate-400">Rejimni tanlang</p>
                    <div className="mt-2 grid grid-cols-3 gap-1.5 rounded-lg bg-slate-950 p-1 border border-white/10">
                      {(['solo', 'ffa', 'team'] as GameMode[]).map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => setMatchConfig((prev) => ({ ...prev, mode }))}
                          className={`rounded-md py-2 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                            matchConfig.mode === mode
                              ? 'bg-sky-400 text-slate-950'
                              : 'text-slate-300 hover:text-white'
                          }`}
                        >
                          {MODE_META[mode].shortName}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Arena backdrop selector */}
                  <div className="mt-4">
                    <p className="text-xs font-medium text-slate-400">Arena ko'rinishi</p>
                    <div className="mt-2 grid grid-cols-3 gap-1.5 rounded-lg bg-slate-950 p-1 border border-white/10">
                      {(
                        [
                          { id: 'indoor', label: 'Ichki arena' },
                          { id: 'courtyard', label: 'Hovli' },
                          { id: 'camera', label: 'AR Kamera' },
                        ] as { id: ArenaBackdrop; label: string }[]
                      ).map((b) => (
                        <button
                          key={b.id}
                          type="button"
                          onClick={() => setMatchConfig((prev) => ({ ...prev, backdrop: b.id }))}
                          className={`rounded-md py-2 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                            matchConfig.backdrop === b.id
                              ? 'bg-white/15 text-white'
                              : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          {b.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="mt-7 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setRoomMode('online');
                      setActiveTab('room');
                    }}
                    className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-sky-400 px-5 py-3 text-base font-bold text-slate-950 hover:bg-sky-300 active:scale-[0.98] transition-all cursor-pointer whitespace-nowrap"
                  >
                    <Camera className="h-5 w-5" />
                    <span>Kamera jangi (Onlayn)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => startMatch()}
                    className="flex items-center justify-center gap-1.5 rounded-xl border border-white/15 px-4 py-3 text-sm font-semibold text-slate-200 hover:bg-white/10 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Play className="h-4 w-4" />
                    <span>Botlar</span>
                  </button>
                </div>
              </div>

              {/* Right: Clean high-resolution optical viewport visual */}
              <div className="lg:col-span-7 relative min-h-[300px] lg:min-h-[440px] rounded-xl overflow-hidden border border-white/10 bg-slate-950">
                <img
                  src={
                    matchConfig.backdrop === 'courtyard'
                      ? GAME_ASSETS.arenaCourtyard
                      : matchConfig.backdrop === 'indoor'
                      ? GAME_ASSETS.arenaIndoor
                      : GAME_ASSETS.heroShowcase
                  }
                  alt="Light Wars AR arenasi ko'rinishi"
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
                <div
                  aria-hidden="true"
                  className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/20 to-transparent"
                />
                <div className="absolute inset-x-0 bottom-0 p-6 sm:p-8 flex flex-wrap items-end justify-between gap-4">
                  <div>
                    <p className="text-xs font-medium text-sky-300">
                      {MODE_META[matchConfig.mode].playersLabel} ·{' '}
                      {DIFFICULTY_META[matchConfig.difficulty].name}
                    </p>
                    <h2 className="mt-1 font-display text-3xl sm:text-4xl font-extrabold text-white">
                      {MODE_META[matchConfig.mode].name}
                    </h2>
                    <p className="mt-1 max-w-md text-sm text-slate-300">
                      {MODE_META[matchConfig.mode].description}
                    </p>
                  </div>
                  <div className="text-right text-xs text-slate-300">
                    <p>Faol qurol</p>
                    <p className="font-display text-xl font-bold text-white">
                      {activeWeapon.name} · {profile.weaponLevels[profile.selectedWeapon]}-daraja
                    </p>
                  </div>
                </div>
              </div>
            </section>

            {/* 4-column status strip below the split */}
            <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <button
                type="button"
                onClick={() => setActiveTab('arsenal')}
                className="rounded-xl border border-white/10 bg-[#101923] p-5 text-left hover:border-sky-400/50 transition-colors cursor-pointer"
              >
                <Zap className="h-5 w-5 text-sky-400" />
                <p className="mt-3 font-display text-2xl font-bold text-white">
                  {activeWeapon.name}
                </p>
                <p className="mt-0.5 text-xs text-slate-400 tabular-nums">
                  Daraja {profile.weaponLevels[profile.selectedWeapon]}/6 · Qurollar
                </p>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('crates')}
                className="rounded-xl border border-white/10 bg-[#101923] p-5 text-left hover:border-amber-400/50 transition-colors cursor-pointer"
              >
                <Shield className="h-5 w-5 text-amber-400" />
                <p className="mt-3 font-display text-2xl font-bold text-white tabular-nums">
                  {totalCrates} ta sandiq
                </p>
                <p className="mt-0.5 text-xs text-slate-400">
                  Kunlik bonus va mukofotlar
                </p>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('leaderboard')}
                className="rounded-xl border border-white/10 bg-[#101923] p-5 text-left hover:border-emerald-400/50 transition-colors cursor-pointer"
              >
                <Crosshair className="h-5 w-5 text-emerald-400" />
                <p className="mt-3 font-display text-2xl font-bold text-white tabular-nums">
                  {profile.bestScore} ball
                </p>
                <p className="mt-0.5 text-xs text-slate-400 tabular-nums">
                  {profile.xp}/{xpNeeded} XP · Reyting
                </p>
              </button>

              <button
                type="button"
                onClick={() => {
                  setRoomMode('online');
                  setActiveTab('room');
                }}
                className="rounded-xl border border-white/10 bg-[#101923] p-5 text-left hover:border-sky-400/50 transition-colors cursor-pointer"
              >
                <Users className="h-5 w-5 text-sky-400" />
                <p className="mt-3 font-display text-2xl font-bold text-white">
                  Onlayn party
                </p>
                <p className="mt-0.5 text-xs text-slate-400">
                  Do'stlar va botlar bilan jonli xona
                </p>
              </button>
            </section>

            {/* Quick Mode Launch Cards */}
            <section className="space-y-4">
              <div className="flex items-end justify-between gap-4">
                <h2 className="font-display text-3xl font-extrabold text-white">
                  O'yin rejimlari
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    setMatchConfig((prev) => ({ ...prev, backdrop: 'camera' }));
                    startMatch();
                  }}
                  className="flex items-center gap-1.5 text-sm font-semibold text-sky-300 hover:text-sky-200 cursor-pointer whitespace-nowrap"
                >
                  <Camera className="h-4 w-4" />
                  <span>Kamera bilan boshlash</span>
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                {(['solo', 'ffa', 'team'] as GameMode[]).map((mode) => {
                  const meta = MODE_META[mode];
                  return (
                    <article
                      key={mode}
                      className="flex flex-col justify-between rounded-xl border border-white/10 bg-[#101923] p-6 hover:border-white/25 transition-colors"
                    >
                      <div>
                        <p className="text-xs text-sky-300">{meta.playersLabel}</p>
                        <h3 className="mt-1.5 font-display text-2xl font-bold text-white">
                          {meta.name}
                        </h3>
                        <p className="mt-2 text-sm leading-relaxed text-slate-400">
                          {meta.description}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => startMatch(mode)}
                        className="mt-5 w-full rounded-md border border-white/15 py-2.5 text-sm font-semibold text-white hover:border-sky-400/60 hover:bg-sky-400/10 transition-colors cursor-pointer"
                      >
                        O'ynash
                      </button>
                    </article>
                  );
                })}
              </div>
            </section>
          </div>
        )}

        {activeTab === 'arsenal' && (
          <ArsenalView
            profile={profile}
            onSelectWeapon={(w) => setProfile((prev) => ({ ...prev, selectedWeapon: w }))}
            onUpgradeWeapon={handleUpgradeWeapon}
            onBuyGadget={handleBuyGadget}
            onSelectVisor={(color: VisorColor) =>
              setProfile((prev) => ({ ...prev, visorColor: color }))
            }
          />
        )}

        {activeTab === 'crates' && (
          <LootCratesView
            profile={profile}
            onOpenCrate={handleOpenCrate}
            onClaimDaily={handleClaimDaily}
          />
        )}

        {activeTab === 'leaderboard' && (
          <LeaderboardView
            profile={profile}
            onUpdateCallsign={(callsign) => setProfile((prev) => ({ ...prev, callsign }))}
          />
        )}

        {activeTab === 'room' &&
          (roomMode === 'online' ? (
            <OnlineRoomView
              profile={profile}
              backdrop={matchConfig.backdrop}
              onSelectBackdrop={(backdrop) =>
                setMatchConfig((prev) => ({ ...prev, backdrop }))
              }
              room={onlineRoom}
              clientId={onlineClientId}
              connected={onlineConnected}
              errorMsg={onlineError}
              onClearError={() => setOnlineError(null)}
              onCreateOfflineRoom={() => setRoomMode('offline')}
            />
          ) : (
            <div className="space-y-4">
              <div className="mx-auto max-w-[1000px] px-4 pt-6 sm:px-6 lg:px-8">
                <button
                  type="button"
                  onClick={() => setRoomMode('online')}
                  className="text-sm font-semibold text-sky-300 hover:text-sky-200 cursor-pointer"
                >
                  ← Onlayn xonalarga qaytish
                </button>
              </div>
              <PartyRoomView
                config={matchConfig}
                onUpdateConfig={setMatchConfig}
                onStartMatch={() => startMatch()}
              />
            </div>
          ))}
      </main>

      <footer className="hidden md:block border-t border-white/10 py-6 text-center text-xs text-slate-500">
        Light Wars AR · Taktik Laser Tag Party · Global reyting va jonli onlayn xonalar
      </footer>

      <BottomNav
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        crateCount={totalCrates}
      />

      {gameState === 'MATCH_SUMMARY' && lastResult && (
        <MatchSummaryModal
          result={lastResult}
          onPlayAgain={() => {
            if (onlineRoom) {
              if (onlineClientId === onlineRoom.hostId) {
                onlineClient.startMatch();
              } else {
                setGameState('TITLE_MENU');
                setActiveTab('room');
              }
            } else {
              startMatch();
            }
          }}
          onOpenCrates={() => {
            setGameState('TITLE_MENU');
            setActiveTab('crates');
          }}
          onReturnMenu={() => {
            setGameState('TITLE_MENU');
            if (onlineRoom) {
              if (onlineClientId === onlineRoom.hostId) onlineClient.returnToLobby();
              setActiveTab('room');
            } else {
              setActiveTab('arena');
            }
          }}
        />
      )}
    </div>
  );
}
