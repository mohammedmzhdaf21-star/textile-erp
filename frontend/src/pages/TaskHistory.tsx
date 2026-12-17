import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { statusText, WorkGallery, WorkTimes, workHeading } from '../components/WorkParts';
import { fetchBranchWorks, workErrorMessage, type BranchWork } from '../lib/branchWorksApi';

const TaskHistory: React.FC = () => {
  const { t } = useTranslation();
  const [works, setWorks] = useState<BranchWork[]>([]);
  const [detail, setDetail] = useState<BranchWork | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const rows = await fetchBranchWorks({ scope: 'completed' });
    setWorks(rows);
  }, []);

  useEffect(() => {
    void load().catch((loadError) => setError(workErrorMessage(loadError, t)));
  }, [load, t]);

  return (
    <div className="mx-auto max-w-3xl p-4">
      <h2 className="text-2xl font-bold text-black">{t('works.history.title')}</h2>
      <p className="mt-1 text-sm text-gray-600">{t('works.history.subtitle')}</p>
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
          <WorkTimes work={detail} />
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
                <li key={work.id}>
                  <button
                    type="button"
                    className="w-full rounded-xl border border-gray-200 px-3 py-2 text-start text-sm hover:bg-magenta-50"
                    onClick={() => setDetail(work)}
                  >
                    <div>
                      {index + 1}. {workHeading(t, work)}
                    </div>
                    <div className="text-gray-600">
                      {work.branchName}
                      {work.takenBy ? ` — ${work.takenBy.name}` : ''}
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
};

export default TaskHistory;
