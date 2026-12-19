import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useNavigate } from 'react-router-dom';
import IncomingCallScreen from '../components/IncomingCallScreen';
import { getCurrentUser, isAuthenticated } from '../lib/auth';
import { fetchTailorCallConsent } from '../lib/pushNotifications';
import { fetchLatestTailorCalls, respondToTailorCall, type TailorCall } from '../lib/tailorCallApi';
import { closeTailorCallNotifications } from '../lib/tailorCallNotifications';
import {
  answerTailorCall,
  startTailorCallRing,
  stopTailorCallRing,
  wasTailorCallAnswered,
} from '../lib/tailorCallAnnounce';
import { fetchTailorCallSound } from '../lib/tailorCallSound';

const IncomingCallPage: React.FC = () => {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const user = getCurrentUser();
  const [incoming, setIncoming] = useState<TailorCall | null>(null);
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    if (!isAuthenticated()) return;
    let stopped = false;

    const tick = async () => {
      try {
        const accepted = await fetchTailorCallConsent().catch(() => false);
        if (!accepted) {
          if (!stopped) {
            setIncoming(null);
            setChecked(true);
            stopTailorCallRing();
            navigate('/dashboard', { replace: true });
          }
          return;
        }
        await fetchTailorCallSound().catch(() => undefined);
        const calls = await fetchLatestTailorCalls();
        if (stopped) return;
        const newest = calls.find((call) => !wasTailorCallAnswered(call.id)) ?? null;
        setIncoming(newest);
        setChecked(true);
        if (!newest) {
          stopTailorCallRing();
          void closeTailorCallNotifications();
          return;
        }
        startTailorCallRing(newest.id, t('sales.tailorCall.speech'), i18n.language);
      } catch {
        if (!stopped) {
          setIncoming(null);
          setChecked(true);
          stopTailorCallRing();
        }
      }
    };

    void tick();
    const timer = window.setInterval(() => void tick(), 2000);
    const onVisible = () => {
      if (!document.hidden) void tick();
    };
    const onPush = (event: MessageEvent) => {
      if (event.data?.type === 'shop-push' || event.data?.type === 'shop-open-call') void tick();
    };
    navigator.serviceWorker?.addEventListener('message', onPush);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    window.addEventListener('pageshow', onVisible);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      navigator.serviceWorker?.removeEventListener('message', onPush);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
      window.removeEventListener('pageshow', onVisible);
      stopTailorCallRing();
    };
  }, [i18n.language, navigate, t]);

  if (!isAuthenticated()) {
    return <Navigate to="/login" replace state={{ from: '/incoming-call' }} />;
  }

  if (!user?.isTailor && user?.role !== 'TAILOR') {
    return <Navigate to="/dashboard" replace />;
  }

  const finish = async () => {
    if (!incoming) return;
    answerTailorCall(incoming.id);
    setIncoming(null);
    stopTailorCallRing();
    void closeTailorCallNotifications();
    await respondToTailorCall(incoming.id).catch(() => undefined);
    navigate('/dashboard', { replace: true });
  };

  if (!incoming) {
    if (!checked) {
      return (
        <IncomingCallScreen
          waiting
          onAnswer={() => undefined}
          onDecline={() => undefined}
        />
      );
    }
    return (
      <div className="fixed left-0 top-0 z-[200] flex h-[100dvh] w-screen flex-col items-center justify-center bg-black px-6 text-white">
        <p className="text-center text-2xl font-extrabold">{t('sales.tailorCall.noIncoming')}</p>
        <button
          type="button"
          onClick={() => navigate('/dashboard', { replace: true })}
          className="mt-8 rounded-full bg-white px-6 py-4 text-lg font-bold text-black"
        >
          {t('sales.tailorCall.openShop')}
        </button>
      </div>
    );
  }

  return (
    <IncomingCallScreen
      callerName={incoming.calledByName}
      onAnswer={() => void finish()}
      onDecline={() => void finish()}
    />
  );
};

export default IncomingCallPage;
