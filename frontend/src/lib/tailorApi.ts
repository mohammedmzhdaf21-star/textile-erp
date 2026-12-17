import api from './api';
import { parsePriceInput } from './currency';
import {
  garmentsFromDraft,
  type TailorGarmentDraft,
  type TailorGarmentSelection,
} from './tailorGarments';

export type TailorMeasurement = {
  id: string;
  code: number;
  customerName: string;
  phone: string;
  shoulderCm: number;
  armCm: number;
  waistCm: number;
  chestCm: number;
  heightCm: number;
  buttCm: number;
  costIqd: number;
  paidIqd: number;
  remainingIqd: number;
  garments: TailorGarmentSelection[];
  sellerEmployeeId: string | null;
  sellerName: string | null;
  commissionIqd: number;
  commissionStatus: 'PENDING' | 'PAID';
  clothPieces: number;
  givenOn: string;
  returnOn: string;
  hasAudio: boolean;
  audioRecordedAt: string | null;
  createdAt: string;
  updatedAt: string;
  createdByName: string | null;
};

export type TailorMeasurementDraft = {
  customerName: string;
  phone: string;
  shoulderCm: string;
  armCm: string;
  waistCm: string;
  chestCm: string;
  heightCm: string;
  buttCm: string;
  cost: string;
  paid: string;
  givenOn: string;
  returnOn: string;
  garments: TailorGarmentDraft;
  sellerEmployeeId: string;
};

export async function fetchTailorMeasurements(query: string) {
  const { data } = await api.get<{ items: TailorMeasurement[]; nextCode: number }>(
    '/tailor-measurements',
    { params: query.trim() ? { q: query.trim() } : {} }
  );
  return data;
}

export async function createTailorMeasurement(draft: TailorMeasurementDraft) {
  const { data } = await api.post<{ item: TailorMeasurement }>('/tailor-measurements', toPayload(draft));
  return data.item;
}

export async function updateTailorMeasurement(id: string, draft: TailorMeasurementDraft) {
  const { data } = await api.patch<{ item: TailorMeasurement }>(
    `/tailor-measurements/${id}`,
    toPayload(draft)
  );
  return data.item;
}

export async function deleteTailorMeasurement(id: string) {
  const { data } = await api.delete<{ code: number }>(`/tailor-measurements/${id}`);
  return data;
}

export async function saveTailorAudio(id: string, audioBase64: string) {
  const { data } = await api.post<{ item: TailorMeasurement }>(`/tailor-measurements/${id}/audio`, {
    audioBase64,
  });
  return data.item;
}

export async function fetchTailorAudio(id: string) {
  const { data } = await api.get<Blob>(`/tailor-measurements/${id}/audio`, { responseType: 'blob' });
  return data;
}

function toPayload(draft: TailorMeasurementDraft) {
  return {
    customerName: draft.customerName,
    phone: draft.phone,
    shoulderCm: Number(draft.shoulderCm),
    armCm: Number(draft.armCm),
    waistCm: Number(draft.waistCm),
    chestCm: Number(draft.chestCm),
    heightCm: Number(draft.heightCm),
    buttCm: Number(draft.buttCm),
    costIqd: parsePriceInput(draft.cost),
    paidIqd: parsePriceInput(draft.paid || 0),
    givenOn: draft.givenOn,
    returnOn: draft.returnOn,
    garments: garmentsFromDraft(draft.garments),
    sellerEmployeeId: draft.sellerEmployeeId || null,
  };
}

export async function fetchTailorSellers() {
  const { data } = await api.get<{ sellers: Array<{ id: string; name: string }> }>(
    '/tailor-measurements/sellers'
  );
  return data.sellers;
}
