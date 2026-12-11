---
'@galacticcouncil/sdk-next': patch
'@galacticcouncil/xc-cfg': patch
---

Faster farm loading and a working Sui RPC

- sdk-next: farm chain reads are shared across pools and run in parallel; farms whose global or yield farm cannot be read are left out instead of returned as `undefined`
- xc-cfg: the Sui RPC is now mainnet.suiet.app, because the previous endpoint no longer serves JSON-RPC
