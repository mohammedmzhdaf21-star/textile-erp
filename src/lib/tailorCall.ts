import { randomUUID } from 'node:crypto';

export type TailorCall = {
  id: string;
  branchId: string;
  saleId: string | null;
  calledById: string;
  calledByName: string;
  createdAt: string;
};

const MAX_CALLS = 40;

let calls: TailorCall[] = [];
const handledCallIds = new Set<string>();

export function recordTailorCall(
  input: {
    branchId: string;
    saleId?: string | null;
    calledById: string;
    calledByName: string;
    id?: string;
    createdAt?: string;
  },
  now: Date = new Date()
): TailorCall {
  const call: TailorCall = {
    id: input.id || randomUUID(),
    branchId: input.branchId,
    saleId: input.saleId?.trim() ? input.saleId.trim() : null,
    calledById: input.calledById,
    calledByName: input.calledByName,
    createdAt: input.createdAt || now.toISOString(),
  };
  calls = [call, ...calls.filter((item) => item.id !== call.id)].slice(0, MAX_CALLS);
  return call;
}

export function listRecentTailorCalls(): TailorCall[] {
  return calls.filter((call) => !handledCallIds.has(call.id));
}

export function markTailorCallHandled(callId: string) {
  handledCallIds.add(callId);
}

export function isTailorCallOpen(callId: string) {
  return listRecentTailorCalls().some((call) => call.id === callId);
}

export function snapshotOpenTailorCalls(): TailorCall[] {
  return listRecentTailorCalls();
}

export function restoreOpenTailorCalls(saved: TailorCall[]) {
  const existingIds = new Set(calls.map((call) => call.id));
  for (const call of saved) {
    if (!call?.id || existingIds.has(call.id) || handledCallIds.has(call.id)) continue;
    calls.push(call);
    existingIds.add(call.id);
  }
  calls = calls.slice(0, MAX_CALLS);
}

export function resetTailorCalls() {
  calls = [];
  handledCallIds.clear();
}

/** The announcement is for tailor accounts only. */
export function tailorCallsForViewer(
  callsToSend: TailorCall[],
  viewerIsTailor: boolean,
  accepted = true
): TailorCall[] {
  return viewerIsTailor && accepted ? callsToSend : [];
}
