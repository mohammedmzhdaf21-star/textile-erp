import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import axios from 'axios';
import { useTranslation } from 'react-i18next';
import { fetchTailorAudio, saveTailorAudio, type TailorMeasurement } from '../lib/tailorApi';

const MAX_MS = 3 * 60 * 1000;
const MIN_MS = 400;

function clock(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

function fileToBase64(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const base64 = String(reader.result || '').split(',')[1];
      if (!base64) reject(new Error('AUDIO_INVALID'));
      else resolve(base64);
    };
    reader.onerror = () => reject(reader.error ?? new Error('AUDIO_INVALID'));
    reader.readAsDataURL(blob);
  });
}

function recorderMime() {
  if (typeof MediaRecorder === 'undefined') return '';
  if (MediaRecorder.isTypeSupported('audio/webm;codecs=opus')) return 'audio/webm;codecs=opus';
  if (MediaRecorder.isTypeSupported('audio/mp4')) return 'audio/mp4';
  if (MediaRecorder.isTypeSupported('audio/webm')) return 'audio/webm';
  return '';
}

type TailorAudioProps = {
  measurement?: TailorMeasurement | null;
  onChange?: (item: TailorMeasurement) => void;
  onPending?: (audioBase64: string | null) => void;
  pendingAudioBase64?: string | null;
  haltToken?: number;
};

export type TailorAudioHandle = {
  isRecording: () => boolean;
  stopRecording: () => Promise<string | null>;
};

