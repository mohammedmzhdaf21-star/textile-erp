import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BrowserQRCodeReader } from '@zxing/browser';
import type { IScannerControls } from '@zxing/browser';
import QrScannerModal from './QrScannerModal';
import { normalizeQrScanValue, requestScanCamera, scanCameraMessageKey } from '../lib/qrScan';

type QrScanInputProps = {
  value: string;
  onChange: (value: string) => void;
  onScan?: (value: string) => void;
  placeholder?: string;
  className?: string;
  disabled?: boolean;
  id?: string;
};

function CameraIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.8">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M4 8.5V18a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8.5a2 2 0 0 0-2-2h-2.2l-1.2-1.6A2 2 0 0 0 14.8 4H9.2a2 2 0 0 0-1.6.9L6.4 6.5H4a2 2 0 0 0-2 2Z"
      />
      <circle cx="12" cy="12.5" r="3.25" />
    </svg>
  );
}

function stopStream(stream: MediaStream | null) {
  stream?.getTracks().forEach((track) => track.stop());
}

export default function QrScanInput({
  value,
  onChange,
  onScan,
  placeholder,
  className = '',
  disabled = false,
  id,
}: QrScanInputProps) {
  const { t } = useTranslation();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const controlsRef = useRef<IScannerControls | null>(null);
  const busyRef = useRef(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const onScanRef = useRef(onScan);
  const onChangeRef = useRef(onChange);
  const disabledRef = useRef(disabled);
  const tRef = useRef(t);
  onScanRef.current = onScan;
  onChangeRef.current = onChange;
  disabledRef.current = disabled;
  tRef.current = t;

  const applyScan = (rawValue: string) => {
    const normalized = normalizeQrScanValue(rawValue);
    if (!normalized) return;
    onChangeRef.current(normalized);
    onScanRef.current?.(normalized);
  };

  const releaseCamera = () => {
    controlsRef.current?.stop();
    controlsRef.current = null;
    stopStream(streamRef.current);
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  };

  const closeScanner = () => {
    setScannerOpen(false);
    if (panelRef.current) panelRef.current.hidden = true;
    releaseCamera();
  };

  const watchVideo = async (video: HTMLVideoElement) => {
    controlsRef.current?.stop();
    const reader = new BrowserQRCodeReader();
    let handled = false;
    controlsRef.current = await reader.decodeFromVideoElement(video, (result) => {
      if (!result || handled) return;
      const text = normalizeQrScanValue(result.getText());
      if (!text) return;
      handled = true;
      controlsRef.current?.stop();
      applyScan(text);
      closeScanner();
    });
  };

  const startFromTap = () => {
    if (disabledRef.current || busyRef.current) return;
    const video = videoRef.current;
    const panel = panelRef.current;
    if (!video || !panel) return;

    busyRef.current = true;
    // The camera request has to be the first thing the tap does.
    // Phones reject it when it waits for a render or a second request.
    const pending = requestScanCamera();
    setCameraError(null);
    setPhotoError(null);
    panel.hidden = false;
    setScannerOpen(true);
    releaseCamera();
    video.muted = true;
    video.playsInline = true;
    video.setAttribute('playsinline', 'true');
    pending
      .then(async (stream) => {
        streamRef.current = stream;
        video.srcObject = stream;
        await video.play();
        await watchVideo(video);
      })
      .catch((error: unknown) => {
        setCameraError(tRef.current(scanCameraMessageKey(error)));
      })
      .finally(() => {
        busyRef.current = false;
      });
  };

  const startRef = useRef(startFromTap);
  startRef.current = startFromTap;

  useEffect(() => {
    const button = buttonRef.current;
    if (!button) return;
    const onClick = (event: Event) => {
      event.preventDefault();
      startRef.current();
    };
    button.addEventListener('click', onClick);
    return () => button.removeEventListener('click', onClick);
  }, []);

  useEffect(() => () => releaseCamera(), []);

  const readPhoto = async (file: File) => {
    setPhotoError(null);
    const url = URL.createObjectURL(file);
    try {
      const reader = new BrowserQRCodeReader();
      const result = await reader.decodeFromImageUrl(url);
      const text = normalizeQrScanValue(result.getText());
      if (!text) {
        setPhotoError(t('qrScanner.photoNoCode'));
        return;
      }
      applyScan(text);
      closeScanner();
    } catch {
      setPhotoError(t('qrScanner.photoNoCode'));
    } finally {
      URL.revokeObjectURL(url);
    }
  };

  return (
    <>
      <div className={className} id={id}>
        <button
          ref={buttonRef}
          type="button"
          disabled={disabled}
          className="inline-flex items-center justify-center rounded-xl border border-magenta-200 bg-magenta-50 p-3 text-magenta-700 transition hover:bg-magenta-100 disabled:cursor-not-allowed disabled:opacity-50"
          aria-label={t('qrScanner.scanWithCamera')}
          title={t('qrScanner.scanWithCamera')}
        >
          <CameraIcon />
        </button>
        {value ? (
          <p className="mt-2 break-all text-xs font-semibold text-gray-800">{value}</p>
        ) : (
          <p className="mt-2 text-xs text-gray-500">{placeholder ?? t('qrScanner.tapToScan')}</p>
        )}
      </div>

      <QrScannerModal
        open={scannerOpen}
        videoRef={videoRef}
        panelRef={panelRef}
        error={cameraError}
        photoError={photoError}
        onClose={closeScanner}
        onRetry={startFromTap}
        onPhoto={(file) => void readPhoto(file)}
      />
    </>
  );
}
