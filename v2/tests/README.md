# Tests

Run with `npm test` (or `npm run coverage` for a coverage report).

## Why two tiers

`tests/logic/` covers the code where a silent regression would actually
matter: economy math, path/grid geometry, wave scheduling, combat/stat
formulas, hit-testing. These are held to a near-100% coverage threshold
(see `vitest.config.js`) via real behavioral assertions.

`tests/render/` covers the 3D scene (`view.js`, `models.js`) and DOM wiring
(`ui.js`) at a lighter "runs without throwing and takes the right branch"
level. The scene tests run the real code against a fake renderer
(`tests/helpers/fakeRenderer.js`) that records frames instead of drawing
them. The WebGL half of `gl.js` (shaders, buffers) can't run in jsdom, so
always look at the game in a real browser (`npm run screenshot`) after
touching it: a broken shader passes every test here.

## How the game code is loaded

Every file in `js/` is a plain `<script>`-loaded IIFE that attaches to the
global `window.Game` namespace — there's no module system and no build
step (that's a deliberate property of this project, not an oversight).

`tests/helpers/loadGame.js` loads the real files from disk and runs them via
`vm.runInThisContext`, in the exact order `index.html` does, against the
same jsdom `window` Vitest's test environment provides. This exercises the
actual shipped code, not a reimplementation — if a file starts throwing at
load time, or a call site refers to a stale name, these tests fail exactly
the way loading `index.html` in a real browser would.

`tests/helpers/dom.js` installs the *real* `index.html` markup (minus its
`<script>` tags) into the jsdom document, rather than a hand-maintained
duplicate fixture, so the DOM element IDs tests rely on can't silently
drift from what actually ships.

`tests/helpers/setupEnv.js` installs a couple of browser APIs jsdom doesn't
implement: a minimal `AudioContext` stand-in (so functions with sound side
effects run unmodified instead of needing every test to know which calls
happen to make noise) and a working no-op `<canvas>` 2D context.

## The leaderboard backend (`functions/`)

The server never trusts a score. It gives each run a random seed, receives the
player's actions, and replays them with the same `js/*.js` files the browser
runs (`functions/v2/_shared/sim.js`).

- `tests/logic/replay.test.js`: honest runs replay to the same dollar, in one
  go or in slices; tampered ones don't. It also fingerprints the rules: if it
  fails after a balance or simulation change, bump `SIM_VERSION` in
  `js/config.js` and update the fingerprint.
- `tests/logic/api.test.js`: the real request handlers on a real SQLite with
  the real migrations, attacked with forged scores, rewritten history, junk
  bodies, password guessing and so on. Add a case here for any new endpoint.
- `leaderboard-plausibility`, `name-filter`, `rate-limit`, `http`,
  `admin-auth`: the small shared pieces. `plausibility.js` is only a cheap
  first look; its drift-guard test keeps its constants equal to the game's.
- `tests/render/leaderboard.test.js`: the browser half, with a mocked `fetch`.

