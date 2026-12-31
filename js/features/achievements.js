/**
 * Local achievements for AlpArcade — unlocks stored in localStorage.
 * Some achievements unlock premium cabinets (see UNLOCKS).
 */
(function (global) {
  "use strict";

  const KEY = "alparcade-achievements-v1";

  const DEFS = [
    { id: "first-run", title: "Insert Coin", blurb: "Finish any game once", icon: "🪙" },
    { id: "level-5", title: "Cabinet Regular", blurb: "Reach level 5 · unlocks Reaction Lab & Space Shooter", icon: "📶" },
    { id: "level-10", title: "Arcade Ace", blurb: "Reach level 10 · unlocks Memory Match", icon: "🏆" },
    { id: "level-15", title: "Floor Legend", blurb: "Reach level 15 · unlocks Pulse Grid", icon: "⭐" },
    { id: "level-20", title: "High Roller", blurb: "Reach player level 20", icon: "💎" },
    { id: "level-25", title: "Neon Immortal", blurb: "Reach player level 25", icon: "👑" },
    { id: "level-50", title: "No Cap", blurb: "Reach player level 50 — levels never end", icon: "♾️" },
    { id: "ttt-win", title: "Three in a Row", blurb: "Win a Tic-Tac-Toe match", icon: "⭕" },
    { id: "snake-50", title: "Ssssolid", blurb: "Score 50+ in Snake", icon: "🐍" },
    { id: "snake-150", title: "Long Boi", blurb: "Score 150+ in Snake", icon: "🐉" },
    { id: "shooter-500", title: "Ace Pilot", blurb: "Score 500+ in Space Shooter", icon: "🚀" },
    { id: "reaction-250", title: "Lightning", blurb: "Reaction under 250 ms", icon: "⚡" },
    { id: "reaction-200", title: "Alien Reflexes", blurb: "Reaction under 200 ms", icon: "👽" },
    { id: "memory-200", title: "Card Shark", blurb: "Score 200+ in Memory", icon: "🧠" },
    { id: "tapper-100", title: "Whack Happy", blurb: "Score 100+ in Target Tap", icon: "🎯" },
    { id: "tapper-300", title: "Grid God", blurb: "Score 300+ in Target Tap", icon: "✨" },
    { id: "jubeat-5k", title: "Panel Poet", blurb: "Score 500,000+ on a Pulse Grid chart", icon: "🎹" },
    { id: "jubeat-20k", title: "Jubeat Heart", blurb: "Score 900,000+ on HARD", icon: "💜" },
    { id: "jubeat-exc", title: "All Excellent-ish", blurb: "100+ EXCELLENT judges in one chart", icon: "✨" },
    { id: "jubeat-perfect-timing", title: "Perfect Pulse", blurb: "Land a 100.0% Pulse Grid hit", icon: "💯" },
    { id: "breaker-800", title: "Brick Layer", blurb: "Score 800+ in Circuit Breaker", icon: "🧱" },
    { id: "five-games", title: "Tour the Floor", blurb: "Play 5 different cabinets", icon: "🕹️" },
    { id: "streak-10", title: "On a Roll", blurb: "Complete 10 runs total", icon: "🔥" },
    { id: "salmon", title: "Salmon Mode", blurb: "Unlock the salmon easter egg", icon: "🍣" },
    { id: "daily", title: "Daily Driver", blurb: "Complete today's daily challenge", icon: "📅" },
    { id: "cloud-post", title: "On the Board", blurb: "Post a score to the global board", icon: "☁️" },
  ];

  /**
   * Games gated behind achievements (or player level as fallback).
   * Free by default (no entry): Tic-Tac-Toe, Snake, Circuit Breaker, Target Tap.
   */
  const UNLOCKS = {
    reaction: {
      label: "Reaction Lab",
      blurb: "ms timing · decoys",
      icon: "⚡",
      requireAchievement: "level-5",
      requireLevel: 5,
    },
    shooter: {
      label: "Space Shooter",
      blurb: "Waves · powerups · lives",
      icon: "🚀",
      requireAchievement: "level-5",
      requireLevel: 5,
    },
    memory: {
      label: "Memory Match",
      blurb: "Hearts · expanding boards",
      icon: "🧠",
      requireAchievement: "level-10",
      requireLevel: 10,
    },
    jubeat: {
      label: "Pulse Grid",
      blurb: "4×4 rhythm panels — jubeat vibes · real song BGM",
      icon: "🎹",
      requireAchievement: "level-15",
      requireLevel: 15,
    },
  };

  const DEFINITION_IDS = new Set(DEFS.map((definition) => definition.id));
  const SAVE_ERROR_MESSAGE =
    "Achievement couldn't be saved on this device — enable site storage to keep it.";
  const RESET_ERROR_MESSAGE =
    "Achievement data couldn't be reset — enable site storage and try again.";
  let sessionState = null;
  let saveFailureNotified = false;

  function isRecord(value) {
    return !!value && typeof value === "object" && !Array.isArray(value);
  }

  function positiveTimestamp(value) {
    if (typeof value !== "number" && typeof value !== "string") return null;
    if (typeof value === "string" && !value.trim()) return null;
    const timestamp = Number(value);
    if (!Number.isFinite(timestamp) || timestamp <= 0 || timestamp > Number.MAX_SAFE_INTEGER) {
      return null;
    }
    return Math.floor(timestamp);
  }

  function normalizeUnlocked(value) {
    if (!isRecord(value)) return {};
    const unlocked = {};
    for (const [id, at] of Object.entries(value)) {
      const timestamp = positiveTimestamp(at);
      if (DEFINITION_IDS.has(id) && timestamp != null) unlocked[id] = timestamp;
    }
    return unlocked;
  }

  function normalizeSeen(value) {
    if (!isRecord(value)) return {};
    const seen = {};
    for (const [id, wasSeen] of Object.entries(value)) {
      if (DEFINITION_IDS.has(id) && wasSeen === true) seen[id] = true;
    }
    return seen;
  }

  function mergeStates(primary, secondary) {
    if (!secondary) return primary;
    const unlocked = { ...primary.unlocked };
    for (const [id, at] of Object.entries(secondary.unlocked)) {
      if (!unlocked[id] || at < unlocked[id]) unlocked[id] = at;
    }
    return {
      unlocked,
      seen: { ...primary.seen, ...secondary.seen },
    };
  }

  function loadPersisted() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return { unlocked: {}, seen: {} };
      const data = JSON.parse(raw);
      if (!isRecord(data)) return { unlocked: {}, seen: {} };
      return {
        unlocked: normalizeUnlocked(data.unlocked),
        seen: normalizeSeen(data.seen),
      };
    } catch {
      return { unlocked: {}, seen: {} };
    }
  }

  function load() {
    return mergeStates(loadPersisted(), sessionState);
  }

  function reportSaveFailure(error) {
    if (saveFailureNotified) return;
    saveFailureNotified = true;
    console.warn("[ArcadeAchievements] save failed", error);
    try {
      if (typeof global.CustomEvent === "function" && typeof global.dispatchEvent === "function") {
        global.dispatchEvent(new global.CustomEvent("arcade:achievement-save-error", {
          detail: { message: SAVE_ERROR_MESSAGE },
        }));
      }
    } catch {
      /* The in-session fallback still works if event delivery is unavailable. */
    }
  }

  function save(state) {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
      sessionState = null;
      saveFailureNotified = false;
      return true;
    } catch (error) {
      sessionState = {
        unlocked: { ...state.unlocked },
        seen: { ...state.seen },
      };
      reportSaveFailure(error);
      return false;
    }
  }

  function unlock(id) {
    const state = load();
    if (state.unlocked[id]) return null;
    const def = DEFS.find((d) => d.id === id);
    if (!def) return null;
    state.unlocked[id] = Date.now();
    save(state);
    try {
      if (global.ArcadeCloud?.getState?.()?.signedIn) {
        global.ArcadeCloud.syncAccountProgress?.({ reason: "achievement" });
      }
    } catch {
      /* ignore */
    }
    return def;
  }

  function isUnlocked(id) {
    return !!load().unlocked[id];
  }

  function getUnlockedMap() {
    return { ...load().unlocked };
  }

  function resetAll() {
    try {
      localStorage.removeItem(KEY);
      sessionState = null;
      saveFailureNotified = false;
    } catch (error) {
      throw new Error(RESET_ERROR_MESSAGE, { cause: error });
    }
    return { unlocked: {}, seen: {} };
  }

  function mergeUnlockMap(state, cloudMap) {
    if (!isRecord(cloudMap)) return { added: [], changed: false };
    const added = [];
    let changed = false;
    for (const [id, at] of Object.entries(cloudMap)) {
      if (!DEFINITION_IDS.has(id)) continue;
      const ts = positiveTimestamp(at) || Date.now();
      if (!state.unlocked[id]) {
        state.unlocked[id] = ts;
        added.push(id);
        changed = true;
      } else if (ts > 0 && ts < state.unlocked[id]) {
        state.unlocked[id] = ts;
        changed = true;
      }
    }
    return { added, changed };
  }

  function previewCloudUnlocks(...maps) {
    const state = load();
    for (const map of maps) mergeUnlockMap(state, map);
    return state.unlocked;
  }

  function mergeUnlocked(cloudMap) {
    const state = load();
    const { added, changed } = mergeUnlockMap(state, cloudMap);
    if (changed) save(state);
    return added;
  }

  function list() {
    const state = load();
    return DEFS.map((d) => ({
      ...d,
      unlocked: !!state.unlocked[d.id],
      at: state.unlocked[d.id] || null,
    }));
  }

  function count() {
    const state = load();
    return {
      have: Object.keys(state.unlocked).length,
      total: DEFS.length,
    };
  }

  function playerLevel() {
    const xp = global.ArcadeScores?.getState?.()?.xp || 0;
    const lv = global.ArcadeScores?.getLevel?.(xp)?.level;
    return Number.isFinite(lv) && lv >= 1 ? lv : 1;
  }

  /**
   * Whether a cabinet may be opened.
   * Player level is the source of truth for gated cabinets — having a
   * level-* achievement badge alone must NOT unlock the game (cloud
   * merge / stale data previously bypassed the level gate).
   */
  function isGameUnlocked(gameId) {
    const gate = UNLOCKS[gameId];
    if (!gate) return true;
    if (gate.requireLevel != null && gate.requireLevel > 0) {
      return playerLevel() >= gate.requireLevel;
    }
    if (gate.requireAchievement) {
      return isUnlocked(gate.requireAchievement);
    }
    return true;
  }

  function unlockRequirement(gameId) {
    const gate = UNLOCKS[gameId];
    if (!gate) return null;
    if (isGameUnlocked(gameId)) return null;
    const level = playerLevel();
    const xp = global.ArcadeScores?.getState?.()?.xp || 0;
    const remaining = gate.requireLevel
      ? global.ArcadeScores?.xpToReachLevel?.(xp, gate.requireLevel)
      : null;
    return {
      ...gate,
      currentLevel: level,
      chip: gate.requireLevel
        ? `Lv ${gate.requireLevel} · ${Number.isFinite(remaining) ? remaining : 0} XP to go`
        : "Locked",
      message: gate.requireLevel
        ? `Reach Lv ${gate.requireLevel} to unlock (you are Lv ${level})`
        : "Achievement required",
    };
  }

  function listLockedGames() {
    return Object.entries(UNLOCKS).map(([id, g]) => ({
      id,
      ...g,
      unlocked: isGameUnlocked(id),
    }));
  }

  /**
   * Evaluate after a run. Returns newly unlocked defs.
   */
  function evaluateAfterRun(gameId, score, meta = {}) {
    const fresh = [];
    const push = (id) => {
      const d = unlock(id);
      if (d) fresh.push(d);
    };

    push("first-run");

    const st = global.ArcadeScores?.getState?.();
    if (st) {
      const { level } = global.ArcadeScores.getLevel(st.xp);
      if (level >= 5) push("level-5");
      if (level >= 10) push("level-10");
      if (level >= 15) push("level-15");
      if (level >= 20) push("level-20");
      if (level >= 25) push("level-25");
      if (level >= 50) push("level-50");
      if (st.gamesPlayed >= 10) push("streak-10");

      const played = new Set((st.history || []).map((h) => h.game));
      played.add(gameId);
      if (played.size >= 5) push("five-games");
    }

    if (gameId === "tictactoe" && meta.result === "win") push("ttt-win");
    if (gameId === "snake") {
      if (score >= 50) push("snake-50");
      if (score >= 150) push("snake-150");
    }
    if (gameId === "shooter" && score >= 500) push("shooter-500");
    if (gameId === "reaction") {
      if (score > 0 && score < 250) push("reaction-250");
      if (score > 0 && score < 200) push("reaction-200");
    }
    if (gameId === "memory" && score >= 200) push("memory-200");
    if (gameId === "tapper") {
      if (score >= 100) push("tapper-100");
      if (score >= 300) push("tapper-300");
    }
    if (gameId === "jubeat") {
      if (score >= 500000) push("jubeat-5k");
      if (score >= 900000) push("jubeat-20k");
      if ((meta.excellent || 0) + (meta.perfect || 0) >= 100) push("jubeat-exc");
    }
    if (gameId === "breaker" && score >= 800) push("breaker-800");

    return fresh;
  }

  global.ArcadeAchievements = {
    DEFS,
    UNLOCKS,
    list,
    count,
    unlock,
    isUnlocked,
    getUnlockedMap,
    mergeUnlocked,
    previewCloudUnlocks,
    resetAll,
    evaluateAfterRun,
    isGameUnlocked,
    unlockRequirement,
    listLockedGames,
  };
})(window);
