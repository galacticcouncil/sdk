import { mountShell } from './shared/shell';
import { cacheMetadata, preconnect } from './shared/rpc';

/**
 * Page boot, loaded ahead of each tool's own bundle.
 *
 * - Paints the header and restores the wallet without waiting for the tool
 * - `data-page` on `<body>` names the route; absent on the overview
 * - `data-preconnect` opens the Hydration connection while the tool loads
 */
cacheMetadata();
if (document.body.hasAttribute('data-preconnect')) preconnect();
mountShell(document.body.dataset.page);
