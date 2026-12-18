import { getDeviceId } from './deviceId';
import { collectPeerFrame, encodePeerFrames } from './peerActions';

type PeerLink = {
  pc: RTCPeerConnection;
  polite: boolean;
  channel: RTCDataChannel | null;
};

const links = new Map<string, PeerLink>();
let source: (() => Promise<unknown>) | null = null;
let handler: (message: unknown) => void = () => undefined;
let started = false;
let after = 0;
let lastSent = '';

export function setPeerSource(next: () => Promise<unknown>) {
  source = next;
}

export function onPeerData(next: (message: unknown) => void) {
  handler = next;
}

async function apiFetch(path: string, init?: RequestInit) {
  const token = localStorage.getItem('accessToken');
  const response = await fetch(path, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
  if (!response.ok) throw new Error(String(response.status));
  return (await response.json()) as { peers?: string[]; signals?: Array<{ id: number; from: string; kind: string; data: unknown }> };
}

function descriptionPayload(description: RTCSessionDescription | null) {
  if (!description?.sdp) return null;
  return { type: description.type, sdp: description.sdp };
}

async function postSignal(to: string, kind: string, data: unknown) {
  await apiFetch('/api/devices/signal', {
    method: 'POST',
    body: JSON.stringify({ deviceId: getDeviceId(), to, kind, data }),
  });
}

function sendPeer(message: unknown) {
  const frames = encodePeerFrames(message);
  for (const link of links.values()) {
    const channel = link.channel;
    if (!channel || channel.readyState !== 'open') continue;
    if (channel.bufferedAmount > 1000000) continue;
    for (const frame of frames) channel.send(frame);
  }
}

export async function announceLocalActions() {
  if (!source) return;
  const payload = await source();
  const text = JSON.stringify(payload);
  if (text === lastSent) return;
  lastSent = text;
  sendPeer(payload);
}

export function announceDelivered(ids: string[]) {
  if (ids.length === 0) return;
  lastSent = '';
  sendPeer({ type: 'done', ids });
}

function attach(remoteId: string, channel: RTCDataChannel) {
  const link = links.get(remoteId);
  if (!link) return;
  link.channel = channel;
  const pending = new Map<string, string[]>();
  channel.onmessage = (event) => {
    if (typeof event.data !== 'string') return;
    try {
      const message = collectPeerFrame(pending, JSON.parse(event.data) as unknown);
      if (message !== null) handler(message);
    } catch {
      // A bad frame is ignored. The next announcement sends the action again.
    }
  };
  channel.onopen = () => {
    lastSent = '';
    void announceLocalActions();
    window.dispatchEvent(new CustomEvent('textile-erp-peer-open', { detail: { id: remoteId } }));
  };
}

function closeLink(remoteId: string) {
  const link = links.get(remoteId);
  if (!link) return;
  link.pc.onconnectionstatechange = null;
  link.pc.close();
  links.delete(remoteId);
  candidateQueues.delete(remoteId);
}

async function ensureLink(remoteId: string) {
  const existing = links.get(remoteId);
  if (existing && existing.pc.connectionState !== 'failed' && existing.pc.connectionState !== 'closed') {
    if (existing.channel?.readyState === 'open') return;
    if (!existing.polite && existing.pc.signalingState === 'stable' && !existing.pc.currentLocalDescription) {
      const offer = await existing.pc.createOffer();
      await existing.pc.setLocalDescription(offer);
    }
    if (!existing.polite && existing.pc.signalingState === 'have-local-offer') {
      const offer = descriptionPayload(existing.pc.localDescription);
      if (offer) await postSignal(remoteId, 'offer', offer);
    }
    if (existing.polite && existing.pc.localDescription?.type === 'answer' && existing.pc.signalingState === 'stable') {
      const answer = descriptionPayload(existing.pc.localDescription);
      if (answer) await postSignal(remoteId, 'answer', answer);
    }
    return;
  }
  if (existing) closeLink(remoteId);

  const polite = getDeviceId() > remoteId;
  const pc = new RTCPeerConnection({
    iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
  });
  const link: PeerLink = { pc, polite, channel: null };
  links.set(remoteId, link);

  pc.onicecandidate = (event) => {
    if (!event.candidate) return;
    void postSignal(remoteId, 'ice', event.candidate.toJSON()).catch(() => undefined);
  };
  pc.ondatachannel = (event) => attach(remoteId, event.channel);
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === 'failed' || pc.connectionState === 'closed') closeLink(remoteId);
  };

  if (!polite) {
    attach(remoteId, pc.createDataChannel('shop'));
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    const payload = descriptionPayload(pc.localDescription);
    if (payload) await postSignal(remoteId, 'offer', payload);
  }
}

const candidateQueues = new Map<string, RTCIceCandidateInit[]>();

async function applySignal(from: string, kind: string, data: unknown) {
  await ensureLink(from);
  const link = links.get(from);
  if (!link || !data || typeof data !== 'object') return;
  if (kind === 'offer') {
    if (!link.polite && link.pc.signalingState !== 'stable') return;
    await link.pc.setRemoteDescription(data as RTCSessionDescriptionInit);
    const answer = await link.pc.createAnswer();
    await link.pc.setLocalDescription(answer);
    const payload = descriptionPayload(link.pc.localDescription);
    if (payload) await postSignal(from, 'answer', payload);
    await flushCandidates(from);
    return;
  }
  if (kind === 'answer') {
    if (link.pc.signalingState !== 'have-local-offer') return;
    await link.pc.setRemoteDescription(data as RTCSessionDescriptionInit);
    await flushCandidates(from);
    return;
  }
  if (kind === 'ice') {
    const candidate = data as RTCIceCandidateInit;
    if (!link.pc.remoteDescription) {
      const queued = candidateQueues.get(from) ?? [];
      queued.push(candidate);
      candidateQueues.set(from, queued);
      return;
    }
    await link.pc.addIceCandidate(candidate);
  }
}

async function flushCandidates(remoteId: string) {
  const link = links.get(remoteId);
  const queued = candidateQueues.get(remoteId) ?? [];
  candidateQueues.delete(remoteId);
  if (!link) return;
  for (const candidate of queued) {
    await link.pc.addIceCandidate(candidate).catch(() => undefined);
  }
}

async function exchangeSignals() {
  const token = localStorage.getItem('accessToken');
  if (!token || typeof RTCPeerConnection === 'undefined') return;
  const hello = await apiFetch('/api/devices/hello', {
    method: 'POST',
    body: JSON.stringify({ deviceId: getDeviceId() }),
  });
  const peers = (hello.peers ?? []).filter((id) => id && id !== getDeviceId());
  for (const remoteId of peers) {
    await ensureLink(remoteId);
  }
  const inbox = await apiFetch(`/api/devices/inbox?deviceId=${encodeURIComponent(getDeviceId())}&after=${after}`);
  for (const signal of inbox.signals ?? []) {
    after = Math.max(after, signal.id);
    await applySignal(signal.from, signal.kind, signal.data);
  }
}

async function tick() {
  try {
    await exchangeSignals();
  } catch {
    // Phones that already linked keep passing actions with no shop server.
  }
  await announceLocalActions().catch(() => undefined);
}

export function startDeviceLink() {
  if (started || typeof window === 'undefined' || typeof RTCPeerConnection === 'undefined') return;
  started = true;
  window.setInterval(() => {
    void tick();
  }, 2000);
  void tick();
}
