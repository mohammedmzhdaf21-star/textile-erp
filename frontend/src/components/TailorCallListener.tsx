import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router-dom';
import IncomingCallScreen from './IncomingCallScreen';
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
    icon: '/incoming-call-screen.png',
    badge: '/kutali-mzhda-logo.jpg',
    image: '/incoming-call-screen.png',
    tag: `tailor-call-${call.id}`,
    requireInteraction: true,
    silent: false,
    vibrate: [500, 180, 500, 180, 500, 180, 500, 900],
    actions: [
      { action: 'decline', title: decline },
      { action: 'answer', title: answer },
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
      if (event.data?.type === 'shop-push' || event.data?.type === 'shop-open-call') {
        if (location.pathname !== '/incoming-call') navigate('/incoming-call');
        void tick();
      }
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
    <IncomingCallScreen
      callerName={incoming.calledByName}
      onAnswer={finish}
      onDecline={finish}
    />
  );
};

export default TailorCallListener;
