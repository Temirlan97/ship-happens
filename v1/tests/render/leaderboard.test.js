// js/leaderboard.js talks to the network — every test here mocks
// global.fetch rather than hitting anything
// real. It's also designed to degrade silently on any failure (the game
// must play identically if the API is unreachable), which several tests
// below verify directly.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { loadGame } from '../helpers/loadGame.js';

let Game, Leaderboard;
const replay = { tick: 90, log: [10, 0, 60, 1], ok: true };
const settle = () => new Promise((r) => setTimeout(r, 0));
const calls = (path) => fetch.mock.calls.filter((c) => c[0] === path).map((c) => JSON.parse(c[1].body));

beforeEach(() => {
  Game = loadGame();
  Leaderboard = Game.Leaderboard;
  vi.stubGlobal('fetch', vi.fn());
});

function jsonResponse(body) {
  return Promise.resolve({ json: () => Promise.resolve(body) });
}

describe('Leaderboard.runStart', () => {
  it('POSTs to /api/runs/start and stores the returned secret for later calls', async () => {
    fetch.mockReturnValueOnce(jsonResponse({ secret: 'abc123' }));
    await Leaderboard.runStart();
    expect(fetch).toHaveBeenCalledWith('/v1/api/runs/start', expect.objectContaining({ method: 'POST' }));

    // Indirect check that the secret was actually stored: a subsequent call
    // that requires it (finishRun) should now actually hit the network
    // instead of short-circuiting.
    fetch.mockReturnValueOnce(jsonResponse({ qualifiesForName: false, rank: null }));
    await Leaderboard.finishRun(3, 1000, {}, 'bankrupt', replay);
    expect(fetch).toHaveBeenCalledWith('/v1/api/runs/finish', expect.anything());
  });

  it('leaves no usable secret if the request fails — later calls stay no-ops', async () => {
    fetch.mockRejectedValueOnce(new Error('network down'));
    await Leaderboard.runStart();
    fetch.mockClear();
    const result = await Leaderboard.finishRun(3, 1000, {}, 'bankrupt', replay);
    expect(fetch).not.toHaveBeenCalled();
    expect(result).toEqual({ qualifiesForName: false, rank: null });
  });
});

