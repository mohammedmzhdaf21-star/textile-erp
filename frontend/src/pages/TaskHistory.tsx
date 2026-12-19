import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { statusText, WorkClock, WorkGallery, WorkTimerLog, WorkTimes, workHeading } from '../components/WorkParts';
import { formatClock } from '../lib/workTimer';
import { getCurrentUser } from '../lib/auth';
import {
  changeBranchWorkApi,
  fetchBranchWorks,
  revokeBranchWorkApi,
  workErrorMessage,
  type BranchWork,
} from '../lib/branchWorksApi';

const TaskHistory: React.FC = () => {
  const { t } = useTranslation();
  const canReview =
    getCurrentUser()?.role === 'ADMIN' ||
    getCurrentUser()?.role === 'MANAGER' ||
    getCurrentUser()?.role === 'OWNER';
  const [works, setWorks] = useState<BranchWork[]>([]);
  const [detail, setDetail] = useState<BranchWork | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    const rows = await fetchBranchWorks({ scope: 'completed' });
    setWorks(rows);
  }, []);

  useEffect(() => {
    void load().catch((loadError) => setError(workErrorMessage(loadError, t)));
  }, [load, t]);

  const review = async (work: BranchWork, kind: 'change' | 'revoke') => {
    const confirmed = window.confirm(t(kind === 'change' ? 'works.history.changeConfirm' : 'works.history.revokeConfirm', { title: workHeading(t, work) }));
    if (!confirmed) return;
    try {
      if (kind === 'change') await changeBranchWorkApi(work.id);
      else await revokeBranchWorkApi(work.id);
      setDetail(null);
      setMessage(t(kind === 'change' ? 'works.history.changed' : 'works.history.revoked', { title: workHeading(t, work) }));
      setError(null);
      await load();
    } catch (reviewError) {
      setError(workErrorMessage(reviewError, t));
    }
  };

  return (
    <div className="mx-auto max-w-3xl p-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-2xl font-bold text-black">{t('works.history.title')}</h2>
        <button
          type="button"
          className="rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm font-semibold"
          onClick={() => void load().catch((loadError) => setError(workErrorMessage(loadError, t)))}
        >
          {t('common.refresh')}
        </button>
      </div>
      <p className="mt-1 text-sm text-gray-600">{t('works.history.subtitle')}</p>
      {message ? (
        <pre className="mt-4 whitespace-pre-wrap rounded-2xl border border-green-200 bg-green-50 p-4 text-sm text-green-800">{message}</pre>
      ) : null}
      {error ? (
        <pre className="mt-4 whitespace-pre-wrap rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</pre>
      ) : null}

      {detail ? (
        <section className="mt-4 rounded-3xl border border-gray-200 bg-white p-5 shadow-sm">
          <pre className="whitespace-pre-wrap text-sm">
            {t('works.detail.header', {
              branch: detail.branchName,
              title: workHeading(t, detail),
              note: detail.note ? `\n${t('works.detail.note', { note: detail.note })}` : '',
              status: statusText(t, detail.status),
              who: detail.takenBy ? `\n${t('works.detail.taker', { name: detail.takenBy.name })}` : '',
            })}
          </pre>
          {detail.zeroCount > 0 ? (
            <p className="mt-3 text-sm text-red-700">{t('works.history.zeroNote', { count: detail.zeroCount })}</p>
          ) : null}
          <WorkClock work={detail} />
          <WorkTimerLog work={detail} />
          <WorkTimes work={detail} />
          {canReview ? <ReviewButtons work={detail} onReview={review} /> : null}
          <WorkGallery
            workId={detail.id}
            photos={detail.beforePhotos}
            label={t('works.history.beforePhotos', { count: detail.beforePhotos.length })}
          />
          <WorkGallery
            workId={detail.id}
            photos={detail.afterPhotos}
            label={t('works.history.afterPhotos', { count: detail.afterPhotos.length })}
          />
          <button
            type="button"
            className="mt-4 rounded-xl border border-gray-300 px-3 py-3 text-sm font-semibold"
            onClick={() => setDetail(null)}
          >
            {t('works.buttons.back')}
          </button>
        </section>
      ) : (
        <section className="mt-4 rounded-3xl border border-gray-200 bg-white p-5 shadow-sm">
          {works.length === 0 ? (
            <p className="text-sm text-gray-600">{t('works.history.empty')}</p>
          ) : (
            <ul className="space-y-2">
              {works.map((work, index) => (
                <li key={work.id} className="rounded-xl border border-gray-200 px-3 py-2">
                  <button type="button" className="w-full text-start text-sm hover:text-magenta-700" onClick={() => setDetail(work)}>
                    <div>
                      {index + 1}. {workHeading(t, work)}
                    </div>
                    <div className="text-gray-600">
                      {work.branchName}
                      {work.takenBy ? ` — ${work.takenBy.name}` : ''}
                    </div>
                    {(work.playedSeconds || work.pausedSeconds || (work.timerEvents && work.timerEvents.length > 0)) ? (
                      <div className="text-gray-800">
                        {t('works.history.played', { time: formatClock(work.playedSeconds || 0) })}
                        {' · '}
                        {t('works.history.paused', { time: formatClock(work.pausedSeconds || 0) })}
                      </div>
                    ) : null}
                  </button>
                  {canReview ? <ReviewButtons work={work} onReview={review} /> : null}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
};

function ReviewButtons({
  work,
  onReview,
}: {
  work: BranchWork;
  onReview: (work: BranchWork, kind: 'change' | 'revoke') => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="mt-2 grid grid-cols-2 gap-2">
      <button
        type="button"
        className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900"
        onClick={() => onReview(work, 'change')}
      >
        {t('works.history.change')}
      </button>
      <button
        type="button"
        className="rounded-xl border border-red-300 bg-red-50 px-3 py-2 text-sm font-semibold text-red-800"
        onClick={() => onReview(work, 'revoke')}
      >
        {t('works.history.revoke')}
      </button>
    </div>
  );
}

export default TaskHistory;
