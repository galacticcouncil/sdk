import { Hop } from '../pool/types';

import { IceClient } from './IceClient';
import { isIceRoutable } from './routing';

const DEADLINE_MARGIN_MS = 60_000;

export class IceApi {
  private readonly client: IceClient;

  constructor(client: IceClient) {
    this.client = client;
  }

  /**
   * Whether every venue on a route is open to the ICE solver.
   *
   * - Reads `ICE.SolverRouting` at the client's block
   * - Rejects when the table can't be read; the caller picks the fallback
   *
   * @param swaps - route hops, as a router quote returns them
   */
  async isRoutable(swaps: Hop[]): Promise<boolean> {
    const routing = await this.client.getSolverRouting();
    return isIceRoutable(swaps, routing);
  }

  /**
   * Intent deadline a duration from now, in chain time.
   *
   * - Counts from the best block's timestamp, not the local clock or a pinned block
   * - Capped a minute short of `Intent.MaxAllowedIntentDuration`, checked at inclusion
   * - Too short a duration expires before the solver sees it
   *
   * @param durationMs - how long the intent stays open, in ms
   */
  async getDeadline(durationMs: number): Promise<bigint> {
    const [now, maxDuration] = await Promise.all([
      this.client.getTimestamp(),
      this.client.getMaxIntentDuration(),
    ]);
    const cap = Number(maxDuration) - DEADLINE_MARGIN_MS;
    const duration = Math.min(Math.round(durationMs), cap);
    return now + BigInt(duration);
  }
}
