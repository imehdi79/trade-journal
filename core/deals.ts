/**
 * One deal, as the history of a MetaTrader 5 account lists it. Opening and closing are separate
 * deals; every deal of one position carries the same position number.
 */
export interface Deal {
  /** DEAL_TICKET, never repeated on one trade server */
  ticket: number;
  /** DEAL_POSITION_ID, shared by the opening and by every partial close */
  position: number;
  entry: 'in' | 'out';
  symbol: string;
  side: 'buy' | 'sell';
  /** Hundredths of a lot */
  volume: number;
  /** Money is whole cents, so sums never drift */
  profit: number;
  commission: number;
  swap: number;
  /** The clock of the trade server, without a zone: 2026-12-08T23:40:00 */
  time: string;
}

export const net = (deal: Deal): number => deal.profit + deal.commission + deal.swap;

export const total = (deals: Iterable<Deal>): number => {
  let sum = 0;
  for (const deal of deals) sum += net(deal);
  return sum;
};

export interface Received {
  stored: number;
  corrected: number;
  repeated: number;
}

const same = (a: Deal, b: Deal): boolean =>
  (Object.keys(a) as (keyof Deal)[]).every((key) => a[key] === b[key]);

/** The rule the API enforces in SQL, for one account: a ticket is one row, however often it comes. */
export function receive(journal: Map<number, Deal>, incoming: Deal[]): Received {
  const result: Received = { stored: 0, corrected: 0, repeated: 0 };
  for (const deal of incoming) {
    const known = journal.get(deal.ticket);
    if (!known) result.stored++;
    else if (same(known, deal)) result.repeated++;
    else result.corrected++;
    journal.set(deal.ticket, deal);
  }
  return result;
}

/** What a first version usually does: closed trades only, one row per position, first one wins. */
export function receiveSimply(journal: Map<number, Deal>, incoming: Deal[]): void {
  for (const deal of incoming) {
    if (deal.entry === 'out' && !journal.has(deal.position)) journal.set(deal.position, deal);
  }
}
