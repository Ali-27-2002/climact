// The real migrations on an in-memory Postgres that the Python tests can connect to. Prints "ready".
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { postgis } from '@electric-sql/pglite-postgis';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

const repo = join(import.meta.dirname, '../../..');
const migrations = join(repo, 'supabase/migrations');
const db = await PGlite.create({ extensions: { postgis } });
await db.exec(readFileSync(join(repo, 'docs/schema/tests/00_supabase_shim.sql'), 'utf8'));
for (const file of readdirSync(migrations).sort()) await db.exec(readFileSync(join(migrations, file), 'utf8'));
await db.exec(readFileSync(join(import.meta.dirname, 'sites.sql'), 'utf8'));
const server = new PGLiteSocketServer({ db, port: Number(process.argv[2]), host: '127.0.0.1' });
await server.start();
console.log('ready');
