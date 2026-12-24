import { json, badRequest, readBody } from '../../_shared/http.js';
import { filterName } from '../../_shared/nameFilter.js';

export async function onRequestPost({ request, env }) {
  const body = await readBody(request);
  if (!body) return badRequest('invalid json');
  const { secret, name } = body;
  if (typeof secret !== 'string' || !secret) return badRequest('missing secret');

  const row = await env.DB_V2.prepare(
    'SELECT finished_at, suspicious FROM runs WHERE session_secret = ?'
  ).bind(secret).first();
  if (!row) return badRequest('unknown run');
  if (!row.finished_at) return badRequest('run is not finished yet');
  if (row.suspicious) return json({ ok: false, reason: 'not_eligible' });

  const filtered = filterName(name);
  if (!filtered.ok) return json({ ok: false, reason: filtered.reason });

  // Once only: otherwise a name an admin cleaned up could simply be set again.
  const result = await env.DB_V2.prepare(
    'UPDATE runs SET player_name = ?, name_set_at = ? WHERE session_secret = ? AND name_set_at IS NULL'
  ).bind(filtered.cleaned, Date.now(), secret).run();
  if (result.meta.changes === 0) return json({ ok: false, reason: 'already_named' });

  return json({ ok: true, name: filtered.cleaned });
}
