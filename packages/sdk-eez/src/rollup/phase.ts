import type { Phase, Trace } from './types';
import { other } from './utils';

/** How far a transaction is. */
export function phase(t: Trace): Phase {
  const ended = t.submission?.lifecycle === 'terminal';
  const reason = ended ? t.submission!.ownership?.reason : undefined;
  const committed = reason === 'Committed';
  // Ethereum has it, also when the RPC does not serve its receipt.
  const included =
    t.from === 'l1' && (t.receipt || reason?.startsWith('SourceCompleted'));
  if (t.receipt?.status === 'reverted' || (ended && !committed && !included))
    return 'refused';
  if (t.gone || t.onlyRead) return 'done';
  if (t.receipt && !(t.submission || t.calls.length || t[other(t.from)]))
    return 'alone';
  if (t[other(t.from)]) return t.settled || committed ? 'done' : 'landed';
  // It ran on Ethereum, and no call of it got through to the L2.
  if (reason === 'SourceCompletedWithMissingEffects' && !t.calls.length)
    return 'alone';
  if (!t.submission) return 'sent';
  return t.submission.lifecycle === 'queued' ? 'waiting' : 'posting';
}
