import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { fileToJpegDataUrl } from '../lib/cameraPhoto';

type FrontCameraConfirmProps = {
  onConfirm: (photo: string) => Promise<void>;
  onCancel: () => void;
};

const FrontCameraConfirm: React.FC<FrontCameraConfirmProps> = ({ onConfirm, onCancel }) => {
  const { t } = useTranslation();
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [photo, setPhoto] = useState<string | null>(null);
  const [live, setLive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const stopCamera = () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  };

  const startCamera = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setLive(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'user' } },
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }
      setLive(true);
    } catch {
      setLive(false);
    }
  };

  useEffect(() => {
    void startCamera();
    return () => {
      stopCamera();
    };
  }, []);

  const captureLive = () => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0) return;
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 960 / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
    const context = canvas.getContext('2d');
    if (!context) return;
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.62);
    setPhoto(dataUrl);
    stopCamera();
    setLive(false);
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    try {
      setPhoto(await fileToJpegDataUrl(file));
    } catch {
      setError(t('attendance.photoFailed'));
    }
  };

  const confirm = async () => {
    if (!photo || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onConfirm(photo);
    } catch (confirmError) {
      setError(confirmError instanceof Error ? confirmError.message : t('attendance.checkInFailed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-6 rounded-xl border border-gray-200 bg-white p-4">
      <h2 className="text-lg font-semibold text-black">{t('attendance.frontCameraTitle')}</h2>
      <p className="mt-1 text-sm text-gray-600">{t('attendance.frontCameraHint')}</p>
      <div className="relative mt-3 aspect-[3/4] max-h-[62vh] overflow-hidden rounded-xl bg-black">
        {photo ? (
          <img src={photo} alt="" className="h-full w-full object-cover" />
        ) : (
          <video ref={videoRef} className="h-full w-full object-cover" playsInline muted autoPlay />
        )}
      </div>
      <div className="mt-3 grid gap-2">
        {!photo && live ? (
          <button
            type="button"
            onClick={captureLive}
            className="rounded-xl bg-sky-500 px-4 py-3 text-sm font-semibold text-white"
          >
            {t('attendance.takePhoto')}
          </button>
        ) : null}
        {!photo && !live ? (
          <label className="relative block rounded-xl bg-sky-500 px-4 py-3 text-center text-sm font-semibold text-white">
            {t('attendance.takePhoto')}
            <input
              type="file"
              accept="image/*"
              capture="user"
              className="absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                void onFile(file);
              }}
            />
          </label>
        ) : null}
        {photo ? (
          <>
            <button
              type="button"
              onClick={() => void confirm()}
              disabled={busy}
              className="rounded-xl bg-green-700 px-4 py-3 text-sm font-semibold text-white disabled:opacity-60"
            >
              {busy ? t('common.loading') : t('attendance.confirmPhoto')}
            </button>
            <button
              type="button"
              onClick={() => {
                setPhoto(null);
                void startCamera();
              }}
              disabled={busy}
              className="rounded-xl bg-gray-800 px-4 py-3 text-sm font-semibold text-white"
            >
              {t('attendance.retakePhoto')}
            </button>
          </>
        ) : null}
        <button
          type="button"
          onClick={() => {
            stopCamera();
            onCancel();
          }}
          className="rounded-xl border border-gray-300 px-4 py-3 text-sm font-semibold text-gray-800"
        >
          {t('common.cancel')}
        </button>
      </div>
      {error ? <p className="mt-2 text-sm text-red-700">{error}</p> : null}
    </div>
  );
};

export default FrontCameraConfirm;
