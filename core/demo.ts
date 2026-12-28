import { type DayRule, dayOf, newYorkClose } from './clock';
import { type Deal, net, receive, receiveSimply, type Received, total } from './deals';

export const events = ['resend', 'partial', 'commission', 'midnight'] as const;
export type Event = (typeof events)[number];

type Row = [
  position: number,
  symbol: string,
  side: 'buy' | 'sell',
  volume: number,
  opened: string,
  closed: string,
  profit: number,
  swap?: number,
];

/** A made-up account in Azar 1405. Times are the server's, money is cents. */
const rows: Row[] = [
  [5501184, 'EURUSD', 'buy', 50, '2026-11-23T10:12:00', '2026-11-23T15:47:00', 6450],
  [5501239, 'XAUUSD', 'sell', 10, '2026-11-24T09:05:00', '2026-11-24T11:31:00', -3820],
  [5501266, 'GBPUSD', 'buy', 30, '2026-11-24T14:40:00', '2026-11-24T18:02:00', 2710],
  [5501410, 'EURUSD', 'sell', 40, '2026-11-26T11:20:00', '2026-11-26T16:55:00', 5120],
  [5501533, 'USDJPY', 'buy', 20, '2026-11-30T08:48:00', '2026-11-30T13:10:00', -2475],
  [5501604, 'XAUUSD', 'buy', 10, '2026-12-01T10:30:00', '2026-12-02T12:15:00', 9860, -415],
  [5501718, 'GBPUSD', 'sell', 30, '2026-12-03T15:05:00', '2026-12-03T17:44:00', -4130],
  [5501902, 'EURUSD', 'buy', 50, '2026-12-07T09:32:00', '2026-12-07T14:26:00', 7380],
  [5502077, 'XAUUSD', 'sell', 10, '2026-12-10T16:03:00', '2026-12-10T19:58:00', 4240],
  [5502168, 'USDJPY', 'sell', 40, '2026-12-14T10:10:00', '2026-12-14T15:20:00', -3355],
  [5502295, 'EURUSD', 'buy', 30, '2026-12-16T11:48:00', '2026-12-16T17:36:00', 3915],
  [5502340, 'GBPUSD', 'buy', 20, '2026-12-17T13:25:00', '2026-12-17T16:09:00', 1840],
];
const lateRow: Row = [
  5501966,
  'XAUUSD',
  'buy',
  20,
  '2026-12-08T18:15:00',
  '2026-12-08T23:40:00',
  5270,
];
const partialPosition = 5502077;
/** Per lot and side */
const COMMISSION = -350;

export function terminal(on: ReadonlySet<Event>): Deal[] {
  const deals: Deal[] = [];
  let ticket = 7_310_400;
  for (const row of on.has('midnight') ? [...rows, lateRow] : rows) {
    const [position, symbol, side, volume, opened, closed, profit, swap = 0] = row;
    const cost = (lots: number) =>
      on.has('commission') ? Math.round((COMMISSION * lots) / 100) : 0;
    const base = { position, symbol };
    const back = side === 'buy' ? 'sell' : 'buy';
    ticket += 7;
    deals.push({
      ...base,
      ticket,
      entry: 'in',
      side,
      volume,
      profit: 0,
      commission: cost(volume),
      swap: 0,
      time: opened,
    });
    const closes: [volume: number, profit: number, time: string][] =
      on.has('partial') && position === partialPosition
        ? [
            [volume * 0.6, 2150, closed],
            [volume * 0.4, 2090, '2026-12-11T10:21:00'],
          ]
        : [[volume, profit, closed]];
    for (const [part, gain, time] of closes) {
      ticket += 3;
      deals.push({
        ...base,
        ticket,
        entry: 'out',
        side: back,
        volume: part,
        profit: gain,
        commission: cost(part),
        swap,
        time,
      });
    }
  }
  return deals.sort((a, b) => a.time.localeCompare(b.time));
}

export interface Outcome {
  terminal: number;
  journal: number;
  simple: number;
  answers: Received[];
  /** `opening` is what the opening deals of that day's trades cost, already inside `journal` */
  days: Map<number, { journal: number; opening: number; simple: number; trades: Deal[] }>;
}

/** Sends the same deals to both journals and adds up what each one shows. */
export function play(on: ReadonlySet<Event>, rule: DayRule): Outcome {
  const deals = terminal(on);
  const journal = new Map<number, Deal>();
  const simple = new Map<number, Deal>();
  const answers: Received[] = [];
  const batches = [deals.slice(0, -6), deals.slice(-6)];
  if (on.has('resend')) batches.push(deals.slice(-6));
  for (const batch of batches) {
    answers.push(receive(journal, batch));
    receiveSimply(simple, batch);
  }

  const days: Outcome['days'] = new Map();
  const cell = (day: number) => {
    const found = days.get(day) ?? { journal: 0, opening: 0, simple: 0, trades: [] };
    days.set(day, found);
    return found;
  };
  // A position's cost of opening belongs to the day it first closes, next to its result
  const firstClose = new Map<number, string>();
  for (const deal of [...journal.values()].sort((a, b) => a.time.localeCompare(b.time))) {
    if (deal.entry === 'out' && !firstClose.has(deal.position))
      firstClose.set(deal.position, deal.time);
  }
  for (const deal of journal.values()) {
    const time = deal.entry === 'in' ? (firstClose.get(deal.position) ?? deal.time) : deal.time;
    const at = cell(dayOf(time, newYorkClose, rule).day);
    at.journal += net(deal);
    if (deal.entry === 'out') at.trades.push(deal);
    else at.opening += net(deal);
  }
  for (const deal of simple.values()) {
    cell(dayOf(deal.time, newYorkClose, 'server').day).simple += net(deal);
  }
  return {
    terminal: total(deals),
    journal: total(journal.values()),
    simple: total(simple.values()),
    answers,
    days,
  };
}
