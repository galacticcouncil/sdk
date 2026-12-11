import {
  arg,
  destination,
  dryRun,
  flag,
  follow,
  num,
  printRequest,
  printTrade,
  recipientKind,
  requiredArg,
  run,
  signer,
  submit,
} from './shared';

/**
 * Swaps a Hydration asset into ZEC, BTC or NEAR through xc-intents.
 *
 * - Estimates, builds, dry-runs, then submits from the EVM key and follows the trade on scan
 * - `--dryRun` stops after the dry run; nothing is submitted
 * - Each build makes a real 1Click deposit to its `A`
 *
 * Env: PK (EVM key), RPC?
 * Args: --assetIn --amountIn --recipient
 *       --dest? (zec | btc | near | ledger id; zec) --kind? (withdraw | intents)
 *       --refundTo? (signer) --slippage? (%) --floorBps? --deadlineMinutes?
 *       --dryRun --account? (0x… or SS58, with --dryRun instead of PK) --wait? (minutes; 60)
 *
 * Run: PK=0x… npx tsx test/script/swap.ts --assetIn 5 --amountIn 10000000000 --recipient t1…
 */
run(async (ctx) => {
  const who = signer(ctx.sdk);
  console.log(`signer      ${who.address} (${who.account})`);

  const trade = await ctx.intents.swap({
    account: who.account,
    assetIn: Number(requiredArg('--assetIn')),
    amountIn: BigInt(requiredArg('--amountIn')),
    destination: destination(arg('--dest')),
    recipient: requiredArg('--recipient'),
    recipientKind: recipientKind(),
    refundTo: arg('--refundTo') ?? who.address,
    slippage: num(arg('--slippage')),
    floorBps: num(arg('--floorBps')),
    deadlineMin: num(arg('--deadlineMinutes')),
  });
  printTrade(trade);
  if (trade.errors.length) return;

  const req = await trade.buildCall();
  printRequest(req);
  await dryRun(ctx, who, req);
  if (flag('--dryRun')) return;

  await submit(ctx, who, req);
  await follow(ctx, req.authPath, Number(arg('--wait') ?? 60));
});
