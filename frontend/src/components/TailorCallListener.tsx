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
import { fetchTailorCallConsent } from '../lib/pushNotifications';
import { fetchLatestTailorCalls, respondToTailorCall, type TailorCall } from '../lib/tailorCallApi';
import { closeTailorCallNotifications } from '../lib/tailorCallNotifications';
import { fetchTailorCallSound } from '../lib/tailorCallSound';

const TailorCallListener: React.FC = () => {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const [incoming, setIncoming] = useState<TailorCall | null>(null);

  useEffect(() => {
    let stopped = false;

    const tick = async () => {
      try {
        const accepted = await fetchTailorCallConsent().catch(() => false);
        if (!accepted) {
          if (!stopped) {
            setIncoming(null);
            stopTailorCallRing();
          }
          return;
        }
        await fetchTailorCallSound().catch(() => undefined);
        const calls = await fetchLatestTailorCalls();
        if (stopped) return;
        const newest = calls.find((call) => !wasTailorCallAnswered(call.id)) ?? null;
        setIncoming(newest);
        if (!newest) {
          stopTailorCallRing();
          void closeTailorCallNotifications();
          return;
        }
        if (location.pathname !== '/incoming-call') {
          navigate('/incoming-call');
          return;
        }
        startTailorCallRing(newest.id, t('sales.tailorCall.speech'), i18n.language);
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
      void tick();
    };
    const onPush = (event: MessageEvent) => {
      if (event.data?.type === 'shop-push' || event.data?.type === 'shop-open-call') {
        void tick();
      }
      if (event.data?.type === 'shop-call-decline' && typeof event.data.callId === 'string') {
        answerTailorCall(event.data.callId);
        setIncoming(null);
        void respondToTailorCall(event.data.callId).catch(() => undefined);
        void closeTailorCallNotifications();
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
    void closeTailorCallNotifications();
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
