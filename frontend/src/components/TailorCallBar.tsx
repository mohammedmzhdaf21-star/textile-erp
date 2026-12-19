import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { createTailorCall, fetchTailorPhones } from '../lib/tailorCallApi';
import { readCachedTailorPhones, ringTailorPhone, type TailorPhoneTarget } from '../lib/tailorPhone';

type TailorCallBarProps = {
  branchId: string;
  saleId?: string | null;
};

const TailorCallBar: React.FC<TailorCallBarProps> = ({ branchId, saleId }) => {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [missingTailor, setMissingTailor] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ringingPhone, setRingingPhone] = useState<TailorPhoneTarget | null>(null);
  const waitRef = React.useRef<((event: Event) => void) | null>(null);
  const phonesRef = React.useRef<TailorPhoneTarget[]>(readCachedTailorPhones());

  React.useEffect(() => {
    void fetchTailorPhones().then((phones) => {
      phonesRef.current = phones;
    });
    return () => {
      if (waitRef.current) window.removeEventListener('textile-erp-offline-sent', waitRef.current);
    };
  }, []);

  const callTailor = async () => {
    if (!branchId || busy) return;
    const phone = phonesRef.current[0];
    if (phone?.dialUrl) ringTailorPhone(phone.dialUrl);
    setBusy(true);
    setError(null);
    setNotice(null);
    setMissingTailor(false);
    setRingingPhone(phone ?? null);
    try {
      const result = await createTailorCall({ branchId, saleId });
      if (result.phones?.length) phonesRef.current = result.phones;
      if (result.savedOffline) {
        setNotice(t('sales.tailorCall.sending'));
        if (waitRef.current) window.removeEventListener('textile-erp-offline-sent', waitRef.current);
        const onSent = (event: Event) => {
          const sentId = (event as CustomEvent<{ id?: string }>).detail?.id;
          if (result.offlineQueueId && sentId !== result.offlineQueueId) return;
          setMissingTailor(false);
          setNotice(t('sales.tailorCall.called'));
          window.removeEventListener('textile-erp-offline-sent', onSent);
          waitRef.current = null;
        };
        waitRef.current = onSent;
        window.addEventListener('textile-erp-offline-sent', onSent);
        return;
      }
      setMissingTailor(result.tailorCount < 1);
      setNotice(
        result.tailorCount > 0
          ? phone
            ? t('sales.tailorCall.calledPhone', { phone: phone.phone })
            : t('sales.tailorCall.called')
          : t('sales.tailorCall.noAccount')
      );
    } catch {
      setError(t('sales.tailorCall.failed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mt-4 flex flex-col gap-3 rounded-2xl border border-black bg-black px-4 py-4 text-white sm:flex-row sm:items-center sm:justify-between">
      <div>
        <p className="text-base font-bold">{t('sales.tailorCall.title')}</p>
        <p className="mt-1 text-sm text-white/80">{t('sales.tailorCall.hint')}</p>
        {notice ? (
          <p className={`mt-2 text-sm font-semibold ${missingTailor ? 'text-amber-200' : 'text-green-300'}`}>{notice}</p>
        ) : null}
        {error ? <p className="mt-2 text-sm font-semibold text-red-300">{error}</p> : null}
        {ringingPhone ? (
          <a
            href={ringingPhone.dialUrl}
            className="mt-2 inline-block text-sm font-semibold text-green-300 underline"
          >
            {t('sales.tailorCall.ringPhoneAgain', { phone: ringingPhone.phone })}
          </a>
        ) : null}
      </div>
      <button
        type="button"
        onClick={() => void callTailor()}
        disabled={busy || !branchId}
        className="shrink-0 rounded-xl bg-white px-5 py-3 text-sm font-bold text-black disabled:cursor-not-allowed disabled:bg-white/40"
      >
        {busy ? t('sales.tailorCall.calling') : t('sales.tailorCall.button')}
      </button>
    </section>
  );
};

export default TailorCallBar;
