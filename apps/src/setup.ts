import {
  assetsMap,
  chainsMap,
  routesMap,
  HydrationConfigService,
} from '@galacticcouncil/xc-cfg';
import { Parachain } from '@galacticcouncil/xc-core';

import { rememberRpc } from './shared/rpc';

export const config = new HydrationConfigService({
  assets: assetsMap,
  chains: chainsMap,
  routes: routesMap,
});

rememberRpc((config.getChain('hydration') as Parachain).ws);
