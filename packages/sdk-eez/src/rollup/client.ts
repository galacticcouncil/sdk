import type { Address, Hash } from 'viem';

import type { RollupConfig } from '../chains';
import { EezClient } from '../client';
import { connect } from '../connect';
import { frontChain } from '../submit';
import type { EezNetwork } from '../types';
import { loadBatches } from './batches';
import { loadChanges } from './changes';
import { loadStatus } from './composer';
import { sentOnL1, sentOnL2 } from './history';
import { loadWalletState } from './state';
import { loadTrace } from './trace';
import type {
  Batch,
  Change,
  EezStore,
  Read,
  RollupContext,
  RollupOpts,
  Side,
  Trace,
  WalletState,
  WalletTx,
} from './types';

function memoryStore(): EezStore {
  const values = new Map<string, unknown>();
  return {
    load: <T>(key: string) => values.get(key) as T | undefined,
    save: (key, value) => {
      values.set(key, value);
    },
  };
}

const networkOf = ({
  l1,
  composer,
  ...l2
}: RollupConfig): EezNetwork<Side> => ({
  chains: [
    { ...l1, key: 'l1', rollupId: 0n, front: composer.l1 },
    { ...l2, key: 'l2', front: composer.l2 },
  ],
});

/**
 * Client for Ethereum and one rollup on top of it.
 *
 * - Adds what one transaction did on each of the two, and the batches between them
 */
export class RollupClient extends EezClient<Side> {
  private readonly ctx: RollupContext;

  constructor({ rollup, store = memoryStore() }: RollupOpts) {
    super(networkOf(rollup));
    this.ctx = {
      ...this.eez,
      composer: connect(frontChain(this.chain.l2)),
      store: store,
    };
  }

  /** The L2's newest block, the last settled one, and the Composer's queue. */
  getStatus() {
    return loadStatus(this.ctx);
  }

  /** The last hour or so of batches, newest first. */
  getBatches(): Promise<Batch[]> {
    return loadBatches(this.ctx);
  }

  /** Everything both chains say about one transaction. */
  getTrace(from: Side, hash: Hash): Promise<Trace> {
    return loadTrace(this.ctx, from, hash);
  }

  /**
   * What a transaction changed. Leaves out a chain whose part is not known. Undefined before it is in a block, or when a chain no longer keeps the values.
   *
   * @param more - values of the contracts it is about
   */
  getChanges(trace: Trace, more?: Read[]): Promise<Change[] | undefined> {
    return loadChanges(this.ctx, trace, more);
  }

  /** Both chains now, and what a wallet has on them. */
  getWalletState(wallet?: Address): Promise<WalletState> {
    return loadWalletState(this.ctx, wallet);
  }

  /** What a wallet sent on the L2, newest first. */
  getSentOnL2(wallet: Address): Promise<WalletTx[]> {
    return sentOnL2(this.ctx, wallet);
  }

  /** What a wallet sent straight to the L2 in the last 9,000 blocks of Ethereum, newest first. */
  getSentOnL1(wallet: Address): Promise<WalletTx[]> {
    return sentOnL1(this.ctx, wallet);
  }
}
