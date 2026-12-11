# @galacticcouncil/xc-cfg

## 2.10.0

### Minor Changes

- 313f87d: HOLLAR PSM routes between base and hydration
  - USDC deposited on base is minted 1:1 as HOLLAR on hydration
  - HOLLAR redeemed on hydration is paid out as USDC on base, less the vault fee
  - the transfer minimum is given in the source asset's decimals when the two sides differ

### Patch Changes

- 66ebd76: Faster farm loading and a working Sui RPC
  - sdk-next: farm chain reads are shared across pools and run in parallel; farms whose global or yield farm cannot be read are left out instead of returned as `undefined`
  - xc-cfg: the Sui RPC is now mainnet.suiet.app, because the previous endpoint no longer serves JSON-RPC

- Updated dependencies [313f87d]
  - @galacticcouncil/xc-core@2.9.0

## 2.9.1

### Patch Changes

- 902890a: Drop inbound routes for assets no longer accepted as fee currency on hydration
  - ASTR, BNC, vASTR, IBTC, INTR, NEURO, UNQ and KSM transfers to hydration paid the destination fee in the asset itself and now get trapped
  - Outbound routes from hydration stay so holders can still withdraw

## 2.9.0

### Minor Changes

- a078c84: NEAR and Zcash mainnet routes
  - NEAR and ZEC move between NEAR and hydration over ntt, self-redeem on both ends
  - An ntt transfer to a NEAR implicit account publishes it as the refund address; `NearClaim.findRecipient` reads it back, so any NEAR account can claim it
  - Zcash to hydration: a deposit to an Omni address, minted into the NEAR ntt manager
  - Hydration to Zcash: one call to the utxo emitter; bots redeem on NEAR and withdraw through Omni's connector
  - Routes can pay a deposit address (`deposit` config), signed on Zcash by `ZecSigner`; the zcash chain reads balances through a registered reader

### Patch Changes

- Updated dependencies [a078c84]
  - @galacticcouncil/xc-core@2.8.0

## 2.8.2

### Patch Changes

- 0027729: Fewer RPC requests for EVM reads and pool loading
  - batch concurrent hydration EVM reads through multicall
  - skip balance reads for xyk pools that can never route
  - read stableswap tradability and share issuance in batches

## 2.8.1

### Patch Changes

- 8f1b6b9: Fix executor deliveries from hydration
  - check the delivery fee against the fee currency
  - raise the robinhood gas limit to 800k

## 2.8.0

### Minor Changes

- 0ce4c14: NEAR support over NTT, the HyperEVM chain and the HYPE & SPY ntt routes
  - NEAR chains carry a wormhole deployment, NEP-141 balances and a library-free json-rpc client
  - NEAR transfers build as function calls, native near wrapped in the same transaction
  - NEAR transactions are signed by a key pair or a wallet, NEAR redeems are claimed with `complete`
  - NEAR testnet ships as a test chain, its routes to hydration registered by `testnet.registerNear`
  - An h160 signer on hydration resolves to its account when its fee currency and balances are read
  - HyperEVM ships as a chain with native HYPE and WHYPE
  - HYPE (HyperEVM) and SPY (Robinhood) move over ntt, both delivery models, both ways

### Patch Changes

- Updated dependencies [0ce4c14]
  - @galacticcouncil/xc-core@2.7.0

## 2.7.0

### Minor Changes

- 5e09fe5: Guard ntt transfers against the two ways they strand on a locking destination
  - executor routes declare their delivery cost as prepaid, so max and the fee check reserve it when it shares the transfer asset
  - new custody validation rejects amounts a locking destination cannot release
  - transfer validate accepts the amount, so amount-bound checks are reachable

### Patch Changes

- f527d96: Adding basejump ethereum route support
- Updated dependencies [f527d96]
- Updated dependencies [5e09fe5]
  - @galacticcouncil/xc-core@2.6.0

## 2.6.1

### Patch Changes

- c761409: Adding robinhood chain support
- Updated dependencies [c761409]
  - @galacticcouncil/xc-core@2.5.1

## 2.6.0

### Minor Changes

- xc: settlement breakdown. zcash, near support

### Patch Changes

- Updated dependencies
  - @galacticcouncil/xc-core@2.5.0

## 2.5.0

### Minor Changes

- 4e62a17: feat(xc-sdk): multichain balances

### Patch Changes

