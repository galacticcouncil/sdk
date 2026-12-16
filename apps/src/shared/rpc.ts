import { SubstrateApis } from '@galacticcouncil/common';

const RPC_KEY = 'hydration-utilities:rpc';
const DB_NAME = 'hydration-utilities';
const STORE = 'metadata';

/** Runtimes kept; older code hashes are dropped on write */
const KEEP = 4;

type Entry = { hash: string; data: Uint8Array; at: number };

let db: Promise<IDBDatabase | null> | undefined;

function open(): Promise<IDBDatabase | null> {
  db ??= new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () =>
        req.result.createObjectStore(STORE, { keyPath: 'hash' });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return db;
}

async function getMetadata(hash: string): Promise<Uint8Array | null> {
  const store = (await open())?.transaction(STORE).objectStore(STORE);
  if (!store) return null;
  return new Promise((resolve) => {
    const req = store.get(hash);
    req.onsuccess = () =>
      resolve((req.result as Entry | undefined)?.data ?? null);
    req.onerror = () => resolve(null);
  });
}

async function setMetadata(hash: string, data: Uint8Array) {
  const store = (await open())
    ?.transaction(STORE, 'readwrite')
    .objectStore(STORE);
  if (!store) return;
  store.put({ hash, data, at: Date.now() } satisfies Entry);
  const all = store.getAll();
  all.onsuccess = () => {
    (all.result as Entry[])
      .sort((a, b) => b.at - a.at)
      .slice(KEEP)
      .forEach((e) => store.delete(e.hash));
  };
}

/**
 * Cache runtime metadata across page loads.
 *
 * - Stored in IndexedDB by runtime code hash, so an upgrade fetches once
 * - Must run before the first client is created
 * - Without IndexedDB every read falls through to the node
 */
export function cacheMetadata() {
  SubstrateApis.getInstance().configureMetadataCache({
    getMetadata,
    setMetadata: (hash, data) => void setMetadata(hash, data),
  });
}

/**
 * Remember the Hydration endpoints the config resolves.
 *
 * - Read back by {@link preconnect} on the next page load
 *
 * @param ws - the chain's `ws` value, as `SubstrateApis.api` receives it
 */
export function rememberRpc(ws: string | string[]) {
  try {
    localStorage.setItem(RPC_KEY, JSON.stringify(ws));
  } catch {
    // Private mode or quota: the next load just connects later.
  }
}

/**
 * Open the Hydration connection before the tool bundle has loaded.
 *
 * - Uses the endpoints {@link rememberRpc} stored, so the client lands in the
 *   `SubstrateApis` pool under the key the chain config looks up later
 * - No-op on a first visit; the tool connects as usual
 */
export function preconnect() {
  try {
    const ws = JSON.parse(localStorage.getItem(RPC_KEY) ?? 'null');
    const valid =
      typeof ws === 'string' ||
      (Array.isArray(ws) && ws.every((u) => typeof u === 'string'));
    if (valid && ws.length) SubstrateApis.getInstance().api(ws);
  } catch {
    // Unreadable entry: leave connecting to the tool.
  }
}