describe('Leaderboard.sendCheckpoint', () => {
  const start = async () => { fetch.mockReturnValueOnce(jsonResponse({ secret: 's1', seed: 5 })); const onSeed = vi.fn(); await Leaderboard.runStart(onSeed); return onSeed; };

  it('is a no-op without a session (never started, or start failed)', async () => {
    Leaderboard.sendCheckpoint(2, 500, {}, replay);
    await settle();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('passes the seed on, then only sends actions the server has not confirmed', async () => {
    expect(await start()).toHaveBeenCalledWith(5);
    fetch.mockReturnValueOnce(jsonResponse({ ok: true, have: 2 }));
    Leaderboard.sendCheckpoint(2, 500, { kills: 3 }, { ...replay, log: [10, 0] });
    fetch.mockRejectedValueOnce(new Error('lost'));
    Leaderboard.sendCheckpoint(3, 500, {}, replay);
    await settle();
    fetch.mockReturnValueOnce(jsonResponse({ ok: false }));
    Leaderboard.sendCheckpoint(4, 500, {}, replay);
    await settle();
    expect(calls('/v1/api/runs/checkpoint').map((c) => [c.from, c.log])).toEqual([[0, [10, 0]], [2, [60, 1]], [2, [60, 1]]]);
  });

  it('has long runs checked while they are played, until the server is done', async () => {
    await start();
    fetch.mockReturnValueOnce(jsonResponse({ ok: true, have: 4 })).mockReturnValueOnce(jsonResponse({ done: false })).mockReturnValueOnce(jsonResponse({ done: true }));
    Leaderboard.sendCheckpoint(12, 500, {}, replay);
    await settle(); await settle();
    expect(calls('/v1/api/runs/verify')).toHaveLength(2);
  });

  it('finishes checking a run even if the player already started the next', async () => {
    await start();
    const answers = { finish: { verify: true }, start: { secret: 's2', seed: 6 }, verify: { done: true, qualifiesForName: true, rank: 2 }, name: { ok: true } };
    fetch.mockImplementation((path) => jsonResponse(answers[path.split('/').pop()]));
    const result = Leaderboard.finishRun(8, 1, {}, 'bankrupt', replay);
    await Leaderboard.runStart();
    expect(await result).toMatchObject({ rank: 2 });
    await Leaderboard.submitName('Ada');
    expect(calls('/v1/api/runs/name')[0].secret).toBe('s1');
  });
});

describe('Leaderboard.finishRun', () => {
  it('returns the parsed server response', async () => {
    fetch.mockReturnValueOnce(jsonResponse({ secret: 's1' }));
    await Leaderboard.runStart();
    fetch.mockReturnValueOnce(jsonResponse({ qualifiesForName: true, rank: 4 }));
    const result = await Leaderboard.finishRun(8, 2000, { kills: 10 }, 'bankrupt', replay);
    expect(result).toEqual({ qualifiesForName: true, rank: 4 });
  });

  it('degrades to a safe default if the request throws', async () => {
    fetch.mockReturnValueOnce(jsonResponse({ secret: 's1' }));
    await Leaderboard.runStart();
    fetch.mockRejectedValueOnce(new Error('network down'));
    const result = await Leaderboard.finishRun(8, 2000, {}, 'bankrupt', replay);
    expect(result).toEqual({ qualifiesForName: false, rank: null });
  });

  it('forwards the ending reason to the server', async () => {
    fetch.mockReturnValueOnce(jsonResponse({ secret: 's1' }));
    await Leaderboard.runStart();
    fetch.mockReturnValueOnce(jsonResponse({ qualifiesForName: true, rank: 1 }));
    await Leaderboard.finishRun(8, 2000, { kills: 10 }, 'acquired', replay);
    const [, options] = fetch.mock.calls.at(-1);
    expect(JSON.parse(options.body)).toMatchObject({ reason: 'acquired' });
  });
});

describe('Leaderboard.submitName', () => {
  it('returns {ok:false} without a session', async () => {
    const result = await Leaderboard.submitName('Alice');
    expect(result.ok).toBe(false);
  });

  it('POSTs the name and returns the server response once a session exists', async () => {
    fetch.mockReturnValueOnce(jsonResponse({ secret: 's1' }));
    await Leaderboard.runStart();
    fetch.mockReturnValueOnce(jsonResponse({ qualifiesForName: true }));
    await Leaderboard.finishRun(8, 1, {}, 'bankrupt', replay);
    fetch.mockReturnValueOnce(jsonResponse({ ok: true, name: 'Alice' }));
    const result = await Leaderboard.submitName('Alice');
    expect(result).toEqual({ ok: true, name: 'Alice' });
  });

  it('degrades to a safe default if the request throws', async () => {
    fetch.mockReturnValueOnce(jsonResponse({ secret: 's1' }));
    await Leaderboard.runStart();
    fetch.mockReturnValueOnce(jsonResponse({ qualifiesForName: true }));
    await Leaderboard.finishRun(8, 1, {}, 'bankrupt', replay);
    fetch.mockRejectedValueOnce(new Error('network down'));
    const result = await Leaderboard.submitName('Alice');
    expect(result).toEqual({ ok: false, reason: 'network' });
  });
});

describe('Leaderboard.fetchLeaderboard', () => {
  it('returns the entries array from the server', async () => {
    fetch.mockReturnValueOnce(jsonResponse({ entries: [{ name: 'Alice', sprint: 12 }] }));
    const entries = await Leaderboard.fetchLeaderboard();
    expect(entries).toEqual([{ name: 'Alice', sprint: 12 }]);
  });

  it('returns an empty array if the request fails', async () => {
    fetch.mockRejectedValueOnce(new Error('network down'));
    const entries = await Leaderboard.fetchLeaderboard();
    expect(entries).toEqual([]);
  });
});
