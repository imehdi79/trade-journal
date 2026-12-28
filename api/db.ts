import { readdir, readFile } from 'node:fs/promises';
import { PGlite, types } from '@electric-sql/pglite';
import pg from 'pg';

export interface Sql {
  query<T>(text: string, params?: unknown[]): Promise<T[]>;
}

export interface Db extends Sql {
  /** Runs the work in one transaction: all of it is saved, or none of it. */
  transaction<T>(work: (sql: Sql) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export const DB = Symbol('Db');
export const CLOCK = Symbol('Clock');

// Tickets and amounts are far below 2^53, so both drivers hand them over as numbers
pg.types.setTypeParser(pg.types.builtins.INT8, Number);

function onServer(url: string): Db {
  const pool = new pg.Pool({ connectionString: url });
  return {
    query: async (text, params) => (await pool.query(text, params)).rows,
    async transaction(work) {
      const client = await pool.connect();
      try {
        await client.query('begin');
        const result = await work({
          query: async (text, params) => (await client.query(text, params)).rows,
        });
        await client.query('commit');
        return result;
      } catch (error) {
        await client.query('rollback');
        throw error;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}

/** The same PostgreSQL, compiled to run inside Node, so development and tests need no server. */
function inProcess(): Db {
  const lite = new PGlite({ parsers: { [types.INT8]: Number } });
  return {
    query: async <T>(text: string, params?: unknown[]) => (await lite.query<T>(text, params)).rows,
    transaction: (work) =>
      lite.transaction((tx) =>
        work({
          query: async <T>(text: string, params?: unknown[]) =>
            (await tx.query<T>(text, params)).rows,
        }),
      ) as ReturnType<typeof work>,
    close: () => lite.close(),
  };
}

const folder = new URL('./db/', import.meta.url);

export async function migrate(db: Db): Promise<void> {
  await db.query(
    'create table if not exists migrations (name text primary key, at timestamptz default now())',
  );
  const done = new Set(
    (await db.query<{ name: string }>('select name from migrations')).map((r) => r.name),
  );
  for (const name of (await readdir(folder)).filter((f) => f.endsWith('.sql')).sort()) {
    if (done.has(name)) continue;
    const text = await readFile(new URL(name, folder), 'utf8');
    await db.transaction(async (sql) => {
      for (const statement of split(text)) await sql.query(statement);
      await sql.query('insert into migrations (name) values ($1)', [name]);
    });
  }
}

/** Splits a migration at semicolons, leaving $$ function bodies $$ whole. */
export function split(text: string): string[] {
  const parts: string[] = [];
  let part = '';
  let inBody = false;
  for (const line of text.replace(/^--.*$/gm, '').split('\n')) {
    if ((line.match(/\$\$/g)?.length ?? 0) % 2 === 1) inBody = !inBody;
    part += `${line}\n`;
    if (!inBody && line.trimEnd().endsWith(';')) {
      parts.push(part.trim());
      part = '';
    }
  }
  if (part.trim()) parts.push(part.trim());
  return parts;
}

export const openDb = (url = process.env.DATABASE_URL): Db => (url ? onServer(url) : inProcess());
