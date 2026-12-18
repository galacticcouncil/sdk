# Intent Tx Builders

Submittable transaction builders for the `Intent` pallet (ICE protocol). All builders are constructed via `TxBuilderFactory` and follow the same fluent API as `TradeTxBuilder`.

Builders auto-wrap the call with `Dispatcher.dispatch_with_extra_gas` when the beneficiary has active Aave borrow positions.

## Factory

```ts
import { TxBuilderFactory } from '@galacticcouncil/sdk-next';

const factory = new TxBuilderFactory(client, evmClient);

factory.intentMarket(trade);   // IntentMarketTxBuilder
factory.intentLimit(trade);    // IntentLimitTxBuilder
factory.intentOrder(order);    // IntentOrderTxBuilder
```

## IntentMarketTxBuilder

Submits a market swap intent. The swap spends its input in full; `slippagePct` (default `1`) sets the amounts by trade type:

- Sell quote: spends `amountIn`, accepts at least `amountOut` less the slippage
- Buy quote: spends `amountIn` plus the slippage, accepts at least `amountOut`

`withMinAmountOut` replaces the accepted output only; a buy still spends the raised input. `sor.getTradeLimits(trade, slippagePct)` returns the same two amounts, for a balance check or a summary.

```ts
const tx = await factory
  .intentMarket(trade)
  .withBeneficiary(address)
  .withSlippage(0.5)
  .build();

await tx.dryRun(address);
tx.get(); // -> Transaction (decodedCall)
```

Emits: `IntentSwap`.

## IntentLimitTxBuilder

Submits a limit-order intent. Either provide an explicit `minAmountOut`, or fall back to `trade.amountOut`. `partial` controls partial fill (default `true`).

```ts
const tx = await factory
  .intentLimit(trade)
  .withBeneficiary(address)
  .withMinAmountOut(1_000_000_000_000n)
  .withPartial(false)
  .build();
```

Emits: `IntentLimitOrder`.

## IntentOrderTxBuilder

Submits a scheduled intent. Dispatches by `TradeOrder.type`:

| `TradeOrderType` | Tx name                  | Notes                                                    |
|------------------|--------------------------|----------------------------------------------------------|
| `Dca`            | `IntentDcaSchedule`      | `amount_out` = assetOut existential deposit              |
| `TwapSell`       | `IntentDcaSchedule.twap` | `amount_out` from slippage, at least the assetOut ED     |

```ts
const tx = await factory
  .intentOrder(order)        // TradeOrder from sor
  .withBeneficiary(address)
  .withSlippage(1)
  .build();
```

Slippage is encoded on-chain as `slippagePct * 10_000` (basis-points × 100).
For TWAP orders, `withMinAmountOut` overrides the slippage-derived minimum;
the output asset's existential deposit remains the floor.

## IceApi

Read-side helpers for placing intents, on the SDK context as `sdk.api.ice`.

```ts
const sdk = await createSdkContext(client);

const trade = await sdk.api.router.getBestSell(5, 10, 10_000_000_000n);

const tx = (await sdk.api.ice.isRoutable(trade.swaps))
  ? await sdk.tx
      .intentMarket(trade)
      .withBeneficiary(address)
      .withDeadline(await sdk.api.ice.getDeadline(10 * 60 * 1000))
      .build()
  : await sdk.tx.trade(trade).withBeneficiary(address).build();
```

- `isRoutable(swaps)`: whether every venue on a router route is open to the ICE solver, per `ICE.SolverRouting`. Omnipool and stableswap are open unless excluded; XYK, Aave wraps and Uniswap v3 pools need an inclusion; LBP and HSM are never solver venues. A route it rejects goes to the Router.
- `getDeadline(durationMs)`: a deadline that far from the chain's current time, capped a minute under `Intent.MaxAllowedIntentDuration`.

## Tx shape

All `.build()` calls return:

```ts
type Tx = {
  name: string;
  get(): Transaction;
  dryRun(account: string): Promise<DryRunResult>;
};
```

`dryRun` calls `DryRunApi.dry_run_call` and throws with the module error path on failure.

## Requirements

- `withBeneficiary(...)` is required — used for Aave debt check.
- The underlying chain api uses the `hydration` descriptor — make sure descriptors are built (`packages/descriptors`).
