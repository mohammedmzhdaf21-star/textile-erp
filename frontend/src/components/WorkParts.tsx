import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { fetchWorkPhoto, type BranchWork, type WorkStatus } from '../lib/branchWorksApi';
import { elapsedSeconds, formatClock, remainingSeconds } from '../lib/workTimer';

export function workHeading(t: (key: string) => string, work: { title: string; requirement?: string }) {
  const tag = t(work.requirement === 'optional' ? 'works.requirement.optional' : 'works.requirement.required');
  return `[${tag}] ${work.title}`;
}

export function formatWorkTime(value: string | null): string {
  if (!value) return '—';
  return new Date(value).toLocaleString(undefined, {
    timeZone: 'Asia/Baghdad',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function WorkKeyboard({
  rows,
}: {
  rows: Array<Array<{ id: string; label: string; onClick: () => void }>>;
}) {
  return (
    <div className="grid gap-2">
      {rows.map((row, index) => (
        <div
          key={index}
          className="grid gap-2"
          style={{ gridTemplateColumns: `repeat(${row.length}, minmax(0, 1fr))` }}
        >
          {row.map((button) => (
            <button
              key={button.id}
              type="button"
              onClick={button.onClick}
              className="rounded-2xl border border-gray-300 bg-white px-3 py-3 text-sm font-semibold text-gray-900 shadow-sm hover:border-magenta-300 hover:bg-magenta-50"
            >
              {button.label}
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}

export function WorkPhoto({ id, photoId }: { id: string; photoId: string }) {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let objectUrl: string | null = null;
    let cancelled = false;
    void fetchWorkPhoto(id, photoId)
      .then((blob) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch(() => setUrl(null));
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [id, photoId]);

  if (!url) return null;
  return <img src={url} alt="" className="h-36 w-full rounded-xl object-cover" />;
}

export function WorkGallery({
  workId,
  photos,
  label,
}: {
  workId: string;
  photos: Array<{ id: string }>;
  label: string;
}) {
  if (photos.length === 0) return null;
  return (
    <div className="mt-4">
      <p className="text-sm font-medium text-gray-800">{label}</p>
      <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
        {photos.map((photo) => (
          <WorkPhoto key={photo.id} id={workId} photoId={photo.id} />
        ))}
      </div>
    </div>
  );
}

export function WorkTimerLog({ work }: { work: BranchWork }) {
  const { t } = useTranslation();
  const played = work.playedSeconds ?? 0;
  const paused = work.pausedSeconds ?? 0;
  const marks = work.timerEvents ?? [];
  if (played === 0 && paused === 0 && marks.length === 0) return null;

  return (
    <div className="mt-4 rounded-2xl border border-gray-200 bg-gray-50 p-4">
      <p className="text-sm font-semibold text-black">{t('works.history.played', { time: formatClock(played) })}</p>
      <p className="mt-1 text-sm font-semibold text-black">{t('works.history.paused', { time: formatClock(paused) })}</p>
      {marks.length > 0 ? (
        <ul className="mt-3 space-y-1 text-sm text-gray-700">
          {marks.map((mark, index) => (
            <li key={`${mark.at}-${index}`} className="flex justify-between gap-3">
              <span>{mark.action === 'pause' ? t('works.history.pauseMark') : t('works.history.playMark')}</span>
              <span className="text-end font-medium text-black">
                {formatWorkTime(mark.at)} · {t('works.history.usedAtMark', { time: formatClock(mark.elapsedSeconds) })}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function WorkTimes({ work }: { work: BranchWork }) {
  const { t } = useTranslation();
  const rows: Array<[string, string | null]> = [
    [t('works.times.created'), work.createdAt],
    [t('works.times.sent'), work.assignedAt],
    [t('works.times.taken'), work.takenAt],
    [t('works.times.before'), work.beforePhotoAt],
    [t('works.times.finished'), work.doneCheckedAt],
    [t('works.times.closed'), work.completedAt || work.afterPhotoAt],
  ];
  return (
    <dl className="mt-3 grid gap-1 text-sm text-gray-700">
      {rows.map(([label, value]) => (
        <div key={label} className="flex justify-between gap-3">
          <dt>{label}</dt>
          <dd className="font-medium text-black">{formatWorkTime(value)}</dd>
        </div>
      ))}
    </dl>
  );
}

export function WorkClock({
  work,
  canControl = false,
  onPause,
  onPlay,
}: {
  work: BranchWork;
  canControl?: boolean;
  onPause?: () => void;
  onPlay?: () => void;
}) {
  const { t } = useTranslation();
  const [now, setNow] = useState(() => Date.now());
  const running = Boolean(work.timerRunningSince);

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [running, work.id, work.timerRunningSince]);

  if (work.allowedSeconds == null) return null;

  const remaining = remainingSeconds(work, now);
  const used = elapsedSeconds(work, now);
  const negative = remaining != null && remaining < 0;
  const started =
    running ||
    work.timerAccumulatedSeconds > 0 ||
    work.status === 'before' ||
    work.status === 'done_checked' ||
    work.status === 'completed';
  const display = remaining == null ? formatClock(used) : formatClock(remaining);

  return (
    <div className="mt-4 rounded-2xl border border-gray-200 bg-gray-50 p-4 text-center">
      <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">
        {running ? t('works.timer.running') : started ? t('works.timer.paused') : t('works.timer.ready')}
      </p>
      <p className={`mt-1 font-mono text-5xl font-bold tabular-nums ${negative ? 'text-red-600' : 'text-black'}`}>
        {display}
      </p>
      <p className="mt-2 text-sm text-gray-700">
        {t('works.timer.allowed', { time: formatClock(work.allowedSeconds) })}
        {started ? ` · ${t('works.timer.used', { time: formatClock(used) })}` : ''}
      </p>
      {started && remaining != null ? (
        <p className={`mt-1 text-sm font-semibold ${negative ? 'text-red-700' : 'text-gray-800'}`}>
          {negative
            ? t('works.timer.over', { time: formatClock(Math.abs(remaining)) })
            : t('works.timer.left', { time: formatClock(remaining) })}
        </p>
      ) : (
        <p className="mt-1 text-sm text-gray-600">{t('works.timer.startsOnAccept')}</p>
      )}
      {canControl && work.status === 'before' ? (
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button
            type="button"
            className="rounded-xl border border-gray-300 bg-white px-3 py-3 text-sm font-semibold disabled:opacity-50"
            onClick={onPause}
            disabled={!running}
          >
            {t('works.timer.pause')}
          </button>
          <button
            type="button"
            className="rounded-xl bg-black px-3 py-3 text-sm font-semibold text-white disabled:opacity-50"
            onClick={onPlay}
            disabled={running}
          >
            {t('works.timer.play')}
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function statusText(t: (key: string) => string, status: WorkStatus) {
  return t(`works.status.${status}`);
}
