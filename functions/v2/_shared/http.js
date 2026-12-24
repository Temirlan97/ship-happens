export function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    // _headers only covers static files, so API answers set their own.
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }
  });
}

export function badRequest(message) {
  return json({ error: message }, 400);
}

// Parses a JSON object body, giving up as soon as it is bigger than any real
// client sends (Cloudflare itself would let 100 MB through). Null if unusable.
export async function readBody(request, maxBytes = 8 * 1024) {
  if (!request.body) return null;
  const reader = request.body.getReader(), decoder = new TextDecoder();
  let text = '', size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) { await reader.cancel(); return null; }
    text += decoder.decode(value, { stream: true });
  }
  try {
    const body = JSON.parse(text + decoder.decode());
    return body && typeof body === 'object' && !Array.isArray(body) ? body : null;
  } catch { return null; }
}

// A whole number the database can hold, or null. Everything numeric a client
// reports goes through this before it is stored.
export function int(v) {
  return Number.isFinite(v) && Math.abs(v) <= Number.MAX_SAFE_INTEGER ? Math.round(v) : null;
}

// One home or phone normally owns a whole IPv6 /64, so per-address limits
// have to count the /64, or a visitor could use a new address every time.
export function networkOf(ip) {
  if (!ip.includes(':')) return ip;
  const [head, tail = ''] = ip.toLowerCase().split('::');
  const left = head ? head.split(':') : [], right = tail ? tail.split(':') : [];
  const gap = ip.includes('::') ? Array(Math.max(0, 8 - left.length - right.length)).fill('0') : [];
  return [...left, ...gap, ...right].slice(0, 4).map((h) => h.replace(/^0+(?=.)/, '')).join(':');
}

// Keyed with a real secret: this repo is public, and with a salt anyone can
// read, hashing all 4 billion IPv4 addresses would reveal who is who.
export async function hashIp(ip, env) {
  if (!ip) return null;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode('ip:' + (env.IP_HASH_SECRET || env.ADMIN_PASSWORD_V2 || 'dev')), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, enc.encode(networkOf(ip)));
  return [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function randomSecret() {
  return crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '');
}
