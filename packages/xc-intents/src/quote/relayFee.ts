import { BPS, RELAY_HEADROOM_BPS } from '../consts';

/** Timeout for quoter and scan requests, ms. */
const HTTP_TIMEOUT_MS = 30_000;

/** The relay fee, and whether Ethereum gas lets an order relay now. */
export interface RelayFeeQuote {
  /** Fixed fee per order, wei: the ceiling `C` the order commits to */
  ceiling: bigint;
  /** Ethereum gas of a relay at the moment's gas, wei: no margin */
  costNow: bigint;
  /** A relay priced now fits the fee with `RELAY_HEADROOM_BPS` to spare */
  relayNow: boolean;
}

/** `GET /v2/relay-fee`, the fields read. Amounts are decimal strings in wei. */
interface RelayFeeResponse {
  feeRequested: string;
  gasLimit: string;
  /** Level plus the tip now */
  gasPriceWei: string;
  levelGasPriceWei: string;
  spotGasPriceWei: string;
}

/**
 * Relay fee, and whether it covers a relay now.
 *
 * - Quoter's fixed Ethereum delivery fee, margin included
 * - Priced from a 7-day gas level, not the moment's gas: a spike leaves it unchanged
 * - `relayNow`: gas × (base fee now + tip) × headroom ≤ fee — the relayer's rule, with room for gas
 *   to rise before the order lands; false means it would wait for gas to drop
 * - `costNow`: gas × (base fee now + tip), what a relay burns at this moment
 * - Read at submission, never cache
 *
 * @param quoterUrl - quoter base url
 */
export async function relayFeeQuote(quoterUrl: string): Promise<RelayFeeQuote> {
  const res = await fetch(`${quoterUrl}/v2/relay-fee`, {
    signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`Relay fee quoter ${res.status}: ${await res.text()}`);
  }
  const q = (await res.json()) as RelayFeeResponse;
  const ceiling = BigInt(q.feeRequested);
  const tip = BigInt(q.gasPriceWei) - BigInt(q.levelGasPriceWei);
  const costNow = BigInt(q.gasLimit) * (BigInt(q.spotGasPriceWei) + tip);
  return {
    ceiling,
    costNow,
    relayNow: costNow * RELAY_HEADROOM_BPS <= ceiling * BPS,
  };
}

/**
 * Relay ceiling `C` the order commits to.
 *
 * - The fee of {@link relayFeeQuote}
 *
 * @param quoterUrl - quoter base url
 */
export async function relayFeeCeiling(quoterUrl: string): Promise<bigint> {
  return (await relayFeeQuote(quoterUrl)).ceiling;
}
