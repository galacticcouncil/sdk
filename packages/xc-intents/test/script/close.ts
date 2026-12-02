import { hydration } from '@galacticcouncil/descriptors';

import { toHex, type Hex } from 'viem';

import { termsFromTrade } from '../../src';

import {
  arg,
  dispatch,
  follow,
  intentIds,
  requiredArg,
  run,
  send,
  signer,
} from './shared';

/**
 * Closes a trade's terms from the EVM key, ending a TWAP early.
 *
 * - Terms are decoded from scan by `--authPath`
 * - With `--intentId`, the ICE intent is removed first, so it stops trading
 * - After `--delay`, the router pays out `A` and refunds its ETH; the trade is followed until then
 *
 * Env: PK (EVM key), RPC?
 * Args: --authPath --intentId? --delay? (seconds; 3600) --wait? (minutes; delay + 60)
 *
 * Run: PK=0x… npx tsx test/script/close.ts --authPath 0x… --intentId 123
 */
run(async (ctx) => {
  const who = signer(ctx.sdk);
  const authPath = requiredArg('--authPath');
  const delay = Number(arg('--delay') ?? 3600);

  const scanned = await ctx.intents.trade(authPath);
  if (!scanned) throw new Error(`Scan does not know ${authPath}`);
  const terms = termsFromTrade(scanned);
  console.log(`1. trade     ${scanned.trade.status}, owner ${terms.owner}`);

  const intentId = arg('--intentId');
  if (intentId) {
    const typed = ctx.client.getTypedApi(hydration);
    const call = await typed.tx.Intent.remove_intent({
      id: BigInt(intentId),
    }).getEncodedData();
    console.log(`2. removed   ${await dispatch(ctx, who, toHex(call))}`);
  } else {
    const ids = await intentIds(ctx, who);
    console.log(
      `2. intents   [${ids.join(', ')}] still live; pass --intentId to remove one`
    );
  }

  for (const call of await ctx.intents.closeCalls(terms, delay)) {
    const hash = await send(ctx, who, {
      to: call.to,
      data: call.data as Hex,
      value: call.value,
    });
    console.log(`3. closed    ${hash}, payout and refund in ${delay} s`);
  }

  await follow(
    ctx,
    authPath,
    Number(arg('--wait') ?? Math.ceil(delay / 60) + 60)
  );
});
