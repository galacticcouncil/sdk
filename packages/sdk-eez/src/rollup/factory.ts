import { RollupClient } from './client';
import type { RollupOpts } from './types';

export function createRollup(opts: RollupOpts): RollupClient {
  return new RollupClient(opts);
}
