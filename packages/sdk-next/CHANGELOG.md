# @galacticcouncil/sdk-next

## 3.1.0

### Minor Changes

- c727adf: ICE solver routing, intent deadlines, buy-side market intents and exact slippage
  - Tell whether every venue on a route is open to the ICE solver, so a caller can fall back to the Router when it is not
  - Give an intent deadline in chain time, capped under the longest duration the chain accepts
  - Market intents built from a buy quote spend the slippage-padded input and accept at least the exact buy amount
  - Give the amounts a trade signs at a slippage, for a balance check or a summary
  - Slippage is taken at the exact percentage and rounded half up, through one formula for router trades, market intents and TWAP orders; a signed limit can differ from earlier releases by one smallest unit, or by more when the slippage has a third decimal
  - `calc.getFraction` no longer takes a decimals argument

## 3.0.0

### Major Changes

- 60bb32f: Remove the legacy DCA pallet, retired in runtime 462
  - Bump descriptors to latest metadata (runtime 462)
  - DCA and TWAP orders are built as intent orders only
  - Orders follow the chain's per-trade minimums (existential deposits) instead of a fixed minimum budget

### Minor Changes

- b27a82d: Add aToken transfer limits and flag orders that cannot execute
  - A fully borrowed reserve still lets its aToken be swapped, transferred or deposited without unwrapping
  - The withdraw limit stays capped by the reserve's available liquidity
  - A paused reserve reports nothing to transfer or withdraw
  - A DCA or TWAP order carries an error when one of its trades cannot execute on its route

- b4be3ec: Quote omnipool trades with per-asset slip fee levels (in level of the asset sold, out level of the asset bought) and match runtime buy-side slip fee math

### Patch Changes

- 66ebd76: Faster farm loading and a working Sui RPC
  - sdk-next: farm chain reads are shared across pools and run in parallel; farms whose global or yield farm cannot be read are left out instead of returned as `undefined`
  - xc-cfg: the Sui RPC is now mainnet.suiet.app, because the previous endpoint no longer serves JSON-RPC

- Updated dependencies [b4be3ec]
  - @galacticcouncil/math-omnipool@1.5.0

## 2.7.0

### Minor Changes

- prepare tsconfig for typescript 6
- sdk: require descriptors 2.11.0
- 1cf1c81: Submit ICE intents on the main Hydration api and let callers pin the least output, set a deadline and forward the resolution to a contract

## 2.6.1

### Patch Changes

- ec8517d: Keep sdk working on runtimes without the DCA pallet and with destroyed pools
  - Read the minimal order period from the intent pallet
  - Fall back to the default minimum order budget when the DCA pallet is gone
  - Skip share and bond assets whose pool or bond no longer exists, as a destroyed stableswap pool leaves its share asset in the registry

## 2.6.0

### Minor Changes

- 94b7d5b: Support match-first swap intents
  - Bump descriptors to latest metadata (runtime 455)
  - A limit intent can take a match window, during which it is offered only against opposite intents
  - Once the window ends it fills like a plain swap

## 2.5.0

### Minor Changes

- 0027729: Fewer RPC requests for EVM reads and pool loading
  - batch concurrent hydration EVM reads through multicall
  - skip balance reads for xyk pools that can never route
  - read stableswap tradability and share issuance in batches

## 2.4.0

### Minor Changes

- c7a887e: sdk: support every aave money market

### Patch Changes

- d9fc5ce: keep trade fee percentage precision below 0.01%

## 2.3.3

### Patch Changes

- 004df0f: sdk: route atBTC, aPAXG, GETH & GSOL hollar pools via uniswap v3

## 2.3.2

### Patch Changes

- 660a013: aave: enumerate reserves from the money market when the runtime pools call returns none

## 2.3.1

### Patch Changes

- 6dfc7b7: fix for open budget dca send none instead of 0

## 2.3.0

### Minor Changes

- fix: remove block derivation from stableswap

## 2.2.0

### Minor Changes

- 2f0929e: add uniswap v3 as a router venue

## 2.1.1

### Patch Changes

- fed8a50: staking periods account for the 2s block-time switch and ttl change to 1 hour

## 2.1.0

### Minor Changes

- 9e1dc0d: next: support for 2 sec blocks
  next: twap buy support removal

## 2.0.0

### Major Changes

- 1e0db91: sor v2

## 1.6.0

### Minor Changes

- 9e041f4: `BalanceClient` uses the shared `debounceAfterFirst` / `changedEntries`
  helpers from `@galacticcouncil/common`. Fixes a dropped emission in
  `watchBalance`: the first balance update after the initial snapshot was
  silently swallowed by the old debounce chain.

## 1.5.1

### Patch Changes

- b6ea527: Fix transferable balance

## 1.5.0

### Minor Changes

- bump papi to latest

## 1.4.0

### Minor Changes

