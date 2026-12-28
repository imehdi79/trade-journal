import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../api/app';
import { type Db, migrate, openDb } from '../api/db';
import { hashOf } from '../api/secrets';
import { TETHER_ON_TRON } from '../api/tron';
import { terminal } from '../core/demo';
import { total } from '../core/deals';
import type { Look } from '../core/usdt';

const wallet = 'TOurOwnAddress';
const DAY = 86_400_000;
let app: NestFastifyApplication;
let db: Db;
let now = Date.UTC(2026, 11, 21, 9);
let chain: Record<string, Look> = {};

const call = async (method: 'GET' | 'POST', url: string, token?: string, payload?: object) => {
  const response = await app.inject({
    method,
    url,
    headers: token ? { authorization: `Bearer ${token}` } : {},
    ...(payload ? { payload } : {}),
  });
  return { status: response.statusCode, body: response.json() };
};
const hash = (letter: string) => letter.repeat(64);
const sent = (amount: number, change: object = {}): Look => ({
  seen: 'transaction',
  ok: true,
  final: true,
  at: now + 60_000,
  transfers: [{ token: TETHER_ON_TRON, to: wallet, amount }],
  ...change,
});
const planOf = async (name: string) => {
  const [user] = await db.query<{ plan: string; plan_until: Date | null }>(
    'select plan, plan_until from users where name = $1',
    [name],
  );
  return {
    plan: user!.plan,
    days: user!.plan_until ? (new Date(user!.plan_until).getTime() - now) / DAY : 0,
  };
};
const openAccount = async (token: string, login = 5012384, server = 'Broker-A') =>
  (await call('POST', '/accounts', token, { server, login })).body as { id: number; token: string };

beforeAll(async () => {
  db = openDb(process.env.TEST_DATABASE_URL ?? '');
  await migrate(db);
  const module = await Test.createTestingModule({
    imports: [
      AppModule.with({
        db,
        wallet,
        clock: () => now,
        look: async (id) => chain[id] ?? { seen: 'nothing' },
      }),
    ],
  }).compile();
  app = module.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
});

beforeEach(async () => {
  chain = {};
  await db.query(
    'truncate users, sessions, accounts, deals, invoices, payments, claims restart identity cascade',
  );
  for (const [name, plan, admin] of [
    ['sara', 'pro', false],
    ['navid', 'free', false],
    ['admin', 'free', true],
  ] as const) {
    await db.query(
      `with u as (insert into users (name, plan, plan_until, is_admin)
                  values ($1, $2, $3, $4) returning id)
       insert into sessions select $5, id, $6 from u`,
      [
        name,
        plan,
        plan === 'free' ? null : new Date(now + 5 * DAY),
        admin,
        hashOf(name),
        new Date(now + DAY),
      ],
    );
  }
});

afterAll(async () => {
  await app.close();
  await db.close();
});

