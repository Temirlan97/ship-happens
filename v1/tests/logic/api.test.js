// @vitest-environment node
// The real request handlers on a real database, attacked the way someone with
// devtools, curl and the public source code would.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { fakeD1 } from '../helpers/fakeD1.js';
import { playRun } from '../helpers/playRun.js';
import { checkDelivery, MAX_LOG } from '../../../functions/v1/_shared/runLog.js';
import { replay } from '../../../functions/v1/_shared/sim.js';
import * as start from '../../../functions/v1/api/runs/start.js';
import * as checkpoint from '../../../functions/v1/api/runs/checkpoint.js';
import * as finish from '../../../functions/v1/api/runs/finish.js';
import * as verify from '../../../functions/v1/api/runs/verify.js';
import * as naming from '../../../functions/v1/api/runs/name.js';
import * as board from '../../../functions/v1/api/leaderboard.js';
import * as feedback from '../../../functions/v1/api/feedback.js';
import * as stats from '../../../functions/v1/api/admin/stats.js';
import * as runs from '../../../functions/v1/api/admin/runs.js';
import * as adminRun from '../../../functions/v1/api/admin/runs/[id].js';

let env, now;
const PASSWORD = 'correct horse';
beforeEach(() => { env = { DB: fakeD1(), ADMIN_PASSWORD: PASSWORD }; now = 1.8e12; vi.spyOn(Date, 'now').mockImplementation(() => now); });
afterEach(() => vi.restoreAllMocks());

const req = (body, { ip = '1.2.3.4', method = 'POST', headers = {} } = {}) => new Request('https://x.test/api', {
  method, headers: { 'CF-Connecting-IP': ip, ...headers }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body), duplex: 'half'
});
const post = async (mod, body, opts) => { const r = await mod.onRequestPost({ request: req(body, opts), env }); return { status: r.status, ...(await r.json()) }; };
const admin = (password, ip) => ({ request: req(undefined, { method: 'GET', ip, headers: { 'X-Admin-Password': password } }), env });
const row = (secret) => env.DB.raw.prepare('SELECT * FROM runs WHERE session_secret = ?').get(secret);
const entries = async () => (await (await board.onRequestGet({ env })).json()).entries;
const begin = () => post(start, { version: 1 });

// Hands a whole run in, honestly paced, and has it checked.
async function submit(run, session, over = {}) {
  const claim = { secret: session.secret, claimedSprint: run.sprint, budget: run.money, stats: run.stats, replayable: true };
  const half = Math.floor(run.log.length / 4) * 2;
  now += (run.log[half] / 60) * 1000;
  await post(checkpoint, { ...claim, claimedSprint: 1, from: 0, log: run.log.slice(0, half), tick: run.log[half] });
  now += ((run.ticks - run.log[half]) / 60) * 1000;
  const res = await post(finish, { ...claim, from: half, log: run.log.slice(half), tick: run.ticks, ...over });
  if (!res.verify) return res;
  let v; do v = await post(verify, { secret: session.secret }); while (!v.done && !v.error);
  return v;
}

describe('an honest run', () => {
  it('is replayed, ranked and named', async () => {
    const s = await begin(), run = playRun(s.seed);
    expect(await submit(run, s)).toMatchObject({ done: true, qualifiesForName: true, rank: 1, sprint: run.sprint });
    expect(await entries()).toEqual([]); // nameless runs stay off the board
    expect(await post(naming, { secret: s.secret, name: 'Ada' })).toMatchObject({ ok: true });
    expect(await entries()).toMatchObject([{ name: 'Ada', sprint: run.sprint, budget: run.money }]);
    expect(row(s.secret)).toMatchObject({ verified: 1, suspicious: 0, suspicious_reason: null, replay_state: null });
    expect(await post(verify, { secret: s.secret })).toMatchObject({ done: true, rank: 1 });
  });

  it('is not mistaken for a cheat when its bookkeeping looks odd', async () => {
    // Nobody hired, every sprint called early: a competitor leaks while the
    // company is in debt, which resets the budget to 0 out of nowhere.
    const s = await begin(), log = [155, 0, 3155, 0, 6228, 0, 9180, 0];
    const r = replay({ seed: s.seed, log, ticks: 1e5 });
    expect(r.money).toBeGreaterThan(22000 + r.stats.income - r.stats.salaries - r.stats.lost);
    expect(await submit({ log, ticks: r.ticks, sprint: r.sprint, money: r.money, stats: r.stats }, s)).toMatchObject({ rank: 1, sprint: 4 });
  });

  it('can be checked while it is still being played', async () => {
    const s = await begin(), run = playRun(s.seed), half = Math.floor(run.log.length / 4) * 2;
    now += (run.ticks / 60) * 1000;
    const c = await post(checkpoint, { secret: s.secret, claimedSprint: 5, budget: 1, from: 0, log: run.log.slice(0, half), tick: run.log[half] });
    expect(c).toMatchObject({ ok: true, have: half });
    let v; do v = await post(verify, { secret: s.secret }); while (!v.done);
    expect(row(s.secret).replay_step).toBeGreaterThan(1);
    // the server got it but its reply was lost: resending overlapping actions is harmless
    const f = await post(finish, { secret: s.secret, claimedSprint: run.sprint, budget: run.money, stats: run.stats, replayable: true, from: 0, log: run.log, tick: run.ticks });
    expect(f.verify).toBe(true);
    do v = await post(verify, { secret: s.secret }); while (!v.done);
    expect(v).toMatchObject({ rank: 1, sprint: run.sprint });
    expect(await post(finish, { secret: s.secret, claimedSprint: 999, budget: 1 })).toMatchObject({ rank: null });
  });
});

