import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { inspect } from "node:util";
import vm from "node:vm";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const source = readFileSync(join(root, "js/services/cloud-scores.js"), "utf8");

function loadCloud({
  player,
  fail = [],
  missing = [],
  profileDeleteFails = false,
  profileKeepFails = false,
  progressDeleteFails = false,
  progressSetFails = false,
  existingScores = [],
  scoreDeleteFails = [],
  scoreSetFails = [],
} = {}) {
  const hooks = {};
  const calls = [];
  const writes = [];
  const configured = player !== undefined || profileDeleteFails || profileKeepFails || progressDeleteFails ||
    progressSetFails || existingScores.length || scoreDeleteFails.length || scoreSetFails.length;
  const global = configured
    ? {
        ARCADE_FIREBASE_CONFIG: { enabled: true, apiKey: "test-key", projectId: "test-project" },
      }
    : {};
  for (const [domain, api] of [
    ["scores", "ArcadeScores"],
    ["achievements", "ArcadeAchievements"],
    ["daily", "ArcadeDaily"],
  ]) {
    if (missing.includes(domain)) continue;
    global[api] = {
      resetAll() {
        calls.push(domain);
        if (fail.includes(domain)) throw new Error(`${domain} storage denied`);
      },
    };
  }
  if (global.ArcadeScores) {
    global.ArcadeScores.getState = () => ({ playerName: "Tester", highScores: {} });
  }
  const diagnostics = [];
  const capture = (...args) => diagnostics.push(inspect(args, { depth: null }));
  const context = { window: global, console: { log: capture, warn: capture, error: capture } };
  if (configured) {
    const storage = new Map();
    context.localStorage = {
      getItem: (key) => storage.get(key),
      setItem: (key, value) => storage.set(key, value),
      removeItem: (key) => storage.delete(key),
    };
    for (const file of ["js/core/scores.js", "js/features/achievements.js"]) {
      vm.runInNewContext(readFileSync(join(root, file), "utf8"), context);
    }
    global.ArcadeScores.setPlayerName("Tester");
    context.firebase = fakeFirebase({
      hooks,
      player,
      calls,
      writes,
      profileDeleteFails,
      profileKeepFails,
      progressDeleteFails,
      progressSetFails,
      existingScores,
      scoreDeleteFails,
      scoreSetFails,
    });
  }
  vm.runInNewContext(source, context);
  return { cloud: global.ArcadeCloud, calls, writes, diagnostics, hooks,
    scores: global.ArcadeScores, badges: global.ArcadeAchievements, auth: context.firebase?.auth() };
}

function fakeFirebase({
  hooks,
  player = { username: "Tester" },
  calls,
  writes,
  profileDeleteFails = false,
  profileKeepFails = false,
  progressDeleteFails = false,
  progressSetFails = false,
  existingScores = [],
  scoreDeleteFails = [],
  scoreSetFails = [],
}) {
  const liveUser = {
    uid: "user-1",
    email: "tester@example.com",
    providerData: [{ providerId: "google.com" }],
    async getIdToken() {
      calls.push("token");
      hooks.token?.();
      return "token";
    },
  };
  const auth = { currentUser: liveUser, onAuthStateChanged() {} };
  const db = {
    async runTransaction(callback) {
      calls.push("transaction");
      const pending = [];
      const result = await callback({
        get(ref) {
          assert.equal(pending.length, 0, "all reads must precede writes");
          return ref.get();
        },
        set(ref, data, options) {
          pending.push(() => ref.set(data, options));
        },
      });
      if (hooks.retry?.()) return db.runTransaction(callback);
      if (hooks.reject) throw new Error("transaction denied");
      for (const commit of pending) await commit();
      hooks.committed?.();
      return result;
    },
    collection(collection) {
      return {
        doc(id) {
          return {
            async get() {
              calls.push(`get:${collection}/${id}`);
              if (collection === "progress") {
                const snapshot = structuredClone(hooks.progress);
                hooks.readProgress?.();
                return { exists: !!snapshot, data: () => snapshot };
              }
              if (collection === "scores") hooks.readScore?.();
              if (collection === "players") {
                return { exists: !!player, data: () => ({ ...player }) };
              }
              return {
                exists: collection === "scores" && existingScores.includes(id),
                data: () => ({}),
              };
            },
            async set(data, options) {
              writes.push({ collection, id, data: structuredClone(data), options });
              calls.push(`set:${collection}/${id}`);
              if (collection === "players" && profileKeepFails) {
                throw new Error(`profile keep denied for ${liveUser.uid} ${liveUser.email}`);
              }
              if (collection === "progress" && progressSetFails) {
                throw new Error("progress zero denied");
              }
              if (collection === "scores" && scoreSetFails.includes(id)) {
                throw new Error("score zero denied");
              }
              if (collection === "progress") {
                hooks.progress = { ...(options?.merge ? hooks.progress : {}), ...structuredClone(data) };
              }
              if (collection === "players" && player) Object.assign(player, data);
            },
            async delete() {
              calls.push(`delete:${collection}/${id}`);
              if (collection === "players" && profileDeleteFails) {
                throw new Error("profile delete denied");
              }
              if (collection === "progress" && progressDeleteFails) {
                throw new Error("progress delete denied");
              }
              if (collection === "scores" && scoreDeleteFails.includes(id)) {
                throw new Error("score delete denied");
              }
            },
          };
        },
        limit() {
          return {
            onSnapshot() {
              return () => {};
            },
          };
        },
      };
    },
  };
  return {
    apps: [{}],
    firestore: () => db,
    auth: () => auth,
  };
}