describe('deals from the Expert Advisor', () => {
  const deals = terminal(new Set(['partial', 'commission', 'midnight']));

  it('need the token of the account, and the old one dies when it is renewed', async () => {
    expect((await call('POST', '/deals', undefined, { deals })).status).toBe(401);
    expect((await call('POST', '/deals', 'tj_guess', { deals })).status).toBe(401);
    const account = await openAccount('sara');
    const renewed = (await call('POST', `/accounts/${account.id}/token`, 'sara')).body;
    expect((await call('POST', '/deals', account.token, { deals })).status).toBe(401);
    expect((await call('POST', '/deals', renewed.token, { deals })).status).toBe(200);
    expect((await call('POST', `/accounts/${account.id}/token`, 'navid')).status).toBe(404);
  });

  it('are never kept with a readable token', async () => {
    const { token } = await openAccount('sara');
    const [row] = await db.query<{ token_hash: string }>('select token_hash from accounts');
    expect(row!.token_hash).toBe(hashOf(token));
    expect(row!.token_hash).not.toContain(token);
  });

  it('are refused on the free plan by the server, not only hidden in the page', async () => {
    const { token } = await openAccount('navid');
    const answer = await call('POST', '/deals', token, { deals });
    expect(answer.status).toBe(402);
    expect(answer.body.code).toBe('plan');
  });

  it('stop being accepted when the plan runs out', async () => {
    const { token } = await openAccount('sara');
    now += 6 * DAY;
    expect((await call('POST', '/deals', token, { deals })).status).toBe(402);
    now -= 6 * DAY;
  });

  it('count once, even when five copies arrive together', async () => {
    const { token } = await openAccount('sara');
    const all = await Promise.all(
      Array.from({ length: 5 }, () => call('POST', '/deals', token, { deals })),
    );
    expect(all.map((r) => r.status)).toEqual([200, 200, 200, 200, 200]);
    expect(all.reduce((sum, r) => sum + r.body.stored, 0)).toBe(deals.length);
    expect(all.reduce((sum, r) => sum + r.body.repeated, 0)).toBe(deals.length * 4);
    const calendar = (await call('GET', '/calendar?month=1405-09', token)).body;
    expect(calendar.total).toBe(total(deals));
  });

  it('are corrected when the broker changes one', async () => {
    const { token } = await openAccount('sara');
    await call('POST', '/deals', token, { deals });
    const [first, ...rest] = deals;
    const changed = [{ ...first!, commission: first!.commission - 100 }, ...rest];
    const answer = (await call('POST', '/deals', token, { deals: changed })).body;
    expect(answer).toEqual({ stored: 0, corrected: 1, repeated: deals.length - 1 });
    const calendar = (await call('GET', '/calendar?month=1405-09', token)).body;
    expect(calendar.total).toBe(total(deals) - 100);
  });

  it('land on the day the user chose, and both choices add up to the same total', async () => {
    const { token } = await openAccount('sara');
    await call('POST', '/deals', token, { deals });
    const at = async (rule: string) => {
      const { days, total: sum } = (await call('GET', `/calendar?month=1405-09&day=${rule}`, token))
        .body;
      const map = new Map(days.map((d: { day: number; net: number }) => [d.day, d.net]));
      expect([...map.values()].reduce((a: number, b) => a + (b as number), 0)).toBe(sum);
      return map;
    };
    const [tehran, server] = [await at('tehran'), await at('server')];
    expect([tehran.has(17), tehran.has(18)]).toEqual([false, true]);
    expect([server.has(17), server.has(18)]).toEqual([true, false]);
  });

  it('stay apart when two brokers gave out the same login', async () => {
    await db.query(`update users set plan = 'pro', plan_until = $1 where name = 'navid'`, [
      new Date(now + DAY),
    ]);
    const a = await openAccount('sara', 77, 'Broker-A');
    const b = await openAccount('navid', 77, 'Broker-B');
    await call('POST', '/deals', a.token, { deals });
    expect((await call('GET', '/calendar?month=1405-09', b.token)).body.total).toBe(0);
    expect(
      (await call('POST', '/accounts', 'sara', { server: 'Broker-A', login: 77 })).status,
    ).toBe(409);
  });

  it('are checked before anything is stored', async () => {
    const { token } = await openAccount('sara');
    for (const wrong of [
      'no list',
      [{ ...deals[0], time: '2026-12-08 23:40' }],
      [{ ...deals[0], profit: 1.5 }],
      [deals[0], { ticket: 1 }],
    ]) {
      expect((await call('POST', '/deals', token, { deals: wrong })).status).toBe(400);
    }
    expect((await call('GET', '/calendar?month=1405-09', token)).body.days).toEqual([]);
    expect((await call('GET', '/calendar?month=1405-13', token)).status).toBe(400);
  });
});