- bump papi to latest

## 1.3.0

### Minor Changes

- eb5b1f3: next: fix pegs drift

## 1.2.0

### Minor Changes

- e49bd6b: ice: add tx builders & descriptors

## 1.1.0

### Minor Changes

- 25f3a93: support historical blocks & snapshots (indexer)

## 1.0.1

### Patch Changes

- b07d266: moving smProvider to dynamic import

## 1.0.0

### Major Changes

- 1281cfa: polkadot api v2 migration

### Patch Changes

- Updated dependencies [1281cfa]
  - @galacticcouncil/descriptors@2.0.0
  - @galacticcouncil/common@1.0.0

## 0.41.1

### Patch Changes

- bdb1f07: Fix claiming rewards of stopped farms

## 0.41.0

### Minor Changes

- chore: re-moduling

## 0.40.1

### Patch Changes

- 22e6512: fix aave health factor after swap function

## 0.40.0

### Minor Changes

- 5583b08: fix pool client amm validation

## 0.39.0

### Minor Changes

- c5a840c: fix erc20 balance watcher pipe

## 0.38.0

### Minor Changes

- 36ebfec: bump peer deps

## 0.37.0

### Minor Changes

- d0ed76d: slip fee support

## 0.36.4

### Patch Changes

- b139d4d: fix the H20 -> tokens dca bug
- 2e3b193: fix fetching erc20 balances

## 0.36.3

### Patch Changes

- d327ae29: fix: hsm spot calc

## 0.36.2

### Patch Changes

- 0c44bba5: fix internal pool client wiring outside defer

## 0.36.1

### Patch Changes

- e7e7f724: fix hsm hollar sell validation

## 0.36.0

### Minor Changes

- support latest wasm-pack build

### Patch Changes

- Updated dependencies
  - @galacticcouncil/math-liquidity-mining@1.3.0
  - @galacticcouncil/math-stableswap@2.5.0
  - @galacticcouncil/math-omnipool@1.4.0
  - @galacticcouncil/math-staking@1.3.0
  - @galacticcouncil/math-hsm@1.2.0
  - @galacticcouncil/math-lbp@1.3.0
  - @galacticcouncil/math-xyk@1.3.0

## 0.35.0

### Minor Changes

- fd4b920: fix farm apr calculation

## 0.34.0

### Minor Changes

- b270643: wrap order tx with extra gas

## 0.33.0

### Minor Changes

[c89ea896]: https://github.com/galacticcouncil/sdk/commit/c89ea896

