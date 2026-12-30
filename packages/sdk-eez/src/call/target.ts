import { type Address, type Hex, isAddressEqual } from 'viem';

import { proxyAddress } from '../protocol/proxy';
import type { EezContext } from '../types';
import type { Route, Target } from './types';

/** An account with a key can have code too, when it lets a contract act for it (EIP-7702). */
const isContract = (code?: Hex) => !!code && !code.startsWith('0xef0100');

/** Reads what stands between a wallet and an address of another chain. */
export async function loadTarget<Key extends string>(
  ctx: EezContext<Key>,
  wallet: Address,
  { from, to, address }: Route<Key>
): Promise<Target<Key>> {
  const [proxy, caller, here, there] = await Promise.all([
    proxyAddress(ctx, from, { on: to, address }),
    proxyAddress(ctx, to, { on: from, address: wallet }),
    ctx.client[from].getCode({ address }),
    ctx.client[to].getCode({ address }),
  ]);
  const created = await ctx.client[from].getCode({ address: proxy });
  const precompile = !!ctx.chain[to].precompiles?.some((p) =>
    isAddressEqual(p, address)
  );
  return {
    from,
    to,
    address,
    proxy,
    created: !!created,
    contract: !!there || precompile,
    precompile,
    keyed: !isContract(there) && !precompile,
    misplaced: isContract(here) && !there,
    caller,
  };
}
