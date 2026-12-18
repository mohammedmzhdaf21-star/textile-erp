import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import RollCutTaskStep from '../components/RollCutTaskStep';
import WorkCamera from '../components/WorkCamera';
import { statusText, WorkClock, WorkKeyboard, WorkTimes, workHeading } from '../components/WorkParts';
import { getCurrentUser } from '../lib/auth';
import { formatClock as formatTaskClock } from '../lib/workTimer';
import { useShopLive } from '../lib/shopLive';
import { useShopBranches } from '../lib/useShopBranches';
import {
  acceptAfterPhotosApi,
  acceptBeforePhotosApi,
  afterPhotoApi,
  beforePhotoApi,
  fetchBranchWorks,
  finishBranchWorkApi,
  setWorkTimerApi,
  takeBranchWorkApi,
  workErrorMessage,
  type BranchWork,
} from '../lib/branchWorksApi';

type Screen = 'home' | 'branches' | 'open' | 'mine' | 'detail';

const TaskEmployee: React.FC = () => {
  const { t } = useTranslation();
  const branches = useShopBranches();
  const user = getCurrentUser();
  const [screen, setScreen] = useState<Screen>('home');
  const [openWorks, setOpenWorks] = useState<BranchWork[]>([]);
  const [mine, setMine] = useState<BranchWork[]>([]);
  const [branchCode, setBranchCode] = useState<string | null>(null);
  const [detail, setDetail] = useState<BranchWork | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [openRows, mineRows] = await Promise.all([
      fetchBranchWorks({ scope: 'open' }),
      fetchBranchWorks({ scope: 'mine' }),
    ]);
    setOpenWorks(openRows);
    setMine(mineRows);
    return { openRows, mineRows };
  }, []);

  useEffect(() => {
    void load().catch((loadError) => setError(workErrorMessage(loadError, t)));
  }, [load, t]);

  useShopLive(() => {
    void load().catch((loadError) => setError(workErrorMessage(loadError, t)));
  });

  const branchName = (code: string | null) =>
    branches.find((branch) => branch.code === code)?.name || code || '';

  const openByBranch = (code: string) => openWorks.filter((work) => work.branch === code);

  const showOpen = (code?: string | null) => {
    setMessage(null);
    setError(null);
    if (code) {
      setBranchCode(code);
      setScreen('open');
    } else if (openWorks.length === 0) {
      setScreen('branches');
    } else {
      const openBranches = branches.filter((branch) => openWorks.some((work) => work.branch === branch.code));
      const nextCode = openBranches.length === 1 ? openBranches[0].code : null;
      setBranchCode(nextCode);
      setScreen(nextCode ? 'open' : 'branches');
    }
    void load().catch((loadError) => setError(workErrorMessage(loadError, t)));
  };

  const openDetail = (work: BranchWork) => {
    setDetail(work);
    setMessage(null);
    setError(null);
    setScreen('detail');
  };

  const refreshDetail = async (id: string) => {
    const latest = await load();
    const found = [...latest.openRows, ...latest.mineRows].find((work) => work.id === id) || null;
    setDetail(found);
    return found;
  };

  const take = async (work: BranchWork) => {
    try {
      const taken = await takeBranchWorkApi(work.id);
      await load();
      setDetail(taken);
      setMessage(
        t(taken.rollCut ? 'works.rollCut.taken' : 'works.point.taken', {
          title: workHeading(t, taken),
          branch: taken.branchName,
        })
      );
      setError(null);
      setScreen('detail');
    } catch (takeError) {
      setError(workErrorMessage(takeError, t));
    }
  };

  const setTimer = async (action: 'play' | 'pause') => {
    if (!detail) return;
    try {
      const saved = await setWorkTimerApi(detail.id, action);
      setDetail(saved);
      setError(null);
    } catch (timerError) {
      setError(workErrorMessage(timerError, t));
    }
  };

  const markDone = async (work: BranchWork) => {
    try {
      const finished = await finishBranchWorkApi(work.id);
      await load();
      setDetail(finished);
      setMessage(
        [
          t(finished.rollCut ? 'works.rollCut.finished' : 'works.point.finished', {
            title: workHeading(t, finished),
          }),
          '',
          t('works.timer.sent', {
            allowed: finished.allowedSeconds == null ? '—' : formatTaskClock(finished.allowedSeconds),
            used: formatTaskClock(finished.timerAccumulatedSeconds),
            result:
              finished.allowedSeconds == null
                ? ''
                : finished.timerAccumulatedSeconds > finished.allowedSeconds
                  ? t('works.timer.over', {
                      time: formatTaskClock(finished.timerAccumulatedSeconds - finished.allowedSeconds),
                    })
                  : t('works.timer.left', {
                      time: formatTaskClock(finished.allowedSeconds - finished.timerAccumulatedSeconds),
                    }),
          }),
        ].join('\n')
      );
      setError(null);
    } catch (doneError) {
      setError(workErrorMessage(doneError, t));
    }
  };

  const sendPhoto = async (kind: 'before' | 'after', imageBase64: string) => {
    if (!detail) return;
    try {
      const saved = kind === 'before' ? await beforePhotoApi(detail.id, imageBase64) : await afterPhotoApi(detail.id, imageBase64);
      await refreshDetail(saved.id);
      setDetail(saved);
      const count = kind === 'before' ? saved.beforePhotos.length : saved.afterPhotos.length;
      setMessage(t(saved.rollCut ? 'works.rollCut.photoAdded' : 'works.point.photoAdded', { count }));
      setError(null);
    } catch (photoError) {
      throw new Error(workErrorMessage(photoError, t));
    }
  };

  const acceptPhotos = async (kind: 'before' | 'after') => {
    if (!detail) return;
    try {
      const saved = kind === 'before' ? await acceptBeforePhotosApi(detail.id) : await acceptAfterPhotosApi(detail.id);
      await load();
      setDetail(saved);
      setMessage(
        kind === 'before'
          ? t('works.point.beforeSaved', { title: workHeading(t, saved) })
          : t('works.point.afterSaved', { title: workHeading(t, saved), branch: saved.branchName })
      );
      setError(null);
    } catch (acceptError) {
      setError(workErrorMessage(acceptError, t));
    }
  };

  const mineUser = detail?.takenBy?.id === user?.id;
  const homeRows = [
    [
      { id: 'tasks', label: t('works.buttons.tasks'), onClick: () => void showOpen() },
      { id: 'mine', label: t('works.buttons.myTasks'), onClick: () => { setMessage(null); setError(null); setScreen('mine'); void load().catch((loadError) => setError(workErrorMessage(loadError, t))); } },
    ],
    [
      { id: 'branches', label: t('works.buttons.branches'), onClick: () => { setMessage(null); setError(null); setBranchCode(null); setScreen('branches'); } },
      { id: 'help', label: t('works.buttons.help'), onClick: () => { setMessage(null); setScreen('home'); } },
    ],
    [{ id: 'refresh', label: t('common.refresh'), onClick: () => { setMessage(null); setError(null); void load().catch((loadError) => setError(workErrorMessage(loadError, t))); } }],
  ];

  return (
    <div className="mx-auto max-w-3xl p-4">
      <h2 className="text-2xl font-bold text-black">{t('works.point.title')}</h2>
      <div className="mt-4">
        <WorkKeyboard rows={screen === 'detail' ? [] : homeRows} />
      </div>

      {message ? (
        <pre className="mt-4 whitespace-pre-wrap rounded-2xl border border-green-200 bg-green-50 p-4 text-sm text-green-800">{message}</pre>
      ) : null}
      {error ? (
        <pre className="mt-4 whitespace-pre-wrap rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</pre>
      ) : null}

      {screen === 'home' ? (
        <pre className="mt-4 whitespace-pre-wrap rounded-3xl border border-gray-200 bg-white p-5 text-sm leading-6 text-gray-800 shadow-sm">
          {t('works.point.help')}
        </pre>
      ) : null}

      {screen === 'branches' ? (
        <section className="mt-4 rounded-3xl border border-gray-200 bg-white p-5 shadow-sm">
          <p className="text-sm">{t('works.point.pickBranch')}</p>
          {branches.length === 0 ? (
            <p className="mt-3 text-sm text-gray-600">{t('works.point.noBranchOpen')}</p>
          ) : (
            <div className="mt-3 grid gap-2">
              {branches.map((branch) => (
                <button
                  key={branch.id}
                  type="button"
                  className="rounded-xl border border-gray-300 px-3 py-3 text-sm font-semibold"
                  onClick={() => void showOpen(branch.code)}
                >
                  {t('works.point.openButton', { name: branch.name, count: openByBranch(branch.code).length })}
                </button>
              ))}
            </div>
          )}
        </section>
      ) : null}

      {screen === 'open' && branchCode ? (
        <section className="mt-4 rounded-3xl border border-gray-200 bg-white p-5 shadow-sm">
          {mine.length > 0 ? (
            <p className="mb-3 text-sm text-amber-800">
              {t('works.point.finishCurrent', { title: workHeading(t, mine[0]) })}
            </p>
          ) : null}
          {openByBranch(branchCode).length === 0 ? (
            <p className="text-sm">{t('works.point.branchNone', { branch: branchName(branchCode) })}</p>
          ) : (
            <>
              <p className="text-sm">{t('works.point.pickWork', { branch: branchName(branchCode) })}</p>
              <div className="mt-3 grid gap-2">
                {openByBranch(branchCode).map((work) => (
                  <button
                    key={work.id}
                    type="button"
                    className="rounded-xl border border-gray-300 px-3 py-3 text-start text-sm font-semibold"
                    onClick={() => openDetail(work)}
                  >
                    {workHeading(t, work)}
                  </button>
                ))}
              </div>
            </>
          )}
        </section>
      ) : null}

      {screen === 'mine' ? (
        <section className="mt-4 rounded-3xl border border-gray-200 bg-white p-5 shadow-sm">
          {mine.length === 0 ? (
            <p className="whitespace-pre-wrap text-sm">{t('works.point.noneMine')}</p>
          ) : (
            <>
              <p className="text-sm">{t('works.point.pickMine')}</p>
              <div className="mt-3 grid gap-2">
                {mine.map((work) => (
                  <button
                    key={work.id}
                    type="button"
                    className="rounded-xl border border-gray-300 px-3 py-3 text-start text-sm font-semibold"
                    onClick={() => openDetail(work)}
                  >
                    {workHeading(t, work)} [{statusText(t, work.status)}]
                  </button>
                ))}
              </div>
            </>
          )}
        </section>
      ) : null}

      {screen === 'detail' && detail ? (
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
          <WorkClock
            work={detail}
            canControl={mineUser}
            onPause={() => void setTimer('pause')}
            onPlay={() => void setTimer('play')}
          />
          <WorkTimes work={detail} />

          {detail.status === 'open' && mine.length > 0 ? (
            <p className="mt-4 text-sm text-amber-800">
              {t('works.point.finishCurrent', { title: workHeading(t, mine[0]) })}
            </p>
          ) : null}
          {detail.status === 'open' && mine.length === 0 ? (
            <div className="mt-4 grid gap-2">
              <p className="text-sm">{t('works.point.tapTake')}</p>
              <button
                type="button"
                className="rounded-xl bg-magenta-500 px-3 py-3 text-sm font-semibold text-white"
                onClick={() => void take(detail)}
              >
                {t('works.buttons.take')}
              </button>
            </div>
          ) : null}

          {mineUser && detail.status === 'taken' ? (
            <>
              <PhotoCapture
                kind="before"
                count={detail.beforePhotos.length}
                minimum={detail.rollCut ? 1 : 3}
                hint={t(detail.rollCut ? 'works.rollCut.beforeRule' : 'works.point.beforeRule', {
                  count: detail.beforePhotos.length,
                })}
                acceptLabel={t('works.buttons.acceptBefore')}
                onSend={(image) => sendPhoto('before', image)}
                onAccept={() => void acceptPhotos('before')}
              />
              {detail.rollCut ? <p className="mt-3 text-sm">{t('works.rollCut.afterBefore')}</p> : null}
            </>
          ) : null}

          {mineUser && detail.status === 'before' && !detail.rollCut ? (
            <div className="mt-4 grid gap-2">
              <p className="whitespace-pre-wrap text-sm">{t('works.point.accepted')}</p>
              <button
                type="button"
                className="rounded-xl bg-green-700 px-3 py-3 text-sm font-semibold text-white"
                onClick={() => void markDone(detail)}
              >
                {t('works.buttons.done')}
              </button>
            </div>
          ) : null}

          {mineUser && detail.status === 'before' && detail.rollCut ? (
            <>
              <RollCutTaskStep
                work={detail}
                onSaved={(work) => {
                  setDetail(work);
                  void load();
                }}
              />
              {detail.rollCutPieceId ? (
                <div className="mt-4 grid gap-2">
                  <button
                    type="button"
                    className="rounded-xl bg-green-700 px-3 py-3 text-sm font-semibold text-white"
                    onClick={() => void markDone(detail)}
                  >
                    {t('works.buttons.done')}
                  </button>
                </div>
              ) : (
                <p className="mt-3 text-sm">{t('works.rollCut.finishAfterSave')}</p>
              )}
            </>
          ) : null}

          {detail.sentBackForChange ? <p className="mt-4 text-sm text-amber-800">{t('works.point.sentBack')}</p> : null}
          {detail.zeroCount > 0 ? (
            <p className="mt-4 text-sm text-red-700">{t('works.history.zeroNote', { count: detail.zeroCount })}</p>
          ) : null}

          {mineUser && detail.status === 'done_checked' ? (
            <PhotoCapture
              kind="after"
              count={detail.afterPhotos.length}
              minimum={detail.rollCut ? 1 : 3}
              hint={t(detail.rollCut ? 'works.rollCut.afterRule' : 'works.point.afterRule', {
                count: detail.afterPhotos.length,
              })}
              acceptLabel={t('works.buttons.acceptAfter')}
              onSend={(image) => sendPhoto('after', image)}
              onAccept={() => void acceptPhotos('after')}
            />
          ) : null}

          {detail.status === 'completed' ? <p className="mt-4 text-sm">{t('works.point.completed')}</p> : null}

          {detail.status !== 'open' && detail.status !== 'completed' && !mineUser ? (
            <p className="mt-4 text-sm">{t('works.point.takenByOther')}</p>
          ) : null}

          <div className="mt-4 grid grid-cols-2 gap-2">
            <button type="button" className="rounded-xl border border-gray-300 px-3 py-3 text-sm font-semibold" onClick={() => setScreen('mine')}>
              {t('works.buttons.myTasks')}
            </button>
            <button type="button" className="rounded-xl border border-gray-300 px-3 py-3 text-sm font-semibold" onClick={() => setScreen('home')}>
              {t('works.buttons.back')}
            </button>
          </div>
        </section>
      ) : null}
    </div>
  );
};

function PhotoCapture({
  kind,
  count,
  minimum,
  hint,
  acceptLabel,
  onSend,
  onAccept,
}: {
  kind: 'before' | 'after';
  count: number;
  minimum: number;
  hint: string;
  acceptLabel: string;
  onSend: (imageBase64: string) => Promise<void>;
  onAccept: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="mt-4">
      <p className="text-sm">{hint}</p>
      {count < 10 ? <WorkCamera key={`${kind}-${count}`} kind={kind} onSend={onSend} /> : <p className="mt-3 text-sm">{t('works.point.photoFull')}</p>}
      {count >= minimum ? (
        <button
          type="button"
          className="mt-3 w-full rounded-xl bg-magenta-500 px-3 py-3 text-sm font-semibold text-white"
          onClick={onAccept}
        >
          {acceptLabel}
        </button>
      ) : (
        <p className="mt-3 text-sm text-gray-600">
          {t(minimum === 1 ? 'works.rollCut.needOne' : 'works.point.needThree', { count })}
        </p>
      )}
    </div>
  );
}

export default TaskEmployee;
