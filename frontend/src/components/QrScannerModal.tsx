import { useEffect, useState, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';

type QrScannerModalProps = {
  open: boolean;
  videoRef: RefObject<HTMLVideoElement | null>;
  panelRef: RefObject<HTMLDivElement | null>;
  error: string | null;
  onClose: () => void;
  onRetry: () => void;
};

export default function QrScannerModal({
  open,
  videoRef,
  panelRef,
  error,
  onClose,
  onRetry,
}: QrScannerModalProps) {
  const { t } = useTranslation();
  const [live, setLive] = useState(false);

  useEffect(() => {
    const video = videoRef.current;
    if (!open || !video) {
      setLive(false);
      return;
    }
    const markLive = () => setLive(true);
    if (!video.paused && video.readyState >= 2) setLive(true);
    video.addEventListener('playing', markLive);
    return () => video.removeEventListener('playing', markLive);
  }, [open, videoRef]);

  return (
    <div
      ref={panelRef}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-4 sm:items-center"
      style={{ display: open ? 'flex' : 'none' }}
    >
      <div
        className="w-full max-w-lg rounded-3xl bg-white p-4 shadow-2xl"
        role="dialog"
        aria-modal="true"
        aria-label={t('qrScanner.title')}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-lg font-semibold text-black">{t('qrScanner.title')}</h3>
            <p className="mt-1 text-sm text-gray-500">{t('qrScanner.hint')}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-gray-200 px-3 py-2 text-sm font-semibold text-gray-700"
          >
            {t('common.close')}
          </button>
        </div>

        <div className="relative mt-4 overflow-hidden rounded-2xl bg-black">
          <video ref={videoRef} className="aspect-[4/3] w-full object-cover" muted playsInline autoPlay />
          <div className="pointer-events-none absolute inset-6 rounded-2xl border-2 border-white/80" />
        </div>

        {error ? (
          <div className="mt-3 rounded-2xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            <p>{error}</p>
            <button
              type="button"
              onClick={onRetry}
              className="mt-3 rounded-xl bg-black px-3 py-2 text-sm font-semibold text-white"
            >
              {t('qrScanner.tryAgain')}
            </button>
          </div>
        ) : live ? null : (
          <p className="mt-3 text-sm text-gray-500">{t('qrScanner.startingCamera')}</p>
        )}
      </div>
    </div>
  );
}
