import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AUTH_USER_UPDATED, getCurrentUser } from '../lib/auth';
import { playTailorCallChime, unlockTailorCallSound } from '../lib/tailorCallAnnounce';
import { fetchTailorCallSound } from '../lib/tailorCallSound';
import {
  currentPushSubscription,
  enablePushNotifications,
  isIosBrowser,
  isStandaloneApp,
  notificationPermission,
  pushNotificationsSupported,
  keepTailorPhoneReady,
  refreshPushSubscription,
  showTailorCallTestNotification,
} from '../lib/pushNotifications';

function tailorSignedIn() {
  const user = getCurrentUser();
  return Boolean(user?.isTailor || user?.role === 'TAILOR');
}

const PushNotificationPrompt: React.FC = () => {
  const { t } = useTranslation();
  const [isTailor, setIsTailor] = useState(tailorSignedIn);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const iosNeedsHomeScreen = isIosBrowser() && !isStandaloneApp();
  const supported = pushNotificationsSupported();

  const refreshState = async () => {
    if (!tailorSignedIn()) {
      setReady(false);
      return;
    }
    if (supported && notificationPermission() === 'granted') {
      await refreshPushSubscription();
      await keepTailorPhoneReady();
    }
    const subscription = supported ? await currentPushSubscription() : null;
    setReady(Boolean(supported && notificationPermission() === 'granted' && subscription));
  };

  useEffect(() => {
    const syncUser = () => setIsTailor(tailorSignedIn());
    window.addEventListener(AUTH_USER_UPDATED, syncUser);
    return () => window.removeEventListener(AUTH_USER_UPDATED, syncUser);
  }, []);

  useEffect(() => {
    if (!isTailor) return;
    void refreshState();
    const unlock = () => {
      void unlockTailorCallSound();
    };
    window.addEventListener('pointerdown', unlock, { once: true });
    return () => window.removeEventListener('pointerdown', unlock);
  }, [isTailor]);

  if (!isTailor) return null;

  const enable = async () => {
    setBusy(true);
    setError(null);
    try {
      await enablePushNotifications();
      await showTailorCallTestNotification(t('sales.tailorCall.banner'), t('pushNotifications.testBody'));
      setReady(true);
    } catch (enableError) {
      const code = enableError instanceof Error ? enableError.message : '';
      if (code === 'denied') setError(t('pushNotifications.denied'));
      else if (code === 'ios-home-screen') setError(t('pushNotifications.iosHomeScreen'));
      else if (code === 'unsupported') setError(t('pushNotifications.unsupported'));
      else setError(t('pushNotifications.failed'));
    } finally {
      setBusy(false);
    }
  };

  const testSound = async () => {
    setBusy(true);
    setError(null);
    try {
      await unlockTailorCallSound();
      await fetchTailorCallSound().catch(() => undefined);
      await playTailorCallChime();
      await showTailorCallTestNotification(t('sales.tailorCall.banner'), t('pushNotifications.testBody'));
    } catch {
      setError(t('pushNotifications.failed'));
    } finally {
      setBusy(false);
    }
  };

  if (ready) {
    return (
      <div className="mx-4 mt-3 rounded-2xl border border-black bg-white px-4 py-3 text-black shadow-sm">
        <p className="text-sm font-bold">{t('pushNotifications.readyTitle')}</p>
        <p className="mt-1 text-sm text-black/70">{t('pushNotifications.readyHint')}</p>
        {error ? <p className="mt-2 text-sm font-semibold text-red-700">{error}</p> : null}
        <button
          type="button"
          onClick={() => void testSound()}
          disabled={busy}
          className="mt-3 rounded-xl bg-black px-4 py-2 text-sm font-bold text-white disabled:bg-black/40"
        >
          {busy ? t('pushNotifications.testing') : t('pushNotifications.test')}
        </button>
      </div>
    );
  }

  return (
    <div className="sticky top-0 z-[70] mx-4 mt-3 rounded-2xl border border-black bg-black px-4 py-4 text-white shadow-sm">
      <p className="text-base font-bold">{t('pushNotifications.title')}</p>
      <p className="mt-1 text-sm text-white/80">{t('pushNotifications.hint')}</p>
      <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm text-white/90">
        {iosNeedsHomeScreen ? (
          <>
            <li>{t('pushNotifications.stepIosShare')}</li>
            <li>{t('pushNotifications.stepIosHome')}</li>
            <li>{t('pushNotifications.stepIosOpen')}</li>
            <li>{t('pushNotifications.stepAllow')}</li>
          </>
        ) : (
          <>
            <li>{t('pushNotifications.stepAllow')}</li>
            <li>{t('pushNotifications.stepPhoneAllow')}</li>
            <li>{t('pushNotifications.stepVolume')}</li>
          </>
        )}
      </ol>
      {iosNeedsHomeScreen ? (
        <p className="mt-2 text-sm text-amber-200">{t('pushNotifications.iosHomeScreen')}</p>
      ) : null}
      {!supported && !iosNeedsHomeScreen ? (
        <p className="mt-2 text-sm text-amber-200">{t('pushNotifications.unsupported')}</p>
      ) : null}
      {error ? <p className="mt-2 text-sm font-semibold text-red-300">{error}</p> : null}
      <button
        type="button"
        onClick={() => void enable()}
        disabled={busy}
        className="mt-4 w-full rounded-xl bg-white px-4 py-4 text-base font-bold text-black disabled:bg-white/40"
      >
        {busy ? t('pushNotifications.enabling') : t('pushNotifications.enable')}
      </button>
    </div>
  );
};

export default PushNotificationPrompt;
