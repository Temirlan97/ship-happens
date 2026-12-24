// Runs the real API handlers against a real SQLite with the real migrations,
// through the few D1 methods they use.
import fs from 'node:fs';
import { createRequire } from 'node:module';
const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite'); // newer than Vite's list of built-ins

export function fakeD1() {
  const db = new DatabaseSync(':memory:');
  for (const f of fs.readdirSync('migrations/v1').sort()) db.exec(fs.readFileSync('migrations/v1/' + f, 'utf8'));
  const prepare = (sql) => {
    const make = (args) => ({
      bind: (...a) => make(a),
      first: async () => db.prepare(sql).get(...args) ?? null,
      all: async () => ({ results: db.prepare(sql).all(...args) }),
      run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } })
    });
    return make([]);
  };
  return { prepare, batch: (list) => Promise.all(list.map((s) => s.run())), raw: db };
}
