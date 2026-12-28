import { createHash } from 'node:crypto';
import type { Look, Transfer } from '../core/usdt';

/** Looks a hash up on one network. BEP20 and TON would each be another function of this shape. */
export type Reader = (hash: string) => Promise<Look>;

export const TETHER_ON_TRON = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';

/** keccak256('Transfer(address,address,uint256)') */
const TRANSFER = 'ddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

const sha = (data: Buffer): Buffer => createHash('sha256').update(data).digest();

/** The T... form of an address that arrives as the last 20 bytes of a hex word */
export function base58(hex: string): string {
  const body = Buffer.from(`41${hex.slice(-40)}`, 'hex');
  const bytes = Buffer.concat([body, sha(sha(body)).subarray(0, 4)]);
  let rest = BigInt(`0x${bytes.toString('hex')}`);
  let text = '';
  for (; rest > 0n; rest /= 58n) text = ALPHABET[Number(rest % 58n)] + text;
  return text;
}

interface TransactionInfo {
  id?: string;
  blockTimeStamp?: number;
  receipt?: { result?: string };
  log?: { address: string; topics: string[]; data: string }[];
}

export function read(info: TransactionInfo, final: boolean): Look {
  const transfers = (info.log ?? [])
    .filter((log) => log.topics[0] === TRANSFER && log.topics.length === 3)
    .map((log): Transfer => ({
      token: base58(log.address),
      to: base58(log.topics[2]!),
      amount: Number(BigInt(`0x${log.data || '0'}`)),
    }));
  return {
    seen: 'transaction',
    ok: info.receipt?.result === 'SUCCESS',
    final,
    at: info.blockTimeStamp ?? 0,
    transfers,
  };
}

/**
 * Asks the solidity endpoint first: it only knows blocks that can no longer be undone, so nobody
 * has to count confirmations.
 */
export function tron(options: { url?: string; key?: string; fetch?: typeof fetch } = {}): Reader {
  const { url = 'https://api.trongrid.io', key, fetch: send = fetch } = options;
  const ask = async (chain: 'walletsolidity' | 'wallet', hash: string) => {
    const response = await send(`${url}/${chain}/gettransactioninfobyid`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(key && { 'tron-pro-api-key': key }) },
      body: JSON.stringify({ value: hash }),
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) throw new Error(`the node answered ${response.status}`);
    return (await response.json()) as TransactionInfo;
  };
  return async (hash) => {
    try {
      const settled = await ask('walletsolidity', hash);
      if (settled.id) return read(settled, true);
      const recent = await ask('wallet', hash);
      return recent.id ? read(recent, false) : { seen: 'nothing' };
    } catch {
      return { seen: 'no answer' };
    }
  };
}
