import {
  type Address,
  getAbiItem,
  type Hash,
  type Hex,
  isAddressEqual,
} from 'viem';

import { REGISTRY_ABI } from '../protocol/abi';
import { targetOf } from '../protocol/proxy';
import type { RollupContext, WalletTx } from './types';
import { L1_BLOCKS } from './utils';

/** 50 transactions each */
const PAGES = 10;

type Page = {
  items: {
    hash: Hash;
    timestamp: string | null;
    to: { hash: Address } | null;
    value: string;
    raw_input: Hex;
    created_contract: { hash: Address } | null;
  }[];
  next_page_params: Record<string, string | number> | null;
};

/** What a wallet sent on the L2, newest first, as the explorer lists it. */
export async function sentOnL2(
  ctx: RollupContext,
  wallet: Address
): Promise<WalletTx[]> {
  const { name, blockExplorers } = ctx.chain.l2.evmChain;
  if (!blockExplorers) throw new Error(`${name} has no explorer to ask.`);
  const url = `${blockExplorers.default.url}/api/v2/addresses/${wallet}/transactions?filter=from`;
  const sent: WalletTx[] = [];
  let more = '';
  for (let i = 0; i < PAGES; i++) {
    const response = await fetch(url + more, {
      signal: AbortSignal.timeout(4_000),
    });
    // The explorer answers 404 for a wallet it has not seen.
    if (response.status === 404) return [];
    if (!response.ok)
      throw new Error('The explorer answered ' + response.status);
    const { items, next_page_params: next }: Page = await response.json();
    for (const tx of items) {
      if (!tx.timestamp) continue;
      sent.push({
        hash: tx.hash,
        to: tx.to?.hash ?? null,
        value: BigInt(tx.value),
        data: tx.raw_input,
        time: Date.parse(tx.timestamp) / 1000,
        created: tx.created_contract?.hash,
      });
    }
    if (!next) break;
    more = Object.entries(next)
      .map(([key, value]) => `&${key}=${encodeURIComponent(value)}`)
      .join('');
  }
  return Promise.all(
    sent.map(async (tx) => ({
      ...tx,
      target: tx.to ? (await targetOf(ctx, 'l2', tx.to))?.address : undefined,
    }))
  );
}

/** What a wallet sent straight from Ethereum to the L2, newest first, from Ethereum's logs. */
export async function sentOnL1(
  ctx: RollupContext,
  wallet: Address
): Promise<WalletTx[]> {
  const head = await ctx.client.l1.getBlockNumber();
  const logs = await ctx.client.l1.getLogs({
    address: ctx.chain.l1.manager,
    event: getAbiItem({ abi: REGISTRY_ABI, name: 'CrossChainCallExecuted' }),
    fromBlock: head > L1_BLOCKS ? head - L1_BLOCKS : 0n,
    strict: true,
  });
  const sent = await Promise.all(
    logs
      .filter((log) => isAddressEqual(log.args.sourceAddress, wallet))
      .map(async ({ args, transactionHash, blockTimestamp }) => ({
        hash: transactionHash,
        to: args.proxy,
        target: await targetOf(ctx, 'l1', args.proxy),
        value: args.value,
        data: args.callData,
        time: Number(blockTimestamp),
      }))
  );
  // The registry serves other rollups too.
  return sent
    .flatMap(({ target, ...tx }) =>
      target?.on === 'l2' ? [{ ...tx, target: target.address }] : []
    )
    .reverse();
}
