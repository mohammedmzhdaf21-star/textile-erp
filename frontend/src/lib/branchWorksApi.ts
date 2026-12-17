import { AxiosError } from 'axios';
import type { TFunction } from 'i18next';
import api from './api';
import i18n from '../i18n';

export type WorkStatus = 'listed' | 'open' | 'taken' | 'before' | 'done_checked' | 'completed';

export type BranchWork = {
  id: string;
  branch: string;
  branchName: string;
  title: string;
  note: string;
  requirement: 'required' | 'optional';
  status: WorkStatus;
  createdAt: string;
  assignedAt: string | null;
  takenAt: string | null;
  beforePhotoAt: string | null;
  doneCheckedAt: string | null;
  afterPhotoAt: string | null;
  completedAt: string | null;
  zeroCount: number;
  sentBackForChange: boolean;
  takenBy: { id: string; name: string } | null;
  beforePhotos: Array<{ id: string; at: string }>;
  afterPhotos: Array<{ id: string; at: string }>;
  hasBeforePhoto: boolean;
  hasAfterPhoto: boolean;
  allowedSeconds: number | null;
  timerAccumulatedSeconds: number;
  timerRunningSince: string | null;
  timerEvents?: Array<{ action: 'play' | 'pause'; at: string; elapsedSeconds: number }>;
  playedSeconds?: number;
  pausedSeconds?: number;
  rollCut?: boolean;
  rollCutPieceId?: string | null;
};

export type BranchWorkCounts = {
  listed: number;
  open: number;
  active: number;
  completed: number;
  mine: number;
};

export async function fetchBranchWorks(params?: {
  branch?: string;
  scope?: 'listed' | 'open' | 'mine' | 'all' | 'completed';
}) {
  const { data } = await api.get<{ works: BranchWork[] }>('/branch-works', { params });
  return data.works;
}

export async function fetchBranchWorkCounts() {
  const { data } = await api.get<BranchWorkCounts>('/branch-works/open-count');
  return data;
}

export async function createBranchWorkApi(input: {
  branch: string;
  title: string;
  note?: string;
  requirement?: 'required' | 'optional';
  minutes: number;
}) {
  const { data } = await api.post<{ work: BranchWork }>('/branch-works', input);
  window.dispatchEvent(new Event('branch-tasks-updated'));
  return data.work;
}

export async function assignBranchWorksApi(input: { branch: string; workIds?: string[]; all?: boolean }) {
  const { data } = await api.post<{ works: BranchWork[] }>('/branch-works/assign', input);
  window.dispatchEvent(new Event('branch-tasks-updated'));
  return data.works;
}

export async function updateBranchWorkMinutesApi(id: string, minutes: number) {
  const { data } = await api.post<{ work: BranchWork }>(`/branch-works/${id}/minutes`, { minutes });
  window.dispatchEvent(new Event('branch-tasks-updated'));
  return data.work;
}

export async function removeBranchWorkApi(id: string) {
  const { data } = await api.delete<{ work: BranchWork }>(`/branch-works/${id}`);
  window.dispatchEvent(new Event('branch-tasks-updated'));
  return data.work;
}

export async function takeBranchWorkApi(id: string) {
  const { data } = await api.post<{ work: BranchWork }>(`/branch-works/${id}/take`);
  window.dispatchEvent(new Event('branch-tasks-updated'));
  return data.work;
}

export async function beforePhotoApi(id: string, imageBase64: string) {
  const { data } = await api.post<{ work: BranchWork }>(`/branch-works/${id}/before-photo`, { imageBase64 });
  window.dispatchEvent(new Event('branch-tasks-updated'));
  return data.work;
}

export async function acceptBeforePhotosApi(id: string) {
  const { data } = await api.post<{ work: BranchWork }>(`/branch-works/${id}/before-accept`);
  window.dispatchEvent(new Event('branch-tasks-updated'));
  return data.work;
}

export async function setWorkTimerApi(id: string, action: 'play' | 'pause') {
  const { data } = await api.post<{ work: BranchWork }>(`/branch-works/${id}/timer`, { action });
  window.dispatchEvent(new Event('branch-tasks-updated'));
  return data.work;
}

export async function finishBranchWorkApi(id: string) {
  const { data } = await api.post<{ work: BranchWork }>(`/branch-works/${id}/done`);
  window.dispatchEvent(new Event('branch-tasks-updated'));
  return data.work;
}

export async function cutTaskRollApi(id: string, input: { rollId: string; cutMeters: number }) {
  const { data } = await api.post<{
    work: BranchWork;
    pieceItemId: string;
    qrCodeDataUrl: string | null;
    addedToExisting: boolean;
    createAsRemnant: boolean;
  }>(`/branch-works/${id}/roll-cut`, input);
  window.dispatchEvent(new Event('branch-tasks-updated'));
  return data;
}

export async function afterPhotoApi(id: string, imageBase64: string) {
  const { data } = await api.post<{ work: BranchWork }>(`/branch-works/${id}/after-photo`, { imageBase64 });
  window.dispatchEvent(new Event('branch-tasks-updated'));
  return data.work;
}

export async function changeBranchWorkApi(id: string) {
  const { data } = await api.post<{ work: BranchWork }>(`/branch-works/${id}/change`);
  window.dispatchEvent(new Event('branch-tasks-updated'));
  return data.work;
}

export async function revokeBranchWorkApi(id: string) {
  const { data } = await api.post<{ work: BranchWork }>(`/branch-works/${id}/revoke`);
  window.dispatchEvent(new Event('branch-tasks-updated'));
  return data.work;
}

export async function acceptAfterPhotosApi(id: string) {
  const { data } = await api.post<{ work: BranchWork }>(`/branch-works/${id}/after-accept`);
  window.dispatchEvent(new Event('branch-tasks-updated'));
  return data.work;
}

export async function fetchWorkPhoto(id: string, photoId: string) {
  const { data } = await api.get<Blob>(`/branch-works/${id}/photos/${photoId}`, { responseType: 'blob' });
  return data;
}

export function workErrorMessage(error: unknown, t: TFunction): string {
  if (error instanceof AxiosError) {
    const data = error.response?.data as { error?: string; code?: string } | undefined;
    if (data?.code) {
      if (i18n.language === 'ckb' && data.error) return data.error;
      return String(t(`works.errors.${data.code}`, { defaultValue: data.error || t('works.errors.FAILED') }));
    }
    return data?.error || String(t('works.errors.FAILED'));
  }
  return error instanceof Error ? error.message : String(t('works.errors.FAILED'));
}
