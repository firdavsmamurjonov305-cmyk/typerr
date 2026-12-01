import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import type { RealtimeChannel, User } from "@supabase/supabase-js";
import {
  ArrowDown, ArrowLeft, ArrowRight, Bell, Check, ChevronDown, CircleHelp,
  Flame, Globe2, Headphones, Keyboard, LogOut, Menu, Plus,
  Shield, Sparkles, Swords, Trophy, Users, X,
  Zap,
} from "lucide-react";
import { isSupabaseConfigured, supabase } from "./lib/supabase";

type Page = "home" | "lobby" | "game" | "results" | "leaderboard" | "profile" | "settings";
type GameMode = "1v1" | "2v2" | "3v3" | "5v5" | "tournament";
type PracticeDifficulty = "easy" | "medium" | "hard";
type Player = {
  id: string;
  room_id: string;
  display_name: string;
  avatar: string;
  team: number;
  ready: boolean;
  wpm: number;
  accuracy: number;
  mistakes: number;
  finished: boolean;
};
type Room = {
  id: string;
  code: string;
  host_id: string;
  mode: GameMode;
  duration: number;
  status: "waiting" | "playing" | "finished";
  race_text: string | null;
  started_at: string | null;
};
type Metrics = { wpm: number; accuracy: number; mistakes: number; progress: number; finished?: boolean };
type Language = "en" | "uz" | "ru";

function getDailyRaceCount() {
  const today = new Date().toDateString();
  if (localStorage.getItem("typer-challenge-date") !== today) {
    localStorage.setItem("typer-challenge-date", today);
    localStorage.setItem("typer-challenge-races", "0");
    return 0;
  }
  return Number(localStorage.getItem("typer-challenge-races") || 0);
}

const words = [
  "small steps create remarkable change. Focus on the next word, trust your rhythm, and let every keystroke bring you closer to the finish line.",
  "great teams are built on patience, practice, and the courage to keep moving forward. Find your flow and make every second count.",
  "the best way to get faster is to stay relaxed. Keep your eyes ahead, breathe steadily, and let accuracy lead the way to speed.",
  "a quiet mind and a steady rhythm can turn a difficult challenge into a satisfying victory. Ready, set, type your own story.",
];
const practiceTexts: Record<PracticeDifficulty, string[]> = {
  easy: [
    "I like to learn new things. I take my time, stay calm, and keep going. Each small step helps me get a little better.",
    "A good day starts with a clear mind. I sit down, take a breath, and type one word at a time. Practice makes progress.",
    "The sun is warm and the sky is blue. Birds sing in the trees as I walk along the path and enjoy the day.",
  ],
  medium: words,
  hard: [
    "Precision requires patience: slow down, notice each punctuation mark, and resist the temptation to sacrifice accuracy for speed. Consistent practice transforms difficult patterns into familiar rhythms.",
    "Although rapid typing appears effortless, dependable technique comes from deliberate repetition. Navigate commas, apostrophes, and unexpectedly complex vocabulary without losing your focus.",
    "When challenges become increasingly demanding, adaptability matters more than frantic keystrokes; maintain a measured pace, correct each character carefully, and let confidence emerge through consistency.",
  ],
};
const modes: { id: GameMode; title: string; players: string; icon: string }[] = [
  { id: "1v1", title: "Duel", players: "1 vs 1", icon: "⚔️" },
  { id: "2v2", title: "Doubles", players: "2 vs 2", icon: "🛡️" },
  { id: "3v3", title: "Squad", players: "3 vs 3", icon: "💠" },
  { id: "5v5", title: "Clash", players: "5 vs 5", icon: "🔥" },
  { id: "tournament", title: "Tournament", players: "Team event", icon: "🏆" },
];
const translations: Record<Language, Record<string, string>> = {
  en: { home: "Home", lobby: "Game lobby", leaderboard: "Leaderboard", profile: "My profile", settings: "Settings", welcome: "READY, SET, TYPE.", subtitle: "The arena is yours.", create: "Create room", join: "Join room", practice: "Free practice", play: "Play now" },
  uz: { home: "Bosh sahifa", lobby: "O'yin lobbi", leaderboard: "Reyting", profile: "Profilim", settings: "Sozlamalar", welcome: "TAYYOR, BOSHLANG.", subtitle: "Arena sizniki.", create: "Xona yaratish", join: "Xonaga qo'shilish", practice: "Erkin mashq", play: "O'ynash" },
  ru: { home: "Главная", lobby: "Игровое лобби", leaderboard: "Рейтинг", profile: "Мой профиль", settings: "Настройки", welcome: "НА СТАРТ, ВНИМАНИЕ.", subtitle: "Арена ждёт тебя.", create: "Создать комнату", join: "Войти в комнату", practice: "Свободная практика", play: "Играть" },
};

function randomText() {
  return words[Math.floor(Math.random() * words.length)];
}
function randomPracticeText(difficulty: PracticeDifficulty) {
  const texts = practiceTexts[difficulty];
  return texts[Math.floor(Math.random() * texts.length)];
}
function makeCode() {
  return Math.random().toString(36).slice(2, 7).toUpperCase();
}
function getModeLimit(mode: GameMode) {
  return mode === "1v1" ? 2 : mode === "2v2" ? 4 : mode === "3v3" ? 6 : 10;
}

