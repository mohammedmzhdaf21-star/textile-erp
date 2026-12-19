import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  answerTailorCall,
  startTailorCallRing,
  stopTailorCallRing,
  wasTailorCallAnswered,
} from '../lib/tailorCallAnnounce';
import { fetchLatestTailorCalls, respondToTailorCall, type TailorCall } from '../lib/tailorCallApi';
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
    data: { url: '/incoming-call', callId: call.id },
  } as NotificationOptions);
}

const TailorCallListener: React.FC = () => {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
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
        if (location.pathname !== '/incoming-call') {
          navigate('/incoming-call');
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
    const onVisible = () => {
      if (!document.hidden) void tick();
    };
    const onPush = (event: MessageEvent) => {
      if (event.data?.type === 'shop-push') void tick();
      if (event.data?.type === 'shop-call-decline' && typeof event.data.callId === 'string') {
        answerTailorCall(event.data.callId);
        setIncoming(null);
      }
    };
    navigator.serviceWorker?.addEventListener('message', onPush);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      navigator.serviceWorker?.removeEventListener('message', onPush);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
      stopTailorCallRing();
    };
  }, [i18n.language, location.pathname, navigate, t]);

  if (!incoming) return null;

  const finish = () => {
    answerTailorCall(incoming.id);
    setIncoming(null);
    void respondToTailorCall(incoming.id).catch(() => undefined);
  };

  return (
    <div className="fixed left-0 top-0 z-[200] flex h-[100dvh] w-screen flex-col items-center justify-center bg-black px-6 text-white">
      <p className="text-sm font-semibold uppercase tracking-[0.25em] text-white/70">{t('sales.tailorCall.incoming')}</p>
      <div className="mt-8 flex h-28 w-28 items-center justify-center rounded-full bg-white text-4xl font-black text-black animate-pulse">
        ☎
      </div>
      <p className="mt-8 text-center text-4xl font-extrabold">{t('sales.tailorCall.banner')}</p>
      <p className="mt-3 text-center text-lg text-white/80">{t('sales.tailorCall.incomingDetail', { name: incoming.calledByName })}</p>
      <p className="mt-3 text-center text-sm text-white/60">{t('sales.tailorCall.ringing')}</p>
      <div className="mt-12 grid w-full max-w-md grid-cols-2 gap-4">
        <button
          type="button"
          onClick={finish}
          className="rounded-full bg-red-600 px-4 py-5 text-lg font-bold text-white"
        >
          {t('sales.tailorCall.decline')}
        </button>
        <button
          type="button"
          onClick={finish}
          className="rounded-full bg-green-600 px-4 py-5 text-lg font-bold text-white"
        >
          {t('sales.tailorCall.answer')}
        </button>
      </div>
    </div>
  );
};

export default TailorCallListener;