describe('paying with a transaction hash', () => {
  const order = async (user: string, plan = 'pro') =>
    (await call('POST', '/invoices', user, { plan })).body as { id: string; amount: number };
  const claim = (user: string, id: string, letter: string) =>
    call('POST', `/invoices/${id}/hash`, user, { hash: hash(letter) });

  it('turns the plan on, and adds to days that are left', async () => {
    const [mine, hers] = [await order('navid'), await order('sara')];
    chain = { [hash('a')]: sent(mine.amount), [hash('b')]: sent(hers.amount) };
    expect((await claim('navid', mine.id, 'a')).body.state).toBe('paid');
    expect((await claim('sara', hers.id, 'b')).body.state).toBe('paid');
    expect(await planOf('navid')).toEqual({ plan: 'pro', days: 30 });
    expect(await planOf('sara')).toEqual({ plan: 'pro', days: 35 });
  });

  it('asks every open invoice for a different amount, also when they are made together', async () => {
    const all = await Promise.all(Array.from({ length: 8 }, () => order('navid')));
    expect(new Set(all.map((i) => i.amount)).size).toBe(8);
  });

  it('counts once when five copies of the claim arrive together', async () => {
    const mine = await order('navid');
    chain = { [hash('a')]: sent(mine.amount) };
    const all = await Promise.all(Array.from({ length: 5 }, () => claim('navid', mine.id, 'a')));
    expect(all.filter((r) => r.body.state === 'paid')).toHaveLength(1);
    expect((await planOf('navid')).days).toBe(30);
  });

  it('settles an invoice once when two payments for it are claimed at the same moment', async () => {
    const mine = await order('navid');
    const letters = ['a', 'b', 'c', 'd'];
    chain = Object.fromEntries(letters.map((l) => [hash(l), sent(mine.amount)]));
    const all = await Promise.all(letters.map((l) => claim('navid', mine.id, l)));
    expect(all.map((r) => r.status).sort()).toEqual([200, 409, 409, 409]);
    expect((await planOf('navid')).days).toBe(30);
  });

  it('does not let anyone use a stranger’s payment', async () => {
    const [hers, his] = [await order('sara'), await order('navid')];
    chain = { [hash('a')]: sent(hers.amount) };
    expect((await claim('navid', his.id, 'a')).body).toMatchObject({
      state: 'refused',
      reason: 'other invoice',
    });
    expect((await claim('sara', hers.id, 'a')).body.state).toBe('paid');
    expect((await claim('navid', his.id, 'a')).body.reason).toBe('used');
    expect((await claim('navid', hers.id, 'a')).status).toBe(404);
  });

  it('leaves the invoice open while the network is silent or not final', async () => {
    const mine = await order('navid');
    chain = { [hash('a')]: { seen: 'no answer' } };
    expect((await claim('navid', mine.id, 'a')).body.state).toBe('waiting');
    chain = { [hash('a')]: sent(mine.amount, { final: false }) };
    expect((await claim('navid', mine.id, 'a')).body.reason).toBe('not final');
    chain = { [hash('a')]: sent(mine.amount) };
    expect((await claim('navid', mine.id, 'a')).body.state).toBe('paid');
  });

  it('sends a short payment to the admin, and only the admin can accept it', async () => {
    const mine = await order('navid');
    chain = { [hash('a')]: sent(mine.amount - 500_000) };
    expect((await claim('navid', mine.id, 'a')).body.state).toBe('review');
    expect((await call('GET', '/admin/payments', 'navid')).status).toBe(403);
    const waiting = (await call('GET', '/admin/payments', 'admin')).body;
    expect(waiting).toHaveLength(1);
    expect(waiting[0]).toMatchObject({ name: 'navid', reason: 'short' });
    expect((await call('POST', `/admin/payments/${mine.id}/accept`, 'navid')).status).toBe(403);
    const both = await Promise.all(
      [1, 2].map(() => call('POST', `/admin/payments/${mine.id}/accept`, 'admin')),
    );
    expect(both.map((r) => r.status).sort()).toEqual([200, 404]);
    expect((await planOf('navid')).days).toBe(30);
    expect((await call('GET', '/admin/payments', 'admin')).body).toEqual([]);
  });

  it('refuses text that is not a hash', async () => {
    const mine = await order('navid');
    const answer = await call('POST', `/invoices/${mine.id}/hash`, 'navid', { hash: 'paid!' });
    expect(answer.status).toBe(400);
  });
});
