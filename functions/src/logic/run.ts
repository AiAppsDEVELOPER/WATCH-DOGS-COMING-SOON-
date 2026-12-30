// Patrol (tour run) progress — pure functions, no database.

export interface RunState {
  officerId: string;
  status: string;
  checkpointIds: string[];
  scannedIds: string[];
  ordered: boolean;
}

/** The checkpoint that must come next on an ordered tour (null when done or unordered). */
export function nextExpected(run: RunState): string | null {
  if (!run.ordered) return null;
  return run.checkpointIds.find((id) => !run.scannedIds.includes(id)) ?? null;
}

export type ApplyResult =
  | { ok: true; scannedIds: string[]; complete: boolean; alreadyScanned: boolean }
  | { ok: false; reason: 'run_closed' | 'not_in_tour' | 'wrong_order' };

export function applyScan(run: RunState, checkpointId: string, officerId: string): ApplyResult {
  if (run.status !== 'in_progress' || run.officerId !== officerId) return { ok: false, reason: 'run_closed' };
  if (!run.checkpointIds.includes(checkpointId)) return { ok: false, reason: 'not_in_tour' };
  if (run.scannedIds.includes(checkpointId)) {
    return { ok: true, scannedIds: run.scannedIds, complete: isComplete(run.checkpointIds, run.scannedIds), alreadyScanned: true };
  }
  const expected = nextExpected(run);
  if (expected && expected !== checkpointId) return { ok: false, reason: 'wrong_order' };
  const scannedIds = [...run.scannedIds, checkpointId];
  return { ok: true, scannedIds, complete: isComplete(run.checkpointIds, scannedIds), alreadyScanned: false };
}

export const isComplete = (all: string[], scanned: string[]) => all.every((id) => scanned.includes(id));

export function finishOutcome(run: Pick<RunState, 'checkpointIds' | 'scannedIds'>) {
  const missed = run.checkpointIds.filter((id) => !run.scannedIds.includes(id));
  return { status: missed.length ? ('incomplete' as const) : ('completed' as const), missed };
}
