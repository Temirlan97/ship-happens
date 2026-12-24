import { json, hashIp, randomSecret, readBody } from '../../_shared/http.js';
import { isRateLimited } from '../../_shared/rateLimit.js';

// Generous enough for a busy office or a phone carrier sharing one address,
// tight enough to bound a scripted loop from bloating the runs table.
const START_RATE_LIMIT = { windowMs: 10 * 60 * 1000, maxRequests: 60 };

export async function onRequestPost({ request, env }) {
  const ipHash = await hashIp(request.headers.get('CF-Connecting-IP'), env);
  if (await isRateLimited(env.DB_V2, ipHash, START_RATE_LIMIT)) {
    return json({ error: 'rate_limited' }, 429);
  }
  const body = await readBody(request);
  const version = Number.isInteger(body?.version) ? body.version : null;

  const secret = randomSecret();
  const seed = crypto.getRandomValues(new Int32Array(1))[0]; // all of the run's chance comes from this
  const userAgent = (request.headers.get('User-Agent') || '').slice(0, 200);

  await env.DB_V2.prepare(
    'INSERT INTO runs (session_secret, created_at, ip_hash, user_agent, seed, sim_version) VALUES (?, ?, ?, ?, ?, ?)'
  ).bind(secret, Date.now(), ipHash, userAgent, seed, version).run();

  return json({ secret, seed });
}
