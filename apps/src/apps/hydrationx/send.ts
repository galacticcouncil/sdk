import { crosses, Side, Target, Tx } from '@galacticcouncil/sdk-eez';
import { Address, formatEther, Hash, WalletClient } from 'viem';

import { review } from '../../shared/ui';
import { isRejection, Session, wallet } from '../../shared/wallet';
import { givesAway } from './calls';
import { unfinished } from './log';
import { hydrationx, PLACE } from './networks';

/** The account that can sign here. A Substrate account cannot. */
export const signerOf = (s: Session) =>
  s.status === 'connected' && s.kind === 'evm'
    ? (s.address as Address)
    : undefined;

/**
 * Makes sure the wallet sends through the Composer's entry point on Ethereum.
 *
 * Sent through an ordinary RPC, a transaction to the L2 lands without its
 * batch: it fails and still costs gas.
 */
async function useFront(client: WalletClient) {
  if (await hydrationx.isFront('l1', client)) return;
  const chain = hydrationx.getWalletChain('l1');
  await client.addChain({ chain }).catch((e) => {
    if (isRejection(e)) throw e;
  });
  if (await hydrationx.isFront('l1', client)) return;
  throw new Error(
    `Your wallet reaches ${chain.name} through an ordinary RPC, which cannot take a transaction for two chains. ` +
      `In the wallet's network settings, set the RPC URL of ${chain.name} to ${chain.rpcUrls.default.http[0]}, then try again.`
  );
}

/**
 * Throws while the Composer holds an earlier transaction of the wallet, which
 * another page or tab may have sent. The chain does not count it yet, so the
 * next one would take its nonce.
 */
async function checkQueue(side: Side, from: Address) {
  const earlier = await Promise.all(
    unfinished(side, from).map((hash) => hydrationx.getTrace(side, hash))
  );
  if (
    earlier.some(
      ({ receipt, submission }) =>
        !receipt && submission && submission.lifecycle !== 'terminal'
    )
  )
    throw new Error(
      'An earlier transaction of this wallet is still on its way. Try again when it has finished.'
    );
}

/**
 * Estimates, shows the review and asks the wallet to sign. Sends once, never again.
 *
 * @param label - the call in one line
 * @param target - what it calls on the other chain, when it goes straight there
 * @returns the hash, or undefined when the review was cancelled
 */
export async function send(
  side: Side,
  from: Address,
  tx: Tx,
  label: string,
  target?: Target<Side>
): Promise<Hash | undefined> {
  const { to, data, value = 0n } = tx;
  const chain = hydrationx.getWalletChain(side);
  const both = crosses(tx);
  const fee = await hydrationx.estimate(side, from, tx);

  const ok = await review({
    title: 'Send this transaction?',
    lede: both
      ? 'Your wallet signs one transaction. It runs on both chains or on neither.'
      : `Your wallet signs one transaction, for ${PLACE[side]} only.`,
    rows: [
      ['Network', `${chain.name} (${chain.id})`],
      ['Signer', from],
      ['To', to ?? 'None, it creates a contract'],
      ...(target
        ? ([
            ['Runs at', `${target.address} on ${PLACE[target.to]}`],
            ['Caller there', target.caller],
          ] as [string, string][])
        : []),
      ['Call', label],
      ['Value', formatEther(value) + ' ETH'],
      ['Gas limit', fee.gas.toLocaleString('en-US')],
      ['Fee at most', formatEther(fee.gas * fee.maxFeePerGas) + ' ETH'],
      ...(both
        ? ([['Simulated', 'It succeeds on both chains']] as [string, string][])
        : []),
    ],
    warning:
      target && givesAway(from, target, tx)
        ? {
            title: 'This address is an account',
            text: `The ETH goes to whoever holds its key on ${PLACE[target.to]}. It is not your wallet.`,
          }
        : undefined,
    confirm: 'Sign transaction',
  });
  if (!ok) return undefined;

  const signer = await wallet.evmClient(from, chain);
  if ((await signer.getChainId()) !== chain.id)
    throw new Error(`Switch your wallet to ${chain.name} and try again.`);
  if (both && side === 'l1') await useFront(signer);
  await checkQueue(side, from);
  return signer.sendTransaction({
    account: from,
    chain,
    to,
    data,
    value: value || undefined,
    // A wallet counts transactions the Composer has dropped, so its own nonce can be too high.
    nonce: await hydrationx.getProvider(side).getTransactionCount({
      address: from,
      blockTag: 'pending',
    }),
    ...fee,
  });
}
