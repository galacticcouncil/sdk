import { jest } from '@jest/globals';

import { relayFeeCeiling, relayFeeQuote } from './relayFee';

/** 500k gas at a 0.3 gwei level and a 1,000 wei tip, × 1.2 margin. */
const GAS = 500_000n;
const LEVEL = 300_000_000n;
const TIP = 1_000n;
const FEE = (GAS * (LEVEL + TIP) * 12n) / 10n;

function quoter(spot: bigint) {
  return jest.fn(async () => ({
    ok: true,
    json: async () => ({
      feeRequested: FEE.toString(),
      gasLimit: GAS.toString(),
      gasPriceWei: (LEVEL + TIP).toString(),
      levelGasPriceWei: LEVEL.toString(),
      spotGasPriceWei: spot.toString(),
      spike: false,
    }),
  }));
}

describe('relayFeeQuote', () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
  });

  it('reads feeRequested from the v2 relay fee', async () => {
    const fetch = quoter(LEVEL);
    global.fetch = fetch as any;
    await expect(relayFeeCeiling('https://q')).resolves.toBe(FEE);
    expect((fetch.mock.calls[0] as any)[0]).toBe('https://q/v2/relay-fee');
  });

  it('relays now while gas now × 1.2 fits the fee', async () => {
    // Fits exactly when spot + tip = (level + tip) × 1.2 / 1.2.
    global.fetch = quoter(LEVEL) as any;
    await expect(relayFeeQuote('https://q')).resolves.toEqual({
      ceiling: FEE,
      costNow: GAS * (LEVEL + TIP),
      relayNow: true,
    });
    global.fetch = quoter(LEVEL + 1n) as any;
    expect((await relayFeeQuote('https://q')).relayNow).toBe(false);
  });

  it('prices the relay now at gas now, without margin', async () => {
    const spot = 3n * LEVEL;
    global.fetch = quoter(spot) as any;
    const q = await relayFeeQuote('https://q');
    expect(q.costNow).toBe(GAS * (spot + TIP));
    expect(q.ceiling).toBe(FEE);
  });

  it('throws on a quoter error', async () => {
    global.fetch = jest.fn(async () => ({
      ok: false,
      status: 503,
      text: async () => '{"error":"gas history loading"}',
    })) as any;
    await expect(relayFeeCeiling('https://q')).rejects.toThrow(
      'Relay fee quoter 503: {"error":"gas history loading"}'
    );
  });
});
