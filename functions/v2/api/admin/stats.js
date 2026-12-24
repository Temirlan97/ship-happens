import { json } from '../../_shared/http.js';
import { denyUnlessAdmin } from '../../_shared/adminAuth.js';

export async function onRequestGet({ request, env }) {
  const denied = await denyUnlessAdmin(request, env);
  if (denied) return denied;

  const totals = await env.DB_V2.prepare(
    `SELECT
       COUNT(*) AS totalRuns,
       SUM(CASE WHEN finished_at IS NOT NULL THEN 1 ELSE 0 END) AS finishedRuns,
       SUM(CASE WHEN suspicious = 1 THEN 1 ELSE 0 END) AS suspiciousRuns,
       COALESCE(SUM(duration_seconds), 0) AS totalPlaySeconds,
       COALESCE(AVG(duration_seconds), 0) AS avgPlaySeconds,
       COALESCE(AVG(claimed_sprint), 0) AS avgSprintReached,
       COALESCE(MAX(claimed_sprint), 0) AS bestSprintEver
     FROM runs`
  ).first();

  const { results: bySprint } = await env.DB_V2.prepare(
    `SELECT claimed_sprint AS sprint, COUNT(*) AS n
     FROM runs
     WHERE finished_at IS NOT NULL
     GROUP BY claimed_sprint
     ORDER BY claimed_sprint ASC`
  ).all();

  const { results: last14Days } = await env.DB_V2.prepare(
    `SELECT date(created_at / 1000, 'unixepoch') AS day, COUNT(*) AS n
     FROM runs
     WHERE created_at > ?
     GROUP BY day
     ORDER BY day ASC`
  ).bind(Date.now() - 14 * 24 * 60 * 60 * 1000).all();

  // A fun stat, not a serious one — the CEO gender picker is cosmetic, so
  // this is just "does it skew" curiosity, not anything acted on.
  const { results: ceoByGender } = await env.DB_V2.prepare(
    `SELECT ceo_gender AS gender, COUNT(*) AS n, COALESCE(AVG(claimed_sprint), 0) AS avgSprintReached
     FROM runs
     WHERE finished_at IS NOT NULL AND ceo_gender IS NOT NULL
     GROUP BY ceo_gender
     ORDER BY ceo_gender ASC`
  ).all();

  return json({ totals, bySprint, last14Days, ceoByGender });
}
