/** Amounts of USDT are millionths, the smallest unit of the token on Tron */
export const USDT = 1_000_000;

export interface Invoice {
  id: string;
  address: string;
  amount: number;
  createdAt: number;
}

export interface Transfer {
  /** The contract that moved the money. A name like "USDT" proves nothing. */
  token: string;
  to: string;
  amount: number;
}

/** What the network said about a hash. Silence is its own answer, never a "no". */
export type Look =
  | { seen: 'transaction'; ok: boolean; final: boolean; at: number; transfers: Transfer[] }
  | { seen: 'nothing' }
  | { seen: 'no answer' };

export type Reason =
  | 'matched'
  | 'used'
  | 'no answer'
  | 'not found'
  | 'not final'
  | 'failed'
  | 'other token'
  | 'other address'
  | 'before invoice'
  | 'other invoice'
  | 'short'
  | 'over';

export interface Verdict {
  state: 'paid' | 'waiting' | 'review' | 'refused';
  reason: Reason;
  /** What reached our address, when something did */
  amount?: number;
}

export interface Context {
  token: string;
  /** This hash has already paid for something */
  used: boolean;
  /** Amounts of the other open invoices */
  others: number[];
}

/**
 * A hash is public: anyone can copy a stranger's payment from the explorer and claim it first. The
 * amount is what ties a payment to one invoice, so it has to match to the last digit.
 */
export function judge(invoice: Invoice, look: Look, context: Context): Verdict {
  if (context.used) return { state: 'refused', reason: 'used' };
  if (look.seen === 'no answer') return { state: 'waiting', reason: 'no answer' };
  if (look.seen === 'nothing') return { state: 'waiting', reason: 'not found' };
  if (!look.ok) return { state: 'refused', reason: 'failed' };

  const tokens = look.transfers.filter((t) => t.token === context.token);
  if (tokens.length === 0) return { state: 'refused', reason: 'other token' };
  const ours = tokens.filter((t) => t.to === invoice.address);
  if (ours.length === 0) return { state: 'refused', reason: 'other address' };
  if (look.at < invoice.createdAt) return { state: 'refused', reason: 'before invoice' };

  const amount = ours.reduce((sum, t) => sum + t.amount, 0);
  if (amount !== invoice.amount) {
    if (context.others.includes(amount))
      return { state: 'refused', reason: 'other invoice', amount };
    return { state: 'review', reason: amount < invoice.amount ? 'short' : 'over', amount };
  }
  if (!look.final) return { state: 'waiting', reason: 'not final', amount };
  return { state: 'paid', reason: 'matched', amount };
}

/** The price plus the first free cent, so no two open invoices ask for the same amount */
export function amountFor(price: number, taken: number[]): number {
  for (let cent = 1; cent < 100; cent++) {
    const amount = price + (cent * USDT) / 100;
    if (!taken.includes(amount)) return amount;
  }
  throw new Error('too many open invoices for one address');
}
