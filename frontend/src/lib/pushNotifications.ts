import api from './api';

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
  return /iPad|iPhone|iPod/.test(navigator.userAgent);
}

export function isStandaloneApp() {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone)
  );
}

export async function currentPushSubscription() {
  if (!pushNotificationsSupported()) return null;
  const registration = await navigator.serviceWorker.ready;
  return registration.pushManager.getSubscription();
}

export async function enablePushNotifications() {
  if (!pushNotificationsSupported()) {
    throw new Error('unsupported');
  }
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error(permission === 'denied' ? 'denied' : 'dismissed');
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

export async function refreshPushSubscription() {
  if (!pushNotificationsSupported() || Notification.permission !== 'granted') return;
  try {
    await enablePushNotifications();
  } catch {
    // The tailor can turn notifications on again from the prompt.
  }
}

export function pushNotificationsMarkedReady() {
  return localStorage.getItem(PUSH_READY_KEY) === '1';
}