{
  const { cloud, calls } = loadCloud();
  const result = await cloud.factoryReset({ cloud: false });
  assert.equal(result.ok, true, "factory reset succeeds when every local domain resets");
  assert.equal(result.local, true, "factory reset truthfully reports complete local deletion");
  assert.deepEqual(
    JSON.parse(JSON.stringify(result.localResults)),
    { scores: "reset", achievements: "reset", daily: "reset" },
    "factory reset reports every cleared local domain",
  );
  assert.deepEqual(calls, ["scores", "achievements", "daily"], "all local domains are attempted");
}

{
  const { cloud, calls } = loadCloud({ fail: ["achievements"] });
  const result = await cloud.factoryReset({ cloud: false });
  assert.equal(result.ok, false, "a denied local reset makes the overall reset fail");
  assert.equal(result.local, false, "a denied local reset is not reported as successful");
  assert.equal(result.localResults.achievements, "failed", "the denied domain is named");
  assert.match(result.localErrors.join(" "), /achievements/i, "the local failure is actionable");
  assert.deepEqual(calls, ["scores", "achievements", "daily"], "later local domains still reset after one failure");
}

{
  const { cloud } = loadCloud({ missing: ["daily"] });
  const result = await cloud.factoryReset({ cloud: false });
  assert.equal(result.ok, false, "an unavailable local reset domain fails closed");
  assert.equal(result.local, false, "an unavailable domain cannot claim complete local deletion");
  assert.equal(result.localResults.daily, "unavailable", "the unavailable domain is explicit");
}

{
  const { cloud, calls } = loadCloud({ profileDeleteFails: true });
  assert.equal(await cloud.init(), true, "configured cloud fixture initializes");
  const result = await cloud.wipeAccountData({ wipeProfile: true });
  assert.equal(result.players, "failed", "a denied requested profile deletion is named");
  assert.equal(result.ok, false, "a denied requested profile deletion makes the cloud wipe fail");
  assert.match(result.errors.join(" "), /players/i, "the profile deletion failure is actionable");
  assert.ok(calls.includes("delete:players/user-1"), "the requested profile delete is attempted");
  const combined = await cloud.factoryReset({ wipeProfile: true });
  assert.equal(combined.local, true, "successful local deletion remains distinct from cloud failure");
  assert.equal(combined.cloud.players, "failed", "factory reset retains the exact cloud profile outcome");
  assert.equal(combined.ok, false, "factory reset propagates the failed requested cloud deletion");
}

{
  const { cloud, calls } = loadCloud({ profileKeepFails: true });
  assert.equal(await cloud.init(), true, "configured retention fixture initializes");
  const result = await cloud.wipeAccountData();
  assert.equal(result.players, "keep-failed", "a denied username-retention write is distinct from a skip");
  assert.equal(result.ok, true, "username retention does not redefine successful account-data deletion");
  assert.equal(result.errors.length, 0, "a retention problem is not reported as deletion failure");
  assert.match(result.warnings.join(" "), /players/i, "the retention failure remains actionable");
  assert.ok(calls.includes("set:players/user-1"), "the default username-retention write is attempted");

  const skipped = await cloud.wipeAccountData({ keepUsername: false });
  assert.equal(skipped.players, "skipped", "an explicitly disabled keep operation is an intentional skip");
  assert.equal(skipped.warnings.length, 0, "an intentional skip has no retention warning");
}

