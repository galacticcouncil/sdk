---
'@galacticcouncil/xc-core': patch
---

Fix AssetHub minimum balance resolution

- Foreign assets on AssetHub (DOT on Kusama AssetHub, KSM and MYTH on Polkadot AssetHub) use their configured min instead of failing with an incompatible `Assets.Asset` read
- Assets pallet minimums resolve to the on-chain value instead of zero
