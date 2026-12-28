import {
  ConflictException,
  HttpException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { type DayRule, jalali, type ServerClock, toUtc } from '../core/clock';
import type { Deal, Received } from '../core/deals';
import { CLOCK, DB, type Db } from './db';
import { hashOf, newToken } from './secrets';

export interface Account {
  id: number;
  user_id: number;
  clock: ServerClock;
  plan: 'free' | 'pro' | 'vip';
}

@Injectable()
export class Journal {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CLOCK) private readonly now: () => number,
  ) {}

  /** The token is shown this one time. Afterwards only its hash is known. */
  async open(userId: number, server: string, login: number, clock: ServerClock) {
    const token = newToken('tj');
    const [account] = await this.db.query<{ id: number }>(
      `insert into accounts (user_id, server, login, clock, token_hash)
       values ($1, $2, $3, $4::jsonb, $5) on conflict do nothing returning id`,
      [userId, server, login, JSON.stringify(clock), hashOf(token)],
    );
    if (!account) throw new ConflictException('this account is already in the journal');
    return { id: account.id, token };
  }

  /** The old token stops working in the same moment. */
  async renew(userId: number, accountId: number) {
    const token = newToken('tj');
    const [account] = await this.db.query<{ id: number }>(
      'update accounts set token_hash = $3 where id = $2 and user_id = $1 returning id',
      [userId, accountId, hashOf(token)],
    );
    if (!account) throw new NotFoundException();
    return { id: account.id, token };
  }

  async accountOf(token: string): Promise<Account | undefined> {
    const [account] = await this.db.query<Account>(
      `select a.id, a.user_id, a.clock,
              case when u.plan_until > $2 then u.plan else 'free' end as plan
       from accounts a join users u on u.id = a.user_id where a.token_hash = $1`,
      [hashOf(token), new Date(this.now())],
    );
    return account;
  }

  /** One statement, so copies that arrive together wait for each other and count once. */
  async receive(account: Account, deals: Deal[]): Promise<Received> {
    if (account.plan === 'free')
      throw new HttpException({ code: 'plan', message: 'the connection needs a paid plan' }, 402);
    const unique = [...new Map(deals.map((deal) => [deal.ticket, deal])).values()];
    const rows = unique
      .sort((a, b) => a.ticket - b.ticket)
      .map((deal) => ({
        ...deal,
        at: new Date(toUtc(deal.time, account.clock)).toISOString(),
      }));
    const changed = await this.db.query<{ fresh: boolean }>(
      `insert into deals (account_id, ticket, position, entry, symbol, side, volume,
                          profit, commission, swap, server_time, at)
       select $1, d.ticket, d.position, d.entry, d.symbol, d.side, d.volume,
              d.profit, d.commission, d.swap, d.time, d.at
       from jsonb_to_recordset($2::jsonb) as d(ticket bigint, position bigint, entry text,
              symbol text, side text, volume integer, profit integer, commission integer,
              swap integer, time timestamp, at timestamptz)
       on conflict (account_id, ticket) do update
         set position = excluded.position, entry = excluded.entry, symbol = excluded.symbol,
             side = excluded.side, volume = excluded.volume, profit = excluded.profit,
             commission = excluded.commission, swap = excluded.swap,
             server_time = excluded.server_time, at = excluded.at
         where (deals.position, deals.entry, deals.symbol, deals.side, deals.volume, deals.profit,
                deals.commission, deals.swap, deals.server_time)
           is distinct from
               (excluded.position, excluded.entry, excluded.symbol, excluded.side, excluded.volume,
                excluded.profit, excluded.commission, excluded.swap, excluded.server_time)
       returning (xmax = 0) as fresh`,
      [account.id, JSON.stringify(rows)],
    );
    const stored = changed.filter((row) => row.fresh).length;
    const corrected = changed.length - stored;
    return { stored, corrected, repeated: deals.length - changed.length };
  }

  /** A position's opening costs are shown on the day it first closes, next to its result. */
  async days(account: Account, year: number, month: number, rule: DayRule) {
    const rows = await this.db.query<{ at: Date; server_time: string; net: number }>(
      `with first_close as (
         select position, min(at) as at, min(server_time) as server_time
         from deals where account_id = $1 and entry = 'out' group by position
       )
       select coalesce(f.at, d.at) as at,
              to_char(coalesce(f.server_time, d.server_time), 'YYYY-MM-DD"T"HH24:MI:SS') as server_time,
              d.profit + d.commission + d.swap as net
       from deals d
       left join first_close f on f.position = d.position and d.entry = 'in'
       where d.account_id = $1`,
      [account.id],
    );
    const days = new Map<number, number>();
    let total = 0;
    for (const row of rows) {
      total += row.net;
      const day =
        rule === 'server'
          ? jalali(Date.parse(`${row.server_time}Z`), 'UTC')
          : jalali(new Date(row.at).getTime(), 'Asia/Tehran');
      if (day.year === year && day.month === month)
        days.set(day.day, (days.get(day.day) ?? 0) + row.net);
    }
    return {
      total,
      days: [...days].sort((a, b) => a[0] - b[0]).map(([day, net]) => ({ day, net })),
    };
  }
}
