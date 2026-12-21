import { Camera, ChevronRight, Package, Play, Trophy, Users, Zap } from 'lucide-react';
import { requestAppFullscreen } from './game/fullscreen';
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
  GAME_ASSETS,
  GADGETS,
  WEAPONS,
  generateRoomCode,
  getEffectiveWeaponStats,
  getRankTitle,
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
  const [quickJoinCode, setQuickJoinCode] = useState('');

  const [matchConfig, setMatchConfig] = useState<MatchConfig>(() => ({
    mode: 'solo',
    durationSec: 90,
    difficulty: 'normal',
    backdrop: 'camera',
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
  const activeWeapon = WEAPONS[profile.selectedWeapon];

  const openRealCameraRoom = useCallback(() => {
    setRoomMode('online');
    setActiveTab('room');
  }, []);

  const handleInstantCreateCameraRoom = useCallback(() => {
    void requestAppFullscreen();
    setOnlineError(null);
    setRoomMode('online');
    setActiveTab('room');
    onlineClient.createRoom({
      name: profile.callsign,
      mode: 'ar-live',
      difficulty: 'normal',
      durationSec: 180,
      fillBots: false,
      isPublic: true,
      weapon: profile.selectedWeapon,
      weaponLevel: profile.weaponLevels[profile.selectedWeapon] ?? 1,
      visorColor: profile.visorColor,
    });
  }, [profile]);

  const handleQuickJoinRoom = useCallback(() => {
    const code = quickJoinCode.trim().toUpperCase();
    if (!code) {
      openRealCameraRoom();
      return;
    }
    setOnlineError(null);
    setRoomMode('online');
    setActiveTab('room');
    onlineClient.joinRoom({
      code,
      name: profile.callsign,
      weapon: profile.selectedWeapon,
      weaponLevel: profile.weaponLevels[profile.selectedWeapon] ?? 1,
      visorColor: profile.visorColor,
    });
  }, [openRealCameraRoom, profile, quickJoinCode]);

  return (
    <div className="min-h-[100dvh] bg-[#0B1219] text-slate-100 flex flex-col">
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onQuickPlay={handleInstantCreateCameraRoom}
      />

      <main className="flex-1 pb-24 md:pb-10">
        {activeTab === 'arena' && (
          <div className="mx-auto max-w-[1120px] px-4 py-4 sm:py-8 sm:px-6 space-y-5">
            {/* Compact App Profile Line */}
            <div className="flex items-center justify-between gap-3 px-0.5">
              <div className="min-w-0">
                <p className="text-base font-bold text-white truncate">{profile.callsign}</p>
                <p className="text-xs text-slate-400 tabular-nums">
                  {getRankTitle(profile.level)} · LVL {profile.level}
                </p>
              </div>
              <p className="text-sm font-mono font-bold text-amber-300 tabular-nums shrink-0">
                {profile.coins} tanga
              </p>
            </div>

            {/* Clean App Home Grid (stacks single-column on phone, 2-col on desktop) */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
              {/* Primary Visual Launch Card */}
              <div className="lg:col-span-7 flex flex-col justify-between gap-4">
                <button
                  type="button"
                  onClick={handleInstantCreateCameraRoom}
                  className="group relative aspect-[16/10] sm:aspect-[16/9] w-full overflow-hidden rounded-3xl bg-slate-950 text-left cursor-pointer"
                >
                  <img
                    src={GAME_ASSETS.heroShowcase}
                    alt="Kamera jangi"
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                  />
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 bg-gradient-to-t from-slate-950/92 via-slate-950/35 to-transparent"
                  />
                  <div className="absolute inset-x-0 bottom-0 p-5 sm:p-7">
                    <h1 className="font-display text-3xl sm:text-5xl font-extrabold text-white leading-tight">
                      Kamera jangi
                    </h1>
                    <p className="mt-1 text-sm text-slate-300">
                      Raqib ko'ringuncha otish qulflanadi
                    </p>
                  </div>
                </button>

                {/* Primary Thumb-Zone CTA + Instant Code Join */}
                <div className="space-y-3">
                  <button
                    type="button"
                    onClick={handleInstantCreateCameraRoom}
                    className="flex h-14 w-full items-center justify-center gap-2.5 rounded-2xl bg-sky-400 px-6 text-base font-bold text-slate-950 shadow-lg shadow-sky-400/15 hover:bg-sky-300 active:scale-[0.98] transition-all cursor-pointer"
                  >
                    <Camera className="h-5 w-5" />
                    <span>Xona yaratish</span>
                  </button>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleQuickJoinRoom();
                    }}
                    className="flex gap-2"
                  >
                    <input
                      type="text"
                      value={quickJoinCode}
                      onChange={(e) => setQuickJoinCode(e.target.value.toUpperCase())}
                      placeholder="Kod: LW-XXXX"
                      maxLength={8}
                      aria-label="Xona kodi"
                      className="h-12 flex-1 rounded-2xl border border-white/10 bg-[#101923] px-4 font-mono text-sm font-bold text-white placeholder:text-slate-500 focus:border-sky-400 focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="h-12 rounded-2xl bg-white/10 px-6 text-sm font-semibold text-white hover:bg-white/15 active:scale-[0.98] transition-all cursor-pointer whitespace-nowrap"
                    >
                      Kirish
                    </button>
                  </form>
                </div>
              </div>

              {/* Right Column: Compact App Summary Tiles + Simple Tap List */}
              <div className="lg:col-span-5 flex flex-col gap-4">
                {/* 2-up quick stats */}
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setActiveTab('crates')}
                    className="flex flex-col justify-between rounded-2xl bg-[#101923] p-4 min-h-[100px] text-left hover:bg-[#15212E] active:scale-[0.98] transition-all cursor-pointer"
                  >
                    <Package className="h-5 w-5 text-amber-400" />
                    <div className="mt-3">
                      <p className="font-display text-2xl font-bold text-white tabular-nums leading-none">
                        {totalCrates}
                      </p>
                      <p className="mt-1 text-xs text-slate-400">Sandiqlar</p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab('leaderboard')}
                    className="flex flex-col justify-between rounded-2xl bg-[#101923] p-4 min-h-[100px] text-left hover:bg-[#15212E] active:scale-[0.98] transition-all cursor-pointer"
                  >
                    <Trophy className="h-5 w-5 text-emerald-400" />
                    <div className="mt-3">
                      <p className="font-display text-2xl font-bold text-white tabular-nums leading-none">
                        {profile.bestScore}
                      </p>
                      <p className="mt-1 text-xs text-slate-400">Eng yaxshi ball</p>
                    </div>
                  </button>
                </div>

                {/* Simple Native App Tap Rows */}
                <div className="overflow-hidden rounded-2xl bg-[#101923] divide-y divide-white/8">
                  <button
                    type="button"
                    onClick={openRealCameraRoom}
                    className="flex min-h-[64px] w-full items-center gap-3.5 px-4 text-left hover:bg-white/5 active:bg-white/8 transition-colors cursor-pointer"
                  >
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-400/15 text-sky-300 shrink-0">
                      <Users className="h-5 w-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-white">Faol xonalar</p>
                      <p className="text-xs text-slate-400 truncate">Do'stlar bilan ulanish</p>
                    </div>
                    <ChevronRight className="h-4 w-4 text-slate-500 shrink-0" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab('arsenal')}
                    className="flex min-h-[64px] w-full items-center gap-3.5 px-4 text-left hover:bg-white/5 active:bg-white/8 transition-colors cursor-pointer"
                  >
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-400/15 text-amber-300 shrink-0">
                      <Zap className="h-5 w-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-white">Qurollar</p>
                      <p className="text-xs text-slate-400 truncate tabular-nums">
                        {activeWeapon.name} · {profile.weaponLevels[profile.selectedWeapon]}-daraja
                      </p>
                    </div>
                    <ChevronRight className="h-4 w-4 text-slate-500 shrink-0" />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      void requestAppFullscreen();
                      startMatch();
                    }}
                    className="flex min-h-[64px] w-full items-center gap-3.5 px-4 text-left hover:bg-white/5 active:bg-white/8 transition-colors cursor-pointer"
                  >
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/8 text-slate-300 shrink-0">
                      <Play className="h-5 w-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-white">Oflayn mashq</p>
                      <p className="text-xs text-slate-400 truncate">Botlar bilan yolg'iz sinash</p>
                    </div>
                    <ChevronRight className="h-4 w-4 text-slate-500 shrink-0" />
                  </button>
                </div>
              </div>
            </div>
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
