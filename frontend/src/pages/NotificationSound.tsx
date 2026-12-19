import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getCurrentUser } from '../lib/auth';
import { unlockTailorCallSound } from '../lib/tailorCallAnnounce';
import {
  fetchTailorCallSound,
  playTailorCallSound,
  saveTailorCallSound,
  tailorCallSoundUsesVoice,
  TAILOR_CALL_SOUNDS,
  type TailorCallSound,
} from '../lib/tailorCallSound';

const NotificationSoundPage: React.FC = () => {
  const { t } = useTranslation();
  const user = getCurrentUser();
  const canEdit = user?.role === 'ADMIN' || user?.role === 'MANAGER' || user?.role === 'OWNER';
  const [sound, setSound] = useState<TailorCallSound>('chime');
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void fetchTailorCallSound()
      .then((result) => {
        if (active) setSound(result.sound);
      })
      .catch(() => {
        if (active) setError(t('notificationSound.loadFailed'));
      })
      .finally(() => {
        if (active) setLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [t]);

  if (!canEdit) {
    return <p className="text-sm font-semibold text-red-700">{t('notificationSound.adminOnly')}</p>;
  }

  const preview = async (next: TailorCallSound) => {
    setError(null);
    await unlockTailorCallSound();
    await playTailorCallSound(next);
    if (tailorCallSoundUsesVoice(next)) {
      window.speechSynthesis?.cancel();
      const utterance = new SpeechSynthesisUtterance(t('sales.tailorCall.speech'));
      utterance.lang = 'en-US';
      window.speechSynthesis?.speak(utterance);
    }
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const saved = await saveTailorCallSound(sound);
      setSound(saved);
      setMessage(t('notificationSound.saved'));
    } catch {
      setError(t('notificationSound.saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl">
      <div className="card animate-fade-in">
        <h1 className="text-3xl font-extrabold text-black">{t('notificationSound.title')}</h1>
        <p className="mt-2 text-gray-600">{t('notificationSound.subtitle')}</p>
        {!loaded ? <p className="mt-6 text-sm text-gray-600">{t('notificationSound.loading')}</p> : null}
        <div className={`mt-6 space-y-3 ${loaded ? '' : 'hidden'}`}>
          {TAILOR_CALL_SOUNDS.map((option) => (
            <label
              key={option}
              className={`flex items-center justify-between gap-3 rounded-2xl border px-4 py-3 ${
                sound === option ? 'border-black bg-black text-white' : 'border-black/20 bg-white text-black'
              }`}
            >
              <span className="flex items-center gap-3">
                <input
                  type="radio"
                  name="tailor-call-sound"
                  checked={sound === option}
                  onChange={() => setSound(option)}
                />
                <span>
                  <span className="block font-bold">{t(`notificationSound.sounds.${option}`)}</span>
                  <span className={`block text-sm ${sound === option ? 'text-white/80' : 'text-gray-600'}`}>
                    {t(`notificationSound.soundHints.${option}`)}
                  </span>
                </span>
              </span>
              <button
                type="button"
                onClick={() => void preview(option)}
                className={`rounded-xl px-3 py-2 text-sm font-bold ${
                  sound === option ? 'bg-white text-black' : 'bg-black text-white'
                }`}
              >
                {t('notificationSound.preview')}
              </button>
            </label>
          ))}
        </div>
        {message ? <p className="mt-4 text-sm font-semibold text-green-700">{message}</p> : null}
        {error ? <p className="mt-4 text-sm font-semibold text-red-700">{error}</p> : null}
        <button
          type="button"
          onClick={() => void save()}
          disabled={saving}
          className="mt-5 rounded-xl bg-black px-5 py-3 text-sm font-bold text-white disabled:bg-black/40"
        >
          {saving ? t('notificationSound.saving') : t('notificationSound.save')}
        </button>
      </div>
    </div>
  );
};

export default NotificationSoundPage;
