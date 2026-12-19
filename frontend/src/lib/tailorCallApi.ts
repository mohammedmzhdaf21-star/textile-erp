import api from './api';

export type TailorCall = {
  id: string;
  branchId: string;
  saleId: string | null;
  calledById: string;
  calledByName: string;
  createdAt: string;
};

export async function createTailorCall(input: { branchId: string; saleId?: string | null }) {
  const { data } = await api.post<{
    call: TailorCall;
    tailorCount: number;
    savedOffline?: boolean;
    offlineQueueId?: string;
  }>('/tailor-calls', {
    branchId: input.branchId,
    saleId: input.saleId || undefined,
  });
  return data;
}

export async function fetchLatestTailorCalls() {
  const { data } = await api.get<{ calls: TailorCall[] }>('/tailor-calls/latest');
  return data.calls;
}

export async function respondToTailorCall(callId: string) {
  await api.post(`/tailor-calls/${callId}/respond`, {});
}
