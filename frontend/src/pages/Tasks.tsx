import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { statusText, WorkClock, WorkGallery, WorkKeyboard, WorkTimes, workHeading } from '../components/WorkParts';
import { useShopBranches } from '../lib/useShopBranches';
import {
  assignBranchWorksApi,
  createBranchWorkApi,
  fetchBranchWorks,
  removeBranchWorkApi,
  updateBranchWorkMinutesApi,
  workErrorMessage,
  type BranchWork,
} from '../lib/branchWorksApi';

type Screen = 'home' | 'branches' | 'works' | 'add' | 'assign' | 'remove' | 'timers' | 'detail';

const Tasks: React.FC = () => {
  const { t } = useTranslation();
  const branches = useShopBranches();
  const [screen, setScreen] = useState<Screen>('home');
  const [works, setWorks] = useState<BranchWork[]>([]);
  const [branchCode, setBranchCode] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [requirement, setRequirement] = useState<'required' | 'optional'>('required');
  const [minutes, setMinutes] = useState('30');
  const [timerDrafts, setTimerDrafts] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setWorks(await fetchBranchWorks({ scope: 'all' }));
      setError(null);
    } catch (loadError) {
      setError(workErrorMessage(loadError, t));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  const branchName = (code: string) => branches.find((branch) => branch.code === code)?.name || code;
  const worksFor = (code: string | null) => (code ? works.filter((work) => work.branch === code) : works);
  const catalogFor = (code: string) => {
    const rows = works
      .filter((work) => work.branch === code)
      .slice()
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
    const chosen = new Map<string, BranchWork>();
    const order: string[] = [];
    for (const work of rows) {
      const current = chosen.get(work.title);
      if (!current) {
        chosen.set(work.title, work);
        order.push(work.title);
        continue;
      }
      if (work.status === 'listed' && current.status !== 'listed') chosen.set(work.title, work);
    }
    return order.map((title) => chosen.get(title)!);
  };
  const detail = works.find((work) => work.id === detailId) || null;

  const showMessage = (text: string) => {
    setError(null);
    setMessage(text);
  };

  const openWorksMenu = () => {
    setMessage(null);
    setError(null);
    setBranchCode(null);
    setScreen('works');
  };

  const startAdd = () => {
    setMessage(null);
    setError(null);
    if (branches.length === 0) {
      setError(t('works.manager.noBranches'));
      return;
    }
    setBranchCode(branches.length === 1 ? branches[0].code : null);
    setScreen('add');
  };

  const startAssign = () => {
    setMessage(null);
    setError(null);
    setSelected([]);
    if (branches.length === 0) {
      setError(t('works.manager.noBranches'));
      return;
    }
    setBranchCode(null);
    setScreen('assign');
  };

  const startRemove = () => {
    setMessage(null);
    setError(null);
    setBranchCode(branches.length === 1 ? branches[0].code : null);
    setScreen('remove');
  };

  const timerTasks = (code: string) => {
    const rows = works.filter((work) => work.branch === code);
    const listed = rows.filter((work) => work.status === 'listed');
    const listedTitles = new Set(listed.map((work) => work.title));
    const seen = new Set<string>();
    const openOnly = rows.filter((work) => {
      if (work.status !== 'open' || listedTitles.has(work.title) || seen.has(work.title)) return false;
      seen.add(work.title);
      return true;
    });
    return [...listed, ...openOnly];
  };

  const startTimers = () => {
    setMessage(null);
    setError(null);
    if (branches.length === 0) {
      setError(t('works.manager.noBranches'));
      return;
    }
    const drafts: Record<string, string> = {};
    for (const work of works) {
      drafts[work.id] = work.allowedSeconds ? String(Math.round(work.allowedSeconds / 60)) : '';
    }
    setTimerDrafts(drafts);
    setBranchCode(branches.length === 1 ? branches[0].code : null);
    setScreen('timers');
  };

  const saveTimer = async (work: BranchWork) => {
    const nextMinutes = Number(timerDrafts[work.id]);
    try {
      await updateBranchWorkMinutesApi(work.id, nextMinutes);
      await load();
      showMessage(t('works.timer.saved', { title: workHeading(t, work), minutes: nextMinutes }));
    } catch (saveError) {
      setMessage(null);
      setError(workErrorMessage(saveError, t));
    }
  };

  const addWork = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!branchCode) {
      setError(t('works.manager.pickBranch'));
      return;
    }
    try {
      const work = await createBranchWorkApi({
        branch: branchCode,
        title,
        note,
        requirement,
        minutes: Number(minutes),
      });
      setTitle('');
      setNote('');
      await load();
      showMessage(
        t('works.manager.added', {
          branch: work.branchName,
          title: workHeading(t, work),
        })
      );
    } catch (addError) {
      setMessage(null);
      setError(workErrorMessage(addError, t));
    }
  };

  const toggle = (id: string) => {
    setSelected((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  };

  const send = async (all: boolean) => {
    if (!branchCode) return;
    try {
      const sent = await assignBranchWorksApi({
        branch: branchCode,
        all,
        workIds: all ? undefined : selected,
      });
      setSelected([]);
      await load();
      showMessage(
        [
          t('works.manager.sent', { count: sent.length, branch: branchName(branchCode) }),
          ...sent.map((work, index) => `${index + 1}. ${workHeading(t, work)}`),
          '',
          t('works.manager.sentHint'),
        ].join('\n')
      );
      setScreen('works');
    } catch (sendError) {
      setError(workErrorMessage(sendError, t));
    }
  };

  const remove = async (work: BranchWork) => {
    if (!window.confirm(t('works.manager.removeConfirm', { title: workHeading(t, work) }))) return;
    try {
      await removeBranchWorkApi(work.id);
      await load();
      showMessage(t('works.manager.removed', { title: work.title }));
    } catch (removeError) {
      setError(workErrorMessage(removeError, t));
    }
  };

  const menu =
    screen === 'home' || screen === 'branches'
      ? [
          [
            { id: 'branches', label: t('works.buttons.branches'), onClick: () => setScreen('branches') },
            { id: 'tasks', label: t('works.buttons.tasks'), onClick: openWorksMenu },
          ],
          [{ id: 'timers', label: t('works.buttons.timers'), onClick: startTimers }],
          [{ id: 'help', label: t('works.buttons.help'), onClick: () => setScreen('home') }],
        ]
      : [
          [
            { id: 'add', label: t('works.buttons.add'), onClick: startAdd },
            { id: 'assign', label: t('works.buttons.assign'), onClick: startAssign },
          ],
          [
            { id: 'list', label: t('works.buttons.list'), onClick: () => setScreen('works') },
            { id: 'remove', label: t('works.buttons.remove'), onClick: startRemove },
          ],
          [{ id: 'timers', label: t('works.buttons.timers'), onClick: startTimers }],
          [{ id: 'back', label: t('works.buttons.back'), onClick: () => setScreen('home') }],
        ];

  return (
    <div className="mx-auto max-w-3xl p-4">
      <h2 className="text-2xl font-bold text-black">{t('works.title')}</h2>
      <div className="mt-4">
        <WorkKeyboard rows={menu} />
      </div>

      {message ? (
        <pre className="mt-4 whitespace-pre-wrap rounded-2xl border border-green-200 bg-green-50 p-4 text-sm text-green-800">
          {message}
        </pre>
      ) : null}
      {error ? (
        <pre className="mt-4 whitespace-pre-wrap rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          {error}
        </pre>
      ) : null}

      {screen === 'home' ? (
        <pre className="mt-4 whitespace-pre-wrap rounded-3xl border border-gray-200 bg-white p-5 text-sm leading-6 text-gray-800 shadow-sm">
          {t('works.manager.help')}
        </pre>
      ) : null}

      {screen === 'branches' ? (
        <section className="mt-4 rounded-3xl border border-gray-200 bg-white p-5 shadow-sm">
          <h3 className="text-lg font-semibold">{t('works.buttons.branches')}</h3>
          {branches.length === 0 ? (
            <p className="mt-3 text-sm text-gray-600">{t('works.manager.noBranches')}</p>
          ) : (
            <ul className="mt-3 space-y-2 text-sm">
              {branches.map((branch, index) => {
                const rows = worksFor(branch.code);
                const open = rows.filter((work) => work.status === 'open').length;
                return (
                  <li key={branch.id}>
                    <button
                      type="button"
                      className="w-full rounded-xl border border-gray-200 px-3 py-2 text-start hover:bg-magenta-50"
                      onClick={() => {
                        setBranchCode(branch.code);
                        setScreen('works');
                      }}
                    >
                      {index + 1}) {branch.name} — {t('works.manager.branchCount', { count: rows.length, open })}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      ) : null}

      {screen === 'works' ? (
        <section className="mt-4 rounded-3xl border border-gray-200 bg-white p-5 shadow-sm">
          <h3 className="text-lg font-semibold">{t('works.buttons.tasks')}</h3>
          <p className="mt-1 text-sm text-gray-600">{t('works.manager.listHint')}</p>
          {loading ? <p className="mt-3 text-sm text-gray-500">{t('works.loading')}</p> : null}
          {branches.length === 0 ? <p className="mt-3 text-sm">{t('works.manager.empty')}</p> : null}
          <div className="mt-3 space-y-4">
            {(branchCode ? branches.filter((branch) => branch.code === branchCode) : branches).map((branch) => {
              const rows = worksFor(branch.code);
              return (
                <div key={branch.id}>
                  <div className="font-semibold">{t('works.manager.branchLine', { name: branch.name })}</div>
                  {rows.length === 0 ? (
                    <p className="text-sm text-gray-500">{t('works.manager.noWorksYet')}</p>
                  ) : (
                    <ul className="mt-1 space-y-2">
                      {rows.map((work, index) => (
                        <li key={work.id}>
                          <button
                            type="button"
                            className="w-full rounded-xl border border-gray-200 px-3 py-2 text-start text-sm hover:bg-magenta-50"
                            onClick={() => {
                              setDetailId(work.id);
                              setScreen('detail');
                            }}
                          >
                            <div>
                              {index + 1}. {workHeading(t, work)}
                              {work.note ? ` — ${work.note}` : ''}
                            </div>
                            <div className="text-gray-600">
                              [{statusText(t, work.status)}]
                              {work.allowedSeconds
                                ? ` · ${Math.round(work.allowedSeconds / 60)} ${t('works.timer.minuteUnit')}`
                                : ''}
                              {work.takenBy ? ` ${work.takenBy.name}` : ''}
                            </div>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
          {branchCode ? (
            <button type="button" className="mt-3 text-sm text-magenta-700" onClick={() => setBranchCode(null)}>
              {t('works.manager.allBranches')}
            </button>
          ) : null}
        </section>
      ) : null}

      {screen === 'add' ? (
        <section className="mt-4 rounded-3xl border border-gray-200 bg-white p-5 shadow-sm">
          {branches.length > 1 && !branchCode ? (
            <>
              <p className="whitespace-pre-wrap text-sm">{t('works.manager.whichBranch')}</p>
              <div className="mt-3 grid gap-2">
                {branches.map((branch) => (
                  <button
                    key={branch.id}
                    type="button"
                    className="rounded-xl border border-gray-300 px-3 py-3 text-sm font-semibold"
                    onClick={() => setBranchCode(branch.code)}
                  >
                    {branch.name}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <form onSubmit={(event) => void addWork(event)}>
              <p className="whitespace-pre-wrap text-sm">
                {t('works.manager.addPrompt', { branch: branchName(branchCode || '') })}
              </p>
              <div className="mt-4 grid grid-cols-2 gap-2">
                {(['required', 'optional'] as const).map((value) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setRequirement(value)}
                    className={`rounded-xl border px-3 py-3 text-sm font-semibold ${
                      requirement === value
                        ? 'border-magenta-500 bg-magenta-500 text-white'
                        : 'border-gray-300 bg-white text-gray-900'
                    }`}
                  >
                    [{t(`works.requirement.${value}`)}]
                  </button>
                ))}
              </div>
              <label className="mt-4 block text-sm font-medium">{t('works.manager.titleLabel')}</label>
              <input
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                className="mt-1 w-full rounded-xl border border-gray-300 px-3 py-2 text-sm"
                placeholder={t('works.manager.titleExample')}
              />
              <label className="mt-3 block text-sm font-medium">{t('works.timer.minutes')}</label>
              <input
                value={minutes}
                onChange={(event) => setMinutes(event.target.value)}
                type="number"
                min={1}
                max={720}
                step={1}
                required
                className="mt-1 w-full rounded-xl border border-gray-300 px-3 py-2 text-sm"
              />
              <p className="mt-1 text-xs text-gray-500">{t('works.timer.minutesHint')}</p>
              <label className="mt-3 block text-sm font-medium">{t('works.manager.noteLabel')}</label>
              <input
                value={note}
                onChange={(event) => setNote(event.target.value)}
                className="mt-1 w-full rounded-xl border border-gray-300 px-3 py-2 text-sm"
              />
              <button type="submit" className="mt-4 rounded-xl bg-magenta-500 px-4 py-3 text-sm font-semibold text-white">
                {t('works.buttons.add')}
              </button>
            </form>
          )}
        </section>
      ) : null}

      {screen === 'assign' ? (
        <section className="mt-4 rounded-3xl border border-gray-200 bg-white p-5 shadow-sm">
          {!branchCode ? (
            <>
              <p className="text-sm">{t('works.manager.pickAssignBranch')}</p>
              <div className="mt-3 grid gap-2">
                {branches.map((branch) => {
                  const count = catalogFor(branch.code).length;
                  return (
                    <button
                      key={branch.id}
                      type="button"
                      className="rounded-xl border border-gray-300 px-3 py-3 text-sm font-semibold"
                      onClick={() => {
                        setSelected([]);
                        setBranchCode(branch.code);
                      }}
                    >
                      {t('works.manager.listedButton', { name: branch.name, count })}
                    </button>
                  );
                })}
              </div>
            </>
          ) : (
            <>
              <p className="whitespace-pre-wrap text-sm">
                {t('works.manager.assignPrompt', { branch: branchName(branchCode), count: catalogFor(branchCode).length })}
              </p>
              <div className="mt-3 grid gap-2">
                {catalogFor(branchCode).length === 0 ? (
                  <p className="text-sm text-gray-600">{t('works.timer.empty')}</p>
                ) : null}
                {catalogFor(branchCode).map((work, index) => {
                  const on = selected.includes(work.id);
                  return (
                    <button
                      key={work.id}
                      type="button"
                      className="rounded-xl border border-gray-300 px-3 py-3 text-start text-sm font-semibold"
                      onClick={() => toggle(work.id)}
                    >
                      {on ? '✅' : '⬜️'} {index + 1}. {workHeading(t, work)}
                    </button>
                  );
                })}
                <button
                  type="button"
                  className="rounded-xl bg-magenta-500 px-3 py-3 text-sm font-semibold text-white"
                  onClick={() => void send(false)}
                >
                  {t('works.buttons.sendSelected', { count: selected.length })}
                </button>
                <button
                  type="button"
                  className="rounded-xl border border-magenta-500 px-3 py-3 text-sm font-semibold text-magenta-700"
                  onClick={() => void send(true)}
                >
                  {t('works.buttons.sendAll', { count: catalogFor(branchCode).length })}
                </button>
                <button
                  type="button"
                  className="rounded-xl border border-gray-300 px-3 py-3 text-sm font-semibold"
                  onClick={() => {
                    setSelected([]);
                    setBranchCode(null);
                  }}
                >
                  {t('works.buttons.branches')}
                </button>
              </div>
            </>
          )}
        </section>
      ) : null}

      {screen === 'remove' ? (
        <section className="mt-4 rounded-3xl border border-gray-200 bg-white p-5 shadow-sm">
          {branches.length > 1 && !branchCode ? (
            <>
              <p className="text-sm">{t('works.manager.whichRemoveBranch')}</p>
              <div className="mt-3 grid gap-2">
                {branches.map((branch) => (
                  <button
                    key={branch.id}
                    type="button"
                    className="rounded-xl border border-gray-300 px-3 py-3 text-sm font-semibold"
                    onClick={() => setBranchCode(branch.code)}
                  >
                    {branch.name}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <>
              <p className="text-sm">{t('works.manager.removePrompt', { branch: branchName(branchCode || '') })}</p>
              <ul className="mt-3 space-y-2">
                {worksFor(branchCode).length === 0 ? (
                  <li className="text-sm text-gray-500">{t('works.manager.branchEmpty', { branch: branchName(branchCode || '') })}</li>
                ) : (
                  worksFor(branchCode).map((work) => (
                    <li key={work.id}>
                      <button
                        type="button"
                        className="w-full rounded-xl border border-red-200 px-3 py-2 text-start text-sm hover:bg-red-50"
                        onClick={() => void remove(work)}
                      >
                        • {workHeading(t, work)}
                      </button>
                    </li>
                  ))
                )}
              </ul>
            </>
          )}
        </section>
      ) : null}

      {screen === 'timers' ? (
        <section className="mt-4 rounded-3xl border border-gray-200 bg-white p-5 shadow-sm">
          {!branchCode ? (
            <>
              <p className="text-sm">{t('works.timer.pickBranch')}</p>
              <div className="mt-3 grid gap-2">
                {branches.map((branch) => (
                  <button
                    key={branch.id}
                    type="button"
                    className="rounded-xl border border-gray-300 px-3 py-3 text-sm font-semibold"
                    onClick={() => setBranchCode(branch.code)}
                  >
                    {t('works.timer.branchButton', { name: branch.name, count: timerTasks(branch.code).length })}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <>
              <p className="whitespace-pre-wrap text-sm">{t('works.timer.section', { branch: branchName(branchCode) })}</p>
              {timerTasks(branchCode).length === 0 ? (
                <p className="mt-3 text-sm text-gray-600">{t('works.timer.empty')}</p>
              ) : (
                <ul className="mt-4 space-y-3">
                  {timerTasks(branchCode).map((work) => (
                    <li key={work.id} className="rounded-2xl border border-gray-200 p-3">
                      <p className="text-sm font-semibold text-black">{workHeading(t, work)}</p>
                      <label className="mt-2 block text-xs font-medium text-gray-600">{t('works.timer.minutes')}</label>
                      <div className="mt-1 flex gap-2">
                        <input
                          value={timerDrafts[work.id] ?? ''}
                          onChange={(event) =>
                            setTimerDrafts((current) => ({ ...current, [work.id]: event.target.value }))
                          }
                          type="number"
                          min={1}
                          max={720}
                          step={1}
                          className="w-full rounded-xl border border-gray-300 px-3 py-2 text-sm"
                        />
                        <button
                          type="button"
                          className="shrink-0 rounded-xl bg-black px-3 py-2 text-sm font-semibold text-white"
                          onClick={() => void saveTimer(work)}
                        >
                          {t('works.timer.save')}
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {branches.length > 1 ? (
                <button type="button" className="mt-4 text-sm font-semibold text-magenta-700" onClick={() => setBranchCode(null)}>
                  {t('works.timer.pickBranch')}
                </button>
              ) : null}
            </>
          )}
        </section>
      ) : null}

      {screen === 'detail' && detail ? (
        <section className="mt-4 rounded-3xl border border-gray-200 bg-white p-5 shadow-sm">
          <p className="whitespace-pre-wrap text-sm">
            {t('works.detail.header', {
              branch: detail.branchName,
              title: workHeading(t, detail),
              note: detail.note ? `\n${t('works.detail.note', { note: detail.note })}` : '',
              status: statusText(t, detail.status),
              who: detail.takenBy ? `\n${t('works.detail.taker', { name: detail.takenBy.name })}` : '',
            })}
          </p>
          <WorkClock work={detail} />
          <WorkTimes work={detail} />
          <WorkGallery workId={detail.id} photos={detail.beforePhotos || []} label={t('works.history.beforePhotos', { count: detail.beforePhotos?.length || 0 })} />
          <WorkGallery workId={detail.id} photos={detail.afterPhotos || []} label={t('works.history.afterPhotos', { count: detail.afterPhotos?.length || 0 })} />
          <button type="button" className="mt-4 text-sm font-semibold text-magenta-700" onClick={() => setScreen('works')}>
            {t('works.buttons.back')}
          </button>
        </section>
      ) : null}
    </div>
  );
};

export default Tasks;