- [[#c89ea896][c89ea896]] next: disable hsm

## 0.32.0

### Minor Changes

[a10aafae]: https://github.com/galacticcouncil/sdk/commit/a10aafae

- [[#a10aafae][a10aafae]] support rt upgrade 392

## 0.31.0

### Minor Changes

[038f1929]: https://github.com/galacticcouncil/sdk/commit/038f1929

- [[#038f1929][038f1929]] next: support open budget DCA

## 0.30.4

### Patch Changes

[538a9228]: https://github.com/galacticcouncil/sdk/commit/538a9228

- [[#538a9228][538a9228]] next: fix hsm spot decimals

## 0.30.3

### Patch Changes

[b5b9982d]: https://github.com/galacticcouncil/sdk/commit/b5b9982d

- [[#b5b9982d][b5b9982d]] next: fix buy price calc

## 0.30.2

### Patch Changes

[d91d0720]: https://github.com/galacticcouncil/sdk/commit/d91d0720
[0fb53f38]: https://github.com/galacticcouncil/sdk/commit/0fb53f38

- [[#d91d0720][d91d0720]] next: fix hsm factory
- [[#0fb53f38][0fb53f38]] next: farm queries to best block

## 0.30.1

### Patch Changes

[fde55e89]: https://github.com/galacticcouncil/sdk/commit/fde55e89

- [[#fde55e89][fde55e89]] next: fix hsm factory

## 0.30.0

### Minor Changes

[22616cd9]: https://github.com/galacticcouncil/sdk/commit/22616cd9

- [[#22616cd9][22616cd9]] next: enable hsm

## 0.29.0

### Minor Changes

[18c303e7]: https://github.com/galacticcouncil/sdk/commit/18c303e7
[a0275d4e]: https://github.com/galacticcouncil/sdk/commit/a0275d4e
[96e2eef7]: https://github.com/galacticcouncil/sdk/commit/96e2eef7
[804aae92]: https://github.com/galacticcouncil/sdk/commit/804aae92

- [[#18c303e7][18c303e7]] next: increase pool client sync timeout to 60s
- [[#a0275d4e][a0275d4e]] next: fix watchBalance & defer watchers by default
- [[#96e2eef7][96e2eef7]] next: update probe to expandable
- [[#804aae92][804aae92]] bump papi to latest (1.23.3)

## 0.28.0

### Minor Changes

[340f382f]: https://github.com/galacticcouncil/sdk/commit/340f382f
[daa26158]: https://github.com/galacticcouncil/sdk/commit/daa26158

- [[#340f382f][340f382f]] next: balance client naming fixes
- [[#daa26158][daa26158]] next: add smoldot provider

## 0.27.2

### Patch Changes

[d758722c]: https://github.com/galacticcouncil/sdk/commit/d758722c

- [[#d758722c][d758722c]] next: fix dca trade count resolution

## 0.27.1

### Patch Changes

[d0e266e8]: https://github.com/galacticcouncil/sdk/commit/d0e266e8

- [[#d0e266e8][d0e266e8]] next: cleanup logs

## 0.27.0

### Minor Changes

[25c02fa8]: https://github.com/galacticcouncil/sdk/commit/25c02fa8

- [[#25c02fa8][25c02fa8]] next: fix DCA max calculation (time contraints)

## 0.26.0

### Minor Changes

[00197bf3]: https://github.com/galacticcouncil/sdk/commit/00197bf3
[64672dfb]: https://github.com/galacticcouncil/sdk/commit/64672dfb
[f4c70f0d]: https://github.com/galacticcouncil/sdk/commit/f4c70f0d

- [[#00197bf3][00197bf3]] next: pool re-sync support (recovery)
- [[#64672dfb][64672dfb]] next: calc & async utils
- [[#f4c70f0d][f4c70f0d]] bump papi to latest (1.23.2)

## 0.25.0

### Minor Changes

- a7811b7: next: spot always 18 decimals

## 0.24.0

### Minor Changes

- update dca scheduler api - duration based

## 0.23.0

### Minor Changes

[12a0d3dd]: https://github.com/galacticcouncil/sdk/commit/12a0d3dd

- [[#12a0d3dd][12a0d3dd]] next: updated getWs function to return provider instead of client

## 0.22.0

### Minor Changes

- recalculate peg math upgrade (new updateAt ora arg support)

### Patch Changes

- Updated dependencies
  - @galacticcouncil/math-stableswap@2.4.0

## 0.21.0

### Minor Changes

- rework peer deps

## 0.20.0

### Minor Changes

- bump common to 0.1.2

## 0.19.0

### Patch Changes

- Updated dependencies
  - @galacticcouncil/descriptors@1.7.0

## 0.18.1

### Patch Changes

- bump desc package

## 0.18.0

### Minor Changes

- 5070a89: Return staking points
- 65c1c84: Fix liquidity mining apr

## 0.17.0

### Minor Changes

- a8e8e01: Return invalid HF when totalDebt is 0

## 0.16.0

### Minor Changes

- dca: support no of orders in scheduler api

## 0.15.0

### Minor Changes

- b403e40: HF calculation adjustments

## 0.14.2

### Patch Changes

- fix papi again (downgrade to 0.19.x)

- Updated dependencies
  - @galacticcouncil/descriptors@1.5.1
  - @galacticcouncil/common@0.1.1

## 0.14.1

### Patch Changes

- fix: add next staking deps

## 0.14.0

### Minor Changes

[de485c9e]: https://github.com/galacticcouncil/sdk/commit/de485c9e
[0907b12f]: https://github.com/galacticcouncil/sdk/commit/0907b12f
[40e57599]: https://github.com/galacticcouncil/sdk/commit/40e57599

- [[#de485c9e][de485c9e]] next: rework current HF calculation
- [[#0907b12f][0907b12f]] next: configurable WsProvider
- [[#40e57599][40e57599]] next: common package utils

## 0.13.0

### Minor Changes

- 08a8a5d: Calculate health factor after swaping two aTokens

## 0.12.0

### Minor Changes

[014b377b]: https://github.com/galacticcouncil/sdk/commit/014b377b

- [[#014b377b][014b377b]] next: legacy provider, bump papi

## 0.11.0

### Minor Changes

[88b59157]: https://github.com/galacticcouncil/sdk/commit/88b59157
[3599e379]: https://github.com/galacticcouncil/sdk/commit/3599e379
[34bb004a]: https://github.com/galacticcouncil/sdk/commit/34bb004a
[3921d719]: https://github.com/galacticcouncil/sdk/commit/3921d719

- [[#88b59157][88b59157]] next: evm rpc adapter
- [[#3599e379][3599e379]] next: fix math 0 division
- [[#34bb004a][34bb004a]] next: bump papi & viem to latest
- [[#3921d719][3921d719]] next: extra gas dispatcher

### Patch Changes

- Updated dependencies
  - @galacticcouncil/descriptors@1.5.0

## 0.10.1

### Patch Changes

[deaf284b]: https://github.com/galacticcouncil/sdk/commit/deaf284b

- [[#deaf284b][deaf284b]] next: fix currencies api fetch (best block)

## 0.10.0

### Minor Changes

[204407d0]: https://github.com/galacticcouncil/sdk/commit/204407d0
[70b5b048]: https://github.com/galacticcouncil/sdk/commit/70b5b048
[436c7309]: https://github.com/galacticcouncil/sdk/commit/436c7309

- [[#204407d0][204407d0]] next: add hsm support
- [[#70b5b048][70b5b048]] Extend staking API
- [[#436c7309][436c7309]] Extend farm rewards

## 0.9.0

### Minor Changes

[56950a6c]: https://github.com/galacticcouncil/sdk/commit/56950a6c
[48c7ee9c]: https://github.com/galacticcouncil/sdk/commit/48c7ee9c

- [[#56950a6c][56950a6c]] next: remove pjs deps from staking
- [[#48c7ee9c][48c7ee9c]] next: extend staking API

## 0.8.0

### Minor Changes

[cabea4a8]: https://github.com/galacticcouncil/sdk/commit/cabea4a8
[c176078d]: https://github.com/galacticcouncil/sdk/commit/c176078d
[9729c005]: https://github.com/galacticcouncil/sdk/commit/9729c005
[d5c1eee6]: https://github.com/galacticcouncil/sdk/commit/d5c1eee6
[f2722395]: https://github.com/galacticcouncil/sdk/commit/f2722395
[048fd5ee]: https://github.com/galacticcouncil/sdk/commit/048fd5ee
[2c3abee8]: https://github.com/galacticcouncil/sdk/commit/2c3abee8
[23e4fbee]: https://github.com/galacticcouncil/sdk/commit/23e4fbee

- [[#cabea4a8][cabea4a8]] next: fix stableswap fees
- [[#c176078d][c176078d]] next: bump bfs to max 10
- [[#9729c005][9729c005]] next: fix aave updates
- [[#d5c1eee6][d5c1eee6]] next: update stable client
- [[#f2722395][f2722395]] next: rework pool fees
- [[#048fd5ee][048fd5ee]] next: move override to xyk
- [[#2c3abee8][2c3abee8]] next: omni 1.1.0 upgrade
- [[#23e4fbee][23e4fbee]] ext: rework pool state machine

## 0.7.1

### Patch Changes

- da47e8b: Add farm distributedRewards field

## 0.7.0

### Minor Changes

- 5b738de: Add farming rewards calculation

### Patch Changes

- 4dadb83: Fix farm apr and add getAllFarms functions
- ff240ca: Fix data from getAllFarms function

## 0.6.0

### Minor Changes

- eb1e3d2: Add stableswap pegs
- 34be9c6: Staking client
- 5b3d616: Balance client => Return full balance

### Patch Changes

- Updated dependencies [f183193]
- Updated dependencies [eb1e3d2]
  - @galacticcouncil/math-stableswap@2.3.0
  - @galacticcouncil/descriptors@1.4.0

## 0.5.0

### Minor Changes

- bump papi to latest (1.16.2)

### Patch Changes

- Updated dependencies
  - @galacticcouncil/descriptors@1.3.0

## 0.4.1

### Patch Changes

- sdk: update twap api accessors

## 0.4.0

### Minor Changes

- WASM refactor: https://github.com/galacticcouncil/HydraDX-wasm/pull/40

### Patch Changes

- Updated dependencies
  - @galacticcouncil/math-liquidity-mining@1.2.0
  - @galacticcouncil/math-stableswap@2.2.0
  - @galacticcouncil/math-omnipool@1.3.0
  - @galacticcouncil/math-lbp@1.2.0
  - @galacticcouncil/math-xyk@1.2.0

## 0.3.0

### Minor Changes

[b1cb49da]: https://github.com/galacticcouncil/sdk/commit/b1cb49da

- [[#b1cb49da][b1cb49da]] sdk: min order budget public accessor

## 0.2.0

### Minor Changes

[87a6630]: https://github.com/galacticcouncil/sdk/commit/87a6630
[3c19e33]: https://github.com/galacticcouncil/sdk/commit/3c19e33

- [[#87a6630][87a6630]] next: add scheduling, refactor tx module
- [[#3c19e33][3c19e33]] next: add aave, evm, scheduler

### Patch Changes

- Updated dependencies
  - @galacticcouncil/descriptors@1.2.0

## 0.1.0

### Minor Changes

- Bump all maths to latest wasm-pack build

- Updated dependencies
  - @galacticcouncil/math-lbp@1.1.0
  - @galacticcouncil/math-liquidity-mining@1.1.0
  - @galacticcouncil/math-omnipool@1.2.0
  - @galacticcouncil/math-stableswap@2.1.0
  - @galacticcouncil/math-xyk@1.1.0

## 0.0.0

First beta release

### Patch Changes

- Updated dependencies
  - @galacticcouncil/descriptors@1.1.1