- Updated dependencies [4e62a17]
  - @galacticcouncil/xc-core@2.4.0

## 2.4.1

### Patch Changes

- bdb7f55: Drop jitobundle from solana signer and fix base check

## 2.4.0

### Minor Changes

- bump to sdk 2.x peer

## 2.3.0

### Minor Changes

- c9684bd: Wormhole NTT executor delivery & rate limits.
  - **Executor delivery** — the sender pays for destination delivery instead of signing a
    redeem there. Offered alongside the self-redeem route for the same pair. Hydration
    calls the manager and the Executor directly rather than through the shim, whose
    unbounded approve its erc20 precompile rejects.
  - **Rate limits** — per-token NttManager 24h inbound/outbound limits are read and
    validated before a transfer is built, so a capped transfer fails up front instead of
    reverting on redeem.
  - **NTT clients per platform** — one client interface over the evm, solana and sui
    deployments, replacing the per-call-site branching.
  - **Solana** — jito bundle endpoints, token-2022 associated token accounts, and ata
    derivation shared through `xc-core`. A redeem now opens the recipient's ata, not only
    the payer's.
  - Destination fee swap is sized to the fee plus existential deposit, and source fee
    estimation covers the whole call sequence rather than the transfer alone.

  Call builders return an ordered config vector instead of hanging
  `prior`/`follow`/`prerequisites` off the configs themselves, and hydration's ss58 leg
  becomes an `ExtrinsicBuilder().evm().call()` extrinsic, so a route composes it with the
  rest of its batch and the fee is quoted by the runtime in the sender's fee currency.

  The MRL transact surface is dropped along with it — nothing has declared
  `AssetRoute.transact` since MRL was removed, so every path behind it was dead.

### Patch Changes

- Updated dependencies [c9684bd]
  - @galacticcouncil/xc-core@2.3.0

## 2.2.1

### Patch Changes

- xc: update bifrost rpc list

## 2.2.0

### Minor Changes

- 9e041f4: Kusama AssetHub: DOT balance is read via the `ForeignAssets` pallet
  (it was previously misread through `Assets`).

### Patch Changes

- Updated dependencies [9e041f4]
  - @galacticcouncil/xc-core@2.2.0

## 2.1.0

### Minor Changes

- xc: fix node/esm imports

### Patch Changes

- Updated dependencies
  - @galacticcouncil/xc-core@2.1.0

## 2.0.0

### Major Changes

- 8e7401c: Switch from wormhole mrl to wormhole direct integration with ntt

### Patch Changes

- Updated dependencies [8e7401c]
  - @galacticcouncil/xc-core@2.0.0

## 1.7.0

### Minor Changes

- 23af67e: Unidirectional routes & chain-native balance reads

### Patch Changes

- Updated dependencies [23af67e]
  - @galacticcouncil/xc-core@1.3.0

## 1.6.0

### Minor Changes

- 47728eb: xc: add direct Polkadot<>Kusama bridge routes between Hydration and Kusama AssetHub (KSM & DOT), crossing the bridge in a single signature via a gateway AssetHub onward hop

### Patch Changes

- 2d1e289: xc: removed snowbridge relayer tip

## 1.5.1

### Patch Changes

- 5d923e6: WUD xcm fix and assethub_cex routes fix
- Updated dependencies [5d923e6]
  - @galacticcouncil/xc-core@1.2.1

## 1.5.0

### Minor Changes

- Updated dependencies
  - @galacticcouncil/xc-core@1.2.0

## 1.4.4

### Patch Changes

- remove ibp

## 1.4.3

### Patch Changes

- update hydration rpc list

## 1.4.2

### Patch Changes

- df66924: Fix the fee calc on snowbridge transfer to include erc20 delivery fee
- 2c0b9f6: Snowbridge v1 implementation in paralel with v2
- Updated dependencies [2c0b9f6]
  - @galacticcouncil/xc-core@1.1.1

## 1.4.1

### Patch Changes

- 2d7d465: Removed refundSurplus from xcm commands

## 1.4.0

### Minor Changes

- 9a867af: Snowbridge migration from V1 to V2

### Patch Changes

- Updated dependencies [9a867af]
  - @galacticcouncil/xc-core@1.1.0

## 1.3.0

### Minor Changes

- 5ed62ef: removal of laos network

## 1.2.0

### Minor Changes

- 3cae384: added apyUSD to snowbridge route

## 1.1.0

### Minor Changes

