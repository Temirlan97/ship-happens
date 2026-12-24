// Checks one delivery of a run's action log before it is stored. The log is a
// flat list [step, action, step, action, ...] and is append-only.
import { MAX_GAME_SPEED } from './plausibility.js';

export const MAX_LOG = 40000; // numbers, i.e. 20,000 actions: hours of frantic play
const STEPS_PER_SECOND = 60; // must equal 1 / Config.STEP, see tests/logic/replay.test.js
const GRACE_SECONDS = 30; // game time: the start request may reach us late

// body: { from, log, tick }: `from` is how many numbers the client believes we
// already have. Returns { add, tick } or { error }.
export function checkDelivery(row, body, now) {
  const { from, log, tick } = body;
  if (!Array.isArray(log) || log.length % 2 || !Number.isInteger(from) || from < 0 || from > row.action_count) return { error: 'bad_log' };
  if (!Number.isInteger(tick) || tick < row.logged_tick) return { error: 'bad_log' };
  // Nobody can have played more game time than 4x real time allows. This is
  // what stops a run computed offline from being handed in all at once.
  const seconds = (now - row.created_at) / 1000;
  if (tick > (seconds * MAX_GAME_SPEED + GRACE_SECONDS) * STEPS_PER_SECOND) return { error: 'too_fast' };
  const add = log.slice(row.action_count - from); // skip what a lost reply made them resend
  if (row.action_count + add.length > MAX_LOG) return { error: 'too_long' };
  // New actions can't be older than what was already handed in: no rewriting history.
  let last = row.logged_tick;
  for (let i = 0; i < add.length; i += 2) {
    const at = add[i], code = add[i + 1];
    if (!Number.isInteger(at) || !Number.isInteger(code) || at < last || at > tick || code < 0 || code > 9999) return { error: 'bad_log' };
    last = at;
  }
  return { add, tick };
}

export const packLog = (add) => add.map((n) => n + ',').join('');
export const unpackLog = (text) => (text ? text.slice(0, -1).split(',').map(Number) : []);
