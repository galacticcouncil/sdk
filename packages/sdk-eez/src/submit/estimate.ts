import {
  type Address,
  formatEther,
  type Hex,
  numberToHex,
  type PublicClient,
} from 'viem';

import type { EezChain, Tx } from '../types';
import { RevertedError } from './errors';
import type { Estimate } from './types';

type Answer = {
  result?: Hex;
  error?: { message?: string; data?: unknown };
};

async function rpc(
  url: string,
  method: string,
  params: unknown[]
): Promise<Answer> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    signal: AbortSignal.timeout(30_000),
  });
  return response.json();
}

type Trouble = {
  code?: string;
  retryable?: boolean;
  details?: { shortfall?: string };
};

/** Whether a transaction runs on another chain too. */
export const crosses = ({ to, local }: Tx) => !!to && !local;

/** Every call to another chain costs more gas than this, and a plain transfer less. */
const CROSSING_GAS = 50_000n;

/**
 * Gas for a transaction, from the Composer.
 *
 * - The Composer runs the call on every chain it reaches to answer, so a refusal here
 *   costs nothing
 * - It says so when it is busy or its view of the chains moved: ask again
 * - While one batch follows another it answers only for a moment in between, so ask often
 * - The L2 can drop its newest blocks and build them again. In between, an
 *   account made a moment ago is missing, and ETH for it would go nowhere
 */
async function estimateGas(
  { evmChain, front }: EezChain,
  client: PublicClient,
  wallet: Address,
  tx: Tx
) {
  const { to, data, value } = tx;
  const { name } = evmChain;
  const call = {
    from: wallet,
    ...(to && { to }),
    ...(data && { data }),
    ...(value && { value: numberToHex(value) }),
  };
  const end = Date.now() + 60_000;
  for (;;) {
    const { result, error } = await rpc(front, 'eth_estimateGas', [call]);
    // With much calldata, a call to nothing costs more than `CROSSING_GAS` too.
    const missing =
      !!result &&
      crosses(tx) &&
      (BigInt(result) < CROSSING_GAS ||
        !(await client.getCode({ address: to! })));
    if (result && !missing) return BigInt(result);
    const revert = error?.data as Hex | Trouble | undefined;
    const trouble = typeof revert === 'object' ? revert : undefined;
    const busy =
      missing || trouble?.retryable || error?.message?.includes('workers busy');
    if (busy && Date.now() < end) {
      await new Promise((r) => setTimeout(r, 500));
      continue;
    }
    if (busy)
      throw new Error(
        missing
          ? `The contract to call is not on ${name}.`
          : 'The Composer is busy with other transactions. Try again in a minute.'
      );
    if (typeof revert === 'string') throw new RevertedError(revert);
    if (trouble?.code === 'insufficient_funds' && trouble.details?.shortfall)
      throw new Error(
        `The wallet is ${formatEther(BigInt(trouble.details.shortfall))} ETH short on ${name}.`
      );
    throw new Error(
      'The network gave no gas estimate: ' +
        (error?.message ?? 'no reason given')
    );
  }
}

/** Gas limit for an estimate, as the state can change before it runs. */
const withRoom = (gas: bigint) => (gas * 5n) / 4n;

/**
 * The most gas a crossing transaction can have (EIP-7825). The Composer
 * estimates this much for a deep call that needs far more than it uses.
 */
const GAS_CAP = 16_777_216n;

/**
 * Gas limit and fees to send a transaction with.
 *
 * - Throws `RevertedError` when the call would fail, before anything is sent
 */
export async function estimate(
  chain: EezChain,
  client: PublicClient,
  wallet: Address,
  tx: Tx
): Promise<Estimate> {
  const room = withRoom(await estimateGas(chain, client, wallet, tx));
  const { baseFeePerGas } = await client.getBlock();
  const { tip, max } = chain.fee;
  return {
    gas: crosses(tx) && room > GAS_CAP ? GAS_CAP : room,
    maxFeePerGas: max ?? 2n * (baseFeePerGas ?? 0n) + tip,
    maxPriorityFeePerGas: tip,
  };
}
