---
'@galacticcouncil/sdk-next': minor
---

ICE solver routing, intent deadlines, buy-side market intents and exact slippage
- Tell whether every venue on a route is open to the ICE solver, so a caller can fall back to the Router when it is not
- Give an intent deadline in chain time, capped under the longest duration the chain accepts
- Market intents built from a buy quote spend the slippage-padded input and accept at least the exact buy amount
- Give the amounts a trade signs at a slippage, for a balance check or a summary
- Slippage is taken at the exact percentage and rounded half up, through one formula for router trades, market intents and TWAP orders; a signed limit can differ from earlier releases by one smallest unit, or by more when the slippage has a third decimal
- `calc.getFraction` no longer takes a decimals argument
