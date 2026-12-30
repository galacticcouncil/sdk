# @galacticcouncil/sdk-eez

SDK for rollups on **EEZ**, which call Ethereum and are called from it inside one transaction: it
runs on both chains or on neither.

The SDK reads the chains, builds and estimates such transactions, and decodes what one did on each
of them. It never signs or submits. It needs a rollup that runs RollupX, as it asks its Composer.

## Usage

```ts
import {
  callTx,
  createProxyTx,
  createRollup,
  hydrationxSepolia,
} from '@galacticcouncil/sdk-eez';

const hydrationx = createRollup({ rollup: hydrationxSepolia }); // optional: store

// A call from HydrationX to a contract on Ethereum.
const target = await hydrationx.getTarget(wallet, {
  from: 'l2',
  to: 'l1',
  address: contract,
});
const tx = target.created
  ? callTx(target, { data }) // ETH to the same wallet: `address: wallet`, and only a `value`
  : createProxyTx(hydrationx.network, target); // first, once per target

// Runs on both chains to answer. Throws `RevertedError` when the call would fail.
const fee = await hydrationx.estimate('l2', wallet, tx);

const chain = hydrationx.getWalletChain('l2');
const nonce = await hydrationx
  .getProvider('l2')
  .getTransactionCount({ address: wallet, blockTag: 'pending' });
const hash = await walletClient.sendTransaction({
  account: wallet,
  chain,
  nonce,
  ...tx,
  ...fee,
});

// What it did on each chain.
const trace = await hydrationx.getTrace('l2', hash);
const changes = await hydrationx.getChanges(trace);
```

## Adding things

| What                     | Where                                                                                        |
| ------------------------ | -------------------------------------------------------------------------------------------- |
| A rollup                 | A file in `src/chains`, like `hydrationx-sepolia.ts`, and a line in `src/chains/index.ts`    |
| A contract to name       | A row for `decodeCall` and the others: `[...hydrationx.getNames(wallet), { name, at, abi }]` |
| A transaction            | A function that returns a `Tx`. `callTx` makes the ones that go straight to another chain    |
| Values before and after  | `Read[]` for `getChanges`                                                                    |
| A client for other calls | A class that extends `EezClient`, as `RollupClient` in `src/rollup` does                     |

A rollup's config names the Ethereum under it and the two RPCs of its Composer. `createRollup` takes any
such config, also one that is not in the package.

`EezClient` takes any list of chains, and a target names both the chain a call starts on and the one it
runs on. A chain has one Composer RPC in it, so one client reaches one rollup from Ethereum: call
`createRollup` once per rollup. `RollupClient` adds what holds only between Ethereum and one rollup:
traces, batches, history and the ETH held for the rollup.

## Notes

- **Fund loss:** ETH sent to a proxy that does not exist yet is lost. `callTx` throws in that case, so
  take the address from it.
- Ethereum pays calls from a rollup out of the ETH it holds for it. Check `exceedsEscrow` before one
  that sends ETH.
- A crossing transaction sent through an ordinary Ethereum RPC lands without its batch: it fails and
  still costs gas. Adding a chain does not replace the RPC in every wallet, so call `isFront('l1', …)`
  before sending there.
- The Composer forgets finished transactions when it restarts, and public RPCs drop receipts after a
  day or two. Pass a `store` to keep what was found.
