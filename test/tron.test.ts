import { describe, expect, it } from 'vitest';
import { base58, read, TETHER_ON_TRON, tron } from '../api/tron';

const word = (hex: string) => hex.padStart(64, '0');
const receiver = '1111111111111111111111111111111111111111';

/** The shape of a TRC20 transfer as gettransactioninfobyid returns it, with made-up wallets */
const info = {
  id: 'ab'.repeat(32),
  blockNumber: 84_000_000,
  blockTimeStamp: 1_796_000_000_000,
  contract_address: '41a614f803b6fd780986a42c78ec9c7f77e6ded13c',
  receipt: { result: 'SUCCESS' },
  log: [
    {
      address: 'a614f803b6fd780986a42c78ec9c7f77e6ded13c',
      topics: [
        'ddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef',
        word('2222222222222222222222222222222222222222'),
        word(receiver),
      ],
      data: word((29_070_000).toString(16)),
    },
  ],
};

const node = (answers: Record<string, unknown>, status = 200) =>
  tron({
    url: 'https://node',
    fetch: (async (url: string | URL | Request) => {
      const chain = String(url).split('/')[3]!;
      return new Response(JSON.stringify(answers[chain] ?? {}), { status });
    }) as typeof fetch,
  });

describe('the Tron reader', () => {
  it('writes addresses the way wallets show them', () => {
    expect(base58('a614f803b6fd780986a42c78ec9c7f77e6ded13c')).toBe(TETHER_ON_TRON);
  });

  it('reads token, receiver and amount from the event, not from the memo or a name', () => {
    expect(read(info, true)).toEqual({
      seen: 'transaction',
      ok: true,
      final: true,
      at: 1_796_000_000_000,
      transfers: [{ token: TETHER_ON_TRON, to: base58(receiver), amount: 29_070_000 }],
    });
  });

  it('calls a transaction final only when the solidity node knows it', async () => {
    expect(await node({ walletsolidity: info })('x')).toMatchObject({ final: true });
    expect(await node({ wallet: info })('x')).toMatchObject({ final: false });
    expect(await node({})('x')).toEqual({ seen: 'nothing' });
  });

  it('never turns an error into a "no"', async () => {
    expect(await node({ walletsolidity: info }, 503)('x')).toEqual({ seen: 'no answer' });
    const down = tron({ fetch: () => Promise.reject(new Error('down')) });
    expect(await down('x')).toEqual({ seen: 'no answer' });
  });

  it('marks a reverted transfer as failed', () => {
    expect(read({ ...info, receipt: { result: 'OUT_OF_ENERGY' }, log: [] }, true)).toMatchObject({
      ok: false,
      transfers: [],
    });
  });
});
