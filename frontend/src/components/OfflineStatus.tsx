import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { subscribeOfflineStatus, type OfflineStatus as OfflineState } from '../lib/offlineSync';

export default function OfflineStatus() {
  const { t } = useTranslation();
  const [state, setState] = useState<OfflineState>({
    online: typeof navigator === 'undefined' ? true : navigator.onLine,
    pending: 0,
    syncing: false,
    lastError: null,
  });

  useEffect(() => {
    return subscribeOfflineStatus(setState);
  }, []);

  if (state.online && state.pending === 0 && !state.lastError) return null;

  const message = !state.online
    ? t('offline.saved')
    : state.syncing
      ? t('offline.syncing')
      : state.lastError
        ? t('offline.syncFailed', { message: state.lastError })
        : t('offline.pending', { count: state.pending });

  return (
    <div className="mb-4 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950">
      <p className="font-semibold">{state.online ? t('offline.waiting') : t('offline.title')}</p>
      <p className="mt-1">{message}</p>
    </div>
  );
}
