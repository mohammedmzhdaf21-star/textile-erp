import React, { useEffect } from 'react';
import { useTranslation } from 'react-i18next';

type IncomingCallScreenProps = {
  callerName?: string | null;
  waiting?: boolean;
  onAnswer: () => void;
  onDecline: () => void;
};

const IncomingCallScreen: React.FC<IncomingCallScreenProps> = ({
  callerName,
  waiting = false,
  onAnswer,
  onDecline,
}) => {
  const { t } = useTranslation();

  useEffect(() => {
    if (!navigator.serviceWorker) return;
    const closeVisibleCallNotes = () => {
      if (document.visibilityState !== 'visible') return;
      void navigator.serviceWorker.ready
        .then((registration) => registration.getNotifications())
        .then((notes) => {
          notes.forEach((note) => {
            if (String(note.tag || '').startsWith('tailor-call-')) note.close();
          });
        })
        .catch(() => undefined);
    };
    closeVisibleCallNotes();
    document.addEventListener('visibilitychange', closeVisibleCallNotes);
    return () => document.removeEventListener('visibilitychange', closeVisibleCallNotes);
  }, []);

  return (
    <div className="fixed left-0 top-0 z-[200] flex h-[100dvh] w-screen flex-col items-center justify-center bg-black px-6 text-white">
      <p className="text-sm font-semibold uppercase tracking-[0.25em] text-white/70">{t('sales.tailorCall.incoming')}</p>
      <div className="mt-8 flex h-28 w-28 items-center justify-center rounded-full bg-white text-4xl font-black text-black animate-pulse">
        ☎
      </div>
      <p className="mt-8 text-center text-4xl font-extrabold">{t('sales.tailorCall.banner')}</p>
      <p className="mt-3 text-center text-lg text-white/80">
        {t('sales.tailorCall.incomingDetail', { name: callerName || t('sales.tailorCall.caller') })}
      </p>
      <p className="mt-3 text-center text-sm text-white/60">{t('sales.tailorCall.ringing')}</p>
      <div className="mt-12 grid w-full max-w-md grid-cols-2 gap-4">
        <button
          type="button"
          onClick={onDecline}
          disabled={waiting}
          className="rounded-full bg-red-600 px-4 py-5 text-lg font-bold text-white disabled:bg-red-600/50"
        >
          {t('sales.tailorCall.decline')}
        </button>
        <button
          type="button"
          onClick={onAnswer}
          disabled={waiting}
          className="rounded-full bg-green-600 px-4 py-5 text-lg font-bold text-white disabled:bg-green-600/50"
        >
          {t('sales.tailorCall.answer')}
        </button>
      </div>
    </div>
  );
};

export default IncomingCallScreen;
