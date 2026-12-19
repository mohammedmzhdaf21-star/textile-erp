import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useNavigate } from 'react-router-dom';
import { getCurrentUser, isAuthenticated } from '../lib/auth';
import { fetchLatestTailorCalls, respondToTailorCall, type TailorCall } from '../lib/tailorCallApi';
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
        await fetchTailorCallSound().catch(() => undefined);
        const calls = await fetchLatestTailorCalls();
        if (stopped) return;
        const newest = calls.find((call) => !wasTailorCallAnswered(call.id)) ?? null;
        setIncoming(newest);
        setChecked(true);
        if (!newest) {
          stopTailorCallRing();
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
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    window.addEventListener('pageshow', onVisible);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
      window.removeEventListener('pageshow', onVisible);
      stopTailorCallRing();
    };
  }, [i18n.language, t]);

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
    await respondToTailorCall(incoming.id).catch(() => undefined);
    navigate('/dashboard', { replace: true });
  };

  if (!incoming) {
    return (
      <div className="fixed left-0 top-0 z-[200] flex h-[100dvh] w-screen flex-col items-center justify-center bg-black px-6 text-white">
        <p className="text-center text-2xl font-extrabold">
          {checked ? t('sales.tailorCall.noIncoming') : t('sales.tailorCall.incoming')}
        </p>
        {checked ? (
          <button
            type="button"
            onClick={() => navigate('/dashboard', { replace: true })}
            className="mt-8 rounded-full bg-white px-6 py-4 text-lg font-bold text-black"
          >
            {t('sales.tailorCall.openShop')}
          </button>
        ) : null}
      </div>
    );
  }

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
          onClick={() => void finish()}
          className="rounded-full bg-red-600 px-4 py-5 text-lg font-bold text-white"
        >
          {t('sales.tailorCall.decline')}
        </button>
        <button
          type="button"
          onClick={() => void finish()}
          className="rounded-full bg-green-600 px-4 py-5 text-lg font-bold text-white"
        >
          {t('sales.tailorCall.answer')}
        </button>
      </div>
    </div>
  );
};

export default IncomingCallPage;