/** Record one voice note for this customer code, then play it back. */
const TailorAudio = forwardRef<TailorAudioHandle, TailorAudioProps>(function TailorAudio(
  { measurement = null, onChange, onPending, pendingAudioBase64 = null, haltToken = 0 },
  ref
) {
  const { t } = useTranslation();
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const startedAtRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const limitRef = useRef<number | null>(null);
  const urlRef = useRef<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const disposed = useRef(false);
  const stopWait = useRef<((value: string | null) => void) | null>(null);

  const stopTracks = () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  };

  const clearTimers = () => {
    if (timerRef.current !== null) window.clearInterval(timerRef.current);
    if (limitRef.current !== null) window.clearTimeout(limitRef.current);
    timerRef.current = null;
    limitRef.current = null;
  };

  const silence = (updateState: boolean) => {
    const player = audioRef.current;
    if (player) {
      player.pause();
      player.currentTime = 0;
    }
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = null;
    if (updateState) setAudioUrl(null);
  };

  useEffect(() => {
    return () => {
      disposed.current = true;
      clearTimers();
      silence(false);
      const recorder = recorderRef.current;
      if (recorder && recorder.state !== 'inactive') {
        recorder.onstop = () => stopTracks();
        recorder.stop();
      } else {
        stopTracks();
      }
    };
    // The recorder belongs to this customer row.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!haltToken) return;
    silence(true);
  }, [haltToken]);

  useImperativeHandle(ref, () => ({
    isRecording: () => Boolean(recorderRef.current && recorderRef.current.state !== 'inactive'),
    stopRecording: () => {
      const recorder = recorderRef.current;
      if (!recorder || recorder.state === 'inactive') return Promise.resolve(null);
      return new Promise((resolve) => {
        stopWait.current = resolve;
        recorder.stop();
      });
    },
  }));

  const explain = (cause: unknown) => {
    if (axios.isAxiosError(cause)) {
      const code = cause.response?.data?.code;
      if (typeof code === 'string' && code.length > 0) {
        const key = `tailors.errors.${code}`;
        const translated = t(key);
        return translated === key ? t('tailors.audioFailed') : translated;
      }
    }
    return t('tailors.audioFailed');
  };

  const rememberLocal = (blob: Blob) => {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    const url = URL.createObjectURL(blob);
    urlRef.current = url;
    setAudioUrl(url);
  };

  const upload = async (blob: Blob) => {
    setBusy(true);
    setError(null);
    try {
      const audioBase64 = await fileToBase64(blob);
      if (!measurement) {
        onPending?.(audioBase64);
        if (!stopWait.current) rememberLocal(blob);
        setNotice(t('tailors.audioReady'));
        return audioBase64;
      }
      const saved = await saveTailorAudio(measurement.id, audioBase64);
      onChange?.(saved);
      setNotice(t('tailors.audioSaved'));
      silence(true);
      return audioBase64;
    } catch (uploadError) {
      setError(explain(uploadError));
      return null;
    } finally {
      setBusy(false);
    }
  };

  const finish = () => {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state === 'inactive') return;
    recorder.stop();
  };

  const start = async () => {
    if (recording || busy) return;
    const alreadySaved = Boolean(measurement?.hasAudio || pendingAudioBase64 || audioUrl);
    if (alreadySaved && measurement && !window.confirm(t('tailors.audioReplaceConfirm', { code: measurement.code }))) {
      return;
    }
    const mime = recorderMime();
    if (!navigator.mediaDevices?.getUserMedia || !mime) {
      setError(t('tailors.audioUnsupported'));
      return;
    }
    setError(null);
    setNotice(null);
    silence(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      streamRef.current = stream;
      const recorder = new MediaRecorder(stream, { mimeType: mime });
      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        clearTimers();
        stopTracks();
        setRecording(false);
        recorderRef.current = null;
        if (disposed.current) {
          stopWait.current?.(null);
          stopWait.current = null;
          return;
        }
        const taken = Date.now() - startedAtRef.current;
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || mime });
        chunksRef.current = [];
        const waiting = stopWait.current;
        stopWait.current = null;
        if (taken < MIN_MS || blob.size < 400) {
          setError(t('tailors.audioTooShort'));
          waiting?.(null);
          return;
        }
        void upload(blob).then((saved) => waiting?.(saved));
      };
      recorderRef.current = recorder;
      startedAtRef.current = Date.now();
      setElapsed(0);
      setRecording(true);
      recorder.start(250);
      timerRef.current = window.setInterval(() => {
        setElapsed(Date.now() - startedAtRef.current);
      }, 250);
      limitRef.current = window.setTimeout(() => finish(), MAX_MS);
    } catch {
      stopTracks();
      setRecording(false);
      setError(t('tailors.audioMicDenied'));
    }
  };

  const play = async () => {
    const canPlay = Boolean(measurement?.hasAudio || pendingAudioBase64 || audioUrl);
    if (!canPlay || busy || recording) return;
    setError(null);
    if (audioUrl) {
      audioRef.current?.play();
      return;
    }
    setBusy(true);
    try {
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      const blob = measurement?.hasAudio
        ? await fetchTailorAudio(measurement.id)
        : await fetch(`data:audio/webm;base64,${pendingAudioBase64}`).then((response) => response.blob());
      const url = URL.createObjectURL(blob);
      urlRef.current = url;
      setAudioUrl(url);
    } catch (playError) {
      setError(explain(playError));
    } finally {
      setBusy(false);
    }
  };

  const hasClip = Boolean(measurement?.hasAudio || pendingAudioBase64 || audioUrl);

  return (
    <div className="mt-2 w-full">
      {recording ? (
        <button
          type="button"
          className="w-full rounded-xl bg-red-600 px-4 py-3 text-base font-bold text-white"
          onClick={finish}
        >
          {t('tailors.audioStop', { time: clock(elapsed) })}
        </button>
      ) : (
        <button
          type="button"
          className="w-full rounded-xl bg-red-600 px-4 py-3 text-base font-bold text-white disabled:opacity-60"
          onClick={() => void start()}
          disabled={busy}
        >
          {busy ? t('tailors.audioSaving') : hasClip ? t('tailors.audioRerecord') : t('tailors.audioRecord')}
        </button>
      )}
      {hasClip && !recording ? (
        <button
          type="button"
          className="mt-2 w-full rounded-xl border-2 border-black px-3 py-2 text-sm font-semibold text-black disabled:opacity-60"
          onClick={() => void play()}
          disabled={busy}
        >
          {t('tailors.audioPlay')}
        </button>
      ) : null}
      {audioUrl ? <audio ref={audioRef} className="mt-2 w-full" src={audioUrl} controls /> : null}
      {notice ? <p className="mt-1 text-xs text-green-700">{notice}</p> : null}
      {error ? <p className="mt-1 text-xs text-red-700">{error}</p> : null}
    </div>
  );
});

export default TailorAudio;
