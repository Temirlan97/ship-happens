import { json, badRequest, readBody } from '../../_shared/http.js';
import { replay, SIM_VERSION } from '../../_shared/sim.js';
import { unpackLog } from '../../_shared/runLog.js';
import { rankOf } from '../../_shared/rank.js';

// Replays a run a small slice at a time, each slice sized to fit the few
// milliseconds of CPU a free-plan Worker gets. The game calls this repeatedly,
// during long runs and after the end, until `done`. The caller only supplies
// the run's secret: it can make the check happen but can't influence it.
const WORK_PER_CALL = 60000;

export async function onRequestPost({ request, env }) {
  const body = await readBody(request);
  if (!body) return badRequest('invalid json');
  const { secret } = body;
  if (typeof secret !== 'string' || !secret) return badRequest('missing secret');

  const row = await env.DB_V2.prepare(
    'SELECT seed, sim_version, action_log, logged_tick, finished_at, replay_state, replay_step, verified, suspicious, claimed_sprint, claimed_budget FROM runs WHERE session_secret = ?'
  ).bind(secret).first();
  if (!row) return badRequest('unknown run');
  const finished = !!row.finished_at;
  if (finished && row.verified === 1) return json({ done: true, ...(await standing(env.DB_V2, row.claimed_sprint, row.claimed_budget)) });
  if (row.suspicious || row.sim_version !== SIM_VERSION || (finished && row.verified !== 2)) return json({ done: true, qualifiesForName: false, rank: null });

  const r = replay({
    seed: row.seed, log: unpackLog(row.action_log), ticks: row.logged_tick,
    state: row.replay_state ? JSON.parse(row.replay_state) : null, budget: WORK_PER_CALL
  });

  // replay_step guards against two calls writing over each other.
  if (!r.done && !(finished && r.caughtUp)) {
    await env.DB_V2.prepare('UPDATE runs SET replay_state = ?, replay_step = replay_step + 1 WHERE session_secret = ? AND replay_step = ? AND verified IN (0, 2)')
      .bind(JSON.stringify(r.state), secret, row.replay_step).run();
    return json({ done: !!r.caughtUp });
  }
  // Still in play in the browser but already over here, or the reverse: wait
  // for the finish before passing judgement.
  if (!finished) return json({ done: true });

  if (!r.ok) {
    await env.DB_V2.prepare("UPDATE runs SET verified = -1, suspicious = 1, suspicious_reason = ?, replay_state = NULL WHERE session_secret = ? AND verified = 2")
      .bind('replay:' + (r.why || 'did_not_end'), secret).run();
    return json({ done: true, qualifiesForName: false, rank: null });
  }
  // From here on the row holds the server's own numbers, not the claimed ones.
  await env.DB_V2.prepare(
    `UPDATE runs SET verified = 1, claimed_sprint = ?, claimed_budget = ?, claimed_income = ?, claimed_salaries = ?, claimed_lost = ?, claimed_kills = ?, ending_reason = ?,
      suspicious_reason = ?, replay_state = NULL
     WHERE session_secret = ? AND verified = 2`
  ).bind(
    r.sprint, r.money, r.stats.income, r.stats.salaries, r.stats.lost, r.stats.kills, r.reason,
    r.sprint === row.claimed_sprint && r.money === row.claimed_budget ? null : `claimed ${row.claimed_sprint}/${row.claimed_budget}`,
    secret
  ).run();
  return json({ done: true, sprint: r.sprint, ...(await standing(env.DB_V2, r.sprint, r.money)) });
}

async function standing(db, sprint, budget) {
  const rank = await rankOf(db, sprint, budget, 10);
  return { qualifiesForName: rank <= 10, rank: rank <= 10 ? rank : null };
}
