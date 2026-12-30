import {
  createRollup,
  hydrationxSepolia,
  Side,
} from '@galacticcouncil/sdk-eez';

import { load, save } from './storage';

export const hydrationx = createRollup({
  rollup: hydrationxSepolia,
  store: { load, save },
});

export const NAME: Record<Side, string> = { l1: 'L1', l2: 'L2' };
/** What the pages call each side in a sentence. */
export const PLACE: Record<Side, string> = { l1: 'Ethereum', l2: 'HydrationX' };
export const TITLE: Record<Side, string> = {
  l1: 'Ethereum (Sepolia)',
  l2: 'HydrationX',
};

export const explorer = (side: Side, kind: 'tx' | 'address', id: string) =>
  `${hydrationx.chain[side].evmChain.blockExplorers!.default.url}/${kind}/${id}`;
