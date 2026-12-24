import { json } from '../../_shared/http.js';
import { denyUnlessAdmin } from '../../_shared/adminAuth.js';

export async function onRequestGet({ request, env }) {
  const denied = await denyUnlessAdmin(request, env);
  if (denied) return denied;

  const url = new URL(request.url);
  const limit = Math.min(200, Math.max(1, parseInt(url.searchParams.get('limit'), 10) || 50));
  const offset = Math.max(0, parseInt(url.searchParams.get('offset'), 10) || 0);

  // ip_hash/user_agent are triage-only fields (see http.js's hashIp
  // comment) — never returned to any client, admin included, same as
  // runs.js's admin listing.
  const { results } = await env.DB_V2.prepare(
    `SELECT id, created_at, message
     FROM feedback
     ORDER BY id DESC
     LIMIT ? OFFSET ?`
  ).bind(limit, offset).all();

  return json({ feedback: results });
}