{
  const scoreId = "user-1_snake";
  const { cloud, calls, writes } = loadCloud({
    progressDeleteFails: true,
    existingScores: [scoreId],
    scoreDeleteFails: [scoreId],
  });
  assert.equal(await cloud.init(), true, "delete-fallback fixture initializes");
  const result = await cloud.wipeAccountData();
  assert.equal(result.ok, true, "successful zero-overwrites complete the cloud wipe");
  assert.equal(result.progress, "zeroed", "denied progress deletion falls back to an empty snapshot");
  assert.equal(result.scores.snake, "zeroed", "denied public-score deletion falls back to a zero row");
  assert.equal(result.scores.reaction, "absent", "missing public-score rows remain explicit no-ops");
  assert.ok(calls.includes("set:progress/user-1"), "progress fallback write is attempted");
  assert.ok(calls.includes(`set:scores/${scoreId}`), "public-score fallback write is attempted");
  const progressWrite = writes.findLast((write) => write.collection === "progress");
  const scoreWrite = writes.find((write) => write.id === scoreId);
  assert.equal(progressWrite.data.xp, 0, "progress fallback removes retained XP");
  assert.deepEqual(progressWrite.data.highScores, {}, "progress fallback removes retained bests");
  assert.equal(scoreWrite.data.score, 0, "public-score fallback removes the retained score");
  assert.equal(scoreWrite.data.arcadePoints, 0, "public-score fallback removes retained arcade points");
}

{
  const scoreId = "user-1_snake";
  const { cloud } = loadCloud({
    progressDeleteFails: true,
    progressSetFails: true,
    existingScores: [scoreId],
    scoreDeleteFails: [scoreId],
    scoreSetFails: [scoreId],
  });
  assert.equal(await cloud.init(), true, "failed-fallback fixture initializes");
  const result = await cloud.wipeAccountData();
  assert.equal(result.ok, false, "denied zero-overwrites make the cloud wipe fail closed");
  assert.equal(result.progress, "failed", "failed progress replacement is explicit");
  assert.equal(result.scores.snake, "failed", "failed public-score replacement is explicit");
  assert.match(result.errors.join(" "), /progress/i, "progress replacement failure is actionable");
  assert.match(result.errors.join(" "), /snake/i, "public-score replacement failure is actionable");
}

console.log("Cloud factory-reset honesty contracts passed (46 assertions).");

function assertPrivateWrites({ writes, diagnostics }, operation) {
  const players = writes.filter(({ collection }) => collection === "players");
  assert.equal(players.length, 1, operation);
  assert.equal(players[0].id, "user-1");
  assert.equal(players[0].options?.merge, true);
  assert.equal(players[0].data.username, "Tester");
  assert.equal(typeof players[0].data.updatedAt, "number");
  for (const { data } of writes) {
    assert.doesNotMatch(JSON.stringify(data), /"email":|tester@example\.com/i, operation);
  }
  assert.doesNotMatch(diagnostics.join("\n"), /tester@example\.com|user-1/i, operation);
}

{
  // Boot provisions a username when the signed-in user has no player document.
  const fixture = loadCloud({ player: null });
  assert.equal(await fixture.cloud.init(), true);
  assertPrivateWrites(fixture, "create username");
  assert.equal(fixture.cloud.getState().email, "tester@example.com");
}

{
  // Normalizing a legacy name forces writeProgress to sync the player document.
  const player = { username: " Tester ", email: "legacy@example.com" };
  const fixture = loadCloud({ player });
  assert.equal(await fixture.cloud.init(), true);
  assertPrivateWrites(fixture, "sync profile");
  assert.equal(player.email, "legacy@example.com");
  assert.equal(fixture.cloud.getState().profile.email, "tester@example.com");
}

{
  const scoreId = "user-1_snake";
  const fixture = loadCloud({
    player: { username: "Tester" },
    existingScores: [scoreId],
    scoreDeleteFails: [scoreId],
  });
  assert.equal(await fixture.cloud.init(), true);
  const state = fixture.cloud.getState();
  assert.equal(state.email, "tester@example.com");
  assert.equal(state.profile.email, state.email);
  assert.equal(fixture.writes.some(({ collection }) => collection === "players"), false);
  assert.equal((await fixture.cloud.wipeAccountData()).players, "kept");
  assert.ok(fixture.writes.some(({ collection, data }) => collection === "players" && data.wipedAt));
  assert.ok(fixture.writes.some(({ collection }) => collection === "scores"));
  assertPrivateWrites(fixture, "wipe and retain username");
}

{
  const player = { username: "Tester", email: "legacy@example.com" };
  const { cloud } = loadCloud({ player });
  assert.equal(await cloud.init(), true);
  assert.equal(cloud.getState().profile.email, "tester@example.com");
  assert.equal(player.email, "legacy@example.com");
}

{
  const fixture = loadCloud({ profileKeepFails: true });
  assert.equal(await fixture.cloud.init(), true);
  await assert.rejects(fixture.cloud.setUsername("Tester"), /profile keep denied/);
  assert.match(fixture.diagnostics.join("\n"), /setUsername failed/);
  assertPrivateWrites(fixture, "failed username write");
}

console.log("Cloud profile privacy contracts passed.");

async function signedInFixture() {
  const fixture = loadCloud({ player: { username: "Tester" } });
  assert.equal(await fixture.cloud.init(), true);
  fixture.writes.length = 0;
  fixture.calls.length = 0;
  return fixture;
}

