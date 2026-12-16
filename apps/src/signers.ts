import {
  Call,
  EvmCall,
  EvmSigner,
  SolanaSigner,
  SubstrateCall,
  SubstrateSigner,
  SuiSigner,
} from '@galacticcouncil/xc-sdk';
import {
  AnyChain,
  AnyEvmChain,
  AnyParachain,
  SolanaChain,
  SuiChain,
} from '@galacticcouncil/xc-core';
import { h160 } from '@galacticcouncil/common';

import { PolkadotSigner } from 'polkadot-api';
import { getPolkadotSignerFromPjs } from 'polkadot-api/pjs-signer';

import { wallet } from './shared/wallet';

const { H160 } = h160;

export type SignEvents = {
  onSubmit?: (id: string) => void;
  onConfirmed?: (info: string) => void;
  onError?: (error: unknown) => void;
  /** Progress that is neither a submission nor a failure. */
  onInfo?: (line: string) => void;
};

/**
 * Signer that keeps the transaction dapp-built.
 *
 * - Asks the selected extension for a signature only: `withSignedTransaction`
 *   off, and a `signedTransaction` returned regardless is dropped
 * - papi then assembles the extrinsic, metadata hash mode disabled
 * - For wallets whose self-built transaction the node rejects with
 *   `BadProof` - their metadata hash disagrees with the runtime's
 */
async function rawSignerFor(address: string) {
  const { signer } = await wallet.substrateInjected(address);
  return getPolkadotSignerFromPjs(
    address,
    (payload) =>
      signer
        .signPayload({ ...payload, withSignedTransaction: false })
        .then(({ signature }: { signature: string }) => ({ signature })),
    (raw) => signer.signRaw(raw)
  );
}

const isBadProof = (error: unknown) =>
  /BadProof/.test(error instanceof Error ? error.message : String(error));

/**
 * Sign & send a substrate call with the selected wallet.
 *
 * - The session must hold `call.from`; nothing else is asked
 * - First with the wallet's own signer, which may hand back a transaction it
 *   built itself
 * - A `BadProof` rejection is retried once with a dapp-built transaction
 * - Rejects on failure; reporting it is the caller's
 */
export async function signSubstrate(
  call: Call,
  chain: AnyParachain,
  events: SignEvents = {}
) {
  const attempt = (signer: PolkadotSigner) =>
    new Promise<void>((resolve, reject) => {
      new SubstrateSigner(chain, signer).signAndSend(call as SubstrateCall, {
        onTransactionSend: (hash) => events.onSubmit?.(hash),
        onFinalized: (event) => {
          events.onConfirmed?.('Block: ' + (event as any).block?.number);
          resolve();
        },
        onError: reject,
      });
    });

  try {
    await attempt(wallet.substrateSigner(call.from));
  } catch (error) {
    if (!isBadProof(error)) {
      throw error;
    }
    events.onInfo?.(
      'The wallet-built transaction was rejected (BadProof) - retrying ' +
        'with a dapp-built one.'
    );
    await attempt(await rawSignerFor(call.from));
  }
}

/**
 * Sign an evm call with the selected wallet, as the call's `from`.
 *
 * - The session must hold `from`; the network is switched only when needed
 * - Resolves once the receipt is in, so callers can chain calls
 */
export async function signEvm(
  call: Call,
  chain: AnyEvmChain,
  events: SignEvents = {}
) {
  const client = await wallet.evmClient(
    H160.fromAny(call.from),
    chain.evmClient.chain
  );

  return new Promise<void>((resolve, reject) => {
    new EvmSigner(chain, client)
      .signAndSend(call, {
        onTransactionSend: (hash) => events.onSubmit?.(hash),
        onTransactionReceipt: (receipt) => {
          events.onConfirmed?.('Block: ' + receipt.blockNumber);
          resolve();
        },
        onError: (error) => {
          events.onError?.(error);
          reject(error);
        },
      })
      .catch(reject);
  });
}

export type EvmTx = {
  from: string;
  to: string;
  data: string;
  /** Fixed limit - set when the node cannot be asked for one */
  gas: bigint;
};

/**
 * Send a raw evm transaction at a fixed gas limit.
 *
 * For calls the node will not estimate: one it refuses to simulate, or a
 * dispatch precompile call whose weight it cannot see.
 */
export async function sendEvm(
  chain: AnyEvmChain,
  tx: EvmTx,
  events: SignEvents = {}
) {
  const client = chain.evmClient;
  const provider = client.getProvider();
  const account = tx.from as `0x${string}`;
  const signer = await wallet.evmClient(account, client.chain);

  // The base fee drifts up every block - a tx priced at the bare quote is
  // signed, handed back as a hash, then dropped from the pool.
  const gasPrice = await provider.getGasPrice();
  const gasPriceSurplus = gasPrice + (gasPrice * 5n) / 100n;

  const txHash = await signer.sendTransaction({
    account: account,
    chain: client.chain,
    data: tx.data as `0x${string}`,
    to: tx.to as `0x${string}`,
    gas: tx.gas,
    maxFeePerGas: gasPriceSurplus,
    maxPriorityFeePerGas: gasPriceSurplus,
  });
  events.onSubmit?.(txHash);

  const receipt = await provider.waitForTransactionReceipt({ hash: txHash });
  events.onConfirmed?.(
    receipt.status +
      ' in block ' +
      receipt.blockNumber +
      ', gas used ' +
      receipt.gasUsed
  );
}

/**
 * Send an evm call the node already refused to simulate.
 *
 * Lands on chain as a reverted transaction: gas is spent, nothing is
 * minted, and the vaa stays unconsumed - so the claim is still replayable
 * afterwards. Only worth it as proof that the revert is real.
 */
export async function sendForced(
  call: EvmCall,
  chain: AnyEvmChain,
  events: SignEvents = {},
  gas = 2_000_000n
) {
  return sendEvm(
    chain,
    { from: call.from, to: call.to, data: call.data, gas },
    events
  );
}

/** Sign & send a jito bundle with the injected phantom wallet. */
export async function signSolanaAll(
  calls: Call[],
  chain: AnyChain,
  events: SignEvents = {}
) {
  const wallet = (window as any).phantom?.solana;
  if (!wallet) {
    throw new Error('No solana wallet found - install phantom and reload.');
  }
  return new SolanaSigner(chain as SolanaChain, wallet).signAndSendAll(calls, {
    onTransactionSend: (signature) => events.onSubmit?.(signature),
    onStatus: (status) => events.onConfirmed?.(String(status)),
    onError: (error) => events.onError?.(error),
  });
}

/** Sign & send a programmable transaction with the injected phantom wallet. */
export async function signSui(
  call: Call,
  chain: AnyChain,
  events: SignEvents = {}
) {
  const wallet = (window as any).phantom?.sui;
  if (!wallet) {
    throw new Error('No sui wallet found - install phantom and reload.');
  }
  return new SuiSigner(chain as SuiChain, wallet).signAndSend(call, {
    onTransactionSend: (digest) => events.onSubmit?.(digest),
    // SuiSigner swallows failures into the observer - rethrow, or a rejected
    // signature still reports the claim as sent.
    onError: (error) => {
      events.onError?.(error);
      throw error;
    },
  });
}