- c700e2b: exposed circuit breaker limits and globalWithdrawal limit

## 1.0.0

### Major Changes

- 1281cfa: polkadot api v2 migration

### Patch Changes

- Updated dependencies [1281cfa]
  - @galacticcouncil/sdk-next@1.0.0
  - @galacticcouncil/xc-core@1.0.0

## 0.20.0

### Minor Changes

- 40cc4af: basejump base eurc

### Patch Changes

- Updated dependencies
  - @galacticcouncil/xc-core@0.15.0

## 0.19.0

### Minor Changes

- chore: re-moduling

### Patch Changes

- Updated dependencies
  - @galacticcouncil/xc-core@0.14.0

## 0.18.3

### Patch Changes

- 3ac6e78: extrafee param to energyweb, updated the location to neuroweb token

## 0.18.2

### Patch Changes

- update hydration rpcs list

## 0.18.1

### Patch Changes

- Updated dependencies
  - @galacticcouncil/xc-core@0.13.0

## 0.18.0

### Minor Changes

- fix hub delivery fee calc

## 0.17.0

### Minor Changes

- get rid of xLabs

## 0.16.0

### Minor Changes

[9996c4c9]: https://github.com/galacticcouncil/sdk/commit/9996c4c9

- [[#9996c4c9][9996c4c9]] xc: support solana native mint

## 0.15.0

### Minor Changes

- 72d8734: add eurc support

## 0.14.1

### Patch Changes

[738a944d]: https://github.com/galacticcouncil/sdk/commit/738a944d

- [[#738a944d][738a944d]] xc: fix hydration to interlay dot transfer

## 0.14.0

### Minor Changes

[b3e71f84]: https://github.com/galacticcouncil/sdk/commit/b3e71f84

- [[#b3e71f84][b3e71f84]] xc: added PRIME

## 0.13.0

### Minor Changes

[dfa205b2]: https://github.com/galacticcouncil/sdk/commit/dfa205b2

- [[#dfa205b2][dfa205b2]] xc: isEVMChain check in the snowbridge transfer builder

### Patch Changes

- Updated dependencies
  - @galacticcouncil/xc-core@0.12.0

## 0.12.1

### Patch Changes

[c12bc0d4]: https://github.com/galacticcouncil/sdk/commit/c12bc0d4

- [[#c12bc0d4][c12bc0d4]] xc: fix erc20 snowbridge transfers

## 0.12.0

### Minor Changes

[ff0cdd58]: https://github.com/galacticcouncil/sdk/commit/ff0cdd58
[fca6bf5b]: https://github.com/galacticcouncil/sdk/commit/fca6bf5b

- [[#ff0cdd58][ff0cdd58]] xc: use xTokens for interlay transfers
- [[#fca6bf5b][fca6bf5b]] xc: update fees and transfer types

### Patch Changes

- Updated dependencies
  - @galacticcouncil/xc-core@0.11.0

## 0.11.1

### Patch Changes

[162300b1]: https://github.com/galacticcouncil/sdk/commit/162300b1

- [[#162300b1][162300b1]] xc: added kusama xcmDeliveryFee

## 0.11.0

### Minor Changes

[f2b52124]: https://github.com/galacticcouncil/sdk/commit/f2b52124
[9424cbdd]: https://github.com/galacticcouncil/sdk/commit/9424cbdd

- [[#f2b52124][f2b52124]] xc: moved rentReserve to feeCalc
- [[#9424cbdd][9424cbdd]] xc: fix calculateMax function for solana (rentReserve fee)

### Patch Changes

- Updated dependencies
  - @galacticcouncil/xc-core@0.10.0

## 0.10.0

### Minor Changes

[9e325697]: https://github.com/galacticcouncil/sdk/commit/9e325697

- [[#9e325697][9e325697]] xc: cleanup shitcoins

## 0.9.0

### Minor Changes

[19d18f02]: https://github.com/galacticcouncil/sdk/commit/19d18f02
[361cee42]: https://github.com/galacticcouncil/sdk/commit/361cee42
[0a0a6783]: https://github.com/galacticcouncil/sdk/commit/0a0a6783

- [[#19d18f02][19d18f02]] xc: removing teer, tnkr and xrt
- [[#361cee42][361cee42]] xc: removed pha, cfg, nodl, sub tokens
- [[#0a0a6783][0a0a6783]] xc: removed acala, zeitgeist, kilt, centrifuge, darwinia

## 0.8.0

### Minor Changes

[1aa7675e]: https://github.com/galacticcouncil/sdk/commit/1aa7675e
[87a9f5a4]: https://github.com/galacticcouncil/sdk/commit/87a9f5a4
[c12bb7eb]: https://github.com/galacticcouncil/sdk/commit/c12bb7eb
[408a4193]: https://github.com/galacticcouncil/sdk/commit/408a4193

- [[#1aa7675e][1aa7675e]] xc: cfg reserve validator fix
- [[#87a9f5a4][87a9f5a4]] xc: fix pendulum, ewt and crust transfers
- [[#c12bb7eb][c12bb7eb]] xc: remove acala chain routes
- [[#408a4193][408a4193]] xc: fixed reserve asset configs, hardcoded fees

### Patch Changes

- Updated dependencies
  - @galacticcouncil/xc-core@0.9.0

## 0.7.2

### Patch Changes

- Updated dependencies
  - @galacticcouncil/xc-core@0.8.0

## 0.7.1

### Patch Changes

- Updated dependencies
  - @galacticcouncil/xc-core@0.7.0

## 0.7.0

### Minor Changes

[01ebee31]: https://github.com/galacticcouncil/sdk/commit/01ebee31
[295aa7bb]: https://github.com/galacticcouncil/sdk/commit/295aa7bb

- [[#01ebee31][01ebee31]] xc: removing xtokens from moonbeam
- [[#295aa7bb][295aa7bb]] xc: PolkadotXCM moonbeam implementation

## 0.6.2

### Patch Changes

[06a3fd41]: https://github.com/galacticcouncil/sdk/commit/06a3fd41

- [[#06a3fd41][06a3fd41]] xc: fix snowbridge transfers

## 0.6.1

### Patch Changes

[e0f9309f]: https://github.com/galacticcouncil/sdk/commit/e0f9309f

- [[#e0f9309f][e0f9309f]] xc: fix value.asBytes is not a function

## 0.6.0

### Minor Changes

[d93e32ec]: https://github.com/galacticcouncil/sdk/commit/d93e32ec
[b7b675ce]: https://github.com/galacticcouncil/sdk/commit/b7b675ce
[d814a241]: https://github.com/galacticcouncil/sdk/commit/d814a241

- [[#d93e32ec][d93e32ec]] xc: making buffer consistent to 20%
- [[#b7b675ce][b7b675ce]] xc: added reserve chain validation
- [[#b7b675ce][b7b675ce]] xc: removing hardcoded fees and added fee calculation builder

## 0.5.0

### Minor Changes

[058a87a2]: https://github.com/galacticcouncil/sdk/commit/058a87a2
[7b3ca32a]: https://github.com/galacticcouncil/sdk/commit/7b3ca32a
[2087a88e]: https://github.com/galacticcouncil/sdk/commit/2087a88e
[d9f2fea5]: https://github.com/galacticcouncil/sdk/commit/d9f2fea5
[b6a9f031]: https://github.com/galacticcouncil/sdk/commit/b6a9f031

- [[#058a87a2][058a87a2]] xc: added assets.length argument to toDepositXcmOnDest
- [[#7b3ca32a][7b3ca32a]] xc: fixed mrl transfers
- [[#2087a88e][2087a88e]] xc: removed acala wrapped assets weth, wbtc and dai
- [[#d9f2fea5][d9f2fea5]] xc: kusama chains xtokens removal
- [[#b6a9f031][b6a9f031]] xc: changed xTokens routes to PolkadotXCM

## 0.4.4

### Patch Changes

- Updated dependencies
  - @galacticcouncil/xc-core@0.6.0

## 0.4.3

### Patch Changes

- fix assethub dwellir rpcs

## 0.4.2

### Patch Changes

- Updated dependencies
  - @galacticcouncil/xc-core@0.5.0

## 0.4.1

### Patch Changes

- fix assets.asset balances

## 0.4.0

### Minor Changes

- rework peer deps

### Patch Changes

- Updated dependencies
  - @galacticcouncil/xc-core@0.4.0

## 0.3.0

### Patch Changes

- Updated dependencies
  - @galacticcouncil/xc-core@0.3.0

## 0.2.0

### Minor Changes

- Re-vamp v2

### Patch Changes

- Updated dependencies
  - @galacticcouncil/xc-core@0.2.0

## 0.1.0

Initial papi refactor
