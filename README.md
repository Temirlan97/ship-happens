# Ship Happens

A browser-based tower defense game where the "towers" are your startup's
team, the "enemies" are bugs/competitors/incidents, and the resource you're
defending is your company's cash. The office is a ship: hire teammates at
desks around the deck, promote them, and don't run out of money before the next funding
round closes.

Plain HTML/CSS/JavaScript, no build step, no external runtime
dependencies — open `index.html` in a browser with WebGL 2 and it runs.

## Two games, one site

| Address | Game | Files | API | Database (binding) | Admin page and password |
|---|---|---|---|---|---|
| `/` and `/v2` | new, 3D | `v2/`, `functions/v2/` | `/v2/api/*` | `ship-happens-v2` (`DB_V2`), `migrations/v2/` | `/v2/admin`, `ADMIN_PASSWORD_V2` |
| `/v1` | the original | `v1/`, `functions/v1/` | `/v1/api/*` | `ship-happens-leaderboard` (`DB`), `migrations/v1/` | `/v1/admin`, `ADMIN_PASSWORD` |

They share nothing but this repo, the deploy and `_headers`: no code, data or
browser storage (`ship_happens_*` vs `ship_happens_v2_*`) crosses over. Never
import from one into the other. Both keep cheats off the board by replaying
runs on the server, each with its own rules. `/` is `v2/index.html` with its file links
pointed at `/v2/` by `scripts/build.js`.

## Running it locally

Any static file server works, since the game fetches its own assets by
relative path (loading `index.html` directly via `file://` also works, with
`localStorage` best-sprint persistence silently unavailable in that mode).

```bash
python3 -m http.server 8000
# then open http://localhost:8000/
```

## Running the tests

Requires Node.js. Test tooling (Vitest) is a dev-only dependency — it never
ships with the game itself.

```bash
npm install
npm test           # run once
npm run test:watch # watch mode
npm run coverage   # coverage report (text + tests/../coverage/index.html)
```

See `v2/tests/README.md` for how the test suite is organized and why.

## Deploying (Cloudflare Pages)

Nothing is bundled, but only `dist/` is ever published: `scripts/build.js`
copies an allow-list of files there. Never deploy the project root. Pages
uploads everything it finds, including `.dev.vars` with the admin password.

If a deploy adds a file to `migrations/`, apply it first:
`npx wrangler d1 migrations apply ship-happens-v2 --remote`
(or `ship-happens-leaderboard` for the old game).

```bash
npx wrangler login   # once, opens a browser to authorize this machine
npm run deploy        # build, then wrangler pages deploy dist --project-name=ship-happens
```

The first deploy creates the `ship-happens` Pages project if it doesn't
exist yet. `npm run pages:dev` serves the same directory locally through
Wrangler's Pages emulator (`http://localhost:8788`) if you want to sanity
check before deploying.

`.github/workflows/deploy.yml` runs the test suite on every push/PR, and on
push to `main` deploys straight to Cloudflare Pages via
`cloudflare/wrangler-action`. That job needs two repo secrets set under
Settings → Secrets and variables → Actions:

- `CLOUDFLARE_API_TOKEN` — a token with the "Cloudflare Pages — Edit"
  permission (create one at
  [dash.cloudflare.com/profile/api-tokens](https://dash.cloudflare.com/profile/api-tokens)).
- `CLOUDFLARE_ACCOUNT_ID` — found on the right-hand sidebar of any page in
  the Cloudflare dashboard.

## Project layout

- `index.html` / `css/style.css` — markup and styling for the HUD, panels,
  and screen overlays; the game board itself is a WebGL `<canvas>`.
- `js/` — game code, loaded as plain `<script>` tags in dependency order,
  each attaching to the shared `window.Game` namespace:
  - rules: `config`, `path` (board geometry), `entities`, `waves`, `game`
  - 3D: `gl` (WebGL2 renderer and shaders), `models` (every character and
    prop, built from code), `camera`, `view` (turns game state into a scene)
  - `audio` (all sound effects and music, synthesized live), `ui`, `main`
- Nothing is loaded as an image, model or sound file: it is all code.
  `assets/` and `art-sources/` hold the original 2D version's sprites and
  are no longer used.
- `tests/` — Vitest suite; see `tests/README.md`.

## License

See `LICENSE`.
