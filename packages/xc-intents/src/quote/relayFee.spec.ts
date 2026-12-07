import { jest } from '@jest/globals';

import { relayFeeCeiling } from './relayFee';

describe('relayFeeCeiling', () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
  });

  it('reads feeRequested from the v2 relay fee', async () => {
    const fetch = jest.fn(async () => ({
      ok: true,
      json: async () => ({ feeRequested: '212000000000000', spike: false }),
    }));
    global.fetch = fetch as any;
    await expect(relayFeeCeiling('https://q')).resolves.toBe(
      212_000_000_000_000n
    );
    expect((fetch.mock.calls[0] as any)[0]).toBe('https://q/v2/relay-fee');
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
