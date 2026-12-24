import { hashIp, json } from './http.js';
import { isRateLimited } from './rateLimit.js';

// Enough for a few typos, hopeless for guessing.
const GUESS_LIMIT = { windowMs: 15 * 60 * 1000, maxRequests: 10, table: 'admin_failures' };

async function digest(text) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}

// Compares hashes over their full length, so response time says nothing about
// how close a guess was.
export async function isAuthorized(request, env) {
  const provided = request.headers.get('X-Admin-Password');
  if (!env.ADMIN_PASSWORD_V2 || !provided) return false;
  const [a, b] = await Promise.all([digest(provided), digest(env.ADMIN_PASSWORD_V2)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

// The response to refuse with, or null when the caller is the admin. A locked
// out address is refused even with the right password: saying otherwise would
// tell a guesser they had found it.
export async function denyUnlessAdmin(request, env) {
  const ipHash = await hashIp(request.headers.get('CF-Connecting-IP'), env);
  if (await isRateLimited(env.DB_V2, ipHash, GUESS_LIMIT)) return json({ error: 'too_many_attempts' }, 429);
  if (await isAuthorized(request, env)) return null;
  if (ipHash) {
    const now = Date.now();
    await env.DB_V2.batch([
      env.DB_V2.prepare('DELETE FROM admin_failures WHERE created_at < ?').bind(now - 24 * 60 * 60 * 1000),
      env.DB_V2.prepare('INSERT INTO admin_failures (ip_hash, created_at) VALUES (?, ?)').bind(ipHash, now)
    ]);
  }
  return json({ error: 'unauthorized' }, 401);
}
