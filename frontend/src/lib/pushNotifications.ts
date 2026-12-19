import api from './api';
import { unlockTailorCallSound, playTailorCallChime } from './tailorCallAnnounce';

const PUSH_READY_KEY = 'textile-erp-push-ready';

function urlBase64ToUint8Array(base64String: string) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) output[i] = raw.charCodeAt(i);
  return output;
}

export function pushNotificationsSupported() {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export function isIosBrowser() {
  if (typeof navigator === 'undefined') return false;
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

export function isStandaloneApp() {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone)
  );
}

export function notificationPermission() {
  if (typeof Notification === 'undefined') return 'unsupported';
  return Notification.permission;
}

export async function currentPushSubscription() {
  if (!pushNotificationsSupported()) return null;
  const registration = await navigator.serviceWorker.ready;
  return registration.pushManager.getSubscription();
}

export async function showTailorCallTestNotification(title: string, body: string) {
  if (!pushNotificationsSupported() || Notification.permission !== 'granted') return;
  const registration = await navigator.serviceWorker.ready;
  await registration.showNotification(title, {
    body,
    icon: '/incoming-call-screen.png',
    badge: '/kutali-mzhda-logo.jpg',
    image: '/incoming-call-screen.png',
    tag: 'tailor-call-test',
    requireInteraction: true,
    silent: false,
    vibrate: [500, 180, 500, 180, 500, 180, 500, 900],
    actions: [
      { action: 'decline', title: 'Decline' },
      { action: 'answer', title: 'Answer' },
    ],
    data: { url: '/incoming-call.html' },
  } as NotificationOptions);
}

async function savePushSubscription() {
  if (!pushNotificationsSupported()) {
    throw new Error(isIosBrowser() && !isStandaloneApp() ? 'ios-home-screen' : 'unsupported');
  }
  const registration = await navigator.serviceWorker.register('/sw.js');
  await navigator.serviceWorker.ready;
  const { data } = await api.get<{ publicKey: string }>('/push/public-key');
  const existing = await registration.pushManager.getSubscription();
  const subscription =
    existing ??
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(data.publicKey),
    }));
  await api.post('/push/subscribe', subscription.toJSON());
  localStorage.setItem(PUSH_READY_KEY, '1');
  return subscription;
}

const SILENT_WAV =
  'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQEAAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgA==';

let keepAliveAudio: HTMLAudioElement | null = null;

export async function keepTailorPhoneReady() {
  if (typeof Audio !== 'undefined') {
    if (!keepAliveAudio) {
      keepAliveAudio = new Audio(SILENT_WAV);
      keepAliveAudio.loop = true;
      keepAliveAudio.volume = 0.01;
    }
    await keepAliveAudio.play().catch(() => undefined);
  }
  try {
    if ('wakeLock' in navigator && document.visibilityState === 'visible') {
      await navigator.wakeLock.request('screen');
    }
  } catch {
    // The phone can still receive the call if the screen lock is refused.
  }
}

export async function enablePushNotifications() {
  await unlockTailorCallSound();
  await keepTailorPhoneReady();
  if (isIosBrowser() && !isStandaloneApp()) {
    throw new Error('ios-home-screen');
  }
  if (!pushNotificationsSupported()) {
    throw new Error('unsupported');
  }
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error(permission === 'denied' ? 'denied' : 'dismissed');
  }
  const subscription = await savePushSubscription();
  await playTailorCallChime();
  return subscription;
}

export async function refreshPushSubscription() {
  if (!pushNotificationsSupported() || Notification.permission !== 'granted') return;
  try {
    await savePushSubscription();
    await keepTailorPhoneReady();
  } catch {
    // The tailor can turn notifications on again from the prompt.
  }
}

export function pushNotificationsMarkedReady() {
  return localStorage.getItem(PUSH_READY_KEY) === '1';
}

export async function fetchTailorCallConsent() {
  const { data } = await api.get<{ accepted: boolean }>('/push/call-consent');
  return Boolean(data.accepted);
}

export async function acceptTailorCallProcedure() {
  const { data } = await api.post<{ accepted: boolean }>('/push/call-consent', {});
  return Boolean(data.accepted);
}
