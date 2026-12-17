import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { fetchWorkPhoto, type BranchWork, type WorkStatus } from '../lib/branchWorksApi';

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

export function statusText(t: (key: string) => string, status: WorkStatus) {
  return t(`works.status.${status}`);
}
