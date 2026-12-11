import { createClient, type PolkadotClient } from 'polkadot-api';
import { hydration } from '@galacticcouncil/descriptors';
import { h160 } from '@galacticcouncil/common';
import { api, createSdkContext, type SdkCtx } from '@galacticcouncil/sdk-next';

import {
  createWalletClient,
  formatEther,
  formatUnits,
  http,
  toHex,
  type Hex,
  type WalletClient,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

import {
  createXcIntents,
  DESTINATION_ASSETS,
  RecipientKind,
  type XcIntentsClient,
  type XcIntentsRequest,
  type XcIntentsTrade,
} from '../../src';

/** Dispatch precompile: runs a Hydration call as the EVM sender. */
const DISPATCH = '0x0000000000000000000000000000000000000401';

const FOLLOW_EVERY_MS = 15_000;
const DONE: string[] = ['completed', 'closed', 'expired'];

export function arg(flag: string): string | undefined {
  const i = process.argv.indexOf(flag);
  const value = i === -1 ? undefined : process.argv[i + 1];
  return value && !value.startsWith('--') ? value : undefined;
}

export function requiredArg(flag: string): string {
  const value = arg(flag);
  if (!value) throw new Error(`Missing ${flag}`);
  return value;
}

export function num(v?: string): number | undefined {
  return v === undefined ? undefined : Number(v);
}

export function flag(name: string): boolean {
  return process.argv.includes(name);
}

/** A connected sdk-next context and xc-intents client. */
export interface Ctx {
  client: PolkadotClient;
  sdk: SdkCtx;
  intents: XcIntentsClient;
  destroy(): void;
}

export async function connect(): Promise<Ctx> {
  const rpc = process.env.RPC ?? 'wss://hydration-rpc.n.dwellir.com';
  const client = createClient(api.getWs(rpc));
  const sdk = await createSdkContext(client);
  const intents = createXcIntents({ sdk });
  return {
    client,
    sdk,
    intents,
    destroy: () => {
      sdk.destroy();
      client.destroy();
    },
  };
}

/**
 * Who acts.
 *
 * - The EVM key in `PK`, or with `--dryRun` an `--account` (0x or SS58) without a key
 */
export interface Signer {
  address: Hex;
  /** Hydration account; for an EVM key, its ETH-prefixed account */
  account: string;
  wallet?: WalletClient;
}

export function signer(sdk: SdkCtx): Signer {
  const pk = process.env.PK as Hex | undefined;
  if (pk) {
    const evmAccount = privateKeyToAccount(pk);
    const wallet = createWalletClient({
      account: evmAccount,
      chain: sdk.client.evm.chain,
      transport: http(),
    });
    return of(evmAccount.address, wallet);
  }
  const account = arg('--account');
  if (!account || !flag('--dryRun')) {
    throw new Error('Set PK, or --account with --dryRun');
  }
  if (h160.isEvmAddress(account)) return of(account as Hex);
  return { address: h160.H160.fromAny(account) as Hex, account };
}

function of(address: Hex, wallet?: WalletClient): Signer {
  return { address, account: h160.H160.toAccount(address), wallet };
}

/** Ledger id for `zec | btc | near`, or the id itself. */
export function destination(name = 'zec'): string {
  return (
    (DESTINATION_ASSETS as Record<string, string>)[name.toUpperCase()] ?? name
  );
}

export function recipientKind(): RecipientKind {
  const kind = arg('--kind') ?? 'withdraw';
  if (kind === 'withdraw') return RecipientKind.Withdraw;
  if (kind === 'intents') return RecipientKind.IntentsAccount;
  throw new Error('--kind is withdraw or intents');
}

export function printTrade(trade: XcIntentsTrade) {
  const { destination: d, fees } = trade;
  const out = (v: bigint) => `${formatUnits(v, d.decimals)} ${d.symbol}`;
  const eth = (v: bigint) => `${formatEther(v)} WETH`;
  console.log(`1. estimate  ${trade.kind} → ${d.symbol} (${d.asset})`);
  console.log(
    `   in        ${trade.amountIn} (${trade.amountInPerTrade} × ${trade.tranches})`
  );
  console.log(
    `   weth      ${eth(trade.wethOut)}, at least ${eth(trade.minWethOut)} per trade`
  );
  console.log(
    `   least     ${eth(trade.least)} per order (${trade.leastIn} in)`
  );
  console.log(
    `   out       about ${out(trade.amountOut)}, floor ${out(trade.minAmountOut)}`
  );
  console.log(`   route min ${out(d.routeMin)}`);
  console.log(
    `   fees      relay ${eth(fees.relayFee)} (≤ ${eth(fees.maxRelayFee)}), order ${eth(fees.orderCost)}, payout ${out(fees.payout)}`
  );
  if (trade.errors.length) {
    console.log(`   errors    ${trade.errors.join(', ')}`);
  }
}

export function printRequest(req: XcIntentsRequest) {
  const { terms } = req;
  const deadline = new Date(Number(terms.deadline) * 1000).toISOString();
  console.log(`2. build     ${req.kind}`);
  console.log(`   authPath  ${req.authPath}`);
  console.log(`   terms     ${req.encoded}`);
  console.log(`   owner     ${terms.owner}, refund ${terms.refundTo}`);
  console.log(`   recipient ${terms.recipient} (kind ${terms.recipientKind})`);
  console.log(
    `   floor     ${terms.minOutPerIn} per 1e18, minDelivery ${terms.minDelivery}, fill ×${terms.maxFillMultiplier}`
  );
  console.log(`   deadline  ${deadline}`);
  console.log(`   A         ${req.depositAccount}`);
  console.log(`   deposit   ${req.depositAddress} (1Click)`);
  console.log(`   relay fee ≤ ${formatEther(req.maxRelayFee)} ETH`);
}

/**
 * Dry-runs the ICE intent as the signer's Hydration account.
 *
 * - Dispatch calls (selling WETH) are simulated with `eth_call`, in order
 */
export async function dryRun(ctx: Ctx, who: Signer, req: XcIntentsRequest) {
  if (req.kind === 'intent') {
    const res = await req.tx.dryRun(who.account);
    const ok = res.success && res.value.execution_result.success;
    console.log(`3. dry run   ${ok ? 'ok' : JSON.stringify(res.value)}`);
    if (!ok) throw new Error('Dry run failed');
    return;
  }
  // A dispatch needs the approve first: simulate only the first call.
  const [first] = req.calls;
  await ctx.sdk.client.evm.getProvider().call({
    account: who.address,
    to: first.to,
    data: first.data as Hex,
    value: first.value,
  });
  console.log(`3. dry run   ${req.calls.length} call(s), first ok`);
}

/** Sends one EVM transaction and waits for success. */
export async function send(
  ctx: Ctx,
  who: Signer,
  tx: { to: Hex; data: Hex; value?: bigint }
): Promise<Hex> {
  if (!who.wallet) throw new Error('No PK to sign with');
  const hash = await who.wallet.sendTransaction({
    account: who.wallet.account!,
    chain: who.wallet.chain,
    ...tx,
  });
  const receipt = await ctx.sdk.client.evm
    .getProvider()
    .waitForTransactionReceipt({ hash });
  if (receipt.status !== 'success') throw new Error(`Reverted: ${hash}`);
  return hash;
}

/** Runs a Hydration call through the dispatch precompile. */
export async function dispatch(ctx: Ctx, who: Signer, callData: Hex) {
  return send(ctx, who, { to: DISPATCH, data: callData });
}

/** The signer's live intent ids. */
export async function intentIds(ctx: Ctx, who: Signer): Promise<bigint[]> {
  const typed = ctx.client.getTypedApi(hydration);
  const entries = await typed.query.Intent.AccountIntents.getEntries(
    who.account
  );
  return entries.map((e) => e.keyArgs[1] as bigint);
}

/** Submits the request and prints the hash and the new intent id. */
export async function submit(ctx: Ctx, who: Signer, req: XcIntentsRequest) {
  if (req.kind === 'dispatch') {
    for (const call of req.calls) {
      const hash = await send(ctx, who, {
        to: call.to,
        data: call.data as Hex,
        value: call.value,
      });
      console.log(`4. sent      ${hash}`);
    }
    return;
  }
  const submitted = submittedIntent(ctx, who);
  const callData = toHex(await req.tx.get().getEncodedData());
  console.log(`4. submitted ${await dispatch(ctx, who, callData)}`);
  const intent = await submitted;
  console.log(
    intent
      ? `   intent id ${intent.id} (block #${intent.block})`
      : `   intent id not seen within ${SUBMIT_WAIT_MS / 1000} s`
  );
}

const SUBMIT_WAIT_MS = 60_000;

/**
 * The signer's next `Intent.IntentSubmitted`, from best blocks.
 *
 * - Watching must start before submitting, so the event isn't missed
 * - Best blocks, not storage: a swap intent can resolve and leave storage within a block
 */
function submittedIntent(
  ctx: Ctx,
  who: Signer
): Promise<{ id: bigint; block: number } | undefined> {
  const typed = ctx.client.getTypedApi(hydration);
  return new Promise((resolve) => {
    let finished = false;
    const done = (v?: { id: bigint; block: number }) => {
      finished = true;
      clearTimeout(timer);
      sub?.unsubscribe();
      resolve(v);
    };
    const timer = setTimeout(() => done(), SUBMIT_WAIT_MS);
    let sub: { unsubscribe(): void } | undefined;
    sub = typed.event.Intent.IntentSubmitted.watchBest().subscribe({
      next: ({ type, block, events }) => {
        if (type !== 'new') return;
        const e = events.find((e) => e.payload.owner === who.account);
        if (e) done({ id: e.payload.id, block: block.number });
      },
      error: () => done(),
    });
    // An emission replayed on subscribe may have finished before `sub` was set.
    if (finished) sub.unsubscribe();
  });
}

/**
 * Follows a trade on scan until it ends.
 *
 * - Prints a line only when status, orders or payouts change
 *
 * @param minutes - how long to follow
 */
export async function follow(ctx: Ctx, authPath: string, minutes: number) {
  console.log(`5. follow    up to ${minutes} min`);
  let last = '';
  const until = Date.now() + minutes * 60_000;
  while (Date.now() < until) {
    const t = await ctx.intents.trade(authPath).catch(() => undefined);
    const line = t
      ? `${t.trade.status}, ${t.orders.length} order(s), ${t.payouts.length} payout(s)`
      : 'not on scan yet';
    if (line !== last) {
      console.log(`   +${new Date().toISOString().slice(11, 19)} ${line}`);
      last = line;
    }
    if (t && DONE.includes(t.trade.status)) {
      console.log(JSON.stringify(t.payouts, null, 2));
      return;
    }
    await new Promise((r) => setTimeout(r, FOLLOW_EVERY_MS));
  }
  console.log(`   followed for ${minutes} min`);
}

/** Runs a script, closing the connection on the way out. */
export function run(main: (ctx: Ctx) => Promise<void>) {
  connect()
    .then(async (ctx) => {
      try {
        await main(ctx);
      } finally {
        ctx.destroy();
      }
    })
    .catch((e) => {
      console.error(e);
      process.exit(1);
    });
}
