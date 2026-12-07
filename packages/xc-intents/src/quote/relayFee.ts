/** Timeout for quoter and scan requests, ms. */
const HTTP_TIMEOUT_MS = 30_000;

/**
 * Relay ceiling `C` the order commits to.
 *
 * - Quoter's fixed Ethereum delivery fee, margin included
 * - Priced from a 7-day gas level, not the moment's gas: a spike leaves it unchanged
 * - Read at submission, never cache
 *
 * @param quoterUrl - quoter base url
 */
export async function relayFeeCeiling(quoterUrl: string): Promise<bigint> {
  const res = await fetch(`${quoterUrl}/v2/relay-fee`, {
    signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`Relay fee quoter ${res.status}: ${await res.text()}`);
  }
  const { feeRequested } = (await res.json()) as { feeRequested: string };
  return BigInt(feeRequested);
}
