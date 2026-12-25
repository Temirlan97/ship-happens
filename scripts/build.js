// Assembles dist/, the only folder that is ever published. It is an allow-list
// on purpose: Cloudflare Pages uploads everything in the folder it is given
// and ignores .assetsignore, so publishing the project root also published
// the database schema and config, and from a laptop it would have published
// .dev.vars, which holds the admin password.
//
// Also writes version.json, which the page fetches uncached for its version
// badge. No bundling: files are copied exactly as they are.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { execSync } from 'node:child_process';

const GAMES = {
  v1: ['index.html', 'admin.html', 'admin.js', 'admin.css', 'css', 'js', 'assets'],
  v2: ['index.html', 'admin.html', 'admin.js', 'admin.css', 'favicon.svg', 'preview.jpg', 'css', 'js']
};
const HOME = 'v2'; // the game served at the bare domain

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
rmSync(dist, { recursive: true, force: true });

for (const [game, files] of Object.entries(GAMES)) {
  mkdirSync(join(dist, game), { recursive: true });
  for (const name of files) cpSync(join(root, game, name), join(dist, game, name), { recursive: true, filter: (f) => !/\.DS_Store$/.test(f) });
}
for (const name of ['_headers', '_redirects']) cpSync(join(root, name), join(dist, name));

// The home page is the same page with its files loaded from the game's own
// folder, so there is one copy of everything and no redirect.
const page = readFileSync(join(root, HOME, 'index.html'), 'utf8');
writeFileSync(join(dist, 'index.html'), page.replace(/((?:src|href)=")(?=(?:js|css|assets)\/|favicon)/g, `$1/${HOME}/`));

const commit = execSync('git rev-parse --short HEAD', { cwd: root }).toString().trim();
const version = JSON.stringify({ commit, builtAt: new Date().toISOString() });
// In dist/ for the site, in the game folders for serving those directly.
for (const dir of [dist, join(dist, 'v1'), join(dist, 'v2'), join(root, 'v1'), join(root, 'v2')]) writeFileSync(join(dir, 'version.json'), version);
console.log(`dist/ built from ${commit}: / and /v2 = new game, /v1 = old game`);