export default function App() {
  const [page, setPage] = useState<Page>("home");
  const [user, setUser] = useState<User | null>(null);
  const [displayName, setDisplayName] = useState("Guest racer");
  const [room, setRoom] = useState<Room | null>(null);
  const [players, setPlayers] = useState<Player[]>([]);
  const [team, setTeam] = useState(1);
  const [activeText, setActiveText] = useState("");
  const [language, setLanguage] = useState<Language>("en");
  const [showAuth, setShowAuth] = useState(false);
  const [authMode, setAuthMode] = useState<"signin" | "signup">("signin");
  const [showCreate, setShowCreate] = useState(false);
  const [showJoin, setShowJoin] = useState(false);
  const [showPracticeSetup, setShowPracticeSetup] = useState(false);
  const [practiceDifficulty, setPracticeDifficulty] = useState<PracticeDifficulty>("medium");
  const [showMenu, setShowMenu] = useState(false);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [roomCode, setRoomCode] = useState("");
  const [selectedMode, setSelectedMode] = useState<GameMode>("2v2");
  const [selectedDuration, setSelectedDuration] = useState(60);
  const [channel, setChannel] = useState<RealtimeChannel | null>(null);
  const [presenceIds, setPresenceIds] = useState<string[]>([]);
  const [progress, setProgress] = useState<Record<string, Metrics>>({});
  const [typed, setTyped] = useState("");
  const [endsAt, setEndsAt] = useState<number | null>(null);
  const [timeLeft, setTimeLeft] = useState(60);
  const [myMetrics, setMyMetrics] = useState<Metrics>({ wpm: 0, accuracy: 100, mistakes: 0, progress: 0 });
  const [roundEnded, setRoundEnded] = useState(false);
  const [leaderboard, setLeaderboard] = useState<{ display_name: string; avatar: string; best_wpm: number; games_played: number }[]>([]);
  const [history, setHistory] = useState<{ wpm: number; accuracy: number; created_at: string }[]>([]);
  const [soundOn, setSoundOn] = useState(false);
  const [isOnlineMode, setIsOnlineMode] = useState(false);
  const [localBest, setLocalBest] = useState(() => Number(localStorage.getItem("typer-best-wpm") || 0));
  const [localGames, setLocalGames] = useState(() => Number(localStorage.getItem("typer-games") || 0));
  const [localXp, setLocalXp] = useState(() => Number(localStorage.getItem("typer-xp") || 0));
  const [accuracyTotal, setAccuracyTotal] = useState(() => Number(localStorage.getItem("typer-accuracy-total") || 0));
  const [dailyRaces, setDailyRaces] = useState(getDailyRaceCount);
  const [xpEarned, setXpEarned] = useState(0);
  const endedRef = useRef(false);
  const tx = translations[language];

  const flash = useCallback((message: string) => {
    setNotice(message);
    window.setTimeout(() => setNotice(""), 3400);
  }, []);

  const refreshPlayers = useCallback(async (roomId: string) => {
    if (!supabase) return;
    const { data, error } = await supabase.from("room_players").select("*").eq("room_id", roomId).order("created_at");
    if (error) {
      flash(error.message);
      return;
    }
    setPlayers((data || []) as Player[]);
  }, [flash]);

  useEffect(() => {
    if (!supabase) return;
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (active) setUser(data.session?.user ?? null);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => setUser(session?.user ?? null));
    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!user) {
      setDisplayName("Guest racer");
      return;
    }
    const name = user.user_metadata?.display_name || user.email?.split("@")[0] || "Arena player";
    setDisplayName(name);
  }, [user]);

  useEffect(() => {
    if (!room || !supabase) return;
    let mounted = true;
    refreshPlayers(room.id);
    const realtime = supabase.channel(`arena:${room.id}`, {
      config: { presence: { key: user?.id || `guest-${Date.now()}` }, broadcast: { self: false } },
    })
      .on("postgres_changes", { event: "*", schema: "public", table: "room_players", filter: `room_id=eq.${room.id}` }, () => refreshPlayers(room.id))
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "rooms", filter: `id=eq.${room.id}` }, ({ new: row }) => {
        const updated = row as Room;
        if (mounted) setRoom(updated);
      })
      .on("broadcast", { event: "progress" }, ({ payload }) => {
        if (typeof payload?.playerId === "string" && payload.playerId !== user?.id) {
          setProgress((previous) => ({ ...previous, [payload.playerId]: payload.metrics as Metrics }));
        }
      })
      .on("broadcast", { event: "game_start" }, ({ payload }) => {
        if (typeof payload?.text === "string") {
          setActiveText(payload.text);
          setEndsAt(Number(payload.endsAt));
          setTimeLeft(room.duration);
          setTyped("");
          setRoundEnded(false);
          endedRef.current = false;
          setIsOnlineMode(true);
          setPage("game");
        }
      })
      .on("broadcast", { event: "game_finished" }, ({ payload }) => {
        if (typeof payload?.playerId === "string") {
          setProgress((previous) => ({ ...previous, [payload.playerId]: { ...(payload.metrics as Metrics), finished: true } }));
        }
      })
      .on("presence", { event: "sync" }, () => {
        const state = realtime.presenceState();
        if (mounted) setPresenceIds(Object.keys(state));
      })
      .subscribe((status) => {
        if (status === "SUBSCRIBED") {
          void realtime.track({ name: displayName, avatar: user?.user_metadata?.avatar || "🦊" });
        }
      });
    setChannel(realtime);
    return () => {
      mounted = false;
      setChannel((current) => current === realtime ? null : current);
      void supabase?.removeChannel(realtime);
    };
  }, [room?.id, user?.id, displayName, refreshPlayers]);

  useEffect(() => {
    if (!endsAt || page !== "game" || roundEnded) return;
    const tick = () => {
      const remaining = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
      setTimeLeft(remaining);
      if (remaining === 0) void finishRace();
    };
    tick();
    const timer = window.setInterval(tick, 200);
    return () => window.clearInterval(timer);
  // finishRace is intentionally stable through the endedRef guard.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [endsAt, page, roundEnded]);

  useEffect(() => {
    if (page !== "leaderboard" || !supabase) return;
    supabase.from("game_results").select("display_name,avatar,wpm").order("wpm", { ascending: false }).limit(20).then(({ data, error }) => {
      if (error) flash(error.message);
      if (data) {
        const grouped = new Map<string, { display_name: string; avatar: string; best_wpm: number; games_played: number }>();
        data.forEach((result) => {
          const current = grouped.get(result.display_name) || { display_name: result.display_name, avatar: result.avatar || "🦊", best_wpm: 0, games_played: 0 };
          current.best_wpm = Math.max(current.best_wpm, result.wpm);
          current.games_played += 1;
          grouped.set(result.display_name, current);
        });
        setLeaderboard([...grouped.values()].sort((a, b) => b.best_wpm - a.best_wpm).slice(0, 10));
      }
    });
  }, [page, flash]);

  useEffect(() => {
    if (page !== "profile" || !supabase || !user) return;
    supabase.from("game_results").select("wpm,accuracy,created_at").eq("user_id", user.id).order("created_at", { ascending: false }).limit(8)
      .then(({ data, error }) => {
        if (error) flash(error.message);
        if (data) setHistory(data);
      });
  }, [page, user, flash]);

  const me = useMemo(() => players.find((player) => player.id === user?.id), [players, user?.id]);
  const elapsedSeconds = () => {
    const duration = room?.duration ?? 60;
    const startedAt = endsAt ? endsAt - duration * 1000 : Date.now();
    return Math.max(0.25, Math.min(duration, (Date.now() - startedAt) / 1000));
  };

  async function createRoom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) {
      flash("Add your Supabase URL and anon key to enable online rooms.");
      return;
    }
    const form = new FormData(event.currentTarget);
    const roomDisplayName = String(form.get("display_name") || "").trim();
    if (!roomDisplayName || roomDisplayName.length > 24) {
      flash("Enter a username with at most 24 characters.");
      return;
    }

    setBusy(true);
    let roomUser = user;
    if (!roomUser) {
      const { data, error: authError } = await supabase.auth.signInAnonymously({
        options: { data: { display_name: roomDisplayName } },
      });
      if (authError || !data.user) {
        setBusy(false);
        flash(authError?.message || "Could not start an anonymous session.");
        return;
      }
      roomUser = data.user;
      setUser(roomUser);
    }
    setDisplayName(roomDisplayName);
    const code = makeCode();
    const { data: newRoom, error } = await supabase.from("rooms").insert({
      code, host_id: roomUser.id, mode: selectedMode, duration: selectedDuration, status: "waiting",
    }).select("*").single();
    if (error || !newRoom) {
      setBusy(false);
      flash(error?.message || "Could not create room.");
      return;
    }
    const { error: playerError } = await supabase.from("room_players").insert({
      room_id: newRoom.id, id: roomUser.id, display_name: roomDisplayName, avatar: roomUser.user_metadata?.avatar || "🦊", team: 1, ready: true,
    });
    if (playerError) {
      setBusy(false);
      flash(playerError.code === "23505" ? "That username is already taken in this room." : playerError.message);
      return;
    }
    setRoom(newRoom as Room);
    setTeam(1);
    setPlayers([]);
    setIsOnlineMode(true);
    setPage("lobby");
    setShowCreate(false);
    setBusy(false);
  }

  async function joinRoom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) {
      flash("Add your Supabase URL and anon key to enable online rooms.");
      return;
    }
    const form = new FormData(event.currentTarget);
    const roomDisplayName = String(form.get("display_name") || "").trim();
    if (!roomDisplayName || roomDisplayName.length > 24) {
      flash("Enter a username with at most 24 characters.");
      return;
    }

    setBusy(true);
    let roomUser = user;
    if (!roomUser) {
      const { data: authData, error: authError } = await supabase.auth.signInAnonymously({
        options: { data: { display_name: roomDisplayName } },
      });
      if (authError || !authData.user) {
        setBusy(false);
        flash(authError?.message || "Could not start an anonymous session.");
        return;
      }
      roomUser = authData.user;
      setUser(roomUser);
    }
    setDisplayName(roomDisplayName);
    const { data, error } = await supabase.rpc("join_room", {
      p_code: roomCode.trim().toUpperCase(),
      p_team: team,
      p_display_name: roomDisplayName,
    });
    if (error) {
      setBusy(false);
      flash(error.code === "23505" || error.message.includes("username is already taken")
        ? "That username is already taken in this room."
        : error.message);
      return;
    }
    const joined = data as Room;
    setRoom(joined);
    setTeam(team);
    setPlayers([]);
    setIsOnlineMode(true);
    setPage(joined.status === "playing" ? "game" : "lobby");
    if (joined.race_text) setActiveText(joined.race_text);
    if (joined.started_at) setEndsAt(new Date(joined.started_at).getTime() + joined.duration * 1000);
    setShowJoin(false);
    setBusy(false);
    void refreshPlayers(joined.id);
  }

  async function toggleReady() {
    if (!room || !user || !supabase) return;
    const next = !me?.ready;
    const { error } = await supabase.from("room_players").update({ ready: next }).eq("room_id", room.id).eq("id", user.id);
    if (error) flash(error.message);
  }

  async function changeTeam(nextTeam: number) {
    if (!room || !user || !supabase) return;
    const { error } = await supabase.rpc("switch_room_team", { p_room_id: room.id, p_team: nextTeam });
    if (error) flash(error.message);
    else setTeam(nextTeam);
  }

  async function startGame() {
    if (!room || !supabase || !user) return;
    const text = randomText();
    const startedAt = new Date().toISOString();
    const { error } = await supabase.from("rooms").update({ status: "playing", race_text: text, started_at: startedAt }).eq("id", room.id);
    if (error) {
      flash(error.message);
      return;
    }
    setActiveText(text);
    setEndsAt(new Date(startedAt).getTime() + room.duration * 1000);
    setTimeLeft(room.duration);
    setTyped("");
    setProgress({});
    setRoundEnded(false);
    endedRef.current = false;
    setIsOnlineMode(true);
    setPage("game");
    await channel?.send({ type: "broadcast", event: "game_start", payload: { text, endsAt: new Date(startedAt).getTime() + room.duration * 1000 } });
  }

  function openPracticeSetup() {
    setShowPracticeSetup(true);
  }

  function startPractice(difficulty: PracticeDifficulty) {
    setRoom(null);
    setPlayers([]);
    setIsOnlineMode(false);
    setActiveText(randomPracticeText(difficulty));
    setEndsAt(Date.now() + 60_000);
    setTimeLeft(60);
    setTyped("");
    setProgress({});
    setRoundEnded(false);
    endedRef.current = false;
    setShowPracticeSetup(false);
    setPage("game");
  }

  async function finishRace(finalTyped = typed) {
    if (endedRef.current) return;
    endedRef.current = true;
    const elapsed = elapsedSeconds();
    const correctCharacters = finalTyped.split("").reduce((count, char, index) => count + (activeText[index] === char ? 1 : 0), 0);
    const mistakes = finalTyped.split("").reduce((count, char, index) => count + (activeText[index] !== char ? 1 : 0), 0);
    const accuracy = finalTyped.length ? Math.round((correctCharacters / finalTyped.length) * 100) : 100;
    const wpm = Math.round((correctCharacters / 5) / (elapsed / 60));
    const metrics: Metrics = {
      wpm, accuracy, mistakes,
      progress: Math.min(100, Math.round((finalTyped.length / Math.max(1, activeText.length)) * 100)),
      finished: true,
    };
    setMyMetrics(metrics);
    setRoundEnded(true);
    setProgress((previous) => ({ ...previous, [user?.id || "you"]: metrics }));
    setPage("results");
    const challengeCount = accuracy >= 98 ? Math.min(3, dailyRaces + 1) : dailyRaces;
    const reward = Math.max(20, wpm * 2) + (challengeCount === 3 && dailyRaces < 3 ? 250 : 0);
    const nextXp = localXp + reward;
    setDailyRaces(challengeCount);
    setXpEarned(reward);
    setLocalXp(nextXp);
    localStorage.setItem("typer-challenge-races", String(challengeCount));
    localStorage.setItem("typer-xp", String(nextXp));
    const nextGames = localGames + 1;
    const nextBest = Math.max(localBest, wpm);
    const nextAccuracyTotal = accuracyTotal + accuracy;
    setLocalGames(nextGames);
    setLocalBest(nextBest);
    setAccuracyTotal(nextAccuracyTotal);
    localStorage.setItem("typer-games", String(nextGames));
    localStorage.setItem("typer-best-wpm", String(nextBest));
    localStorage.setItem("typer-accuracy-total", String(nextAccuracyTotal));
    if (user && supabase) {
      const { error } = await supabase.from("game_results").insert({
        room_id: room?.id ?? null,
        user_id: user.id,
        display_name: displayName,
        avatar: user.user_metadata?.avatar || "🦊",
        wpm,
        accuracy,
        mistakes,
        mode: room?.mode ?? "practice",
      });
      if (error) flash(`Race saved locally, but not online: ${error.message}`);
      if (room) {
        const { error: playerError } = await supabase.from("room_players").update({ wpm, accuracy, mistakes, finished: true }).eq("room_id", room.id).eq("id", user.id);
        if (playerError) flash(playerError.message);
      }
      await channel?.send({ type: "broadcast", event: "game_finished", payload: { playerId: user.id, metrics } });
    }
  }

  function onTyping(value: string) {
    const next = value.slice(0, activeText.length);
    setTyped(next);
    const correct = next.split("").reduce((count, char, index) => count + (activeText[index] === char ? 1 : 0), 0);
    const mistakes = next.split("").reduce((count, char, index) => count + (activeText[index] !== char ? 1 : 0), 0);
    const elapsed = elapsedSeconds();
    const metrics: Metrics = {
      wpm: Math.round((correct / 5) / (elapsed / 60)),
      accuracy: next.length ? Math.round((correct / next.length) * 100) : 100,
      mistakes,
      progress: Math.min(100, Math.round((next.length / Math.max(1, activeText.length)) * 100)),
    };
    setMyMetrics(metrics);
    if (isOnlineMode && channel) {
      void channel.send({ type: "broadcast", event: "progress", payload: { playerId: user?.id || "guest", metrics } });
    }
    if (next.length >= activeText.length) void finishRace(next);
  }

  async function leaveRoom() {
    if (room && user && supabase) {
      const { error } = await supabase.from("room_players").delete().eq("room_id", room.id).eq("id", user.id);
      if (error) flash(error.message);
    }
    setRoom(null);
    setPlayers([]);
    setProgress({});
    setPage("lobby");
  }

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) {
      flash("Add your Supabase URL and anon key to enable online accounts.");
      return;
    }
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email"));
    const password = String(form.get("password"));
    setBusy(true);
    const result = authMode === "signup"
      ? await supabase.auth.signUp({ email, password, options: { data: { display_name: String(form.get("name") || email.split("@")[0]) } } })
      : await supabase.auth.signInWithPassword({ email, password });
    setBusy(false);
    if (result.error) {
      flash(result.error.message);
      return;
    }
    setShowAuth(false);
    flash(authMode === "signup" ? "Account created. Check your email if confirmation is enabled." : "Welcome back to the arena.");
  }

  async function signOut() {
    if (supabase) await supabase.auth.signOut();
    setUser(null);
    setShowMenu(false);
    flash("Signed out.");
  }

  async function copyRoomCode() {
    if (!room) return;
    await navigator.clipboard.writeText(room.code);
    flash("Room code copied. Send it to your team!");
  }

  const navTo = (next: Page) => {
    setPage(next);
    setShowMenu(false);
  };

  const practiceResult = page === "results";
  const rosterCount = room ? getModeLimit(room.mode) : 4;
  const teamOne = players.filter((player) => player.team === 1);
  const teamTwo = players.filter((player) => player.team === 2);
  const liveResultPlayers = players.map((player) => ({
    ...player,
    metric: progress[player.id] || { wpm: player.wpm || 0, accuracy: player.accuracy || 100, mistakes: player.mistakes || 0, progress: 0 },
  }));
  const allPlayersFinished = liveResultPlayers.length > 0 && liveResultPlayers.every((player) =>
    player.id === user?.id || progress[player.id]?.finished || player.finished,
  );
  const myProgress = progress[user?.id || "you"]?.progress ?? myMetrics.progress;
  const teamScores = [1, 2].map((teamNumber) => ({
    team: teamNumber,
    score: players.filter((player) => player.team === teamNumber).reduce((total, player) => {
      const score = player.id === user?.id ? myMetrics.wpm : progress[player.id]?.wpm ?? player.wpm ?? 0;
      return total + score;
    }, 0),
  }));
  const playerLevel = Math.floor(localXp / 1000) + 1;
  const xpInLevel = localXp % 1000;

  return (
    <div className="app-shell">
      <div className="ambient ambient-one" /><div className="ambient ambient-two" />
      <header className="topbar">
        <button className="brand" onClick={() => navTo("home")} aria-label="Typer Arena home">
          <span className="brand-mark"><Keyboard size={20} strokeWidth={2.2} /></span>
          <span>TYPER<span className="brand-light">ARENA</span><sup>®</sup></span>
        </button>
        <nav className={`main-nav ${showMenu ? "nav-open" : ""}`}>
          <button className={page === "home" ? "nav-item active" : "nav-item"} onClick={() => navTo("home")}>{tx.home}</button>
          <button className={page === "lobby" ? "nav-item active" : "nav-item"} onClick={() => navTo("lobby")}>{tx.lobby}</button>
          <button className={page === "leaderboard" ? "nav-item active" : "nav-item"} onClick={() => navTo("leaderboard")}>{tx.leaderboard}</button>
        </nav>
        <div className="top-actions">
          <button className="icon-btn notification" aria-label="Notifications" onClick={() => flash("You're all caught up.")}><Bell size={17} /><i /></button>
          <button className="profile-menu" onClick={() => setShowMenu((open) => !open)}>
            <span className="mini-avatar">{user?.user_metadata?.avatar || "🦊"}</span><span className="profile-name">{user ? displayName : "Guest"}</span><ChevronDown size={14} />
          </button>
          {showMenu && <div className="profile-dropdown">
            <button onClick={() => navTo("profile")}>My profile</button>
            <button onClick={() => navTo("settings")}>Settings</button>
            {user ? <button onClick={() => void signOut()}><LogOut size={14} /> Sign out</button> : <button onClick={() => setShowAuth(true)}>Sign in / Register</button>}
          </div>}
          <button className="mobile-menu icon-btn" aria-label="Menu" onClick={() => setShowMenu((open) => !open)}><Menu size={19} /></button>
        </div>
      </header>

      <main className="page-wrap">
        {page === "home" && <>
          <section className="hero-grid">
            <div className="hero-copy">
              <div className="eyebrow"><span className="live-dot" /> THE ULTIMATE TEAM TYPING BATTLE</div>
              <h1>{tx.welcome}<br /><span>{tx.subtitle}</span></h1>
              <p className="hero-description">Challenge your speed. Rally your squad. Make every keystroke count in the arena built for keyboard legends.</p>
              <div className="hero-buttons">
                <button className="btn btn-primary" onClick={() => navTo("lobby")}>{tx.play}<ArrowRight size={17} /></button>
                <button className="btn btn-ghost" onClick={openPracticeSetup}><Keyboard size={16} /> {tx.practice}</button>
              </div>
              <div className="hero-trust"><div className="avatar-stack"><span>🦊</span><span>🐼</span><span>🐯</span><span>🦄</span></div><div><strong>12,480+</strong><small>players racing today</small></div><span className="trust-divider" /><div className="online-label"><i /> Live now</div></div>
            </div>
            <div className="hero-art">
              <div className="art-glow" />
              <div className="arena-card">
                <div className="arena-card-top"><span className="live-pill"><i /> LIVE MATCH</span><span className="match-id">ARENA #0826</span></div>
                <div className="versus-row">
                  <div className="fighter"><div className="fighter-avatar blue-avatar">🐺</div><strong>NightWolf</strong><small>TEAM 01</small></div>
                  <div className="versus-mark">VS</div>
                  <div className="fighter"><div className="fighter-avatar purple-avatar">🦊</div><strong>PixelFox</strong><small>TEAM 02</small></div>
                </div>
                <div className="race-preview"><div className="race-meta"><span>⚡ LIVE PROGRESS</span><span>00:32</span></div>
                  <div className="race-line"><span className="typed-sample">Speed is a skill</span><span className="untyped-sample"> you build one word at a time...</span><span className="cursor-line" /></div>
                  <div className="mini-progress"><i /></div>
                </div>
                <div className="arena-stats"><div><strong>86</strong><small>WPM</small></div><div><strong>98<span>%</span></strong><small>ACCURACY</small></div><div className="stat-live"><i /> <small>RACING</small></div></div>
              </div>
              <div className="floating-badge badge-xp"><Zap size={14} fill="currentColor" /> +120 XP</div>
              <div className="floating-badge badge-rank"><Trophy size={14} /> TOP 3%</div>
              <div className="art-caption"><span className="caption-line" /> <span>TYPE FAST. WIN TOGETHER.</span></div>
            </div>
          </section>
          <section className="quick-stats">
            <div className="quick-stat"><div className="quick-icon violet"><Swords size={19} /></div><div><strong>{localGames}</strong><small>RACES PLAYED</small></div><span className="stat-trend">↗ 12%</span></div>
            <div className="quick-stat"><div className="quick-icon cyan"><Zap size={19} /></div><div><strong>{localBest}<em> WPM</em></strong><small>PERSONAL BEST</small></div><span className="stat-trend">↗ 8%</span></div>
            <div className="quick-stat"><div className="quick-icon orange"><Flame size={19} /></div><div><strong>3 <em>days</em></strong><small>DAILY STREAK</small></div><span className="stat-trend">↗ 1 day</span></div>
            <div className="quick-stat"><div className="quick-icon green"><Trophy size={19} /></div><div><strong>#<span>248</span></strong><small>GLOBAL RANK</small></div><span className="stat-trend">↗ 24</span></div>
          </section>
          <section className="home-lower">
            <div className="section-heading"><div><div className="eyebrow">CHOOSE YOUR BATTLE</div><h2>Enter the arena</h2></div><button className="text-link" onClick={() => navTo("lobby")}>All game modes <ArrowRight size={15} /></button></div>
            <div className="mode-grid">
              {modes.slice(0, 4).map((mode) => <button className="mode-card" key={mode.id} onClick={() => { setSelectedMode(mode.id); setShowCreate(true); }}>
                <span className="mode-emoji">{mode.icon}</span><span className="mode-text"><strong>{mode.title}</strong><small>{mode.players} · 60 sec</small></span><ArrowRight size={16} className="mode-arrow" />
              </button>)}
            </div>
            <div className="daily-card">
              <div className="daily-icon"><Sparkles size={20} /></div>              <div className="daily-copy"><span>DAILY CHALLENGE <i>{dailyRaces >= 3 ? "DONE" : "NEW"}</i></span><strong>Precision is power</strong><small>Finish 3 races with 98% accuracy or higher</small><div className="challenge-bar"><i style={{ width: `${dailyRaces * 33.333}%` }} /></div></div>
              <div className="daily-reward"><small>REWARD</small><strong><Zap size={15} fill="currentColor" /> 250 XP</strong><span>{dailyRaces} / 3 races</span></div>
              <button className="daily-arrow" onClick={openPracticeSetup} aria-label="Start daily challenge"><ArrowRight size={17} /></button>
            </div>
          </section>
          <footer className="site-footer"><span>© 2025 TYPER ARENA</span><span>BUILT FOR THE LOVE OF THE GAME <span className="footer-heart">♥</span></span><span>V 1.0.4 <i className="footer-green-dot" /></span></footer>
        </>}

        {page === "lobby" && <>
          {room ? <section className="room-panel">
            <div className="lobby-back"><button className="text-link" onClick={() => void leaveRoom()}><ArrowLeft size={15} /> Leave room</button><span className="status-tag"><i /> WAITING FOR PLAYERS</span></div>
            <div className="room-head"><div><div className="eyebrow">PRIVATE MATCH · {room.mode.toUpperCase()}</div><h1>Squad <span>lobby</span></h1><p>Get your team ready. The host can start the match when everyone's set.</p></div>
              <button className="room-code-card" onClick={() => void copyRoomCode()}><span>ROOM CODE</span><strong>{room.code}</strong><small>Click to copy <span>⧉</span></small></button>
            </div>
            <div className="team-columns">
              {[1, 2].map((teamNum) => {
                const roster = teamNum === 1 ? teamOne : teamTwo;
                return <div className={`team-card team-${teamNum}`} key={teamNum}>
                  <div className="team-card-head"><div><span className="team-marker">{teamNum === 1 ? "01" : "02"}</span><div><h3>Team {teamNum}</h3><small>{roster.length} / {rosterCount / 2} players</small></div></div><span className="team-strength">{teamNum === 1 ? "⚡" : "✦"} {teamNum === 1 ? "NOVA" : "ECLIPSE"}</span></div>
                  {Array.from({ length: rosterCount / 2 }, (_, index) => {
                    const player = roster[index];
                    return <div className={`player-slot ${player ? "" : "empty-slot"}`} key={player?.id || index}>
                      {player ? <><div className={`player-avatar ${teamNum === 1 ? "blue-avatar" : "purple-avatar"}`}>{player.avatar}</div><div className="player-info"><strong>{player.display_name}{player.id === user?.id ? " (you)" : ""}</strong><small>{player.id === room.host_id ? "ROOM HOST" : player.ready ? "READY TO RACE" : "NOT READY"}</small></div><span className={`online-indicator ${presenceIds.includes(player.id) ? "" : "offline"}`} title={presenceIds.includes(player.id) ? "Online" : "Offline"} />{player.ready && <Check size={16} className="ready-check" />}</>
                        : <><div className="empty-avatar"><Plus size={18} /></div><div className="player-info"><strong>Open slot</strong><small>INVITE A TEAMMATE</small></div></>}
                    </div>;
                  })}
                  <button className={`team-select ${team === teamNum ? "selected" : ""}`} onClick={() => void changeTeam(teamNum)}>{team === teamNum ? <><Check size={14} /> YOUR TEAM</> : "JOIN TEAM"}</button>
                </div>;
              })}
            </div>
            <div className="lobby-controls"><div className="lobby-count"><Users size={17} /><span><strong>{players.length} players</strong><small>Room capacity {rosterCount}</small></span></div>
              <div className="lobby-control-actions"><button className={`btn btn-ghost ${me?.ready ? "ready-on" : ""}`} onClick={() => void toggleReady()}>{me?.ready ? <><Check size={16} /> Ready!</> : "I'm ready"}</button>
                {room.host_id === user?.id ? <button className="btn btn-primary" disabled={players.length < 2 || !players.every((player) => player.ready)} onClick={() => void startGame()}>{players.length < 2 ? "Waiting for players" : "Start match"} <ArrowRight size={16} /></button> : <button className="btn btn-primary" disabled>{players.every((player) => player.ready) ? "Waiting for host" : "Waiting for team..."}</button>}
              </div>
            </div>
            <div className="invite-strip"><Shield size={16} /><span>Share your code with friends to invite them to your team.</span><button onClick={() => void copyRoomCode()}>Copy invite link <ArrowRight size={14} /></button></div>
          </section> : <section className="lobby-page">
            <div className="page-title-row"><div><div className="eyebrow">FIND YOUR NEXT MATCH</div><h1>Game <span>lobby</span></h1><p>Build your squad or jump into the action.</p></div><span className="online-count"><i /> 2,184 online</span></div>
            <div className="lobby-feature-grid">
              <button className="lobby-feature create-feature" onClick={() => setShowCreate(true)}><div className="feature-icon"><Plus size={22} /></div><span className="eyebrow">HOST A MATCH</span><h2>Create a room</h2><p>Set the rules, pick your team and invite your friends with a private code.</p><span className="feature-link">Set up room <ArrowRight size={15} /></span><div className="feature-decoration">✦</div></button>
              <button className="lobby-feature join-feature" onClick={() => setShowJoin(true)}><div className="feature-icon"><ArrowDown size={20} /></div><span className="eyebrow">JOIN YOUR SQUAD</span><h2>Enter a room</h2><p>Got an invite code? Enter the arena and show them what you've got.</p><span className="feature-link">Enter code <ArrowRight size={15} /></span><div className="feature-decoration">⌘</div></button>
              <button className="lobby-feature practice-feature" onClick={openPracticeSetup}><div className="feature-icon"><Keyboard size={20} /></div><span className="eyebrow">WARM UP FIRST</span><h2>Free practice</h2><p>Sharpen your skills solo. No pressure, just you and the next word.</p><span className="feature-link">Start practicing <ArrowRight size={15} /></span><div className="feature-decoration">⌨</div></button>
            </div>
            <div className="lobby-info-row"><div className="panel-card mode-list-panel"><div className="section-heading"><div><span className="eyebrow">PLAY YOUR WAY</span><h2>Game modes</h2></div><span className="muted-small">Choose a mode when creating a room</span></div><div className="compact-modes">{modes.map((mode) => <button key={mode.id} onClick={() => { setSelectedMode(mode.id); setShowCreate(true); }}><span>{mode.icon}</span><div><strong>{mode.title}</strong><small>{mode.players}</small></div><ArrowRight size={14} /></button>)}</div></div>
              <div className="panel-card quick-guide"><span className="eyebrow">HOW TO PLAY</span><h2>Simple to start.<br /><span>Hard to put down.</span></h2><div className="guide-step"><i>01</i><span>Choose your team and get ready</span></div><div className="guide-step"><i>02</i><span>Type accurately to build your speed</span></div><div className="guide-step"><i>03</i><span>Race together. Celebrate together.</span></div><div className="guide-shield"><Shield size={46} /></div></div>
            </div>
          </section>}
        </>}

        {page === "game" && <section className="game-screen">
          <div className="game-top-row"><button className="text-link" onClick={() => { if (room) void leaveRoom(); else navTo("lobby"); }}><ArrowLeft size={15} /> Exit race</button><span className="race-live"><i /> {isOnlineMode ? "LIVE MULTIPLAYER" : "FREE PRACTICE"}</span><span className="game-mode-label">{room?.mode || "PRACTICE"} · {room?.duration ?? 60} SEC</span></div>
          <div className="race-heading"><div className="eyebrow">FOCUS ON THE FLOW</div><h1>Ready, <span>type.</span></h1><p>{isOnlineMode ? "Your progress is live. Make every character count." : "No pressure. Find your rhythm and push your personal best."}</p></div>
          <div className="race-timer"><span className={timeLeft <= 10 ? "timer-warning" : ""}>{String(Math.floor(timeLeft / 60)).padStart(2, "0")}:{String(timeLeft % 60).padStart(2, "0")}</span><small>TIME LEFT</small></div>
          <div className="race-metrics"><div><small>YOUR SPEED</small><strong>{myMetrics.wpm}<em> WPM</em></strong></div><div><small>ACCURACY</small><strong>{myMetrics.accuracy}<em>%</em></strong></div><div><small>MISTAKES</small><strong>{myMetrics.mistakes}</strong></div></div>
          <div className="typing-panel"><div className="typing-panel-head"><span><Keyboard size={16} /> TYPE THE TEXT BELOW</span><span className="typing-tip">Press <kbd>Tab</kbd> to focus</span></div>
            <div className="prompt-text" aria-label="Text to type">{activeText.split("").map((char, index) => <span key={index} className={index < typed.length ? typed[index] === char ? "char-correct" : "char-wrong" : index === typed.length ? "char-current" : ""}>{char}</span>)}</div>
            <textarea autoFocus value={typed} onChange={(event) => onTyping(event.target.value)} onPaste={(event) => { event.preventDefault(); flash("Pasting is disabled during races. Type it out!"); }} onKeyDown={(event) => { if (event.key === "Tab") { event.preventDefault(); event.currentTarget.focus(); } }} placeholder="Start typing here..." disabled={roundEnded} aria-label="Type the displayed text" />
            <div className="typing-panel-foot"><span><i className="footer-green-dot" /> LIVE INPUT</span><span>{typed.length} / {activeText.length} CHARACTERS</span></div>
          </div>
          <div className="race-track"><div className="race-track-head"><span><Users size={15} /> RACE PROGRESS</span><span>{isOnlineMode ? `${players.length} RACERS` : "JUST YOU"}</span></div>
            {isOnlineMode && <div className="team-scoreboard"><div className="team-score"><span>TEAM 01</span><strong>{teamScores[0].score}<small> PTS</small></strong></div><b>VS</b><div className="team-score team-score-purple"><span>TEAM 02</span><strong>{teamScores[1].score}<small> PTS</small></strong></div></div>}
            <div className="track-player"><span className="track-avatar">{user?.user_metadata?.avatar || "🦊"}</span><span className="track-name">{displayName} <i>YOU</i></span><div className="track-bar"><i style={{ width: `${myProgress}%` }} /></div><strong>{myMetrics.wpm} <small>WPM</small></strong></div>
            {liveResultPlayers.filter((player) => player.id !== user?.id).map((player) => {
              const metric = progress[player.id] || { progress: 0, wpm: 0 };
              return <div className="track-player" key={player.id}><span className="track-avatar">{player.avatar}</span><span className="track-name">{player.display_name}</span><div className="track-bar purple-bar"><i style={{ width: `${metric.progress}%` }} /></div><strong>{metric.wpm} <small>WPM</small></strong></div>;
            })}
            {!isOnlineMode && <div className="solo-note"><Sparkles size={14} /> Tip: accuracy matters just as much as speed. Stay in control.</div>}
          </div>
        </section>}

        {practiceResult && <section className="results-screen">
          <div className="result-confetti">✦　·　✧　·　✦</div><div className="eyebrow">RACE COMPLETE</div><h1>{myMetrics.wpm >= 60 ? "You're on fire." : "Nice run."}<br /><span>Keep that momentum.</span></h1>
          <div className="result-rank"><Trophy size={18} /><span>{myMetrics.wpm >= 80 ? "ELITE RUN" : myMetrics.wpm >= 45 ? "SOLID PERFORMANCE" : "PERSONAL PROGRESS"}</span></div>
          <div className="results-card"><div className="results-player"><div className="result-avatar">{user?.user_metadata?.avatar || "🦊"}</div><div><strong>{displayName}</strong><small>{myMetrics.wpm > localBest ? "NEW PERSONAL BEST!" : "RACE COMPLETE"}</small></div><span className="result-place">#1</span></div>
            <div className="result-stats"><div><small>WORDS PER MINUTE</small><strong>{myMetrics.wpm}<em> WPM</em></strong><span>typing speed</span></div><div><small>ACCURACY</small><strong>{myMetrics.accuracy}<em>%</em></strong><span>correct characters</span></div><div><small>MISTAKES</small><strong>{myMetrics.mistakes}</strong><span>characters mistyped</span></div><div><small>XP EARNED</small><strong>+{xpEarned}<em> XP</em></strong><span>{dailyRaces === 3 ? "challenge progress!" : "keep leveling up"}</span></div></div>
            <div className="result-actions"><button className="btn btn-primary" onClick={openPracticeSetup}>Race again <ArrowRight size={16} /></button><button className="btn btn-ghost" onClick={() => navTo("lobby")}>Back to lobby</button></div>
          </div>
          {players.length > 1 && <div className="results-card team-results"><div className="team-winner"><Trophy size={17} /> {teamScores[0].score === teamScores[1].score ? allPlayersFinished ? "MATCH DRAW" : "MATCH TIED" : `TEAM ${teamScores[0].score > teamScores[1].score ? "01" : "02"} ${allPlayersFinished ? "WINS" : "IN THE LEAD"}`} <span>{teamScores[0].score} – {teamScores[1].score}</span></div><h2>{allPlayersFinished ? "Final standings" : "Live standings"}</h2>{liveResultPlayers.sort((a, b) => (progress[b.id]?.wpm || b.wpm || 0) - (progress[a.id]?.wpm || a.wpm || 0)).map((player, index) => <div className="standing-row" key={player.id}><span>#{index + 1}</span><span className="standing-avatar">{player.avatar}</span><strong>{player.display_name}</strong><span>{progress[player.id]?.wpm ?? player.wpm ?? 0} WPM</span></div>)}</div>}
        </section>}

        {page === "leaderboard" && <section className="content-page"><div className="page-title-row"><div><div className="eyebrow">THE FASTEST IN THE ARENA</div><h1>Global <span>leaderboard</span></h1><p>Every keystroke counts. Where do you rank?</p></div><div className="leaderboard-tabs"><button className="selected">Global</button><button onClick={() => flash("Team rankings are coming soon.")}>Teams</button><button onClick={() => flash("Weekly rankings reset every Monday.")}>This week</button></div></div>
          <div className="leaderboard-card"><div className="leaderboard-table-head"><span>RANK</span><span>PLAYER</span><span>BEST SPEED</span><span>RACES</span><span>STATUS</span></div>
            {(leaderboard.length ? leaderboard : [
              { display_name: "KeyStorm", avatar: "🐺", best_wpm: 142, games_played: 238 },
              { display_name: "lunaType", avatar: "🌙", best_wpm: 136, games_played: 191 },
              { display_name: "NovaKeys", avatar: "🦊", best_wpm: 129, games_played: 164 },
              { display_name: "GhostWriter", avatar: "👻", best_wpm: 121, games_played: 142 },
              { display_name: "PixelPilot", avatar: "🐼", best_wpm: 117, games_played: 98 },
            ]).map((entry, index) => <div className={`leaderboard-row ${index < 3 ? "top-three" : ""}`} key={entry.display_name}><span className={`rank-number rank-${index + 1}`}>{index < 3 ? ["♛", "02", "03"][index] : `0${index + 1}`}</span><span className="rank-player"><i>{entry.avatar}</i><span><strong>{entry.display_name}</strong><small>{index === 0 ? "ARENA CHAMPION" : "RACER"}</small></span></span><strong className="rank-wpm">{entry.best_wpm}<small> WPM</small></strong><span className="rank-games">{entry.games_played}</span><span className="rank-status"><i /> ACTIVE</span></div>)}
            {leaderboard.length === 0 && <div className="demo-caption">Sample leaderboard · play online and sign in to join the rankings</div>}
          </div>
        </section>}

        {page === "profile" && <section className="content-page"><div className="eyebrow">YOUR ARENA ID</div><h1>Player <span>profile</span></h1>
          <div className="profile-layout"><div className="profile-hero-card"><div className="profile-cover"><div className="cover-orb" /></div><div className="profile-identity"><div className="profile-big-avatar">{user?.user_metadata?.avatar || "🦊"}</div><div><h2>{displayName}</h2><span className="profile-tag"><Shield size={12} /> ROOKIE RACER</span><p>{user?.is_anonymous ? "Anonymous player" : user?.email || "Guest account · Sign in to save your stats online"}</p></div><button className="btn btn-ghost" onClick={() => user ? navTo("settings") : setShowAuth(true)}>Edit profile</button></div>
            <div className="profile-stats"><div><strong>{localBest}</strong><small>BEST WPM</small></div><div><strong>{localGames}</strong><small>RACES PLAYED</small></div><div><strong>{localGames ? `${Math.round(accuracyTotal / localGames)}%` : "0%"}</strong><small>AVG ACCURACY</small></div><div><strong>Lv. {playerLevel}</strong><small>PLAYER LEVEL</small></div></div><div className="xp-line"><span>LEVEL {playerLevel}</span><div><i style={{ width: `${xpInLevel / 10}%` }} /></div><span>{xpInLevel} / 1,000 XP</span></div></div>
            <div className="profile-history panel-card"><div className="section-heading"><div><span className="eyebrow">YOUR JOURNEY</span><h2>Recent races</h2></div><button className="text-link" onClick={() => navTo("leaderboard")}>View rankings <ArrowRight size={14} /></button></div>
              {(history.length ? history : [{ wpm: localBest || 0, accuracy: 98, created_at: new Date().toISOString() }]).map((entry, index) => <div className="history-row" key={`${entry.created_at}-${index}`}><div className="history-icon"><Keyboard size={16} /></div><div><strong>{index === 0 ? "Free practice" : "Arena race"}</strong><small>{new Date(entry.created_at).toLocaleDateString()}</small></div><strong>{entry.wpm} <small>WPM</small></strong><span>{entry.accuracy}% <small>ACC</small></span></div>)}
            </div></div>
        </section>}

        {page === "settings" && <section className="content-page settings-page"><div className="eyebrow">MAKE IT YOURS</div><h1>Game <span>settings</span></h1><p className="page-subtitle">Your arena, your rules. Tune the experience to your style.</p>
          <div className="settings-card"><div className="settings-section"><div className="settings-icon"><Globe2 size={18} /></div><div className="settings-description"><strong>Language</strong><small>Choose the language for your arena</small></div><div className="language-options">{(["en", "uz", "ru"] as Language[]).map((lang) => <button className={language === lang ? "chosen" : ""} key={lang} onClick={() => setLanguage(lang)}>{lang === "en" ? "English" : lang === "uz" ? "O'zbekcha" : "Русский"}</button>)}</div></div>
            <div className="settings-section"><div className="settings-icon"><Headphones size={18} /></div><div className="settings-description"><strong>Sound effects</strong><small>Subtle sounds for the full arena experience</small></div><button className={`toggle ${soundOn ? "toggle-on" : ""}`} onClick={() => setSoundOn((on) => !on)} aria-label="Toggle sound"><i /></button></div>
            <div className="settings-section"><div className="settings-icon"><Users size={18} /></div><div className="settings-description"><strong>Profile & account</strong><small>{user ? user.is_anonymous ? `Playing as ${displayName}` : `Signed in as ${user.email}` : "Sign in to save online stats and join your friends"}</small></div><button className="settings-action" onClick={() => user ? navTo("profile") : setShowAuth(true)}>{user ? "View profile" : "Sign in"} <ArrowRight size={14} /></button></div>
            <div className="settings-section"><div className="settings-icon"><CircleHelp size={18} /></div><div className="settings-description"><strong>How to play</strong><small>Learn about game modes, scoring and teams</small></div><button className="settings-action" onClick={() => navTo("lobby")}>Game lobby <ArrowRight size={14} /></button></div>
          </div><div className="settings-note"><Shield size={16} /> Your personal settings are stored on this device. Online match data is saved securely to your Supabase project.</div>
        </section>}
      </main>

      {showPracticeSetup && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowPracticeSetup(false); }}><div className="modal-card practice-modal">
        <button type="button" className="modal-close" onClick={() => setShowPracticeSetup(false)} aria-label="Close"><X size={18} /></button><div className="modal-icon"><Keyboard size={20} /></div><div className="eyebrow">CHOOSE YOUR CHALLENGE</div><h2>Practice difficulty</h2><p>Select a level for your typing passage.</p>
        <div className="difficulty-options">{([
          { id: "easy", title: "Easy · Oson", description: "Short, familiar words" },
          { id: "medium", title: "Medium · O‘rtacha", description: "Balanced sentences" },
          { id: "hard", title: "Hard · Qiyin", description: "Long words & punctuation" },
        ] as { id: PracticeDifficulty; title: string; description: string }[]).map((option) => <button type="button" className={practiceDifficulty === option.id ? "difficulty-option selected" : "difficulty-option"} key={option.id} onClick={() => setPracticeDifficulty(option.id)} aria-pressed={practiceDifficulty === option.id}><strong>{option.title}</strong><small>{option.description}</small></button>)}</div>
        <button type="button" className="btn btn-primary modal-submit" onClick={() => startPractice(practiceDifficulty)}>Start practice <ArrowRight size={16} /></button>
      </div></div>}

      {showCreate && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowCreate(false); }}><form className="modal-card" onSubmit={(event) => void createRoom(event)}>
        <button type="button" className="modal-close" onClick={() => setShowCreate(false)} aria-label="Close"><X size={18} /></button><div className="modal-icon"><Swords size={20} /></div><div className="eyebrow">SET UP YOUR MATCH</div><h2>Create a room</h2><p>Choose your format and invite your friends with a private room code.</p>
        <label className="form-label" htmlFor="create-display-name">YOUR USERNAME</label><input className="text-input" id="create-display-name" name="display_name" maxLength={24} defaultValue={user ? displayName : ""} placeholder="How should we call you?" required />
        <label className="form-label">GAME MODE</label><div className="modal-mode-grid">{modes.map((mode) => <button type="button" className={selectedMode === mode.id ? "modal-mode selected" : "modal-mode"} key={mode.id} onClick={() => setSelectedMode(mode.id)}><span>{mode.icon}</span><strong>{mode.players}</strong><small>{mode.title}</small></button>)}</div>
        <label className="form-label">ROUND LENGTH</label><div className="duration-options">{[60, 120].map((duration) => <button type="button" className={selectedDuration === duration ? "duration selected" : "duration"} key={duration} onClick={() => setSelectedDuration(duration)}>{duration} sec</button>)}</div>
        {!isSupabaseConfigured && <div className="config-hint"><Shield size={15} /> Online rooms need Supabase credentials. See setup instructions in README.</div>}
        <button type="submit" className="btn btn-primary modal-submit" disabled={busy}>{busy ? "Creating..." : "Create private room"} <ArrowRight size={16} /></button>
      </form></div>}

      {showJoin && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowJoin(false); }}><form className="modal-card join-modal" onSubmit={(event) => void joinRoom(event)}>
        <button type="button" className="modal-close" onClick={() => setShowJoin(false)} aria-label="Close"><X size={18} /></button><div className="modal-icon"><Users size={20} /></div><div className="eyebrow">YOUR TEAM IS WAITING</div><h2>Join a room</h2><p>Enter the five-character room code shared by your teammate.</p>
        <label className="form-label" htmlFor="join-display-name">YOUR USERNAME</label><input className="text-input" id="join-display-name" name="display_name" maxLength={24} defaultValue={user ? displayName : ""} placeholder="Choose a username for this room" required />
        <label className="form-label" htmlFor="room-code">ROOM CODE</label><input id="room-code" className="room-code-input" maxLength={5} value={roomCode} onChange={(event) => setRoomCode(event.target.value.toUpperCase())} placeholder="E.G. N0V4X" autoFocus />
        <label className="form-label">CHOOSE YOUR TEAM</label><div className="join-team-options"><button type="button" className={team === 1 ? "selected" : ""} onClick={() => setTeam(1)}>01 <span>Team 1</span></button><button type="button" className={team === 2 ? "selected" : ""} onClick={() => setTeam(2)}>02 <span>Team 2</span></button></div>
        {!isSupabaseConfigured && <div className="config-hint"><Shield size={15} /> Configure Supabase to join multiplayer rooms.</div>}
        <button type="submit" className="btn btn-primary modal-submit" disabled={busy || roomCode.length < 5}>{busy ? "Joining..." : "Join the arena"} <ArrowRight size={16} /></button>
      </form></div>}

      {showAuth && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowAuth(false); }}><form className="modal-card auth-modal" onSubmit={(event) => void signIn(event)}>
        <button type="button" className="modal-close" onClick={() => setShowAuth(false)} aria-label="Close"><X size={18} /></button><div className="modal-icon"><Keyboard size={20} /></div><div className="eyebrow">JOIN THE ARENA</div><h2>{authMode === "signin" ? "Welcome back." : "Create your account."}</h2><p>{authMode === "signin" ? "Sign in to race with friends and save your stats." : "Get in the game. Your next high score awaits."}</p>
        {authMode === "signup" && <><label className="form-label" htmlFor="auth-name">PLAYER NAME</label><input className="text-input" id="auth-name" name="name" placeholder="How should we call you?" required /></>}
        <label className="form-label" htmlFor="auth-email">EMAIL ADDRESS</label><input className="text-input" id="auth-email" name="email" type="email" placeholder="you@example.com" required />
        <label className="form-label" htmlFor="auth-password">PASSWORD</label><input className="text-input" id="auth-password" name="password" type="password" minLength={6} placeholder="At least 6 characters" required />
        {!isSupabaseConfigured && <div className="config-hint"><Shield size={15} /> Account sign-in activates after Supabase setup.</div>}
        <button type="submit" className="btn btn-primary modal-submit" disabled={busy}>{busy ? "One moment..." : authMode === "signin" ? "Sign in" : "Create account"} <ArrowRight size={16} /></button>
        <div className="auth-switch">{authMode === "signin" ? "New to the arena?" : "Already have an account?"} <button type="button" onClick={() => setAuthMode(authMode === "signin" ? "signup" : "signin")}>{authMode === "signin" ? "Create an account" : "Sign in"}</button></div>
      </form></div>}

      {notice && <div className="toast"><span className="toast-mark"><Check size={13} /></span>{notice}<button onClick={() => setNotice("")} aria-label="Dismiss"><X size={14} /></button></div>}
    </div>
  );
}
