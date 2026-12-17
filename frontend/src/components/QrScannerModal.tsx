import type { RefObject } from 'react';
import { useTranslation } from 'react-i18next';

type QrScannerModalProps = {
  open: boolean;
  videoRef: RefObject<HTMLVideoElement | null>;
  panelRef: RefObject<HTMLDivElement | null>;
  error: string | null;
  photoError: string | null;
  onClose: () => void;
  onRetry: () => void;
  onPhoto: (file: File) => void;
};

export default function QrScannerModal({
  open,
  videoRef,
  panelRef,
  error,
  photoError,
  onClose,
  onRetry,
  onPhoto,
}: QrScannerModalProps) {
  const { t } = useTranslation();

  return (
    <div
      ref={panelRef}
      hidden={!open}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-4 sm:items-center"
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

        {error && (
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
        )}

        <label className="mt-3 flex cursor-pointer items-center justify-center rounded-2xl border border-black bg-black px-3 py-3 text-sm font-semibold text-white">
          {t('qrScanner.takePhoto')}
          <input
            type="file"
            accept="image/*"
            capture="environment"
            className="sr-only"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) onPhoto(file);
            }}
          />
        </label>
        {photoError ? <p className="mt-2 text-sm text-red-700">{photoError}</p> : null}
      </div>
    </div>
  );
}
