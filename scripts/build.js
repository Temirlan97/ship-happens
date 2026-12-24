// Assembles dist/, the only folder that is ever published. It is an allow-list
// on purpose: Cloudflare Pages uploads everything in the folder it is given
// and ignores .assetsignore, so publishing the project root also published
// the database schema and config, and from a laptop it would have published
// .dev.vars, which holds the admin password.
//
// Also writes version.json, which the page fetches uncached for its version
// badge. No bundling: files are copied exactly as they are.
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { execSync } from 'node:child_process';

const PUBLIC = ['index.html', 'admin.html', 'admin.js', 'admin.css', 'favicon.svg', '_headers', 'css', 'js'];

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
rmSync(dist, { recursive: true, force: true });
mkdirSync(dist);
for (const name of PUBLIC) cpSync(join(root, name), join(dist, name), { recursive: true, filter: (f) => !/\.DS_Store$/.test(f) });

const commit = execSync('git rev-parse --short HEAD', { cwd: root }).toString().trim();
const version = JSON.stringify({ commit, builtAt: new Date().toISOString() });
writeFileSync(join(dist, 'version.json'), version);
writeFileSync(join(root, 'version.json'), version); // for serving the project root directly
console.log(`dist/ built from ${commit}`);
