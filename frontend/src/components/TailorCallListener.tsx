import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  answerTailorCall,
  startTailorCallRing,
  stopTailorCallRing,
  wasTailorCallAnswered,
} from '../lib/tailorCallAnnounce';
import { fetchLatestTailorCalls, type TailorCall } from '../lib/tailorCallApi';
import { fetchTailorCallSound } from '../lib/tailorCallSound';

const shownNotifications = new Set<string>();

async function showIncomingCallNotification(call: TailorCall, title: string, body: string, answer: string, decline: string) {
  if (shownNotifications.has(call.id)) return;
  if (Notification.permission !== 'granted') return;
  shownNotifications.add(call.id);
  const registration = await navigator.serviceWorker?.ready;
  await registration?.showNotification(title, {
    body,
    icon: '/kutali-mzhda-logo.jpg',
    badge: '/kutali-mzhda-logo.jpg',
    tag: `tailor-call-${call.id}`,
    requireInteraction: true,
    silent: false,
    vibrate: [500, 180, 500, 180, 500, 180, 500, 900],
    actions: [
      { action: 'answer', title: answer },
      { action: 'decline', title: decline },
    ],
    data: { url: '/', callId: call.id },
  } as NotificationOptions);
}

const TailorCallListener: React.FC = () => {
  const { t, i18n } = useTranslation();
  const [incoming, setIncoming] = useState<TailorCall | null>(null);

  useEffect(() => {
    let stopped = false;

    const tick = async () => {
      try {
        await fetchTailorCallSound().catch(() => undefined);
        const calls = await fetchLatestTailorCalls();
        if (stopped) return;
        const newest = calls.find((call) => !wasTailorCallAnswered(call.id)) ?? null;
        setIncoming(newest);
        if (!newest) {
          stopTailorCallRing();
          return;
        }
        startTailorCallRing(newest.id, t('sales.tailorCall.speech'), i18n.language);
        if (document.hidden) {
          void showIncomingCallNotification(
            newest,
            t('sales.tailorCall.incoming'),
            t('sales.tailorCall.incomingDetail', { name: newest.calledByName }),
            t('sales.tailorCall.answer'),
            t('sales.tailorCall.decline')
          );
        }
      } catch {
        if (!stopped) {
          setIncoming(null);
          stopTailorCallRing();
        }
      }
    };

    void tick();
    const timer = window.setInterval(() => void tick(), 3000);
    const onPush = (event: MessageEvent) => {
      if (event.data?.type === 'shop-push') void tick();
      if (event.data?.type === 'shop-call-decline' && typeof event.data.callId === 'string') {
        answerTailorCall(event.data.callId);
        setIncoming(null);
      }
    };
    const onTestCall = () => {
      void tick();
    };
    navigator.serviceWorker?.addEventListener('message', onPush);
    window.addEventListener('textile-erp-test-call', onTestCall);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      navigator.serviceWorker?.removeEventListener('message', onPush);
      window.removeEventListener('textile-erp-test-call', onTestCall);
      stopTailorCallRing();
    };
  }, [i18n.language, t]);

  if (!incoming) return null;

  const finish = () => {
    answerTailorCall(incoming.id);
    setIncoming(null);
  };

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/90 px-4 text-white">
      <div className="w-full max-w-md rounded-[2rem] bg-black px-6 py-8 text-center shadow-2xl ring-1 ring-white/20">
        <p className="text-sm font-semibold uppercase tracking-[0.2em] text-white/70">{t('sales.tailorCall.incoming')}</p>
        <div className="mx-auto mt-6 flex h-24 w-24 items-center justify-center rounded-full bg-white text-3xl font-black text-black animate-pulse">
          ☎
        </div>
        <p className="mt-6 text-3xl font-extrabold">{t('sales.tailorCall.banner')}</p>
        <p className="mt-2 text-base text-white/80">{t('sales.tailorCall.incomingDetail', { name: incoming.calledByName })}</p>
        <p className="mt-2 text-sm text-white/60">{t('sales.tailorCall.ringing')}</p>
        <div className="mt-8 grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={finish}
            className="rounded-2xl bg-red-600 px-4 py-4 text-base font-bold text-white"
          >
            {t('sales.tailorCall.decline')}
          </button>
          <button
            type="button"
            onClick={finish}
            className="rounded-2xl bg-green-600 px-4 py-4 text-base font-bold text-white"
          >
            {t('sales.tailorCall.answer')}
          </button>
        </div>
      </div>
    </div>
  );
};

export default TailorCallListener;
