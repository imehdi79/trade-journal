import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { amountFor, judge, USDT, type Verdict } from '../core/usdt';
import { CLOCK, DB, type Db, type Sql } from './db';
import { type Reader, TETHER_ON_TRON } from './tron';

export const READER = Symbol('Reader');
export const WALLET = Symbol('Wallet');

export const prices = { pro: 29 * USDT, vip: 59 * USDT };
export type PaidPlan = keyof typeof prices;

interface InvoiceRow {
  id: string;
  user_id: number;
  plan: PaidPlan;
  address: string;
  amount: number;
  status: string;
  created_at: Date;
}

@Injectable()
export class Billing {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CLOCK) private readonly now: () => number,
    @Inject(READER) private readonly look: Reader,
    @Inject(WALLET) private readonly wallet: string,
  ) {}

  async invoice(userId: number, plan: PaidPlan) {
    return this.db.transaction(async (sql) => {
      // One at a time, so two buyers never get the same amount
      await sql.query("select pg_advisory_xact_lock(hashtext('invoice amounts'))");
      const taken = await sql.query<{ amount: number }>(
        "select amount from invoices where address = $1 and status in ('open', 'review')",
        [this.wallet],
      );
      const amount = amountFor(
        prices[plan],
        taken.map((row) => Number(row.amount)),
      );
      const [row] = await sql.query<InvoiceRow>(
        `insert into invoices (user_id, plan, network, address, amount, created_at)
         values ($1, $2, 'TRC20', $3, $4, $5) returning *`,
        [userId, plan, this.wallet, amount, new Date(this.now())],
      );
      return { id: row!.id, network: 'TRC20', address: row!.address, amount, status: row!.status };
    });
  }

  /** The network is asked outside any transaction, so a slow node holds no connection. */
  async claim(userId: number, invoiceId: string, hash: string): Promise<Verdict> {
    const invoice = await this.owned(invoiceId, userId);
    if (invoice.status === 'paid') throw new ConflictException('this invoice is already paid');
    const answer = await this.look(hash);
    return this.db.transaction(async (sql) => {
      const [locked] = await sql.query<InvoiceRow>(
        'select * from invoices where id = $1 for update',
        [invoiceId],
      );
      if (locked!.status === 'paid') throw new ConflictException('this invoice is already paid');
      const used = await sql.query('select 1 from payments where network = $1 and hash = $2', [
        'TRC20',
        hash,
      ]);
      const others = await sql.query<{ amount: number }>(
        "select amount from invoices where address = $1 and id <> $2 and status in ('open', 'review')",
        [invoice.address, invoiceId],
      );
      let verdict = judge(
        {
          id: invoice.id,
          address: invoice.address,
          amount: Number(invoice.amount),
          createdAt: new Date(invoice.created_at).getTime(),
        },
        answer,
        {
          token: TETHER_ON_TRON,
          used: used.length > 0,
          others: others.map((row) => Number(row.amount)),
        },
      );
      if (verdict.state === 'paid') {
        const [taken] = await sql.query(
          `insert into payments (network, hash, invoice_id, amount)
           values ('TRC20', $1, $2, $3) on conflict do nothing returning hash`,
          [hash, invoiceId, verdict.amount],
        );
        if (taken) await this.settle(sql, locked!);
        else verdict = { state: 'refused', reason: 'used' };
      } else if (verdict.state === 'review') {
        await sql.query("update invoices set status = 'review' where id = $1", [invoiceId]);
      }
      await this.note(sql, invoiceId, hash, verdict);
      return verdict;
    });
  }

  /** Payments the rules could not settle alone: too little, or too much */
  async waiting() {
    return this.db.query(
      `select distinct on (i.id) i.id, u.name, i.plan, i.amount::float8 as asked,
              c.amount::float8 as received, c.hash, c.reason
       from invoices i
       join users u on u.id = i.user_id
       join claims c on c.invoice_id = i.id and c.state = 'review'
       where i.status = 'review' order by i.id, c.id desc`,
    );
  }

  async accept(adminId: number, invoiceId: string): Promise<{ paid: boolean }> {
    return this.db.transaction(async (sql) => {
      const [invoice] = await sql.query<InvoiceRow>(
        "select * from invoices where id = $1 and status = 'review' for update",
        [invoiceId],
      );
      if (!invoice) throw new NotFoundException('nothing to decide here');
      const [claim] = await sql.query<{ hash: string; amount: number }>(
        `select hash, amount from claims where invoice_id = $1 and state = 'review'
         order by id desc limit 1`,
        [invoiceId],
      );
      const [taken] = await sql.query(
        `insert into payments (network, hash, invoice_id, amount, accepted_by)
         values ('TRC20', $1, $2, $3, $4) on conflict do nothing returning hash`,
        [claim!.hash, invoiceId, claim!.amount, adminId],
      );
      if (!taken) throw new ConflictException('this hash has already paid for another invoice');
      await this.settle(sql, invoice);
      return { paid: true };
    });
  }

  /** The plan and the payment are saved together. Paying early adds to the days that are left. */
  private async settle(sql: Sql, invoice: InvoiceRow): Promise<void> {
    const now = new Date(this.now());
    await sql.query("update invoices set status = 'paid', paid_at = $2 where id = $1", [
      invoice.id,
      now,
    ]);
    await sql.query(
      `update users set plan = $2, plan_until = greatest(plan_until, $3) + interval '30 days'
       where id = $1`,
      [invoice.user_id, invoice.plan, now],
    );
  }

  private note(sql: Sql, invoiceId: string, hash: string, verdict: Verdict) {
    return sql.query(
      'insert into claims (invoice_id, hash, state, reason, amount) values ($1, $2, $3, $4, $5)',
      [invoiceId, hash, verdict.state, verdict.reason, verdict.amount ?? null],
    );
  }

  private async owned(invoiceId: string, userId: number): Promise<InvoiceRow> {
    const [invoice] = await this.db.query<InvoiceRow>(
      'select * from invoices where id = $1 and user_id = $2',
      [invoiceId, userId],
    );
    if (!invoice) throw new NotFoundException();
    return invoice;
  }
}
