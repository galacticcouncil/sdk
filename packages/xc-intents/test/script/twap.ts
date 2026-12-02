import { BLOCK_TIME_MS } from '../../src';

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
 * TWAPs a Hydration asset into ZEC, BTC or NEAR through xc-intents.
 *
 * - `--amountIn` is the total; each trade sells `amountIn / tranches`, `--period` blocks apart
 * - Estimates, builds, dry-runs, then submits from the EVM key and follows the trade on scan
 * - `--dryRun` stops after the dry run; nothing is submitted
 * - End it early with `close.ts`
 *
 * Env: PK (EVM key), RPC?
 * Args: --assetIn --amountIn --tranches --recipient
 *       --period? (blocks; 150) --minDelivery? (destination units)
 *       --dest? (zec | btc | near | ledger id; zec) --kind? (withdraw | intents)
 *       --refundTo? (signer) --slippage? (%) --floorBps?
 *       --dryRun --account? (0x… or SS58, with --dryRun instead of PK) --wait? (minutes; schedule + 2 h)
 *
 * Run: PK=0x… npx tsx test/script/twap.ts --assetIn 5 --amountIn 40000000000 --tranches 4 --recipient t1…
 */
run(async (ctx) => {
  const who = signer(ctx.sdk);
  console.log(`signer      ${who.address} (${who.account})`);

  const tranches = Number(requiredArg('--tranches'));
  const period = Number(arg('--period') ?? 150);
  const minDelivery = arg('--minDelivery');

  const trade = await ctx.intents.twap({
    account: who.account,
    assetIn: Number(requiredArg('--assetIn')),
    amountIn: BigInt(requiredArg('--amountIn')),
    tranches,
    period,
    minDelivery: minDelivery ? BigInt(minDelivery) : undefined,
    destination: destination(arg('--dest')),
    recipient: requiredArg('--recipient'),
    recipientKind: recipientKind(),
    refundTo: arg('--refundTo') ?? who.address,
    slippage: num(arg('--slippage')),
    floorBps: num(arg('--floorBps')),
  });
  const scheduleMin = Math.ceil((tranches * period * BLOCK_TIME_MS) / 60_000);
  console.log(
    `schedule    ${tranches} trades every ${period} blocks, ~${scheduleMin} min`
  );
  printTrade(trade);
  if (trade.errors.length) return;

  const req = await trade.buildCall();
  printRequest(req);
  await dryRun(ctx, who, req);
  if (flag('--dryRun')) return;

  await submit(ctx, who, req);
  await follow(ctx, req.authPath, Number(arg('--wait') ?? scheduleMin + 120));
});
