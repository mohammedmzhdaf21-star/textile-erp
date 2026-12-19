import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getCurrentUser } from '../lib/auth';
import {
  currentPushSubscription,
  enablePushNotifications,
  isIosBrowser,
  isStandaloneApp,
  pushNotificationsSupported,
  refreshPushSubscription,
} from '../lib/pushNotifications';

const PushNotificationPrompt: React.FC = () => {
  const { t } = useTranslation();
  const user = getCurrentUser();
  const isTailor = Boolean(user?.isTailor || user?.role === 'TAILOR');
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isTailor || !pushNotificationsSupported()) return;
    void refreshPushSubscription();
    void currentPushSubscription().then((subscription) => {
      if (Notification.permission === 'granted' && subscription) {
        setVisible(false);
        return;
      }
      setVisible(true);
    });
  }, [isTailor]);

  if (!isTailor || !visible) return null;

  const enable = async () => {
    setBusy(true);
    setError(null);
    try {
      await enablePushNotifications();
      setVisible(false);
    } catch (enableError) {
      const code = enableError instanceof Error ? enableError.message : '';
      setError(code === 'denied' ? t('pushNotifications.denied') : t('pushNotifications.failed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-4 mt-3 rounded-2xl border border-black bg-black px-4 py-3 text-white shadow-sm">
      <p className="text-sm font-bold">{t('pushNotifications.title')}</p>
      <p className="mt-1 text-sm text-white/80">{t('pushNotifications.hint')}</p>
      {isIosBrowser() && !isStandaloneApp() ? (
        <p className="mt-2 text-sm text-amber-200">{t('pushNotifications.iosHomeScreen')}</p>
      ) : null}
      {error ? <p className="mt-2 text-sm font-semibold text-red-300">{error}</p> : null}
      <button
        type="button"
        onClick={() => void enable()}
        disabled={busy}
        className="mt-3 rounded-xl bg-white px-4 py-2 text-sm font-bold text-black disabled:bg-white/40"
      >
        {busy ? t('pushNotifications.enabling') : t('pushNotifications.enable')}
      </button>
    </div>
  );
};

export default PushNotificationPrompt;
