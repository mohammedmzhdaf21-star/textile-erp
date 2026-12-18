type DevicePresence = {
  id: string;
  userId: string;
  seenAt: number;
};

type DeviceSignal = {
  id: number;
  to: string;
  from: string;
  kind: string;
  data: unknown;
};

const STALE_MS = 15000;
const SIGNAL_KINDS = new Set(['offer', 'answer', 'ice']);

const devices = new Map<string, DevicePresence>();
const signals: DeviceSignal[] = [];
let nextSignalId = 1;

export function registerDevice(deviceId: string, userId: string, now = Date.now()) {
  devices.set(deviceId, { id: deviceId, userId, seenAt: now });
  for (const [id, device] of devices) {
    if (now - device.seenAt > STALE_MS) devices.delete(id);
  }
  return [...devices.values()].filter((device) => device.id !== deviceId).map((device) => device.id);
}

export function pushSignal(input: { from: string; to: string; kind: string; data: unknown }) {
  if (!SIGNAL_KINDS.has(input.kind)) return 0;
  const text = JSON.stringify(input.data ?? null);
  if (text.length > 100000) return 0;
  const signal: DeviceSignal = {
    id: nextSignalId,
    to: input.to,
    from: input.from,
    kind: input.kind,
    data: input.data ?? null,
  };
  nextSignalId += 1;
  signals.push(signal);
  while (signals.length > 500) signals.shift();
  return signal.id;
}

export function readInbox(deviceId: string, after: number) {
  return signals.filter((signal) => signal.to === deviceId && signal.id > after).slice(-200);
}

export function resetDeviceMailbox() {
  devices.clear();
  signals.length = 0;
  nextSignalId = 1;
}
