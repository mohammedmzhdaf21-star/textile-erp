import { randomUUID } from 'node:crypto';

export type TailorCall = {
  id: string;
  branchId: string;
  saleId: string | null;
  calledById: string;
  calledByName: string;
  createdAt: string;
};

const CALL_WINDOW_MS = 180_000;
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
  calls = [call, ...calls].slice(0, MAX_CALLS);
  return call;
}

export function listRecentTailorCalls(now: Date = new Date(), windowMs = CALL_WINDOW_MS): TailorCall[] {
  const cutoff = now.getTime() - windowMs;
  return calls.filter((call) => Date.parse(call.createdAt) >= cutoff && !handledCallIds.has(call.id));
}

export function markTailorCallHandled(callId: string) {
  handledCallIds.add(callId);
}

export function isTailorCallOpen(callId: string, now: Date = new Date()) {
  return listRecentTailorCalls(now).some((call) => call.id === callId);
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
