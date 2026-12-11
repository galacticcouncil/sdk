# @galacticcouncil/descriptors

## 2.12.0

### Minor Changes

- 60bb32f: Remove the legacy DCA pallet, retired in runtime 462
  - Bump descriptors to latest metadata (runtime 462)
  - DCA and TWAP orders are built as intent orders only
  - Orders follow the chain's per-trade minimums (existential deposits) instead of a fixed minimum budget

## 2.11.0

### Minor Changes

- desc: drop ice descriptor and update metadata to 458

## 2.10.0

### Minor Changes

- 94b7d5b: Support match-first swap intents
  - Bump descriptors to latest metadata (runtime 455)
  - A limit intent can take a match window, during which it is offered only against opposite intents
  - Once the window ends it fills like a plain swap

## 2.9.0

### Minor Changes

- 1323cc7: Update descriptors whitelist

## 2.8.0

### Minor Changes

- fdfc9c4: bump to latest metadata (runtime 443)

## 2.7.0

### Minor Changes

- 1e0db91: sor v2

## 2.6.0

### Minor Changes

- 475a029: bump to latest metadata and whitelist gigahdx

## 2.5.0

### Minor Changes

- bump papi to latest

## 2.4.0

### Minor Changes

- whitelist tx.ethereum

## 2.3.0

### Minor Changes

- 98d6f71: Added 'tx.Balances.\*' entry to hub whitelist

## 2.2.0

### Minor Changes

- e49bd6b: ice: add tx builders & descriptors

## 2.1.0

### Minor Changes

- c700e2b: whitelist circuit breaker

## 2.0.0

### Major Changes

- 1281cfa: polkadot api v2 migration

## 1.16.0

### Minor Changes

- 3fabeeb: Add Multisig descriptors

## 1.15.0

### Minor Changes

- bump to latest metadata (upgrade 2.1.1)

## 1.14.0

### Minor Changes

- c9797aa support v45.0.0 types

## 1.13.1

### Patch Changes

- 69124d1: whitelist proxy pallet

## 1.13.0

### Minor Changes

[16dc11cc]: https://github.com/galacticcouncil/sdk/commit/16dc11cc

- [[#16dc11cc][16dc11cc]] desc: update hydration descriptor to latest metadata

## 1.12.0

### Minor Changes

[cd826f3f]: https://github.com/galacticcouncil/sdk/commit/cd826f3f

- [[#cd826f3f][cd826f3f]] desc: add next runtime support 392

## 1.11.0

### Minor Changes

[4032250]: https://github.com/galacticcouncil/sdk/commit/4032250

- [[#4032250][4032250]] re-build descriptors to latest

## 1.10.0

### Minor Changes

- 9b8bfe2: Extend descriptors whitelist

## 1.9.0

### Minor Changes

- Bump polkadot-api to latest (1.23.3), re-build descriptors

## 1.8.0

### Minor Changes

- Bump polkadot-api to latest (1.23.2), re-build descriptors

## 1.7.0

### Minor Changes

- Bump polkadot-api to latest (1.23.0), re-build descriptors
- Add hub descriptors
- Support chain based whitelist

## 1.6.0

### Minor Changes

- disable desc package

## 1.5.1

### Patch Changes

- fix papi again (downgrade to 0.19.x)

## 1.5.0

### Minor Changes

- Bump polkadot-api to latest (1.19.0), re-build descriptors

## 1.4.0

### Minor Changes

- eb1e3d2: Add stableswap pegs

## 1.3.0

### Minor Changes

- temp whitelist all (dev phase)

## 1.2.0

### Minor Changes

[3ef2be8]: https://github.com/galacticcouncil/sdk/commit/3ef2be8
[a9d3a3d]: https://github.com/galacticcouncil/sdk/commit/a9d3a3d

- [[#3ef2be8][3ef2be8]] desc: whitelist dca, dispatch, order consts
- [[#a9d3a3d][a9d3a3d]] next: whitelist dryRun

## 1.1.1

### Patch Changes

- Whitelist tx.Router.sell_all

## 1.1.0

### Minor Changes

- Bump polkadot-api to latest, re-build descriptors

## 1.0.0

Initial release
