// Talks to the /api/runs/* and /api/leaderboard Cloudflare Pages Functions
// (see functions/). Strictly additive: every call is wrapped so a network
// failure or unreachable API degrades silently — the game must play
// identically to how it always has if the backend is ever down.
//
// What the board shows is decided by the server, which replays the logged
// actions with its own copy of the game (js/replay.js, functions/_shared/sim.js).
// The numbers sent along are only a claim.
(function () {
  // One per game played. Each finishes its own business with the server even
  // if the player has already started the next one.
  //   secret: identifies it   have: how much of the action log is confirmed
  //   queue: deliveries, strictly one after another   checking: replay loop
  let current = null;
  let finished = null; // the run a name would go to

  const CHECK_AHEAD_FROM = 10; // sprints: long runs are checked while they are played
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  function post(path, body) {
    return fetch(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body || {})
    }).then((r) => r.json());
  }

  async function runStart(onSeed) {
    const run = { secret: null, have: 0, queue: Promise.resolve(), checking: null };
    current = run;
    try {
      const res = await post('/v2/api/runs/start', { version: window.Game.Config.SIM_VERSION });
      if (!res || !res.secret) return;
      run.secret = res.secret;
      if (onSeed && Number.isInteger(res.seed)) onSeed(res.seed);
    } catch (e) { /* offline: play on, unranked */ }
  }

  // Copies what a delivery needs now, since the game carries on meanwhile.
  function snapshot(claimedSprint, budget, stats, replay) {
    const log = replay.log.slice(), numbers = { ...stats };
    return (run) => ({
      secret: run.secret, claimedSprint, budget, stats: numbers,
      from: run.have, log: log.slice(run.have), tick: replay.tick, replayable: replay.ok
    });
  }

  // Never blocks gameplay. If one gets lost, the next one carries its actions too.
  function sendCheckpoint(claimedSprint, budget, stats, replay) {
    const run = current;
    if (!run || !run.secret) return;
    const claim = snapshot(claimedSprint, budget, stats, replay);
    run.queue = run.queue.then(async () => {
      const res = await post('/v2/api/runs/checkpoint', claim(run));
      if (res && Number.isInteger(res.have)) run.have = res.have;
      if (claimedSprint >= CHECK_AHEAD_FROM && !run.checking) run.checking = check(run).then(() => { run.checking = null; });
    }).catch(() => { /* never let a checkpoint failure affect gameplay */ });
  }

  // Asks the server to replay the run, slice by slice, until it has nothing
  // left to do. Resolves to its last answer, or null if it can't be reached.
  async function check(run) {
    for (let failures = 0; failures < 6;) {
      try {
        const res = await post('/v2/api/runs/verify', { secret: run.secret });
        if (res.error) return null;
        if (res.done) return res;
        failures = 0;
      } catch (e) { failures++; await wait(400 * failures); }
    }
    return null;
  }

  async function finishRun(claimedSprint, budget, stats, reason, replay) {
    const none = { qualifiesForName: false, rank: null };
    const run = finished = current;
    if (!run || !run.secret) return none;
    const claim = snapshot(claimedSprint, budget, stats, replay);
    try {
      await run.queue;
      const res = await post('/v2/api/runs/finish', { ...claim(run), reason });
      if (!res.verify) return res;
      if (run.checking) await run.checking;
      return (await check(run)) || none;
    } catch (e) {
      return none;
    }
  }

  async function submitName(name) {
    if (!finished || !finished.secret) return { ok: false, reason: 'no_session' };
    try {
      return await post('/v2/api/runs/name', { secret: finished.secret, name });
    } catch (e) {
      return { ok: false, reason: 'network' };
    }
  }

  async function fetchLeaderboard() {
    try {
      const res = await fetch('/v2/api/leaderboard');
      const data = await res.json();
      return (data && data.entries) || [];
    } catch (e) {
      return [];
    }
  }

  window.Game.Leaderboard = { runStart, sendCheckpoint, finishRun, submitName, fetchLeaderboard };
})();
