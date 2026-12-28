import { describe, expect, it } from 'vitest';
import { dayOf, monthDays, newYorkClose, toUtc } from '../core/clock';
import { type Deal, receive, total } from '../core/deals';
import { events, play, terminal, type Event } from '../core/demo';
import { amountFor, type Invoice, judge, type Look, USDT } from '../core/usdt';

const iso = (time: string) => new Date(toUtc(time, newYorkClose)).toISOString().slice(0, 16);

describe('the server clock', () => {
  it('is two hours ahead of UTC in winter and three in summer', () => {
    expect(iso('2026-12-08T23:40:00')).toBe('2026-12-08T21:40');
    expect(iso('2026-07-08T23:40:00')).toBe('2026-07-08T20:40');
  });

  it('follows New York in the weeks when only one side has changed its clocks', () => {
    expect(iso('2026-03-16T10:00:00')).toBe('2026-03-16T07:00');
    expect(iso('2026-10-28T10:00:00')).toBe('2026-10-28T07:00');
    expect(iso('2026-11-02T10:00:00')).toBe('2026-11-02T08:00');
  });

  it('accepts a broker with a fixed difference', () => {
    const at = toUtc('2026-07-08T12:00:00', { zone: 'UTC', ahead: 3 });
    expect(new Date(at).toISOString()).toBe('2026-07-08T09:00:00.000Z');
  });

  it('refuses text that is not a time', () => {
    expect(() => toUtc('yesterday', newYorkClose)).toThrow(RangeError);
  });

  it('puts a late trade on the next day in Tehran and on the same day at the broker', () => {
    expect(dayOf('2026-12-08T23:40:00', newYorkClose, 'server').day).toBe(17);
    expect(dayOf('2026-12-08T23:40:00', newYorkClose, 'tehran').day).toBe(18);
  });

  it('knows the length and the first weekday of Jalali months', () => {
    expect(monthDays(1405, 9)).toHaveLength(30);
    expect(monthDays(1405, 9)[0]).toEqual({ day: 1, column: 1 });
    expect(monthDays(1403, 12)).toHaveLength(30);
    expect(monthDays(1404, 12)).toHaveLength(29);
  });
});

describe('deals', () => {
  const deal: Deal = {
    ticket: 1,
    position: 9,
    entry: 'out',
    symbol: 'EURUSD',
    side: 'sell',
    volume: 10,
    profit: 500,
    commission: -35,
    swap: 0,
    time: '2026-12-08T12:00:00',
  };

  it('count once, and a corrected deal replaces the old one', () => {
    const journal = new Map<number, Deal>();
    expect(receive(journal, [deal, deal])).toEqual({ stored: 1, corrected: 0, repeated: 1 });
    expect(receive(journal, [{ ...deal, profit: 0 }]).corrected).toBe(1);
    expect(total(journal.values())).toBe(-35);
  });

  const every = [...Array(2 ** events.length).keys()].map(
    (bits) => new Set<Event>(events.filter((_, i) => bits & (1 << i))),
  );

  it.each(every.map((on) => [[...on].join(' + ') || 'nothing special', on] as const))(
    'add up to the terminal after: %s',
    (_, on) => {
      for (const rule of ['tehran', 'server'] as const) {
        const result = play(on, rule);
        expect(result.journal).toBe(result.terminal);
        const inDays = [...result.days.values()].reduce((sum, day) => sum + day.journal, 0);
        expect(inDays).toBe(result.terminal);
      }
    },
  );

  it('closing in two steps changes nothing for the terminal, and a third of it for one row per position', () => {
    const plain = play(new Set(), 'tehran');
    const partial = play(new Set<Event>(['partial']), 'tehran');
    expect(partial.terminal).toBe(plain.terminal);
    expect(partial.simple).toBe(plain.simple - 2090);
  });

  it('never repeats a ticket in the made-up account', () => {
    const tickets = terminal(new Set(events)).map((d) => d.ticket);
    expect(new Set(tickets).size).toBe(tickets.length);
  });
});

describe('a payment claimed by its hash', () => {
  const token = 'tether';
  const invoice: Invoice = { id: 'a', address: 'ours', amount: 29.07 * USDT, createdAt: 1_000 };
  const context = { token, used: false, others: [29.03 * USDT] };
  const paid = (change: object = {}, transfer: object = {}): Look => ({
    seen: 'transaction',
    ok: true,
    final: true,
    at: 2_000,
    transfers: [{ token, to: 'ours', amount: 29.07 * USDT, ...transfer }],
    ...change,
  });

  it.each<[string, Look, string, string]>([
    ['matches to the last digit', paid(), 'paid', 'matched'],
    ['is not final yet', paid({ final: false }), 'waiting', 'not final'],
    ['is unknown to the network', { seen: 'nothing' }, 'waiting', 'not found'],
    ['gets no answer', { seen: 'no answer' }, 'waiting', 'no answer'],
    ['failed on the chain', paid({ ok: false }), 'refused', 'failed'],
    ['moved another token', paid({}, { token: 'USDT' }), 'refused', 'other token'],
    ['went to another address', paid({}, { to: 'theirs' }), 'refused', 'other address'],
    ['is older than the invoice', paid({ at: 500 }), 'refused', 'before invoice'],
    ['is a stranger’s payment', paid({}, { amount: 29.03 * USDT }), 'refused', 'other invoice'],
    ['is too small', paid({}, { amount: 20 * USDT }), 'review', 'short'],
    ['is too large', paid({}, { amount: 30 * USDT }), 'review', 'over'],
  ])('that %s', (_, look, state, reason) => {
    expect(judge(invoice, look, context)).toMatchObject({ state, reason });
  });

  it('works once', () => {
    expect(judge(invoice, paid(), { ...context, used: true }).reason).toBe('used');
  });

  it('gets an amount no other open invoice has', () => {
    expect(amountFor(29 * USDT, [29_010_000, 29_020_000])).toBe(29_030_000);
    const all = Array.from({ length: 99 }, (_, i) => 29 * USDT + (i + 1) * 10_000);
    expect(() => amountFor(29 * USDT, all)).toThrow();
  });
});
