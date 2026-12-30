import { Names, short } from '@galacticcouncil/sdk-eez';
import { Address } from 'viem';

import { functionOf } from './calls';
import { KNOWN } from './known';
import { Entry } from './log';
import { LOOPS, LoopContract } from './loops';
import { hydrationx } from './networks';

/**
 * Everything the pages can name.
 *
 * @param contracts - loop contracts, each with its account on Ethereum
 */
export const namesFor = (
  wallet?: Address,
  contracts: LoopContract[] = []
): Names => [
  ...hydrationx.getNames(wallet),
  ...KNOWN,
  ...LOOPS.flatMap((loop) => [loop.contract, ...loop.known]),
  ...contracts.flatMap(({ loop, address, account }) => [
    { ...loop.contract, at: address },
    { name: 'loop@L1', at: account },
  ]),
];

/** A contract by the function that was typed for it. */
export const typed = ({ address, fn }: NonNullable<Entry['typed']>): Names => [
  { name: short(address), at: address, abi: [functionOf(fn)] },
];
