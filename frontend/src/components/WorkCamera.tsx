import React, { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { fileToJpegDataUrl } from '../lib/cameraPhoto';

type WorkCameraProps = {
  kind: 'before' | 'after';
  onSend: (imageBase64: string) => Promise<void>;
};

/** Opens the phone camera. A live page preview is blocked on the shop phones. */
const WorkCamera: React.FC<WorkCameraProps> = ({ kind, onSend }) => {
  const { t } = useTranslation();
  const inputRef = useRef<HTMLInputElement>(null);
  const [phase, setPhase] = useState<'ready' | 'preview'>('ready');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [imageBase64, setImageBase64] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const sendingRef = useRef(false);

  const clearShot = () => {
    setImageBase64(null);
    setPreviewUrl(null);
    setPhase('ready');
    if (inputRef.current) inputRef.current.value = '';
  };

  const onPhoto = async (file: File | undefined) => {
    if (!file || busy) return;
    setError(null);
    setStatus(null);
    setBusy(true);
    try {
      const dataUrl = await fileToJpegDataUrl(file);
      const base64 = dataUrl.split(',')[1];
      if (!base64) throw new Error('jpeg');
      setImageBase64(base64);
      setPreviewUrl(dataUrl);
      setPhase('preview');
      setStatus(t('works.camera.ready'));
    } catch {
      clearShot();
      setError(t('works.camera.captureFailed'));
    } finally {
      setBusy(false);
    }
  };

  const send = async () => {
    if (!imageBase64 || sendingRef.current) return;
    const shot = imageBase64;
    sendingRef.current = true;
    setBusy(true);
    setError(null);
    try {
      await onSend(shot);
      clearShot();
      setStatus(t('works.camera.sentNext'));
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
        {previewUrl && phase === 'preview' ? (
          <img src={previewUrl} alt="" className="h-full w-full object-cover" />
        ) : (
          <p className="flex h-full items-center justify-center px-6 text-center text-sm text-white">
            {busy ? t('works.camera.sending') : t('works.camera.liveOnly')}
          </p>
        )}
      </div>
      <div className="mt-3 grid gap-2">
        {phase === 'ready' ? (
          <label className="relative block rounded-xl bg-sky-500 px-4 py-3 text-center text-sm font-semibold text-white">
            {kind === 'after' ? t('works.buttons.captureAfter') : t('works.buttons.captureBefore')}
            <input
              ref={inputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0"
              disabled={busy}
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                void onPhoto(file);
              }}
            />
          </label>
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
              onClick={clearShot}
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
