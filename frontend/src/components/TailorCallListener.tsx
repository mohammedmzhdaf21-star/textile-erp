import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { announceTailorCall, wasTailorCallHeard } from '../lib/tailorCallAnnounce';
import { fetchLatestTailorCalls, type TailorCall } from '../lib/tailorCallApi';
import { fetchTailorCallSound } from '../lib/tailorCallSound';

const TailorCallListener: React.FC = () => {
  const { t, i18n } = useTranslation();
  const [active, setActive] = useState<TailorCall | null>(null);

  useEffect(() => {
    let stopped = false;

    const tick = async () => {
      try {
        await fetchTailorCallSound().catch(() => undefined);
        const calls = await fetchLatestTailorCalls();
        if (stopped) return;
        const newest = calls[0] ?? null;
        setActive((current) => {
          if (newest) return newest;
          if (!current) return null;
          return Date.now() - Date.parse(current.createdAt) < 45_000 ? current : null;
        });
        for (const call of calls) {
          if (!wasTailorCallHeard(call.id)) {
            announceTailorCall(call.id, t('sales.tailorCall.speech'), i18n.language);
            if (document.hidden && Notification.permission === 'granted') {
              void navigator.serviceWorker?.ready.then((registration) =>
                registration.showNotification(t('sales.tailorCall.banner'), {
                  body: t('sales.tailorCall.bannerDetail', { name: call.calledByName }),
                  icon: '/kutali-mzhda-logo.jpg',
                  badge: '/kutali-mzhda-logo.jpg',
                  tag: `tailor-call-${call.id}`,
                  requireInteraction: true,
                  silent: false,
                  vibrate: [280, 120, 280, 120, 520],
                  data: { url: '/' },
                } as NotificationOptions)
              );
            }
          }
        }
      } catch {
        if (!stopped) setActive(null);
      }
    };

    void tick();
    const timer = window.setInterval(() => void tick(), 3000);
    const onPush = (event: MessageEvent) => {
      if (event.data?.type === 'shop-push') void tick();
    };
    navigator.serviceWorker?.addEventListener('message', onPush);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      navigator.serviceWorker?.removeEventListener('message', onPush);
    };
  }, [i18n.language, t]);

  if (!active) return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 top-16 z-[80] px-4">
      <div className="mx-auto max-w-3xl rounded-2xl bg-black px-4 py-3 text-center text-white shadow-lg">
        <p className="text-lg font-bold">{t('sales.tailorCall.banner')}</p>
        <p className="text-sm text-white/80">{t('sales.tailorCall.bannerDetail', { name: active.calledByName })}</p>
      </div>
    </div>
  );
};

export default TailorCallListener;
