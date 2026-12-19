import { isTailorCallOpen } from './tailorCall';
import { sendTailorCallPush } from './webPush';

const RING_EVERY_MS = 5000;
const timers = new Map<string, NodeJS.Timeout>();

export function stopTailorCallRinging(callId: string) {
  const timer = timers.get(callId);
  if (timer) clearInterval(timer);
  timers.delete(callId);
}

export function startTailorCallRinging(call: { id: string; calledByName: string }) {
  stopTailorCallRinging(call.id);
  let ring = 1;

  const sendRing = () => {
    if (!isTailorCallOpen(call.id)) {
      stopTailorCallRinging(call.id);
      return;
    }
    const currentRing = ring;
    ring += 1;
    void sendTailorCallPush(call, currentRing)
      .then((result) => {
        console.log(`Tailor call push sent ${result.sent} removed ${result.removed}`);
      })
      .catch((error) => {
        console.error('Failed to send tailor call notification', error);
      });
  };

  sendRing();
  const timer = setInterval(sendRing, RING_EVERY_MS);
  timer.unref?.();
  timers.set(call.id, timer);
}

export function resetTailorCallRinging() {
  for (const callId of [...timers.keys()]) stopTailorCallRinging(callId);
}
