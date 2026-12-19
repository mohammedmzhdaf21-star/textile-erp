import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AUTH_USER_UPDATED, getCurrentUser } from '../lib/auth';
import { playTailorCallChime, unlockTailorCallSound } from '../lib/tailorCallAnnounce';
import { fetchTailorCallSound } from '../lib/tailorCallSound';
import {
  acceptTailorCallProcedure,
  currentPushSubscription,
  enablePushNotifications,
  fetchTailorCallConsent,
  isIosBrowser,
  isStandaloneApp,
  keepTailorPhoneReady,
  notificationPermission,
  pushNotificationsSupported,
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
  const [accepted, setAccepted] = useState(false);
  const [consentLoaded, setConsentLoaded] = useState(false);
  const [readConsequences, setReadConsequences] = useState(false);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const iosNeedsHomeScreen = isIosBrowser() && !isStandaloneApp();
  const supported = pushNotificationsSupported();

  const refreshState = async () => {
    if (!tailorSignedIn()) {
      setAccepted(false);
      setReady(false);
      setConsentLoaded(false);
      return;
    }
    const consent = await fetchTailorCallConsent().catch(() => false);
    setAccepted(consent);
    setConsentLoaded(true);
    if (!consent) {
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

  if (!isTailor || !consentLoaded) return null;

  const turnOnNotifications = async () => {
    await enablePushNotifications();
    await showTailorCallTestNotification(t('sales.tailorCall.banner'), t('pushNotifications.testBody'));
    setReady(true);
  };

  const showEnableError = (enableError: unknown) => {
    const code = enableError instanceof Error ? enableError.message : '';
    if (code === 'denied') setError(t('pushNotifications.denied'));
    else if (code === 'ios-home-screen') setError(t('pushNotifications.iosHomeScreen'));
    else if (code === 'unsupported') setError(t('pushNotifications.unsupported'));
    else setError(t('pushNotifications.failed'));
  };

  const enable = async () => {
    if (!readConsequences) return;
    setBusy(true);
    setError(null);
    try {
      await acceptTailorCallProcedure();
      setAccepted(true);
      await turnOnNotifications();
    } catch (enableError) {
      showEnableError(enableError);
    } finally {
      setBusy(false);
    }
  };

  const allowNotifications = async () => {
    setBusy(true);
    setError(null);
    try {
      await turnOnNotifications();
    } catch (enableError) {
      showEnableError(enableError);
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

  if (accepted && ready) {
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

  if (accepted) {
    return (
      <div className="sticky top-0 z-[70] mx-4 mt-3 rounded-2xl border border-black bg-black px-4 py-4 text-white shadow-sm">
        <p className="text-base font-bold">{t('pushNotifications.readyTitle')}</p>
        <p className="mt-1 text-sm text-white/80">{t('pushNotifications.allowHint')}</p>
        {iosNeedsHomeScreen ? (
          <p className="mt-2 text-sm text-amber-200">{t('pushNotifications.iosHomeScreen')}</p>
        ) : null}
        {error ? <p className="mt-2 text-sm font-semibold text-red-300">{error}</p> : null}
        <button
          type="button"
          onClick={() => void allowNotifications()}
          disabled={busy}
          className="mt-4 w-full rounded-xl bg-white px-4 py-4 text-base font-bold text-black disabled:bg-white/40"
        >
          {busy ? t('pushNotifications.enabling') : t('pushNotifications.allow')}
        </button>
      </div>
    );
  }

  const consequences = [
    t('pushNotifications.consequenceUntil'),
    t('pushNotifications.consequenceClosed'),
    t('pushNotifications.consequenceButtons'),
    t('pushNotifications.consequenceRing'),
    t('pushNotifications.consequenceShop'),
    t('pushNotifications.consequenceAllow'),
  ];

  return (
    <div className="sticky top-0 z-[70] mx-4 mt-3 rounded-2xl border border-black bg-black px-4 py-4 text-white shadow-sm">
      <p className="text-base font-bold">{t('pushNotifications.title')}</p>
      <p className="mt-1 text-sm text-white/80">{t('pushNotifications.hint')}</p>
      <p className="mt-3 text-sm font-bold">{t('pushNotifications.consequencesTitle')}</p>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-white/90">
        {consequences.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
      {iosNeedsHomeScreen ? (
        <p className="mt-2 text-sm text-amber-200">{t('pushNotifications.iosHomeScreen')}</p>
      ) : null}
      {!supported && !iosNeedsHomeScreen ? (
        <p className="mt-2 text-sm text-amber-200">{t('pushNotifications.unsupported')}</p>
      ) : null}
      {error ? <p className="mt-2 text-sm font-semibold text-red-300">{error}</p> : null}
      <label className="mt-4 flex items-start gap-3 text-sm font-semibold">
        <input
          type="checkbox"
          checked={readConsequences}
          onChange={(event) => setReadConsequences(event.target.checked)}
          className="mt-1 h-5 w-5"
        />
        <span>{t('pushNotifications.readConsequences')}</span>
      </label>
      <button
        type="button"
        onClick={() => void enable()}
        disabled={busy || !readConsequences}
        className="mt-4 w-full rounded-xl bg-white px-4 py-4 text-base font-bold text-black disabled:bg-white/40"
      >
        {busy ? t('pushNotifications.enabling') : t('pushNotifications.enable')}
      </button>
    </div>
  );
};

export default PushNotificationPrompt;
