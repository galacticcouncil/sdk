import {
  bytesToHex,
  type Chain,
  decodeAbiParameters,
  type Hex,
  hexToString,
  parseAbiParameters,
  type WalletClient,
} from 'viem';

import type { EezChain, EezNetwork } from '../types';

const PROBE = '0x7Ae2c80116976915a0Ee9b7994e7Bb12026087f8';
const PROBE_MARKER =
  '0xf331ada39582afc2fae4082b2baeb82639a90399d9d6688eda56cc24dd03e734';
const PROBE_ANSWER = parseAbiParameters(
  'bytes32 marker, uint256 version, bytes32 nonce, uint256 chainId, bytes info'
);

/** A chain as a wallet should know it: reached through the Composer. */
export const frontChain = ({ evmChain, front }: EezChain): Chain => ({
  ...evmChain,
  rpcUrls: { default: { http: [front] } },
});

/**
 * Whether a wallet reaches a chain through the Composer of a rollup of this network.
 *
 * - An ordinary RPC answers `0x`
 * - Another rollup on the same Ethereum has a Composer of its own, which does
 *   not deliver to this one
 * - Sent through one of these on Ethereum, a transaction to the L2 lands
 *   without its batch, or not at all: when it lands, it fails and costs gas
 */
export async function isFront(
  { chains }: EezNetwork,
  { evmChain }: EezChain,
  wallet: WalletClient
) {
  const nonce = bytesToHex(crypto.getRandomValues(new Uint8Array(32)));
  try {
    const answer = await wallet.request({
      method: 'eth_call' as any,
      params: [
        { to: PROBE, data: '0x98da5085' + nonce.slice(2) },
        'latest',
      ] as any,
    });
    const [marker, , echo, chainId, info] = decodeAbiParameters(
      PROBE_ANSWER,
      answer as Hex
    );
    const { supportedNetworks } = JSON.parse(hexToString(info));
    return (
      marker === PROBE_MARKER &&
      echo === nonce &&
      chainId === BigInt(evmChain.id) &&
      chains.some(
        (c) => !!c.rollupId && c.evmChain.id === supportedNetworks.eezL2
      )
    );
  } catch {
    return false;
  }
}
