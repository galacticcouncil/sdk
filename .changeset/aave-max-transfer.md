---
'@galacticcouncil/sdk-next': minor
---

Add aToken transfer limits and flag orders that cannot execute

- A fully borrowed reserve still lets its aToken be swapped, transferred or deposited without unwrapping
- The withdraw limit stays capped by the reserve's available liquidity
- A paused reserve reports nothing to transfer or withdraw
- A DCA or TWAP order carries an error when one of its trades cannot execute on its route
