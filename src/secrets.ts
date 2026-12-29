import { randomBytes } from 'node:crypto';
import { Client } from 'pg';
import { db } from './env';

export interface Secrets { cookie: string; mcp: string; upload: string; admin: string }

const client = () => new Client({ host: db.host, port: db.port, user: db.username, password: db.password, database: db.database, ssl: db.ssl });

/** During a redeploy the old and new instance briefly overlap. Only one may run migrations and first setup. */
export async function startupLock(): Promise<() => Promise<void>> {
  const c = client();
  await c.connect();
  await c.query('select pg_advisory_lock(827340)');
  return () => c.end();
}

/** Secrets are created on first start and live in Postgres, so they survive a redeploy and nobody has to fill them in. */
export async function loadSecrets(): Promise<Secrets> {
  const c = client();
  await c.connect();
  try {
    await c.query('create table if not exists app_secret(key text primary key, value text not null)');
    for (const k of ['cookie', 'mcp', 'upload', 'admin']) {
      await c.query('insert into app_secret values($1,$2) on conflict do nothing', [k, randomBytes(32).toString('base64')]);
    }
    const { rows } = await c.query('select key, value from app_secret');
    return Object.fromEntries(rows.map(r => [r.key, r.value])) as unknown as Secrets;
  } finally {
    await c.end();
  }
}
