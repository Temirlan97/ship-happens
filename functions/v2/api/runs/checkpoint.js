import { json, badRequest, readBody, int } from '../../_shared/http.js';
import { checkDelivery, packLog } from '../../_shared/runLog.js';

export async function onRequestPost({ request, env }) {
  const body = await readBody(request, 128 * 1024);
  if (!body) return badRequest('invalid json');
  const { secret, claimedSprint, budget, stats } = body;
  if (typeof secret !== 'string' || !secret) return badRequest('missing secret');
  if (int(claimedSprint) === null) return badRequest('missing claimedSprint');

  const row = await env.DB_V2.prepare(
    'SELECT created_at, action_count, logged_tick FROM runs WHERE session_secret = ? AND finished_at IS NULL'
  ).bind(secret).first();
  if (!row) return json({ ok: false });

  const now = Date.now();
  const delivery = checkDelivery(row, body, now);
  if (delivery.error) return json({ ok: false, reason: delivery.error });

  // Matching action_count makes this safe against two deliveries at once.
  const result = await env.DB_V2.prepare(
    `UPDATE runs SET
      last_checkpoint_at = ?, checkpoint_count = checkpoint_count + 1,
      claimed_sprint = ?, claimed_budget = ?, claimed_income = ?, claimed_salaries = ?, claimed_lost = ?, claimed_kills = ?,
      action_log = action_log || ?, action_count = action_count + ?, logged_tick = ?
    WHERE session_secret = ? AND finished_at IS NULL AND action_count = ? AND logged_tick <= ?`
  ).bind(
    now, int(claimedSprint), int(budget), int(stats?.income), int(stats?.salaries), int(stats?.lost), int(stats?.kills),
    packLog(delivery.add), delivery.add.length, delivery.tick,
    secret, row.action_count, delivery.tick
  ).run();

  // A failed checkpoint is never fatal: the client resends from `have` next time.
  const ok = result.meta.changes > 0;
  return json(ok ? { ok, have: row.action_count + delivery.add.length } : { ok });
}
