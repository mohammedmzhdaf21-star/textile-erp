import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

type WorkCameraProps = {
  kind: 'before' | 'after';
  onSend: (imageBase64: string) => Promise<void>;
};

/** Live camera only. There is no file or gallery picker — same rule as the bot camera. */
const WorkCamera: React.FC<WorkCameraProps> = ({ kind, onSend }) => {
  const { t } = useTranslation();
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [phase, setPhase] = useState<'live' | 'preview'>('live');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [imageBase64, setImageBase64] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const sendingRef = useRef(false);

  const stopCamera = () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  };

  const startCamera = async () => {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setError(t('works.camera.unsupported'));
      return;
    }
    try {
      stopCamera();
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 1280 } },
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
    } catch (cameraError) {
      const detail = cameraError instanceof Error ? cameraError.message : '';
      setError(t('works.camera.denied', { detail }));
    }
  };

  useEffect(() => {
    void startCamera();
    return () => stopCamera();
    // The camera is opened once for this before/after step.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind]);

  const capture = () => {
    const video = videoRef.current;
    if (!video || busy || phase !== 'live') return;
    const width = video.videoWidth;
    const height = video.videoHeight;
    if (!width || !height) {
      setError(t('works.camera.notReady'));
      return;
    }
    const maxSide = 960;
    const scale = Math.min(1, maxSide / Math.max(width, height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext('2d');
    if (!context) {
      setError(t('works.camera.captureFailed'));
      return;
    }
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.62);
    const base64 = dataUrl.split(',')[1];
    if (!dataUrl.startsWith('data:image/jpeg') || !base64) {
      setError(t('works.camera.captureFailed'));
      return;
    }
    setImageBase64(base64);
    setPreviewUrl(dataUrl);
    setPhase('preview');
    setError(null);
    setStatus(t('works.camera.ready'));
    stopCamera();
  };

  const retake = () => {
    setImageBase64(null);
    setPreviewUrl(null);
    setPhase('live');
    setStatus(null);
    void startCamera();
  };

  const send = async () => {
    if (!imageBase64 || sendingRef.current) return;
    const shot = imageBase64;
    sendingRef.current = true;
    setBusy(true);
    setError(null);
    try {
      await onSend(shot);
      setImageBase64(null);
      setPreviewUrl(null);
      setPhase('live');
      setStatus(t('works.camera.sentNext'));
      void startCamera();
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : t('works.errors.FAILED'));
    } finally {
      sendingRef.current = false;
      setBusy(false);
    }
  };

  return (
    <div className="mt-4">
      <h3 className="text-lg font-semibold text-black">
        {kind === 'after' ? t('works.camera.afterTitle') : t('works.camera.beforeTitle')}
      </h3>
      <p className="mt-1 text-sm text-gray-600">{t('works.camera.liveOnly')}</p>
      <div className="relative mt-3 aspect-[3/4] max-h-[62vh] overflow-hidden rounded-xl bg-black">
        <video
          ref={videoRef}
          className={`h-full w-full object-cover ${phase === 'live' ? 'block' : 'hidden'}`}
          playsInline
          muted
          autoPlay
        />
        {previewUrl && phase === 'preview' ? (
          <img src={previewUrl} alt="" className="h-full w-full object-cover" />
        ) : null}
      </div>
      <div className="mt-3 grid gap-2">
        {phase === 'live' ? (
          <button
            type="button"
            onClick={capture}
            className="rounded-xl bg-sky-500 px-4 py-3 text-sm font-semibold text-white"
          >
            {kind === 'after' ? t('works.buttons.captureAfter') : t('works.buttons.captureBefore')}
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={() => void send()}
              disabled={busy}
              className="rounded-xl bg-green-700 px-4 py-3 text-sm font-semibold text-white disabled:opacity-60"
            >
              {busy ? t('works.camera.sending') : t('works.buttons.sendPhoto')}
            </button>
            <button
              type="button"
              onClick={retake}
              disabled={busy}
              className="rounded-xl bg-gray-800 px-4 py-3 text-sm font-semibold text-white"
            >
              {t('works.buttons.retake')}
            </button>
          </>
        )}
      </div>
      {status ? <p className="mt-2 text-sm text-green-700">{status}</p> : null}
      {error ? <p className="mt-2 whitespace-pre-wrap text-sm text-red-700">{error}</p> : null}
    </div>
  );
};

export default WorkCamera;