function remoteProgress() {
  return {
    xp: 500, gamesPlayed: 30, email: "legacy@example.com",
    highScores: { snake: { best: 200 }, reaction: { best: 190 } },
    achievements: { "snake-150": 20, "first-run": 5 },
  };
}

for (const best of [50, 300]) {
  const { cloud, scores, badges, hooks, writes, calls } = await signedInFixture();
  scores.mergeHighScores({ snake: { best }, reaction: { best: 250 } }, { xp: 100, gamesPlayed: 4 });
  badges.mergeUnlocked({ "first-run": 10, "snake-50": 15 });
  hooks.progress = remoteProgress();
  assert.equal((await cloud.saveRunToCloud("snake", best)).ok, true);
  for (const state of [hooks.progress, scores.getState()]) {
    assert.equal(state.xp, 500);
    assert.equal(state.gamesPlayed, 30);
    assert.equal(state.highScores.snake.best, Math.max(200, best));
    assert.equal(state.highScores.reaction.best, 190);
  }
  for (const map of [hooks.progress.achievements, badges.getUnlockedMap()]) {
    assert.deepEqual({ ...map }, { "first-run": 5, "snake-50": 15, "snake-150": 20 });
  }
  assert.equal(hooks.progress.email, "legacy@example.com");
  assert.ok(calls.includes("transaction"));
  for (const { data } of writes) assert.doesNotMatch(JSON.stringify(data), /"email":|@example/i);
}

{
  const { cloud, scores, hooks, calls } = await signedInFixture();
  hooks.progress = remoteProgress();
  hooks.readProgress = () => {
    hooks.progress.xp = 900;
    hooks.progress.highScores.snake.best = 400;
  };
  assert.equal((await cloud.syncAccountProgress()).ok, true);
  assert.equal(hooks.progress.xp, 900);
  assert.equal(scores.getState().highScores.snake.best, 400);
  assert.ok(calls.includes("transaction"));
}

{
  const { cloud, scores, hooks, badges } = await signedInFixture();
  hooks.progress = remoteProgress();
  hooks.retry = () => {
    hooks.retry = null;
    assert.equal(scores.getState().xp, 0);
    hooks.progress.xp = 700;
    return true;
  };
  hooks.committed = () => {
    scores.mergeHighScores({ snake: { best: 600 } }, { gamesPlayed: 45 });
    badges.mergeUnlocked({ "ttt-win": 40 });
  };
  assert.equal((await cloud.saveRunToCloud("snake", 50)).ok, true);
  assert.equal(hooks.progress.xp, 700);
  assert.equal(scores.getState().xp, 700);
  assert.equal(scores.getState().gamesPlayed, 45);
  assert.equal(scores.getState().highScores.snake.best, 600);
  assert.equal(badges.getUnlockedMap()["ttt-win"], 40);
}

{
  const { cloud, hooks, auth, writes } = await signedInFixture();
  hooks.readScore = () => { auth.currentUser = { ...auth.currentUser, uid: "user-2" }; };
  assert.equal((await cloud.saveRunToCloud("snake", 50)).ok, false);
  assert.deepEqual(writes, []);
}

{
  const { cloud, hooks, auth, writes } = loadCloud({ player: null });
  hooks.token = () => { auth.currentUser = null; };
  await cloud.init();
  assert.deepEqual(writes, [], "sign-out during username provisioning prevents all writes");
}

{
  const { cloud, scores, hooks, auth, writes } = await signedInFixture();
  hooks.progress = remoteProgress();
  hooks.committed = () => { auth.currentUser = null; };
  assert.equal((await cloud.syncAccountProgress()).ok, false);
  assert.deepEqual(writes.map(({ collection }) => collection), ["progress"]);
  assert.equal(scores.getState().xp, 0, "do not import after an account change at commit");
}

for (const failure of ["sign-out", "denied"]) {
  const { cloud, hooks, scores, auth, writes } = await signedInFixture();
  hooks.progress = remoteProgress();
  let reads = 0;
  hooks.readProgress = () => {
    if (++reads === 2 && failure === "sign-out") auth.currentUser = null;
  };
  hooks.reject = failure === "denied";
  assert.equal((await cloud.syncAccountProgress()).ok, false);
  assert.deepEqual(writes, []);
  assert.equal(scores.getState().xp, 0);
}

{
  const { cloud, diagnostics } = await signedInFixture();
  await cloud.probeWrite();
  assert.match(diagnostics.join("\n"), /probe diagnostics/);
  assert.doesNotMatch(diagnostics.join("\n"), /email|uid|expectedDocExample|tester@example|user-1/i);
}

console.log("Cloud transactional progress and probe privacy contracts passed.");