describe('forged runs', () => {
  it('a made-up score with nothing behind it never ranks', async () => {
    const s = await begin(); now += 3600e3;
    await post(checkpoint, { secret: s.secret, claimedSprint: 1, budget: 1, from: 0, log: [], tick: 0 });
    const res = await post(finish, { secret: s.secret, claimedSprint: 90, budget: 5, stats: { income: 1e6 }, replayable: true, from: 0, log: [], tick: 100000 });
    expect(res.qualifiesForName).toBe(false);
    if (res.verify) { let v; do v = await post(verify, { secret: s.secret }); while (!v.done); }
    await post(naming, { secret: s.secret, name: 'Hax' });
    expect((await entries()).every((e) => e.sprint < 10)).toBe(true); // at most what doing nothing earns
  });
  it('lying about the numbers is overwritten by the real ones', async () => {
    const s = await begin(), run = playRun(s.seed);
    await submit(run, s, { claimedSprint: run.sprint + 5, budget: -1 });
    expect(row(s.secret)).toMatchObject({ claimed_sprint: run.sprint, claimed_budget: run.money, suspicious_reason: `claimed ${run.sprint + 5}/-1` });
  });
  it('someone else\'s actions do not work with this run\'s seed, or a cut-off log', async () => {
    const s = await begin(), run = playRun(s.seed);
    expect(await submit(run, s, { tick: run.ticks - 1 })).toMatchObject({ done: true, rank: null });
    expect(row(s.secret)).toMatchObject({ verified: -1, suspicious: 1, suspicious_reason: 'replay:did_not_end' });
    expect(await post(naming, { secret: s.secret, name: 'Hax' })).toMatchObject({ reason: 'not_eligible' });
  });
  it('a run computed offline cannot be handed in faster than it could be played', async () => {
    const s = await begin(), run = playRun(s.seed); now += 30e3;
    const res = await post(finish, { secret: s.secret, claimedSprint: run.sprint, budget: run.money, stats: run.stats, replayable: true, from: 0, log: run.log, tick: run.ticks });
    expect(res.verify).toBe(false);
    expect(row(s.secret).suspicious_reason).toContain('too_fast');
  });
  it('history cannot be rewritten, and junk is refused without breaking anything', async () => {
    const s = await begin(); now += 600e3;
    const send = (over) => post(checkpoint, { secret: s.secret, claimedSprint: 2, budget: 1, from: 0, log: [10, 0], tick: 500, ...over });
    expect(await send()).toMatchObject({ ok: true, have: 2 });
    for (const over of [
      { from: 2, log: [20, 1], tick: 600 }, { from: 2, log: [], tick: 400 }, { from: 3 }, { from: -1 }, { from: 1.5 }, { log: [1] }, { log: 'x' }, { tick: '9' }, { tick: null },
      { from: 2, log: [600, -1], tick: 700 }, { from: 2, log: [600, 1e9], tick: 700 }, { from: 2, log: [900, 1], tick: 700 }, { from: 2, log: ['600', 1], tick: 700 }, { from: 2, log: [600.5, 1], tick: 700 }, { from: 2, log: [600, null], tick: 700 },
      { from: 2, log: [], tick: 1e9 }
    ]) expect((await send(over)).ok, JSON.stringify(over).slice(0, 80)).toBe(false);
    expect(row(s.secret).action_log).toBe('10,0,');
    expect(checkDelivery(row(s.secret), { from: 2, log: Array(MAX_LOG).fill(600), tick: 700 }, now)).toEqual({ error: 'too_long' });
    await send({ from: 2, log: [600, 0], tick: 700, stats: { income: { a: 1 }, kills: 'x', lost: Infinity } });
    expect(row(s.secret)).toMatchObject({ claimed_income: null, claimed_kills: null, action_count: 4 });
  });
  it('a tab on older rules is recorded but not ranked', async () => {
    const s = await post(start, { version: 0 }), run = playRun(s.seed);
    expect(await submit(run, s)).toMatchObject({ verify: false });
    expect(await post(verify, { secret: s.secret })).toMatchObject({ done: true, rank: null });
  });
});

