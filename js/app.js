(() => {
  "use strict";
  // Feather-style outline icons shared by generated controls and state changes.
  function controlIcon(name, filled = false) {
    const paths = {
      "volume": `<path d="m11 5-6 4H2v6h3l6 4ZM15.5 8.5a5 5 0 0 1 0 7m3-10a9 9 0 0 1 0 13"/>`,
      "volume-off": `<path d="m11 5-6 4H2v6h3l6 4ZM17 9l5 6m0-6-5 6"/>`,
      "arrow-up-right": `<path d="M7 17 17 7M7 7h10v10"/>`,
      "star": `<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9Z"/>`,
      "medal": `<circle cx="12" cy="8" r="5"/><path d="m8.2 11.3-2 10 5.8-3 5.8 3-2-10"/>`,
      "minus": `<path d="M5 12h14"/>`,
      "plus": `<path d="M5 12h14M12 5v14"/>`,
    };
    return `<svg viewBox="0 0 24 24" fill="${filled ? "currentColor" : "none"}" stroke="currentColor" stroke-width="var(--icon-stroke)" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${paths[name]}</svg>`;
  }

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  const PORTFOLIO_URL = "https://alphaeusng.github.io/";
  const gameMount = $("#game-mount");
  const lobby = $("#lobby");
  const playView = $("#play-view");
  const playTitle = $("#play-title");
  const playTitleBlock = $(".play-title-block");
  let activeGame = null;
  let activeGameId = null;
  let lastCabinet = null;
  let scoreboardFilter = "all";
  const LAST_CABINET_KEY = "alparcade-last-cabinet-v1";
  const LAST_RUN_KEY = "alparcade-last-run-v1";
  const CABINET_LEVEL_GATES = { reaction: 5, shooter: 5, memory: 10, jubeat: 15 };
  const MUTE_SFX_TITLE = "Mute game SFX (music is in the ♪ dock)";
  const UNMUTE_SFX_TITLE = "Unmute game SFX (music is in the ♪ dock)";
  const cabinetSession = window.ArcadeCabinetSession.create();
  let releaseActiveGameScreenLock = null;

  function releaseCabinetScreen() {
    releaseActiveGameScreenLock?.();
    releaseActiveGameScreenLock = null;
  }

  function lockActiveCabinetScreen() {
    releaseCabinetScreen();
    if (!activeGame || playView.hidden) return;
    releaseActiveGameScreenLock = window.ArcadeGameScreen?.lock?.(gameMount) || null;
  }

  const GAME_LOADERS = {
    tictactoe: () => window.GameTicTacToe,
    shooter: () => window.GameShooter,
    snake: () => window.GameSnake,
    reaction: () => window.GameReaction,
    memory: () => window.GameMemory,
    tapper: () => window.GameTapper,
    jubeat: () => window.GameJubeat,
    breaker: () => window.GameBreaker,
  };

  /** Lazy-loaded game bundles (only fetch the cabinet you open). */
  const GAME_SCRIPTS = {
    tictactoe: "js/games/tictactoe.js",
    shooter: "js/games/shooter.js",
    snake: "js/games/snake.js",
    reaction: "js/games/reaction.js",
    memory: "js/games/memory.js",
    tapper: "js/games/tapper.js",
    jubeat: "js/games/jubeat.js",
    breaker: "js/games/breaker.js",
  };
  const GAME_DEPENDENCIES = {
    jubeat: ["js/games/jubeat-chart-data.js"],
  };

  const GAME_CONTROLS = {
    tictactoe: "Click a cell · change AI difficulty anytime",
    shooter: "WASD / arrows move · auto-fire · P pause · save score & end",
    snake: "WASD / arrows · swipe on mobile · P pause · save score & end",
    reaction: "Click / tap the pad · wait for green",
    memory: "Tap cards to match pairs · P pause · save score & end",
    tapper: "Tap glowing cells · keys 1–9 · P pause · save score & end",
    jubeat: "Easy + Medium + Extreme · exact arcade charts · 1–4 QWER ASDF ZXCV · pause to save",
    breaker: "Pick a level · catch capsules with the paddle · P pause · save score & end",
  };

  function loadLastRun() {
    try {
      const raw = localStorage.getItem(LAST_RUN_KEY);
      if (!raw) return null;
      const saved = JSON.parse(raw);
      if (!saved || typeof saved !== "object") return null;
      const gameId = String(saved.gameId || "");
      if (!GAME_SCRIPTS[gameId]) return null;
      const score = Number(saved.score);
      if (!Number.isFinite(score)) return null;
      const label = String(saved.label || gameId).slice(0, 48);
      return {
        gameId,
        score,
        isHighScore: !!saved.isHighScore,
        label,
        headline: saved.headline,
        headlineKey: saved.headlineKey,
        stats: saved.stats && typeof saved.stats === "object" ? saved.stats : undefined,
      };
    } catch {
      return null;
    }
  }

  function persistLastRun(run) {
    lastRunShare = run;
    updateShareButton();
    try {
      localStorage.setItem(LAST_RUN_KEY, JSON.stringify({
        gameId: run.gameId,
        score: run.score,
        isHighScore: !!run.isHighScore,
        label: run.label,
        headline: run.headline,
        headlineKey: run.headlineKey,
        stats: run.stats,
      }));
    } catch {
      /* Lobby recap stays in-memory if storage is denied. */
    }
  }

  function updateShareButton() {
    const btn = $("#btn-share-run");
    if (!btn) return;
    btn.hidden = !lastRunShare;
  }

  let lastRunShare = loadLastRun();
  updateShareButton();

  const SHARE_BLURB = "Alp's favourite games -- may the best human win";

  function lastRunPlayUrl(run) {
    const origin = `${location.origin}${location.pathname || "/"}`.replace(/\/?$/, "/");
    const id = run?.gameId;
    if (id && GAME_SCRIPTS[id]) return `${origin}#play/${id}`;
    return origin;
  }

  async function shareLastRun() {
    if (!lastRunShare) {
      showToast("Finish a run first");
      return;
    }
    const link = lastRunPlayUrl(lastRunShare);
    const formatted = window.ArcadeScores?.formatRun?.(lastRunShare.gameId, lastRunShare.score, lastRunShare)
      ?? window.ArcadeScores?.formatScore?.(lastRunShare.gameId, lastRunShare.score, lastRunShare)
      ?? String(lastRunShare.score);
    const text = `${lastRunShare.label} — ${formatted}\n${SHARE_BLURB}\n${link}`;
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({
          title: lastRunShare.label,
          text,
          url: link,
        });
        showToast("Shared");
        return;
      } catch (err) {
        if (err && err.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      showToast("Link copied");
    } catch {
      const focused = document.activeElement;
      const ta = document.createElement("textarea");
      let copied = false;
      try {
        ta.value = text;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.left = "-9999px";
        document.body.appendChild(ta);
        ta.select();
        copied = document.execCommand("copy");
      } catch {
        // Offer the text below when the browser denies both clipboard paths.
      } finally {
        ta.remove();
        focused?.focus({ preventScroll: true });
      }
      if (copied) showToast("Link copied");
      else prompt("Copy this:", text);
    }
  }

  const loadScript = window.ArcadeScriptLoader.create().load;

  async function ensureGame(id) {
    const api = GAME_LOADERS[id]?.();
    if (api) return api;
    const src = GAME_SCRIPTS[id];
    if (!src) return null;
    for (const dependency of GAME_DEPENDENCIES[id] || []) {
      await loadScript(dependency);
    }
    await loadScript(src);
    return GAME_LOADERS[id]?.() || null;
  }

  // ----- Toast (queued so achievements don't clobber each other) -----
  const toast = $("#toast");
  let toastTimer;
  const toastQueue = [];
  let toastBusy = false;

  function showToast(msg) {
    if (!toast || !msg) return;
    toastQueue.push(String(msg));
    drainToast();
  }

  function drainToast() {
    if (toastBusy || !toastQueue.length) return;
    toastBusy = true;
    const msg = toastQueue.shift();
    toast.hidden = false;
    toast.textContent = msg;
    requestAnimationFrame(() => toast.classList.add("show"));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast.classList.remove("show");
      setTimeout(() => {
        toast.hidden = true;
        toastBusy = false;
        drainToast();
      }, 260);
    }, 2400);
  }

  // ----- Achievement notice (separate from generic gameplay toasts) -----
  const achievementToast = $("#achievement-toast");
  const achievementToastIcon = $("#achievement-toast-icon");
  const achievementToastTitle = $("#achievement-toast-title");
  const achievementToastDetail = $("#achievement-toast-detail");
  const achievementToastClose = $("#achievement-toast-close");
  const achievementToastQueue = [];
  let activeAchievementToast = null;
  let achievementToastBusy = false;
  let achievementToastDismissing = false;
  let achievementToastTimer;
  let achievementToastHideTimer;

  function achievementToastIsFullscreen() {
    return (
      !playView?.hidden
      && !!window.ArcadeGameScreen?.isFullscreen?.(playView)
    );
  }

  function clearAchievementToastPlacement() {
    playTitleBlock?.classList.remove("has-achievement-toast");
    playTitleBlock?.closest(".play-bar")?.classList.remove("has-achievement-toast");
    achievementToast?.classList.remove("in-play-bar");
  }

  function placeAchievementToast() {
    if (!achievementToast) return false;
    const inPlayChrome = !!playView && !playView.hidden;
    if (inPlayChrome && achievementToastIsFullscreen()) return false;
    clearAchievementToastPlacement();
    if (inPlayChrome && playTitleBlock) {
      playTitleBlock.appendChild(achievementToast);
      playTitleBlock.classList.add("has-achievement-toast");
      playTitleBlock.closest(".play-bar")?.classList.add("has-achievement-toast");
      achievementToast.classList.add("in-play-bar");
    } else {
      document.body.appendChild(achievementToast);
    }
    return true;
  }

  function finishAchievementToast() {
    if (!achievementToast) return;
    achievementToast.hidden = true;
    achievementToastBusy = false;
    achievementToastDismissing = false;
    activeAchievementToast = null;
    clearAchievementToastPlacement();
    drainAchievementToast();
  }

  function dismissAchievementToast({ immediate = false } = {}) {
    if (!achievementToastBusy || !achievementToast) return false;
    clearTimeout(achievementToastTimer);
    clearTimeout(achievementToastHideTimer);
    achievementToastDismissing = true;
    achievementToast.classList.remove("show");
    if (immediate) finishAchievementToast();
    else achievementToastHideTimer = setTimeout(finishAchievementToast, 180);
    return true;
  }

  function suspendAchievementToastForFullscreen() {
    if (!achievementToastBusy || !activeAchievementToast || !achievementToast) return;
    clearTimeout(achievementToastTimer);
    clearTimeout(achievementToastHideTimer);
    if (achievementToastDismissing) {
      finishAchievementToast();
      return;
    }
    achievementToast.classList.remove("show");
    achievementToast.hidden = true;
    achievementToastQueue.unshift(activeAchievementToast);
    activeAchievementToast = null;
    achievementToastBusy = false;
    clearAchievementToastPlacement();
  }

  function drainAchievementToast() {
    if (
      achievementToastBusy
      || !achievementToastQueue.length
      || achievementToastIsFullscreen()
      || !achievementToast
    ) return;
    activeAchievementToast = achievementToastQueue.shift();
    achievementToastBusy = true;
    achievementToastDismissing = false;
    if (!placeAchievementToast()) {
      achievementToastQueue.unshift(activeAchievementToast);
      activeAchievementToast = null;
      achievementToastBusy = false;
      return;
    }
    const achievement = activeAchievementToast;
    if (achievementToastIcon) {
      if (achievement.icon) achievementToastIcon.textContent = achievement.icon;
      else achievementToastIcon.innerHTML = controlIcon("medal");
    }
    if (achievementToastTitle) achievementToastTitle.textContent = achievement.title || "Achievement";
    if (achievementToastDetail) {
      achievementToastDetail.textContent = achievement.detail || achievement.blurb || "";
      achievementToastDetail.hidden = !achievementToastDetail.textContent;
    }
    achievementToast.hidden = false;
    requestAnimationFrame(() => achievementToast.classList.add("show"));
    clearTimeout(achievementToastTimer);
    achievementToastTimer = setTimeout(dismissAchievementToast, 3000);
  }

  function showAchievementToast(achievement) {
    if (!achievementToast || !achievement?.title) return;
    achievementToastQueue.push({
      id: achievement.id || "",
      icon: achievement.icon || "",
      title: String(achievement.title),
      blurb: String(achievement.blurb || ""),
      detail: String(achievement.detail || ""),
    });
    drainAchievementToast();
  }

  achievementToastClose?.addEventListener("click", () => {
    dismissAchievementToast();
  });

  /** Hard gate: level-locked cabinets never open for under-leveled players. */
  function cabinetIsLocked(id) {
    // Prefer achievements module (level is source of truth)
    if (window.ArcadeAchievements?.isGameUnlocked) {
      return !window.ArcadeAchievements.isGameUnlocked(id);
    }
    // Fail closed if module missing: known gates by level
    const need = CABINET_LEVEL_GATES[id];
    if (need == null) return false;
    const xp = ArcadeScores.getState()?.xp || 0;
    const level = ArcadeScores.getLevel?.(xp)?.level || 1;
    return level < need;
  }

  function cabinetLockMessage(id) {
    const req = window.ArcadeAchievements?.unlockRequirement?.(id);
    if (req?.message) return req.message;
    const need = CABINET_LEVEL_GATES[id];
    if (need == null) return "Cabinet locked";
    const xp = ArcadeScores.getState()?.xp || 0;
    const level = ArcadeScores.getLevel?.(xp)?.level || 1;
    return `Reach Lv ${need} to unlock (you are Lv ${level})`;
  }

  function cabinetLockChip(id) {
    const req = window.ArcadeAchievements?.unlockRequirement?.(id);
    if (req?.chip) return req.chip;
    const need = CABINET_LEVEL_GATES[id];
    return need != null ? `Lv ${need}` : "Locked";
  }

  function persistLastCabinet(id) {
    if (!id || !GAME_SCRIPTS[id] || cabinetIsLocked(id)) return;
    try {
      localStorage.setItem(LAST_CABINET_KEY, id);
    } catch {
      /* Preference only — Continue stays hidden if storage is denied. */
    }
  }

  function lastPlayableCabinet() {
    let id = null;
    try {
      id = localStorage.getItem(LAST_CABINET_KEY);
    } catch {
      return null;
    }
    if (!id || !GAME_SCRIPTS[id] || cabinetIsLocked(id)) return null;
    return id;
  }

  function paintCabinetBests() {
    const state = ArcadeScores.getState();
    $$("[data-game]").forEach((card) => {
      const id = card.dataset.game;
      const g = ArcadeScores.GAMES[id];
      if (!g) return;
      const locked = cabinetIsLocked(id);
      card.classList.toggle("is-locked", !!locked);
      card.setAttribute("aria-disabled", locked ? "true" : "false");
      if (locked) {
        card.setAttribute("tabindex", "0");
        card.setAttribute("aria-describedby", `cab-lock-${id}`);
      } else {
        card.removeAttribute("aria-describedby");
        card.classList.remove("show-lock-tip");
      }
      const goEl = card.querySelector(".cab-go");
      if (goEl) goEl.hidden = !!locked;
      let lockEl = card.querySelector(".cab-lock");
      if (locked) {
        if (!lockEl) {
          lockEl = document.createElement("span");
          lockEl.className = "cab-lock mono";
          lockEl.id = `cab-lock-${id}`;
          lockEl.setAttribute("role", "tooltip");
          card.appendChild(lockEl);
        }
        lockEl.textContent = cabinetLockChip(id);
      } else if (lockEl) {
        lockEl.remove();
      }
      const body = card.querySelector(".cab-body");
      let bestEl = body.querySelector(".cab-best");
      if (!bestEl) {
        bestEl = document.createElement("span");
        bestEl.className = "cab-best mono";
        body.appendChild(bestEl);
      }
      const hs = state.highScores[id];
      const bestLabel = ArcadeScores.formatBest?.(id, hs) || "No runs yet";
      bestEl.textContent = bestLabel === "No runs yet" || bestLabel === "No wins yet"
        ? bestLabel
        : `Best ${bestLabel}`;
      const visibleText = body.innerText.replace(/\s+/g, " ").trim();
      card.setAttribute("aria-label", `Play ${visibleText}${locked ? " locked" : ""}`);
    });
    paintQuickRow();
    window.ArcadeDiscovery?.refresh();
  }

  let favoriteButtonsReady = false;

  function ensureFavoriteButtons() {
    $$(".cabinet-grid > .cabinet[data-game]").forEach((card) => {
      const slot = document.createElement("div");
      slot.className = "cabinet-slot";
      card.replaceWith(slot);
      slot.appendChild(card);
      const fav = document.createElement("button");
      fav.type = "button";
      fav.className = "cab-fav";
      fav.dataset.fav = card.dataset.game;
      const label = ArcadeScores.GAMES[card.dataset.game]?.label || card.dataset.game;
      fav.setAttribute("aria-label", `Favorite ${label}`);
      fav.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        window.ArcadeFavorites?.toggle?.(card.dataset.game);
        paintQuickRow();
        window.ArcadeSFX?.click?.();
      });
      slot.appendChild(fav);
    });
  }

  function paintQuickRow() {
    if (!favoriteButtonsReady) {
      ensureFavoriteButtons();
      favoriteButtonsReady = true;
    }
    const pinned = window.ArcadeFavorites?.pins?.() || { favorites: [], recent: [], persistDenied: false };
    const empty = $("#cab-quick-empty");
    const line = $("#cab-quick-line");
    const host = $("#cab-quick");
    if (!line || !empty) return;
    $$("[data-fav]").forEach((btn) => {
      const on = pinned.favorites.includes(btn.dataset.fav);
      const label = ArcadeScores.GAMES[btn.dataset.fav]?.label || btn.dataset.fav;
      btn.setAttribute("aria-pressed", on ? "true" : "false");
      btn.innerHTML = controlIcon("star", on);
      btn.setAttribute("aria-label", on ? `Unfavorite ${label}` : `Favorite ${label}`);
    });
    const hasPins = pinned.favorites.length + pinned.recent.length > 0;
    empty.hidden = hasPins;
    line.hidden = !hasPins;
    line.replaceChildren();
    const addChip = (id, kind) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = kind === "recent" ? "cab-chip is-recent" : "cab-chip";
      const label = ArcadeScores.GAMES[id]?.label || id;
      button.dataset.launch = id;
      if (kind === "recent") button.textContent = `Recent · ${label}`;
      else {
        button.innerHTML = controlIcon("star", true);
        button.append(document.createTextNode(` ${label}`));
      }
      button.addEventListener("click", () => openGame(id));
      line.appendChild(button);
    };
    pinned.favorites.forEach((id) => addChip(id, "favorite"));
    pinned.recent.forEach((id) => addChip(id, "recent"));
    const status = $("#cab-quick-status");
    if (status) {
      status.hidden = !pinned.persistDenied;
      status.textContent = pinned.persistDenied
        ? "Favorites and recent cabinets stay for this visit. Allow site storage to keep them."
        : "";
    }
    if (!host) return;
    if (pinned.persistDenied) host.title = "Pins stay for this visit. Allow site storage to keep them.";
    else host.removeAttribute("title");
  }

  // ----- Player / HUD -----
  function refreshHud() {
    const state = ArcadeScores.getState();
    const { level, progress, next } = ArcadeScores.getLevel(state.xp);
    const nameEl = $("#player-name-display");
    const xpEl = $("#xp-display");
    const levelEl = $("#level-display");
    const bar = $("#xp-bar");
    const gamesEl = $("#games-played");
    if (nameEl) nameEl.textContent = state.playerName;
    if (xpEl) xpEl.textContent = `${state.xp} XP`;
    if (levelEl) {
      levelEl.textContent = `Lv ${level}`;
      levelEl.title = "Player level has no hard cap — keep earning XP";
    }
    if (gamesEl) gamesEl.textContent = String(state.gamesPlayed);
    if (bar) bar.style.width = `${Math.min(100, (progress / next) * 100)}%`;

    const nameInput = $("#name-input");
    if (nameInput && document.activeElement !== nameInput) {
      nameInput.value = state.playerName;
    }

    const filter = scoreboardFilter;
    const filterLabel = ArcadeScores.GAMES[filter]?.label || "";
    const pbSub = $("#pb-sub");
    const hofSub = $("#hof-sub");
    const historySub = $("#history-sub");
    if (pbSub) pbSub.textContent = filter === "all" ? "(this device)" : `(${filterLabel})`;
    if (hofSub) hofSub.textContent = filter === "all" ? "(top 3 per game)" : `(all ${filterLabel} runs)`;
    if (historySub) historySub.textContent = filter === "all" ? "(this device)" : `(${filterLabel})`;

    // high scores panel
    const hs = $("#highscores-list");
    if (hs) {
      const games = filter === "all"
        ? Object.entries(ArcadeScores.GAMES)
        : ArcadeScores.GAMES[filter]
          ? [[filter, ArcadeScores.GAMES[filter]]]
          : Object.entries(ArcadeScores.GAMES);
      hs.innerHTML = games
        .map(([id, g]) => {
          const best = state.highScores[id]?.best;
          // Parentheses matter: without them, `best === 0 && id === tictactoe` binds tighter than `||`.
          const hasBest = best != null && !(best === 0 && id !== "reaction");
          let display;
          if (id === "tictactoe") {
            display = ArcadeScores.formatBest?.(id, state.highScores.tictactoe) || "—";
          } else if (!hasBest || (id === "reaction" && best == null)) {
            display = ArcadeScores.formatBest?.(id, state.highScores[id]) || "—";
            if (display === "No runs yet") display = "—";
          } else {
            display = ArcadeScores.formatBest?.(id, state.highScores[id]) || ArcadeScores.formatScore(id, best);
          }
          const extra =
            id === "tictactoe"
              ? `<span class="hs-extra">${state.highScores.tictactoe?.wins || 0}W · ${state.highScores.tictactoe?.draws || 0}D · ${state.highScores.tictactoe?.losses || 0}L</span>`
              : id === "snake" && state.highScores.snake?.level
                ? `<span class="hs-extra">Lv ${state.highScores.snake.level}${state.highScores.snake.eatenTotal ? ` · ${state.highScores.snake.eatenTotal} lifetime` : ""}</span>`
                : "";
          return `<li><span class="hs-game">${escapeHtml(g.label)}</span><span class="hs-score">${escapeHtml(display)}</span>${extra}</li>`;
        })
        .join("");
    }

    // hall of fame (local) — grouped top 3 per game, or every top run for one cabinet
    const hall = $("#hall-list");
    if (hall) {
      const runs = ArcadeScores.listLocalRuns?.(filter === "all" ? null : filter, { perGame: 3 })
        || (filter === "all" ? state.hallOfFame : state.hallOfFame.filter((e) => e.game === filter));
      if (!runs.length) {
        hall.innerHTML = `<li class="empty">${
          filter === "all"
            ? "Play a game to fill the hall of fame."
            : `No ${filterLabel} runs on this device yet.`
        }</li>`;
      } else {
        hall.innerHTML = renderGroupedRuns(runs, {
          grouped: filter === "all",
          showGame: filter === "all",
        });
      }
    }

    renderGlobalHall();
    updateCloudChrome();
    paintCabinetBests();

    // history
    const hist = $("#history-list");
    if (hist) {
      const historyRows = filter === "all"
        ? state.history
        : state.history.filter((e) => e.game === filter);
      if (!historyRows.length) {
        hist.innerHTML = `<li class="empty">${
          filter === "all" ? "No runs yet." : `No ${filterLabel} runs yet.`
        }</li>`;
      } else {
        hist.innerHTML = historyRows
          .slice(0, filter === "all" ? 12 : 24)
          .map((e) => {
            const label = ArcadeScores.GAMES[e.game]?.label || e.game;
            const when = new Date(e.at).toLocaleString(undefined, {
              month: "short",
              day: "numeric",
              hour: "2-digit",
              minute: "2-digit",
            });
            return `<li>
              <span class="what">${escapeHtml(label)}</span>
              <span class="pts">${escapeHtml(ArcadeScores.formatRun?.(e.game, e.score, e) || ArcadeScores.formatScore(e.game, e.score, e))}</span>
              <span class="xp">+${escapeHtml(String(e.xp))} XP</span>
              <span class="when">${escapeHtml(when)}</span>
            </li>`;
          })
          .join("");
      }
    }
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // ----- Cloud scoreboard UI (Google opt-in) -----
  let pendingSave = null; // { gameId, score, isHighScore, meta }

  function cloudState() {
    return window.ArcadeCloud?.getState?.() || {
      status: "off",
      configured: false,
      signedIn: false,
      hasUsername: false,
      leaderboard: [],
      leaderboardGame: "all",
    };
  }

  const cloudErrorLog = {
    message: "",
    text: "",
    source: "cloud",
    minimized: false,
    reportStatus: "",
  };

  function buildErrorLog(message, source = "cloud") {
    return [
      "AlpArcade error report",
      `Time: ${new Date().toISOString()}`,
      `Version: ${window.SITE_VERSION?.id || "unknown"}`,
      `Source: ${source}`,
      `Page: ${location.origin}${location.pathname}`,
      `Connection: ${navigator.onLine ? "online" : "offline"}`,
      "",
      String(message || "Unknown error"),
    ].join("\n");
  }

  function rememberCloudError(message, source = "cloud") {
    const cleanMessage = String(message || "Cloud offline — local play still works").trim();
    if (cloudErrorLog.message === cleanMessage && cloudErrorLog.source === source) return;

    cloudErrorLog.message = cleanMessage;
    cloudErrorLog.text = buildErrorLog(cleanMessage, source);
    cloudErrorLog.source = source;
    cloudErrorLog.minimized = false;
    const report = window.ArcadeErrorReporter?.report?.({
      message: cleanMessage,
      source,
    });
    cloudErrorLog.reportStatus = report?.status === "sent"
      ? "Diagnostic sent. It omits player and account details."
      : report?.status === "duplicate"
        ? "Diagnostic already sent for this error during this visit"
        : "Diagnostic queued · it will send automatically when reporting is available";
  }

  function updateCloudChrome() {
    const statusEl = $("#cloud-status");
    const banner = $("#cloud-banner");
    const errorDetails = $("#cloud-error-details");
    const reportStatus = $("#cloud-report-status");
    const copyBtn = $("#btn-cloud-copy");
    const errorToggle = $("#btn-cloud-error-toggle");
    const shareBtn = $("#btn-share-cloud");
    const retryBtn = $("#btn-cloud-retry");
    const label = $("#global-hall-label");
    const authLabel = $("#auth-label");
    const signInBtn = $("#btn-google-signin");
    const signOutBtn = $("#btn-google-signout");
    const s = cloudState();
    const status = s.status || "off";
    const err = s.lastError || window.ArcadeCloud?.getLastError?.() || "";
    if (status === "error") {
      rememberCloudError(err || "Cloud offline — local play still works");
    } else if (cloudErrorLog.minimized) {
      cloudErrorLog.message = "";
      cloudErrorLog.text = "";
      cloudErrorLog.reportStatus = "";
      cloudErrorLog.minimized = false;
    }
    const expandedError = !!cloudErrorLog.message && !cloudErrorLog.minimized;
    const minimizedError = !!cloudErrorLog.message && cloudErrorLog.minimized;

    let msg;
    if (expandedError) {
      msg = "Cloud error — local play still works";
    } else if (minimizedError) {
      msg = "Cloud error minimized — select Show error to reopen";
    } else if (!s.configured) {
      msg = "Play free. Sign in with Google to appear here.";
    } else if (status === "connecting") {
      msg = "Cloud: connecting…";
    } else if (status === "error") {
      msg = err ? `Cloud error: ${err}` : "Cloud offline — local play still works";
    } else if (status === "online") {
      msg = s.signedIn
        ? `Cloud live · signed in as ${s.displayName || s.email || "player"}`
        : "Cloud live · play free · Google only to post scores";
    } else {
      msg = "Cloud ready when you want to post a score";
    }

    if (statusEl) statusEl.textContent = msg;
    if (errorDetails) {
      errorDetails.textContent = cloudErrorLog.text;
      errorDetails.hidden = !expandedError;
    }
    if (reportStatus) {
      reportStatus.textContent = cloudErrorLog.reportStatus;
      reportStatus.hidden = !expandedError || !cloudErrorLog.reportStatus;
    }
    if (copyBtn) copyBtn.hidden = !expandedError;
    if (errorToggle) {
      errorToggle.hidden = !cloudErrorLog.message;
      errorToggle.setAttribute("aria-label", expandedError ? "Minimize" : "Show error");
      errorToggle.dataset.tip = errorToggle.getAttribute("aria-label");
      errorToggle.innerHTML = controlIcon(expandedError ? "minus" : "plus");
      errorToggle.setAttribute("aria-expanded", expandedError ? "true" : "false");
    }
    if (banner) {
      banner.classList.remove(
        "is-online",
        "is-error",
        "is-off",
        "is-connecting",
        "is-error-expanded",
        "is-error-minimized"
      );
      banner.classList.add(
        expandedError || minimizedError
          ? "is-error"
          : status === "online"
          ? "is-online"
          : status === "error"
            ? "is-error"
            : status === "connecting"
              ? "is-connecting"
              : "is-off"
      );
      banner.classList.toggle("is-error-expanded", expandedError);
      banner.classList.toggle("is-error-minimized", minimizedError);
      banner.setAttribute("aria-live", expandedError ? "assertive" : "polite");
    }

    const filter = scoreboardFilter || s.leaderboardGame || "all";
    const gameLabel =
      filter === "all" ? "top 3 per game" : ArcadeScores.GAMES[filter]?.label || filter;
    if (label) label.textContent = `(${gameLabel})`;

    if (shareBtn) {
      shareBtn.hidden = !s.configured;
      shareBtn.disabled = status === "connecting";
      shareBtn.setAttribute("aria-label", "Post bests");
      shareBtn.dataset.tip = "Post bests";
    }
    if (retryBtn) {
      retryBtn.hidden = !(s.configured && (status === "error" || status === "off"));
    }

    if (authLabel) {
      authLabel.textContent = s.signedIn
        ? `Signed in as ${s.displayName || s.email} · scores & badges syncing`
        : "Play free · Google to sync scores & achievements";
    }
    // When signed in, never show "Sign in with Google"
    if (signInBtn) {
      signInBtn.hidden = !s.configured || !!s.signedIn;
      signInBtn.setAttribute("aria-hidden", signInBtn.hidden ? "true" : "false");
    }
    if (signOutBtn) {
      signOutBtn.hidden = !s.signedIn;
      signOutBtn.setAttribute("aria-hidden", signOutBtn.hidden ? "true" : "false");
    }
    const authRow = $("#auth-row");
    if (authRow) authRow.classList.toggle("is-signed-in", !!s.signedIn);

    // Filter chips
    $$("#lb-filters [data-lb-game]").forEach((chip) => {
      const on = chip.dataset.lbGame === filter;
      chip.classList.toggle("is-active", on);
      chip.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }

  function renderGroupedRuns(runs, { grouped = false, showGame = false, showEmptyGroups = false } = {}) {
    if (!grouped) {
      return runs
        .map((e, i) => {
          const gameLabel = ArcadeScores.GAMES[e.game]?.label || e.game;
          return `<li>
            <span class="rank">#${i + 1}</span>
            <span class="who">${escapeHtml(e.player || ArcadeScores.getState?.()?.playerName || "Player")}</span>
            ${showGame ? `<span class="what">${escapeHtml(gameLabel)}</span>` : ""}
            <span class="pts">${escapeHtml(ArcadeScores.formatRun?.(e.game, e.score, e) || ArcadeScores.formatScore(e.game, e.score, e))}</span>
          </li>`;
        })
        .join("");
    }
    const order = Object.keys(ArcadeScores.GAMES);
    const html = [];
    for (const gameId of order) {
      const rows = runs.filter((e) => e.game === gameId);
      if (!rows.length && !showEmptyGroups) continue;
      html.push(`<li class="lb-group-head">${escapeHtml(ArcadeScores.GAMES[gameId]?.label || gameId)}</li>`);
      if (!rows.length) {
        html.push(`<li class="empty">No scores yet</li>`);
        continue;
      }
      rows.forEach((e, i) => {
        html.push(`<li>
          <span class="rank">#${i + 1}</span>
          <span class="who">${escapeHtml(e.player || ArcadeScores.getState?.()?.playerName || "Player")}</span>
          <span class="pts">${escapeHtml(ArcadeScores.formatRun?.(e.game, e.score, e) || ArcadeScores.formatScore(e.game, e.score, e))}</span>
        </li>`);
      });
    }
    return html.join("");
  }

  function renderLeaderboardList(listEl, hall, { showGame = true, grouped = false, showEmptyGroups = false } = {}) {
    if (!listEl) return;
    const s = cloudState();
    const status = s.status || "off";
    const err = s.lastError || "";

    if (status === "off" && !s.configured) {
      listEl.innerHTML = `<li class="empty">Play free. Sign in with Google to appear here.</li>`;
      return;
    }
    if (status === "connecting") {
      listEl.innerHTML = `<li class="empty">Connecting…</li>`;
      return;
    }
    if (status === "error" && !hall.length) {
      listEl.innerHTML = `<li class="empty">Could not load board${err ? `: ${escapeHtml(err)}` : ""}.</li>`;
      return;
    }
    if (!hall.length && !grouped) {
      listEl.innerHTML = `<li class="empty">No scores yet for this board — finish a run and save with Google.</li>`;
      return;
    }
    listEl.innerHTML = renderGroupedRuns(hall, {
      grouped,
      showGame: showGame && !grouped,
      showEmptyGroups,
    });
  }

  function renderGlobalHall() {
    const hall = window.ArcadeCloud?.getLeaderboard?.() || window.ArcadeCloud?.getGlobalHall?.() || [];
    const filter = scoreboardFilter || cloudState().leaderboardGame || "all";
    renderLeaderboardList($("#global-hall-list"), hall, {
      showGame: filter === "all",
      grouped: filter === "all",
      showEmptyGroups: filter === "all",
    });
    renderPlayLeaderboard();
  }

  function setScoreboardFilter(game) {
    const next = game && ArcadeScores.GAMES[game] ? game : "all";
    scoreboardFilter = next;
    window.ArcadeCloud?.setLeaderboardGame?.(next);
    updateCloudChrome();
    refreshHud();
  }

  let playLbLoading = null;

  function renderPlayLeaderboard() {
    const list = $("#play-lb-list");
    const sub = $("#play-lb-sub");
    if (!list || playView?.hidden || !activeGameId) return;
    const label = ArcadeScores.GAMES[activeGameId]?.label || activeGameId;
    if (sub) sub.textContent = label;
    const hall = (window.ArcadeCloud?.getLeaderboard?.() || []).filter((e) => e.game === activeGameId);
    const rows =
      (cloudState().leaderboardGame === activeGameId
        ? window.ArcadeCloud?.getLeaderboard?.()
        : null) || hall;
    renderLeaderboardList(list, rows, { showGame: false });
    const s = cloudState();
    if (!s.configured || s.status !== "online") return;
    if (playLbLoading === activeGameId || s.leaderboardGame === activeGameId) return;
    const requested = activeGameId;
    playLbLoading = requested;
    window.ArcadeCloud?.loadLeaderboard?.(requested, 15).then((data) => {
      if (playLbLoading !== requested || activeGameId !== requested) return;
      playLbLoading = null;
      renderLeaderboardList(list, data || [], { showGame: false });
    }).catch(() => {
      if (playLbLoading === requested) playLbLoading = null;
    });
  }

  function collectShareableBests() {
    const state = ArcadeScores.getState();
    const items = [];
    for (const [gameId, g] of Object.entries(ArcadeScores.GAMES)) {
      const best = state.highScores[gameId]?.best;
      if (best == null) continue;
      if (g.higherIsBetter && best <= 0) continue;
      if (!g.higherIsBetter && !Number.isFinite(Number(best))) continue;
      items.push({ gameId, best: Number(best), label: g.label });
    }
    return items;
  }

  function setModalStatus(text) {
    const el = $("#cloud-save-status");
    if (el) el.textContent = text || "";
  }

  let activeModal = null;
  let modalReturnFocus = null;
  const modalInertState = new Map();
  const MODAL_FOCUSABLE = [
    "a[href]",
    "button:not([disabled])",
    "input:not([disabled])",
    "select:not([disabled])",
    "textarea:not([disabled])",
    '[tabindex]:not([tabindex="-1"])',
  ].join(",");

  function modalFocusableElements(modal) {
    return $$(MODAL_FOCUSABLE, modal).filter(
      (el) => !el.hidden && el.getAttribute("aria-hidden") !== "true" && el.getClientRects().length
    );
  }

  function showModalLayer(modal, initialFocus, returnFocus = null) {
    if (!modal || (activeModal && activeModal !== modal)) return false;
    if (activeModal === modal) return true;

    modalReturnFocus = returnFocus instanceof HTMLElement
      ? returnFocus
      : document.activeElement instanceof HTMLElement && document.activeElement !== document.body
        ? document.activeElement
        : null;
    modalInertState.clear();
    for (const sibling of document.body.children) {
      if (sibling === modal || sibling.tagName === "SCRIPT") continue;
      modalInertState.set(sibling, sibling.inert);
      sibling.inert = true;
    }

    modal.hidden = false;
    activeModal = modal;
    const target = initialFocus || modalFocusableElements(modal)[0];
    target?.focus({ preventScroll: true });
    return true;
  }

  function hideModalLayer(modal) {
    if (!modal) return;
    modal.hidden = true;
    if (activeModal !== modal) return;

    for (const [sibling, wasInert] of modalInertState) sibling.inert = wasInert;
    modalInertState.clear();
    activeModal = null;
    const returnFocus = modalReturnFocus;
    modalReturnFocus = null;
    if (returnFocus?.isConnected && !returnFocus.inert) {
      returnFocus.focus({ preventScroll: true });
    }
  }

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Tab" || !activeModal) return;
    const focusable = modalFocusableElements(activeModal);
    if (!focusable.length) {
      event.preventDefault();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const outside = !activeModal.contains(document.activeElement);
    if (outside || (!event.shiftKey && document.activeElement === last)) {
      event.preventDefault();
      first.focus();
    } else if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    }
  });

  function openCloudSaveModal(payload, returnFocus = null) {
    const modal = $("#cloud-save-modal");
    if (
      !modal
      || !window.ArcadeCloud?.isConfigured?.()
      || (activeModal && activeModal !== modal)
    ) return;
    pendingSave = payload;

    const title = $("#cloud-save-title");
    if (title) title.textContent = "Save this score?";

    const g = ArcadeScores.GAMES[payload.gameId];
    const summary = $("#cloud-save-summary");
    if (summary) {
      const scoreText = ArcadeScores.formatRun?.(payload.gameId, payload.score, payload)
        || ArcadeScores.formatScore(payload.gameId, payload.score, payload);
      summary.textContent = `${g?.label || payload.gameId}: ${scoreText}${
        payload.isHighScore ? " · personal best" : ""
      }`;
    }

    const stepMain = $("#cloud-save-step-main");
    const stepUser = $("#cloud-save-step-username");
    if (stepMain) stepMain.hidden = false;
    if (stepUser) stepUser.hidden = true;
    setModalStatus("");

    const goBtn = $("#btn-cloud-save-go");
    const s = cloudState();
    if (goBtn) {
      if (s.signedIn && s.hasUsername) goBtn.textContent = "Post to global board";
      else if (s.signedIn) goBtn.textContent = "Continue";
      else goBtn.textContent = "Continue with Google";
    }
    const hint = document.querySelector("#cloud-save-modal .cloud-modal-hint");
    if (hint) {
      hint.textContent = s.signedIn
        ? "Your account syncs scores and achievements automatically."
        : "Sign in with Google to post this score. No account is required to play.";
    }

    showModalLayer(modal, goBtn, returnFocus);
  }

  function closeCloudSaveModal() {
    const modal = $("#cloud-save-modal");
    hideModalLayer(modal);
    pendingSave = null;
    setModalStatus("");
  }

  async function ensureReadyToPost() {
    await window.ArcadeCloud.init();
    let s = cloudState();
    if (!s.signedIn) {
      setModalStatus("Opening Google…");
      await window.ArcadeCloud.signInWithGoogle();
      s = cloudState();
    }
    if (!s.hasUsername) {
      $("#cloud-save-step-main").hidden = true;
      $("#cloud-save-step-username").hidden = false;
      const input = $("#cloud-username-input");
      if (input) {
        input.value = window.ArcadeCloud.suggestUsername?.() || ArcadeScores.getState().playerName || "";
        input.focus();
        input.select();
      }
      setModalStatus("Choose a username for the board.");
      return { ready: false, needUsername: true };
    }
    return { ready: true };
  }

  async function postAllBests() {
    const items = collectShareableBests();
    if (!items.length) return { ok: false, message: "No personal bests to post" };
    let pushed = 0;
    let lastMsg = "";
    for (const item of items) {
      const result = await window.ArcadeCloud.submitCloudScore(
        item.gameId,
        item.best,
        { shared: true },
        { force: true, isHighScore: true, quiet: true }
      );
      if (result?.ok && result.improved !== false) pushed += 1;
      if (result?.ok) {
        lastMsg = result.message || lastMsg;
        continue;
      }
      lastMsg = result?.message || lastMsg;
      // Stop flooding the console / Firestore when rules or App Check block writes
      if (
        result?.reason === "permission-denied" ||
        result?.reason === "auth-required" ||
        /permission-denied|insufficient|sign in/i.test(result?.message || "")
      ) {
        console.warn("[Arcade] cloud post stopped:", lastMsg);
        return { ok: false, message: lastMsg || "Cloud blocked the write" };
      }
    }
    return {
      ok: pushed > 0 || /already/i.test(lastMsg),
      message: pushed
        ? `Posted ${pushed} best${pushed === 1 ? "" : "s"}`
        : lastMsg || "Nothing new to post",
    };
  }

  async function postPendingOrBests() {
    const s = cloudState();
    if (!s.hasUsername) return { ok: false, message: "Username required" };
    if (pendingSave?.setupOnly) return { ok: true, message: "Username saved" };
    if (pendingSave?.batch) return postAllBests();

    if (pendingSave && pendingSave.gameId) {
      const result = await window.ArcadeCloud.submitCloudScore(
        pendingSave.gameId,
        pendingSave.score,
        pendingSave.meta || {},
        { force: true, isHighScore: !!pendingSave.isHighScore }
      );
      return result;
    }

    return postAllBests();
  }

  async function handleCloudSaveGo() {
    try {
      if (!window.ArcadeCloud?.isConfigured?.()) {
        setModalStatus("Cloud not configured");
        return;
      }
      const gate = await ensureReadyToPost();
      if (!gate.ready) return;

      setModalStatus("Posting…");
      const result = await postPendingOrBests();
      updateCloudChrome();
      renderGlobalHall();
      if (result.ok) {
        setModalStatus(result.message || "Saved!");
        showToast(result.message || "Saved to global board");
        const cloudAch = window.ArcadeAchievements?.unlock?.("cloud-post");
        if (cloudAch) notifyAchievements([cloudAch]);
        setTimeout(() => closeCloudSaveModal(), 700);
      } else {
        setModalStatus(result.message || "Could not save");
        showToast(result.message || "Save failed");
      }
    } catch (err) {
      console.warn(err);
      setModalStatus(err.message || "Failed");
      showToast(err.message || "Save failed");
      updateCloudChrome();
    }
  }

  async function handleUsernameSave() {
    try {
      const name = $("#cloud-username-input")?.value || "";
      setModalStatus("Saving username…");
      await window.ArcadeCloud.setUsername(name);
      refreshHud();
      setModalStatus("Posting score…");
      const result = await postPendingOrBests();
      updateCloudChrome();
      renderGlobalHall();
      if (result.ok) {
        showToast(result.message || "Saved!");
        setTimeout(() => closeCloudSaveModal(), 700);
      } else {
        setModalStatus(result.message || "Could not save score");
      }
    } catch (err) {
      setModalStatus(err.message || "Username failed");
    }
  }

  async function shareLocalBestsToCloud() {
    const shareBtn = $("#btn-share-cloud");
    if (shareBtn) shareBtn.disabled = true;
    try {
      if (!window.ArcadeCloud?.isConfigured?.()) {
        showToast("Cloud not configured");
        return;
      }
      await window.ArcadeCloud.init();
      const items = collectShareableBests();
      if (!items.length) {
        showToast("No personal bests yet — play first");
        return;
      }

      const s = cloudState();
      if (s.signedIn && s.hasUsername) {
        showToast("Posting bests…");
        pendingSave = { batch: true };
        const result = await postAllBests();
        pendingSave = null;
        updateCloudChrome();
        renderGlobalHall();
        showToast(result.message || (result.ok ? "Posted" : "Nothing to post"));
        return;
      }

      // Need Google + maybe username — modal guides the rest
      openCloudSaveModal(
        {
          gameId: items[0].gameId,
          score: items[0].best,
          isHighScore: true,
          meta: { shared: true },
        },
        shareBtn
      );
      pendingSave = { batch: true };
      const summary = $("#cloud-save-summary");
      if (summary) {
        summary.textContent = `Post ${items.length} personal best${items.length === 1 ? "" : "s"} to the global board`;
      }
      const title = $("#cloud-save-title");
      if (title) title.textContent = "Post your bests?";
    } finally {
      if (shareBtn) shareBtn.disabled = false;
      updateCloudChrome();
    }
  }

  async function retryCloudConnect() {
    showToast("Retrying cloud…");
    const ok = await window.ArcadeCloud?.init?.();
    updateCloudChrome();
    renderGlobalHall();
    if (ok) showToast("Cloud connected");
    else showToast(window.ArcadeCloud?.getLastError?.() || "Still offline");
  }

  function offerCloudSaveAfterRun({ gameId, score, isHighScore, meta }) {
    if (!window.ArcadeCloud?.isConfigured?.()) return;
    const g = ArcadeScores.GAMES[gameId];
    if (!g) return;
    if (g.higherIsBetter && Number(score) <= 0 && gameId !== "tictactoe") return;

    const s = cloudState();

    // Signed-in: always sync progress + bests to Firebase (no Google CTA)
    if (s.signedIn) {
      setTimeout(() => {
        window.ArcadeCloud
          .saveRunToCloud?.(gameId, score, meta || {}, { isHighScore: !!isHighScore })
          .then((result) => {
            if (result?.ok === false && result.reason === "username-required") {
              openCloudSaveModal({ gameId, score, isHighScore, meta, setupOnly: false });
              return;
            }
            if (result?.ok) {
              const cloudAch = window.ArcadeAchievements?.unlock?.("cloud-post");
              if (cloudAch) notifyAchievements([cloudAch]);
              if (isHighScore || (gameId === "tictactoe" && meta?.result === "win")) {
                showToast(result.message || "☁️ Saved to your account");
              }
              updateCloudChrome();
              renderGlobalHall();
              paintAchievements();
              refreshHud();
            } else if (result?.message && result.reason !== "auth-required") {
              console.warn("[Arcade] cloud save after run", result.message);
            }
          })
          .catch((err) => console.warn("[Arcade] cloud save after run", err));
      }, 400);
      return;
    }

    // Guest: optional modal only on personal bests (or TTT wins).
    if (gameId === "reaction" && !(isHighScore && Number(score) > 0 && Number(score) <= 260)) {
      return;
    }
    const meaningful =
      isHighScore ||
      (gameId === "tictactoe" && meta?.result === "win");
    if (!meaningful) return;
    setTimeout(() => {
      if ($("#cloud-save-modal") && !$("#cloud-save-modal").hidden) return;
      openCloudSaveModal({ gameId, score, isHighScore, meta });
    }, 700);
  }

  function notifyAchievements(list) {
    if (!list?.length) return;
    for (const a of list) {
      // Celebrate cabinet unlocks tied to this achievement
      const unlocks = Object.entries(window.ArcadeAchievements?.UNLOCKS || {}).filter(
        ([, g]) => g.requireAchievement === a.id
      );
      const unlockedLabels = unlocks.map(([, game]) => game.label).filter(Boolean);
      showAchievementToast({
        ...a,
        detail: unlockedLabels.length
          ? `New cabinet${unlockedLabels.length === 1 ? "" : "s"}: ${unlockedLabels.join(", ")}`
          : a.blurb,
      });
    }
    paintAchievements();
    paintCabinetBests();
  }

  window.addEventListener("arcade:achievement-unlocked", (event) => {
    if (event.detail?.id) notifyAchievements([event.detail]);
  });

  window.addEventListener("arcade:achievement-save-error", (event) => {
    showToast(event.detail?.message);
  });

  window.addEventListener("arcade:score-save-error", (event) => {
    showToast(event.detail?.message);
  });

  window.addEventListener("arcade:daily-save-error", (event) => {
    showToast(event.detail?.message);
    paintDaily();
  });

  function paintAchievements() {
    const host = $("#achievements-list");
    const countEl = $("#achievements-count");
    if (!window.ArcadeAchievements) return;
    const items = window.ArcadeAchievements.list();
    const { have, total } = window.ArcadeAchievements.count();
    if (countEl) countEl.textContent = `${have} / ${total}`;
    if (!host) return;
    host.innerHTML = items
      .map(
        (a) => `
      <li class="ach-item${a.unlocked ? " is-unlocked" : ""}" title="${escapeHtml(a.blurb)}">
        <span class="ach-icon" aria-hidden="true">${a.icon}</span>
        <span class="ach-body">
          <strong>${escapeHtml(a.title)}</strong>
          <small>${escapeHtml(a.blurb)}</small>
        </span>
      </li>`
      )
      .join("");
  }

  function paintDaily() {
    const el = $("#daily-card");
    if (!el || !window.ArcadeDaily) return;
    const isUnlocked = (id) => !cabinetIsLocked(id);
    const ch = window.ArcadeDaily.playableChallenge
      ? window.ArcadeDaily.playableChallenge({ isUnlocked })
      : window.ArcadeDaily.challengeFor();
    const done = window.ArcadeDaily.isComplete();
    const target = window.ArcadeDaily.formatTarget(ch);
    const playGame = ch.playGame || ch.game;
    const playLabel = ch.playLabel || ch.label;
    el.classList.toggle("is-complete", !!done);
    const unlockLine = ch.locked && !done
      ? `<p class="daily-unlock mono">Unlocks at Lv ${escapeHtml(String(ch.unlockLevel))} · play ${escapeHtml(playLabel)}</p>`
      : "";
    const btnText = done ? "Play again" : ch.locked ? `Play ${playLabel}` : "Play challenge";
    const continueId = lastPlayableCabinet();
    const lastRun = lastRunShare;
    const lastFormatted = lastRun
      ? (window.ArcadeScores?.formatRun?.(lastRun.gameId, lastRun.score, lastRun)
        ?? window.ArcadeScores?.formatScore?.(lastRun.gameId, lastRun.score, lastRun)
        ?? String(lastRun.score))
      : "";
    const replayId = lastRun && GAME_SCRIPTS[lastRun.gameId] && !cabinetIsLocked(lastRun.gameId)
      ? lastRun.gameId
      : "";
    const replayLabel = replayId
      ? ArcadeScores.GAMES[replayId]?.label || lastRun.label || replayId
      : "";
    const destinations = window.ArcadeFavorites.uniqueDestinations([playGame, replayId, continueId]);
    const showReplay = destinations.indexOf(replayId) > 0;
    const replayBtn = showReplay
      ? `<button type="button" class="btn small ghost" id="btn-daily-replay" data-replay-game="${escapeHtml(replayId)}">Replay ${escapeHtml(replayLabel)}</button>`
      : "";
    const lastRunLine = lastRun
      ? `<p class="daily-last-run" id="daily-last-run"><span class="daily-last-run-copy">Last run · ${escapeHtml(lastRun.label)} · ${escapeHtml(lastFormatted)}${lastRun.isHighScore ? " · best" : ""}</span><button type="button" class="btn small ghost icon-control" id="btn-daily-share" aria-label="Share" data-tip="Share">${controlIcon("arrow-up-right")}</button>${replayBtn}</p>`
      : "";
    const showContinue = destinations.indexOf(continueId) > 0 && continueId !== replayId;
    const continueLabel = showContinue
      ? ArcadeScores.GAMES[continueId]?.label || continueId
      : "";
    const continueBtn = showContinue
      ? `<button type="button" class="btn small ghost" id="btn-daily-continue" data-continue-game="${escapeHtml(continueId)}">Continue ${escapeHtml(continueLabel)}</button>`
      : "";
    el.innerHTML = `
      <div class="daily-head">
        <p class="eyebrow">Daily challenge · SGT</p>
        <span class="daily-badge mono${done ? " is-done" : ""}" title="Resets at midnight Singapore time">${
          done ? "Done ✓" : escapeHtml(ch.day)
        }</span>
      </div>
      <p class="daily-task">
        <strong>${escapeHtml(ch.label)}</strong>
        <span>${escapeHtml(target)}</span>
      </p>
      ${unlockLine}
      ${lastRunLine}
      <div class="daily-actions">
        <button type="button" class="btn small primary" id="btn-daily-play" data-daily-game="${escapeHtml(playGame)}">
          ${escapeHtml(btnText)}
        </button>
        ${continueBtn}
      </div>
    `;
    $("#btn-daily-play")?.addEventListener("click", () => {
      const playId = $("#btn-daily-play")?.dataset.dailyGame || playGame;
      if (!cabinetIsLocked(playId)) {
        openGame(playId);
        return;
      }
      const fallback = window.ArcadeDaily.fallbackPlayable?.(isUnlocked) || "snake";
      if (!cabinetIsLocked(fallback)) {
        openGame(fallback);
        return;
      }
      showToast(cabinetLockMessage(ch.game) || "Cabinet locked — play free cabinets for XP first");
    });
    $("#btn-daily-continue")?.addEventListener("click", () => {
      const continuePlay = $("#btn-daily-continue")?.dataset.continueGame || continueId;
      if (continuePlay && !cabinetIsLocked(continuePlay)) {
        openGame(continuePlay);
        return;
      }
      paintDaily();
    });
    $("#btn-daily-share")?.addEventListener("click", () => {
      shareLastRun().catch(() => showToast("Share failed"));
    });
    $("#btn-daily-replay")?.addEventListener("click", () => {
      const replayPlay = $("#btn-daily-replay")?.dataset.replayGame || replayId;
      if (replayPlay && !cabinetIsLocked(replayPlay)) {
        openGame(replayPlay);
        return;
      }
      paintDaily();
    });
  }

  // ----- Navigation -----
  async function openGame(id) {
    if (!GAME_SCRIPTS[id]) return;
    // Always re-check level (never trust UI-only locks)
    if (cabinetIsLocked(id)) {
      await backToLobby();
      showToast(cabinetLockMessage(id) || "Cabinet locked");
      paintCabinetBests();
      return;
    }
    persistLastCabinet(id);
    window.ArcadeFavorites?.remember?.(id);
    paintQuickRow();
    // Re-activating the same game via hash is a no-op once mounted.
    if (activeGameId === id && activeGame && !playView.hidden) return;

    const requestToken = cabinetSession.begin();
    if (!requestToken) return;
    lastCabinet = document.querySelector(`[data-game="${id}"]`);

    try {
      releaseCabinetScreen();
      if (activeGame?.destroy) activeGame.destroy();
      activeGame = null;
      activeGameId = null;

      lobby.hidden = true;
      playView.hidden = false;
      if (achievementToastBusy) placeAchievementToast();
      playTitle.textContent = ArcadeScores.GAMES[id]?.label || id;
      gameMount.innerHTML = `<div class="game-loading" role="status" aria-live="polite"><span class="game-loading-spin" aria-hidden="true"></span><span>Loading cabinet…</span></div>`;

      const playSub = $("#play-lb-sub");
      if (playSub) playSub.textContent = ArcadeScores.GAMES[id]?.label || id;

      const game = await ensureGame(id);
      if (!cabinetSession.isCurrent(requestToken)) return;
      if (!game) {
        showToast("Game failed to load");
        backToLobby();
        return;
      }

      gameMount.innerHTML = "";
      const mountedGame = game.mount(gameMount, {
        onExit: backToLobby,
        onScore({ score, result, meta }) {
          const { isHighScore, xpGained } = ArcadeScores.submitScore(id, score, {
            result,
            ...meta,
          });
          refreshHud();
          let msg = `+${xpGained} XP`;
          if (isHighScore) msg = `🏆 New best! ${msg}`;
          showToast(msg);
          persistLastRun({
            gameId: id,
            score,
            isHighScore,
            label: ArcadeScores.GAMES[id]?.label || id,
            stats: ArcadeScores.getState().history[0]?.stats,
            headline: ArcadeScores.getState().history[0]?.headline,
            headlineKey: ArcadeScores.getState().history[0]?.headlineKey,
          });
          paintDaily();

          const unlocked = window.ArcadeAchievements?.evaluateAfterRun?.(id, score, {
            result,
            ...meta,
          });
          if (unlocked?.length) {
            setTimeout(() => notifyAchievements(unlocked), 900);
          }

          const daily = window.ArcadeDaily?.markAttempt?.(id, score, { result, ...meta });
          if (daily?.completed && daily.firstTime) {
            setTimeout(() => {
              showToast("📅 Daily challenge complete!");
              paintDaily();
              paintAchievements();
            }, 1200);
          }

          offerCloudSaveAfterRun({
            gameId: id,
            score,
            isHighScore,
            meta: { result, ...meta },
          });
        },
      });
      if (!cabinetSession.isCurrent(requestToken)) {
        mountedGame?.destroy?.();
        return;
      }
      activeGame = mountedGame;
      activeGameId = id;
      const ctrl = $("#play-controls");
      if (ctrl) ctrl.textContent = GAME_CONTROLS[id] || "Esc leaves the game.";
      renderPlayLeaderboard();
      lockActiveCabinetScreen();

      // hash for deep links
      if (location.hash !== `#play/${id}`) {
        location.hash = `play/${id}`;
      }
      window.scrollTo({ top: 0, behavior: "smooth" });
      // Move focus into the play chrome for keyboard users
      $("#btn-back")?.focus({ preventScroll: true });
    } catch (err) {
      if (!cabinetSession.isCurrent(requestToken)) return;
      console.error(err);
      showToast("Game failed to load");
      backToLobby();
    } finally {
      cabinetSession.finish(requestToken);
    }
  }

  async function backToLobby() {
    cabinetSession.cancel();
    await window.ArcadeGameScreen?.exitFullscreen?.(playView)?.catch?.(() => {});
    releaseCabinetScreen();
    if (activeGame?.destroy) activeGame.destroy();
    activeGame = null;
    activeGameId = null;
    gameMount.innerHTML = "";
    playView.hidden = true;
    lobby.hidden = false;
    if (achievementToastBusy) placeAchievementToast();
    if (location.hash) {
      history.replaceState(null, "", location.pathname + location.search);
    }
    refreshHud();
    paintDaily();
    updateCloudChrome();
    renderGlobalHall();
    // Restore focus to the cabinet that opened the game
    if (lastCabinet?.isConnected) {
      lastCabinet.focus({ preventScroll: true });
    }
  }

  function openLobbyDetails(id) {
    const details = document.getElementById(id);
    if (details) details.open = true;
    return details;
  }

  function scrollLobbyPanel(id) {
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function revealLobbyPanel(panelId, detailsId) {
    openLobbyDetails(detailsId);
    const scroll = () => scrollLobbyPanel(panelId);
    if (playView && !playView.hidden) Promise.resolve(backToLobby()).then(scroll);
    else scroll();
  }

  function routeFromHash() {
    const h = location.hash.replace(/^#/, "");
    if (h.startsWith("play/")) {
      const id = h.slice(5);
      if (GAME_SCRIPTS[id]) openGame(id);
      else backToLobby();
    } else if (h === "scores") {
      openLobbyDetails("scores-details");
      Promise.resolve(backToLobby()).then(() => scrollLobbyPanel("scores-panel"));
    } else if (h === "scores-panel" || h === "achievements-panel") {
      // Anchor hashes are not cabinet routes. Leave play/#lobby behavior as it was.
      openLobbyDetails(h === "scores-panel" ? "scores-details" : "achievements-details");
      if (!playView || playView.hidden) scrollLobbyPanel(h);
    } else {
      // stay lobby
    }
  }

  // Touch tooltips use explicit state so a synthetic sticky hover cannot keep them open.
  const lockAnnouncement = document.createElement("div");
  lockAnnouncement.className = "lock-announcement";
  lockAnnouncement.setAttribute("aria-live", "polite");
  document.body.appendChild(lockAnnouncement);
  let touchLockCard = null;
  document.addEventListener("keydown", () => {
    document.querySelectorAll(".touch-lock-tip").forEach((card) => card.classList.remove("touch-lock-tip"));
    touchLockCard = null;
  });
  document.addEventListener("pointerdown", (event) => {
    touchLockCard = event.pointerType === "touch" || event.pointerType === "pen"
      || window.matchMedia("(pointer: coarse)").matches
      ? event.target.closest(".cabinet.is-locked") : null;
    if (touchLockCard) touchLockCard.classList.add("touch-lock-tip");
    document.querySelectorAll(".show-lock-tip").forEach((card) => {
      if (card !== touchLockCard) card.classList.remove("show-lock-tip");
    });
    lockAnnouncement.textContent = "";
  });

  // ----- Bind UI -----
  $$("[data-game]").forEach((card) => {
    const id = card.dataset.game;
    // Prefetch only if unlocked (don’t warm locked bundles)
    const prefetch = () => {
      if (cabinetIsLocked(id)) return;
      if (!GAME_SCRIPTS[id]) return;
      (async () => {
        for (const dependency of GAME_DEPENDENCIES[id] || []) {
          await loadScript(dependency);
        }
        await loadScript(GAME_SCRIPTS[id]);
      })().catch(() => {});
    };
    card.addEventListener("pointerenter", prefetch, { once: true });
    card.addEventListener("focus", prefetch, { once: true });
    card.addEventListener("click", (e) => {
      if (cabinetIsLocked(id)) {
        e.preventDefault();
        e.stopPropagation();
        if (touchLockCard === card) {
          const showing = card.classList.toggle("show-lock-tip");
          lockAnnouncement.textContent = showing ? card.querySelector(".cab-lock")?.textContent || "" : "";
          touchLockCard = null;
        } else {
          showToast(cabinetLockMessage(id) || "Cabinet locked");
        }
        return;
      }
      openGame(id);
    });
    card.addEventListener("keydown", (e) => {
      if (e.defaultPrevented || e.isComposing || e.keyCode === 229 || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        if (cabinetIsLocked(id)) {
          showToast(cabinetLockMessage(id) || "Cabinet locked");
          return;
        }
        openGame(id);
      }
    });
  });

  $("#btn-back")?.addEventListener("click", backToLobby);
  $("#btn-share-run")?.addEventListener("click", () => {
    shareLastRun().catch(() => showToast("Share failed"));
  });

  const fullscreenButton = $("#btn-fullscreen");
  window.ArcadeGameScreen?.guardFullscreenGestures?.(playView);

  function syncFullscreenUi() {
    const active = window.ArcadeGameScreen?.isFullscreen?.(playView) || false;
    playView.classList.toggle("is-app-fullscreen", active);
    if (fullscreenButton) {
      fullscreenButton.hidden = !window.ArcadeGameScreen?.isFullscreenSupported?.(playView);
      fullscreenButton.setAttribute("aria-pressed", active ? "true" : "false");
      fullscreenButton.setAttribute("aria-label", active ? "Unlock game view" : "Lock game view");
      fullscreenButton.dataset.tip = fullscreenButton.getAttribute("aria-label");
      fullscreenButton.title = active
        ? "Unlock game view"
        : "Lock game view to prevent accidental scrolling";
    }
    lockActiveCabinetScreen();
    if (active) {
      suspendAchievementToastForFullscreen();
    } else {
      if (achievementToastBusy) placeAchievementToast();
      drainAchievementToast();
    }
  }

  fullscreenButton?.addEventListener("click", () => {
    const action = window.ArcadeGameScreen?.isFullscreen?.(playView)
      ? window.ArcadeGameScreen.exitFullscreen(playView)
      : window.ArcadeGameScreen?.enterFullscreen?.(playView);
    action?.catch?.(() => showToast("Game view unavailable"));
  });
  document.addEventListener("arcadegamescreenchange", syncFullscreenUi);
  syncFullscreenUi();

  function openHelp() {
    const m = $("#help-modal");
    showModalLayer(m, m?.querySelector("button[data-close-help]"), $("#btn-more"));
  }
  function closeHelp() {
    const m = $("#help-modal");
    hideModalLayer(m);
  }
  $("#btn-help")?.addEventListener("click", openHelp);
  $$("[data-close-help]").forEach((el) => el.addEventListener("click", closeHelp));

  // Escape: close modals first; otherwise return to lobby from a game.
  window.addEventListener("keydown", (e) => {
    if (e.defaultPrevented || e.isComposing || e.keyCode === 229 || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key !== "Escape") return;
    const help = $("#help-modal");
    if (help && !help.hidden) {
      e.preventDefault();
      closeHelp();
      return;
    }
    const modal = $("#cloud-save-modal");
    if (modal && !modal.hidden) {
      e.preventDefault();
      closeCloudSaveModal();
      return;
    }
    if (achievementToastBusy && !achievementToast?.hidden) {
      e.preventDefault();
      dismissAchievementToast();
      return;
    }
    if (playView?.hidden) return;
    if (window.ArcadeGameScreen?.isFullscreen?.(playView)) {
      e.preventDefault();
      window.ArcadeGameScreen.exitFullscreen(playView);
      return;
    }
    const tag = document.activeElement?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA") return;
    e.preventDefault();
    backToLobby();
  });

  // ? opens help when not typing
  window.addEventListener("keydown", (e) => {
    if (e.defaultPrevented || e.isComposing || e.keyCode === 229 || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key !== "?" && !(e.shiftKey && e.key === "/")) return;
    if (document.activeElement?.matches("input, textarea, select") || document.activeElement?.isContentEditable) return;
    e.preventDefault();
    openHelp();
  });

  $("#name-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const name = ArcadeScores.setPlayerName($("#name-input").value);
    refreshHud();
    showToast(`Player set: ${name}`);
  });

  $("#btn-export")?.addEventListener("click", async () => {
    const code = ArcadeScores.exportCode();
    try {
      await navigator.clipboard.writeText(code);
      showToast("Score code copied to clipboard");
    } catch {
      prompt("Copy your score code:", code);
    }
  });

  $("#btn-import")?.addEventListener("click", () => {
    const code = prompt("Paste a score code. This replaces local scores, XP, and history on this device.");
    if (!code) return;
    try {
      ArcadeScores.importCode(code);
      refreshHud();
      showToast("Scores imported");
    } catch {
      showToast("Invalid score code");
    }
  });

  $("#btn-device-backup")?.addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(window.ArcadeBackup.exportSnapshot(), null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "alparcade-device-backup.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    $("#device-backup-status").textContent = "Downloaded scores, favorites and control preferences.";
  });

  let deviceRestoreGeneration = 0;
  $("#btn-device-restore")?.addEventListener("click", () => $("#device-backup-file")?.click());
  $("#device-backup-file")?.addEventListener("change", async (event) => {
    const generation = ++deviceRestoreGeneration;
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const status = $("#device-backup-status");
    try {
      if (file.size > window.ArcadeBackup.MAX_BYTES) throw new Error("Backup must be under 1 MB");
      const text = await file.text();
      if (generation !== deviceRestoreGeneration) return;
      const parsed = window.ArcadeBackup.parseSnapshot(text);
      if (!confirm(`Replace local scores for ${parsed.scores.playerName}, ${parsed.favorites.favorites.length} favorites and control preferences? Cloud scores, achievements and daily progress stay as they are.`)) {
        status.textContent = "Restore cancelled. Nothing changed.";
        return;
      }
      const result = window.ArcadeBackup.restore(text);
      refreshHud();
      paintQuickRow();
      status.textContent = result.persistDenied
        ? "Restored for this visit. Browser storage is unavailable; keep your backup for next time."
        : "Restored scores, favorites and control preferences on this device.";
    } catch (error) {
      if (generation !== deviceRestoreGeneration) return;
      status.textContent = `Could not restore: ${error?.message || "invalid backup"}. Nothing changed.`;
    }
  });

  $("#btn-reset")?.addEventListener("click", async () => {
    const signedIn = !!window.ArcadeCloud?.getState?.()?.signedIn;
    const localMsg =
      "Factory reset this device?\n\n" +
      "• XP, personal bests, history\n" +
      "• Achievements\n" +
      "• Daily challenge progress";
    const cloudMsg = signedIn
      ? "\n\nYou are signed in — this will ALSO wipe your Firebase data:\n" +
        "• progress/{you}\n" +
        "• leaderboard scores for every game\n" +
        "(username is kept)"
      : "\n\nNot signed in — cloud data will not change. Sign in first if you also want Firebase wiped.";

    if (!confirm(localMsg + cloudMsg + "\n\nThis cannot be undone.")) return;
    if (signedIn && !confirm("Confirm: wipe LOCAL + Firebase account data from scratch?")) return;

    deviceRestoreGeneration += 1;
    try {
      showToast(signedIn ? "Wiping local + cloud…" : "Wiping local scores…");
      let resetMessage = signedIn ? "Clean slate — local + cloud wiped" : "Local scores wiped";
      if (signedIn && window.ArcadeCloud?.wipeAccountData) {
        const cloud = await window.ArcadeCloud.wipeAccountData({ keepUsername: true });
        if (cloud && cloud.ok === false) {
          console.warn("[reset] cloud wipe", cloud);
          resetMessage =
            "Cloud wipe incomplete: " + (cloud.errors?.[0] || cloud.message || "see console");
        } else if (cloud?.players === "keep-failed") {
          resetMessage = "Data wiped; username retention could not be confirmed";
        }
      }
      ArcadeScores.resetAll();
      window.ArcadeAchievements?.resetAll?.();
      window.ArcadeDaily?.resetAll?.();
      refreshHud();
      paintAchievements();
      paintDaily();
      paintCabinetBests();
      // Re-pull leaderboard so wiped rows disappear from the board view
      if (signedIn) {
        window.ArcadeCloud?.loadLeaderboard?.(window.ArcadeCloud.getState?.()?.leaderboardGame || null)
          ?.then(() => {
            renderGlobalHall?.();
            renderPlayLeaderboard?.();
          })
          ?.catch?.(() => {});
      }
      showToast(resetMessage);
    } catch (err) {
      console.warn(err);
      showToast("Reset failed: " + (err.message || "error"));
    }
  });

  $("#btn-share-cloud")?.addEventListener("click", () => {
    shareLocalBestsToCloud().catch((err) => {
      console.warn(err);
      showToast(`Share failed: ${err.message || "error"}`);
    });
  });

  $("#btn-cloud-copy")?.addEventListener("click", async () => {
    if (!cloudErrorLog.text) return;
    try {
      await navigator.clipboard.writeText(cloudErrorLog.text);
      showToast("Error copied");
    } catch {
      const details = $("#cloud-error-details");
      if (!details) return;
      const range = document.createRange();
      range.selectNodeContents(details);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      showToast("Error selected — copy it from the highlighted text");
    }
  });

  $("#btn-cloud-error-toggle")?.addEventListener("click", () => {
    if (!cloudErrorLog.message) return;
    cloudErrorLog.minimized = !cloudErrorLog.minimized;
    updateCloudChrome();
  });

  $("#btn-cloud-retry")?.addEventListener("click", () => {
    retryCloudConnect().catch((err) => {
      console.warn(err);
      showToast(`Retry failed: ${err.message || "error"}`);
    });
  });

  $("#btn-google-signin")?.addEventListener("click", async () => {
    try {
      await window.ArcadeCloud.init();
      await window.ArcadeCloud.signInWithGoogle();
      showToast("Syncing scores & achievements…");
      const sync = await window.ArcadeCloud.syncAccountProgress?.({ reason: "signin" });
      const s = cloudState();
      if (!s.hasUsername) {
        pendingSave = { setupOnly: true };
        openCloudSaveModal(
          {
            gameId: "snake",
            score: 0,
            isHighScore: false,
            meta: { setupOnly: true },
          },
          $("#btn-google-signin")
        );
        $("#cloud-save-title").textContent = "Choose a username";
        $("#cloud-save-summary").textContent = "This name appears on the global leaderboard.";
        $("#cloud-save-step-main").hidden = true;
        $("#cloud-save-step-username").hidden = false;
        const input = $("#cloud-username-input");
        if (input) {
          input.value = window.ArcadeCloud.suggestUsername() || "";
          input.focus();
        }
      } else {
        showToast(
          sync?.ok
            ? `Signed in as ${s.displayName} · progress synced`
            : `Signed in as ${s.displayName}`
        );
      }
      updateCloudChrome();
      refreshHud();
      paintAchievements();
      renderGlobalHall();
    } catch (err) {
      showToast(err.message || "Sign-in failed");
    }
  });

  $("#btn-google-signout")?.addEventListener("click", async () => {
    try {
      await window.ArcadeCloud.signOut();
      showToast("Signed out");
      updateCloudChrome();
    } catch (err) {
      showToast(err.message || "Sign out failed");
    }
  });

  $$("#lb-filters [data-lb-game]").forEach((chip) => {
    chip.addEventListener("click", () => {
      setScoreboardFilter(chip.dataset.lbGame || "all");
    });
  });

  $("#btn-cloud-save-go")?.addEventListener("click", () => {
    handleCloudSaveGo().catch((err) => showToast(err.message || "Failed"));
  });
  $("#btn-cloud-save-skip")?.addEventListener("click", () => closeCloudSaveModal());
  $("#btn-cloud-username-save")?.addEventListener("click", () => {
    // Username-only setup (no score)
    if (pendingSave?.setupOnly) {
      const name = $("#cloud-username-input")?.value || "";
      window.ArcadeCloud
        .setUsername(name)
        .then(() => {
          showToast("Username saved");
          closeCloudSaveModal();
          updateCloudChrome();
          refreshHud();
        })
        .catch((err) => setModalStatus(err.message || "Failed"));
      return;
    }
    handleUsernameSave().catch((err) => setModalStatus(err.message || "Failed"));
  });
  $$("#cloud-save-modal [data-close-modal]").forEach((el) => {
    el.addEventListener("click", () => closeCloudSaveModal());
  });

  // year + deploy version
  const y = $("#year");
  if (y) y.textContent = String(new Date().getFullYear());
  const ver = $("#site-version");
  if (ver && window.SITE_VERSION) {
    ver.textContent = `v${window.SITE_VERSION.id} · ${window.SITE_VERSION.repo}`;
  }

  // ----- Fun facts deck -----
  const FUN_FACTS = [
    "⚡ I once ate ~1kg of salmon at one go.",
    "♟ AlphaGo & AlphaStar pulled me into AI research.",
    "🎮 Strategy roots: Dota 2, StarCraft II, and chess.",
    "🛂 As an HTX intern I staged threat items at real checkpoints for CV data.",
    "🤖 I automate the boring stuff — including PowerPoint generation.",
    "📚 I keep an open vault for Seeking Biblical Truth.",
    "🎓 NTU Computer Science, class of 2024.",
    "🔬 Now: AI Research Engineer @ Panasonic R&D, Singapore.",
    "🧠 Day job energy: computer vision, NLP, production ML.",
    "🇸🇬 Based in Singapore · still trying not to drown in CS work.",
    "🍣 Click me enough times and the whole arcade goes salmon-mode.",
  ];

  const factText = $("#fun-fact-text");
  const factCounter = $("#fun-facts-counter");
  const factCard = $("#fun-fact-card");
  const factHint = $("#fun-facts-hint");
  let factIndex = 0;
  let factClicks = 0;
  const seenFacts = new Set([0]);

  function showFact(i, { animate = true } = {}) {
    if (!factText) return;
    factIndex = ((i % FUN_FACTS.length) + FUN_FACTS.length) % FUN_FACTS.length;
    seenFacts.add(factIndex);
    if (animate && factCard) {
      factCard.classList.remove("flip");
      void factCard.offsetWidth;
      factCard.classList.add("flip");
    }
    factText.textContent = FUN_FACTS[factIndex];
    if (factCounter) {
      factCounter.textContent = `${factIndex + 1} / ${FUN_FACTS.length}`;
    }
    if (factHint) {
      factHint.textContent = `Collected ${seenFacts.size} / ${FUN_FACTS.length} lore cards`;
    }
  }

  function maybeSalmonUnlock() {
    if (factClicks >= 5 && !document.body.classList.contains("salmon-mode")) {
      document.body.classList.add("salmon-mode");
      showToast("🍣 SALMON MODE unlocked");
      window.ArcadeSFX?.levelUp?.();
      const ach = window.ArcadeAchievements?.unlock?.("salmon");
      if (ach) setTimeout(() => notifyAchievements([ach]), 500);
    }
  }

  function nextFact(delta = 1) {
    factClicks += 1;
    showFact(factIndex + delta);
    window.ArcadeSFX?.click?.();
    maybeSalmonUnlock();
  }

  factCard?.addEventListener("click", () => nextFact(1));
  factCard?.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      nextFact(1);
    }
  });
  $("#fun-fact-next")?.addEventListener("click", () => nextFact(1));
  $("#fun-fact-prev")?.addEventListener("click", () => nextFact(-1));
  $("#fun-fact-shuffle")?.addEventListener("click", () => {
    let n = factIndex;
    if (FUN_FACTS.length > 1) {
      while (n === factIndex) n = Math.floor(Math.random() * FUN_FACTS.length);
    }
    factClicks += 1;
    showFact(n);
    window.ArcadeSFX?.flip?.() || window.ArcadeSFX?.click?.();
    maybeSalmonUnlock();
  });
  showFact(0, { animate: false });

  // portfolio link already in HTML
  $$("[data-portfolio]").forEach((a) => {
    a.href = PORTFOLIO_URL;
  });

  // Brand returns to lobby (also clears an open game)
  $("#brand-home")?.addEventListener("click", (e) => {
    e.preventDefault();
    if (!playView.hidden) backToLobby();
    else window.scrollTo({ top: 0, behavior: "smooth" });
  });

  // Header anchors open the folded lobby sections. preventDefault keeps
  // #scores-panel / #achievements-panel from being treated as routes.
  $$('.top-nav a[href="#scores-panel"], .top-nav a[href="#achievements-panel"]').forEach((link) => {
    link.addEventListener("click", (event) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }
      event.preventDefault();
      if (link.getAttribute("href") === "#scores-panel") {
        revealLobbyPanel("scores-panel", "scores-details");
      } else {
        revealLobbyPanel("achievements-panel", "achievements-details");
      }
    });
  });

  // mute toggle
  function syncMuteButtons() {
    const muted = window.ArcadeSFX?.isMuted?.() ?? false;
    $$(".mute-btn").forEach((btn) => {
      btn.innerHTML = controlIcon(muted ? "volume-off" : "volume");
      btn.setAttribute("aria-pressed", muted ? "true" : "false");
      btn.title = muted ? UNMUTE_SFX_TITLE : MUTE_SFX_TITLE;
      btn.setAttribute("aria-label", muted ? "Unmute game SFX" : "Mute game SFX");
      btn.dataset.tip = btn.getAttribute("aria-label");
    });
  }
  $$(".mute-btn, #btn-mute, #btn-mute-play").forEach((btn) => {
    btn.addEventListener("click", () => {
      window.ArcadeSFX?.toggleMute?.();
      window.ArcadeSFX?.unlock?.();
      if (!window.ArcadeSFX?.isMuted?.()) window.ArcadeSFX?.click?.();
      syncMuteButtons();
    });
  });
  // unlock Web Audio only after a real gesture (avoids AudioContext console noise)
  const unlockOnce = () => {
    window.ArcadeSFX?.unlock?.();
    window.removeEventListener("pointerdown", unlockOnce);
    window.removeEventListener("keydown", unlockOnce);
    window.removeEventListener("touchstart", unlockOnce);
  };
  window.addEventListener("pointerdown", unlockOnce, { passive: true });
  window.addEventListener("keydown", unlockOnce);
  window.addEventListener("touchstart", unlockOnce, { passive: true });
  syncMuteButtons();

  // Hide the sticky header while scrolling down; restore it on scroll up / near top.
  (function bindAutoHideHeader() {
    const bar = document.querySelector(".topbar");
    if (!bar) return;
    let lastY = window.scrollY || 0;
    let ticking = false;

    function apply() {
      ticking = false;
      const y = window.scrollY || 0;
      const delta = y - lastY;
      if (y <= 16 || delta < 0 || bar.matches(":focus-within")) {
        bar.classList.remove("is-scroll-hidden");
      } else if (delta > 0 && y > bar.offsetHeight) {
        bar.classList.add("is-scroll-hidden");
      }
      lastY = y;
    }

    window.addEventListener(
      "scroll",
      () => {
        if (!ticking) {
          ticking = true;
          requestAnimationFrame(apply);
        }
      },
      { passive: true }
    );
    bar.addEventListener("focusin", () => bar.classList.remove("is-scroll-hidden"));
  })();

  $$("[data-game]").forEach((card) => {
    card.addEventListener("pointerdown", () => {
      window.ArcadeSFX?.unlock?.();
      window.ArcadeSFX?.click?.();
    });
  });

  window.addEventListener("hashchange", routeFromHash);
  refreshHud();
  paintAchievements();
  paintDaily();
  let displayedDailyDay = window.ArcadeDaily?.challengeFor?.().day;
  function refreshDailyDate() {
    const day = window.ArcadeDaily?.challengeFor?.().day;
    if (day === displayedDailyDay) return;
    displayedDailyDay = day;
    paintDaily();
  }
  window.setInterval(refreshDailyDate, 60000);
  window.addEventListener("focus", refreshDailyDate);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) refreshDailyDate();
  });

  // Native disclosures retain keyboard activation and expose their current state.
  document.querySelectorAll("details > summary.icon-control").forEach((summary) => {
    const details = summary.parentElement;
    const sync = () => summary.setAttribute("aria-expanded", String(details.open));
    details.addEventListener("toggle", sync);
    sync();
  });

  // Delegation also covers controls generated by the daily recap.
  const tipTimers = new WeakMap();
  let pressTimer;
  function positionControlTip(control) {
    const rect = control.getBoundingClientRect();
    // Leave room for the widest tooltip, relative to its control so scrolling
    // and ancestors that establish containing blocks cannot displace it.
    const maxWidth = Math.min(16 * parseFloat(getComputedStyle(document.documentElement).fontSize), window.innerWidth - 16);
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - maxWidth - 8));
    control.style.setProperty("--tip-x", `${left - rect.left}px`);
    control.style.setProperty("--tip-y", rect.bottom > window.innerHeight - 70 ? "-65px" : "calc(100% + 5px)");
  }
  ["pointerover", "focusin"].forEach((type) => {
    document.addEventListener(type, (event) => {
      const control = event.target.closest?.(".icon-control[data-tip]");
      if (control) positionControlTip(control);
    });
  });
  function showTouchTip(control) {
    if (control.hasAttribute("aria-haspopup") && control.getAttribute("aria-expanded") === "true") {
      clearTimeout(tipTimers.get(control));
      control.classList.remove("is-tip-visible");
      return;
    }
    positionControlTip(control);
    clearTimeout(tipTimers.get(control));
    control.classList.add("is-tip-visible");
    tipTimers.set(control, setTimeout(() => control.classList.remove("is-tip-visible"), 1500));
  }
  document.addEventListener("pointerdown", (event) => {
    clearTimeout(pressTimer);
    const control = event.target.closest?.(".icon-control[data-tip]");
    if (!control || !window.matchMedia("(hover: none)").matches) return;
    pressTimer = setTimeout(() => showTouchTip(control), 500);
  });
  ["pointerup", "pointercancel", "pointermove"].forEach((type) => {
    document.addEventListener(type, () => clearTimeout(pressTimer));
  });
  document.addEventListener("click", (event) => {
    const control = event.target.closest?.(".icon-control[data-tip]");
    if (control && window.matchMedia("(hover: none)").matches) showTouchTip(control);
  });

  routeFromHash();

  // Cloud init — read-only leaderboards without forcing Google sign-in
  function bootCloud() {
    if (!window.ArcadeCloud) {
      rememberCloudError(
        "Cloud module failed to load — hard-refresh (Ctrl+Shift+R)",
        "cloud-module"
      );
      updateCloudChrome();
      return;
    }
    window.ArcadeCloud.onChange?.(() => {
      renderGlobalHall();
      updateCloudChrome();
    });
    updateCloudChrome();

    let attempts = 0;
    const tryInit = () => {
      attempts += 1;
      if (typeof firebase === "undefined" && window.ArcadeCloud.isConfigured?.()) {
        if (attempts < 40) {
          setTimeout(tryInit, 100);
          return;
        }
        showToast("Firebase SDK failed to load");
        rememberCloudError(
          "Firebase SDK failed to load — check the connection, then retry.",
          "firebase-sdk"
        );
        updateCloudChrome();
        return;
      }
      window.ArcadeCloud.init?.().then((ok) => {
        refreshHud();
        updateCloudChrome();
        renderGlobalHall();
        if (ok) {
          console.info("[Arcade] cloud ready (Google only for writes)", window.ArcadeCloud.getDiagnostics?.());
        } else if (window.ArcadeCloud.isConfigured?.()) {
          const err = window.ArcadeCloud.getLastError?.() || "unknown";
          console.warn("[Arcade] cloud init failed", err, window.ArcadeCloud.getDiagnostics?.());
        }
      });
    };
    tryInit();
  }
  bootCloud();
})();
