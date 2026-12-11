---
'@galacticcouncil/sdk-next': patch
---

Faster farm loading: chain reads are shared across pools and run in parallel. Farms whose global or yield farm cannot be read are left out instead of returned as `undefined`.
