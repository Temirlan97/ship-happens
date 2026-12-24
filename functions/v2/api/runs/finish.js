import { json, badRequest, readBody, int } from '../../_shared/http.js';
import { checkPlausibility } from '../../_shared/plausibility.js';
import { checkDelivery, packLog } from '../../_shared/runLog.js';
import { rankOf } from '../../_shared/rank.js';
import { SIM_VERSION } from '../../_shared/sim.js';

// Only results that could reach the board are worth replaying. A little deeper
// than 10, so there are genuine runs to move up when one gets hidden.
const WORTH_CHECKING = 25;

export async function onRequestPost({ request, env }) {
  const body = await readBody(request, 512 * 1024);
  if (!body) return badRequest('invalid json');
  const { secret, stats, reason } = body;
  if (typeof secret !== 'string' || !secret) return badRequest('missing secret');
  const claimedSprint = int(body.claimedSprint);
  if (claimedSprint === null) return badRequest('missing claimedSprint');
  const claimedBudget = int(body.budget);
  const endingReason = reason === 'acquired' ? 'acquired' : 'bankrupt';
  const ceoGender = stats?.ceoGender === 'male' || stats?.ceoGender === 'female' ? stats.ceoGender : null;

  const row = await env.DB_V2.prepare(
    'SELECT created_at, checkpoint_count, finished_at, action_count, logged_tick, sim_version FROM runs WHERE session_secret = ?'
  ).bind(secret).first();
  if (!row) return badRequest('unknown run');
  if (row.finished_at) return json({ qualifiesForName: false, rank: null }); // already finished, no-op

  const now = Date.now();
  const elapsedSeconds = (now - row.created_at) / 1000;
  // A rough look at the claimed numbers, as a hint for the admin page. It can
  // be wrong about an honest run (a competitor leaking while in debt resets
  // the budget to 0, which its bookkeeping can't explain), so it only counts
  // when the run can't be replayed. The replay (verify.js) is the judge.
  const { reasons } = checkPlausibility({
    claimedSprint, elapsedSeconds, checkpointCount: row.checkpoint_count, budget: claimedBudget,
    income: stats?.income, salaries: stats?.salaries, lost: stats?.lost
  });
  const delivery = checkDelivery(row, body, now);
  if (delivery.error === 'too_fast') reasons.push('too_fast');
  const replayable = !delivery.error && body.replayable === true && row.sim_version === SIM_VERSION;
  const suspicious = !replayable && reasons.length > 0;
  const verify = replayable && (await rankOf(env.DB_V2, claimedSprint, claimedBudget, WORTH_CHECKING)) <= WORTH_CHECKING;

  const result = await env.DB_V2.prepare(
    `UPDATE runs SET
      finished_at = ?, duration_seconds = ?, claimed_sprint = ?, claimed_budget = ?,
      claimed_income = ?, claimed_salaries = ?, claimed_lost = ?, claimed_kills = ?,
      suspicious = ?, suspicious_reason = ?, ending_reason = ?,
      ceo_gender = ?, ceo_ability_uses = ?, ceo_crisis_ms = ?, ceo_peak_state = ?,
      action_log = action_log || ?, action_count = action_count + ?, logged_tick = ?, verified = ?
    WHERE session_secret = ? AND finished_at IS NULL AND action_count = ?`
  ).bind(
    now, Math.round(elapsedSeconds), claimedSprint, claimedBudget,
    int(stats?.income), int(stats?.salaries), int(stats?.lost), int(stats?.kills),
    suspicious ? 1 : 0, reasons.join(',') || null, endingReason,
    ceoGender, int(stats?.ceoAbilityUses), int(stats?.ceoCrisisMs), int(stats?.ceoPeakState),
    delivery.error ? '' : packLog(delivery.add), delivery.error ? 0 : delivery.add.length, delivery.error ? row.logged_tick : delivery.tick,
    verify ? 2 : 0,
    secret, row.action_count
  ).run();

  return json({ qualifiesForName: false, rank: null, verify: verify && result.meta.changes > 0 });
}
