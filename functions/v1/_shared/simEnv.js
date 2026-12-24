// The least a page has to offer for the real js/*.js game files to load inside
// a Worker. Must be imported before them (see sim.js). Everything visual or
// audible is a function that does nothing.
const silent = new Proxy({}, { get: () => () => {} });
globalThis.window = { innerWidth: 1600, innerHeight: 1000, Game: { Audio: silent, UI: silent, Camera: silent, Leaderboard: { runStart() {}, sendCheckpoint() {}, finishRun: async () => null, fetchLeaderboard: async () => [] } } };
globalThis.document = { getElementById: () => ({ getContext: () => silent }) };
// Workers forbid Math.random while loading, so answer the one question
// game.js would otherwise flip a coin for.
globalThis.localStorage = { getItem: (k) => (k.endsWith('ceo_gender') ? 'male' : null), setItem() {} };
