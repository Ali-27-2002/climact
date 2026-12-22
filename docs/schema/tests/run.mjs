// Runs the migrations, the draft schema and their tests on an in-memory Postgres (PGlite).
// Usage: npm run test:schema
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { postgis } from '@electric-sql/pglite-postgis';

const drafts = join(import.meta.dirname, '..');
const migrations = join(drafts, '..', '..', 'supabase', 'migrations');
const list = async (dir) =>
  (await readdir(dir)).filter((f) => /^\d+_.*\.sql$/.test(f)).sort().map((f) => join(dir, f));

const testFile = join(import.meta.dirname, '10_tests.sql');
const files = [
  join(import.meta.dirname, '00_supabase_shim.sql'),
  ...(await list(migrations)), // approved modules
  ...(await list(drafts)), // modules still in design
  testFile,
];

const db = await PGlite.create({ extensions: { postgis } });
console.log((await db.query('select version()')).rows[0].version);

for (const file of files) {
  let sql = await readFile(file, 'utf8');
  // SABOTAGE=<sql> breaks the schema on purpose, to prove that the tests notice.
  if (file === testFile && process.env.SABOTAGE) sql = process.env.SABOTAGE + ';\n' + sql;
  try {
    await db.exec(sql);
    console.log(`ok    ${file}`);
  } catch (e) {
    const at = Number(e.position);
    const line = at ? sql.slice(0, at).split('\n').length : '?';
    console.error(`FAIL  ${file}:${line}  ${e.code ?? ''} ${e.message}\n${e.detail ?? ''}\n${e.where ?? ''}`);
    if (at) console.error(`near: ${sql.slice(Math.max(0, at - 80), at + 120)}`);
    process.exit(1);
  }
}

const { rows } = await db.query('select name, ok, detail from test.results order by n');
const failed = rows.filter((r) => !r.ok);
for (const r of failed) console.error(`NOT OK  ${r.name}  ::  ${r.detail}`);
console.log(`${rows.length - failed.length} of ${rows.length} checks passed`);
process.exit(failed.length || !rows.length ? 1 : 0);