describe('bodies and names', () => {
  it('refuses oversized, broken and non-object bodies everywhere', async () => {
    for (const mod of [checkpoint, finish, verify, naming, feedback]) for (const body of ['', '{', '[]', 'null', '3', '"x"', '{"a":"' + 'x'.repeat(600e3) + '"}']) {
      expect((await post(mod, body)).status).toBe(400);
    }
    for (const mod of [checkpoint, finish, verify, naming]) {
      expect((await post(mod, {})).status).toBe(400);
      expect(await post(mod, { secret: "' OR 1=1 --", claimedSprint: 1, name: 'x' })).not.toMatchObject({ ok: true });
    }
    for (const mod of [checkpoint, finish]) expect((await post(mod, { secret: 'x' })).status).toBe(400);
  });
  it('a name is set once, so a moderated one cannot be put back', async () => {
    const s = await begin(); now += 60e3;
    expect((await post(naming, { secret: s.secret, name: 'A' })).status).toBe(400); // not finished
    await post(finish, { secret: s.secret, claimedSprint: 1, budget: 1 });
    const { id } = row(s.secret);
    const patch = (body) => adminRun.onRequestPatch({ request: req(body, { method: 'PATCH', headers: { 'X-Admin-Password': PASSWORD } }), env, params: { id } });
    expect(await post(naming, { secret: s.secret, name: 'fuck' })).toMatchObject({ reason: 'profanity' });
    expect(await post(naming, { secret: s.secret, name: 'Rude' })).toMatchObject({ ok: true });
    expect((await patch({ player_name: ' ' })).status).toBe(200);
    expect(await post(naming, { secret: s.secret, name: 'Rude' })).toMatchObject({ reason: 'already_named' });
    expect(row(s.secret).player_name).toBe(null);
    expect((await patch({ player_name: 'Nice', approved: false })).status).toBe(200);
    expect(row(s.secret)).toMatchObject({ player_name: 'Nice', approved: 0 });
    expect((await patch({ player_name: 'shit' })).status).toBe(400);
    expect((await patch({})).status).toBe(400);
  });
});

describe('limits and admin', () => {
  it('limits new runs and feedback per network, counting an IPv6 /64 as one', async () => {
    for (let i = 0; i < 60; i++) await post(start, {}, { ip: `2001:db8:1:2::${i}` });
    expect((await post(start, {}, { ip: '2001:db8:1:2:ffff::1' })).status).toBe(429);
    expect((await post(start, {}, { ip: '2001:db8:1:3::1' })).status).toBe(200);
    for (let i = 0; i < 5; i++) expect(await post(feedback, { message: 'hi' })).toMatchObject({ ok: true });
    expect((await post(feedback, { message: 'hi' })).status).toBe(429);
  });
  it('locks out password guessing, per address, for a while', async () => {
    for (let i = 0; i < 10; i++) expect((await stats.onRequestGet(admin('guess' + i))).status).toBe(401);
    expect((await stats.onRequestGet(admin(PASSWORD))).status).toBe(429);
    expect((await stats.onRequestGet(admin(PASSWORD, '9.9.9.9'))).status).toBe(200);
    now += 16 * 60e3;
    expect((await stats.onRequestGet(admin(PASSWORD))).status).toBe(200);
  });
  it('refuses a stranger whose address is unknown', async () => {
    const request = new Request('https://x.test', { headers: { 'X-Admin-Password': 'no' } });
    expect((await stats.onRequestGet({ request, env })).status).toBe(401);
    expect(env.DB.raw.prepare('SELECT COUNT(*) AS n FROM admin_failures').get().n).toBe(0);
  });
  it('every admin route refuses strangers and never returns secrets', async () => {
    const s = await begin(), params = { id: '1' };
    const bad = () => ({ ...admin('no'), params });
    for (const call of [stats.onRequestGet, runs.onRequestGet, adminRun.onRequestPatch, adminRun.onRequestDelete]) expect((await call(bad())).status).toBe(401);
    const list = await (await runs.onRequestGet(admin(PASSWORD))).text();
    expect(list).toContain('"verified"');
    expect(list).not.toContain(s.secret);
    expect(list).not.toContain('ip_hash');
    expect((await adminRun.onRequestDelete({ ...admin(PASSWORD), params })).status).toBe(200);
  });
});
