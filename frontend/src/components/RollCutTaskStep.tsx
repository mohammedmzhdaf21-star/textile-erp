import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import QRCode from 'qrcode';
import QrScanInput from './QrScanInput';
import { cutTaskRollApi, workErrorMessage, type BranchWork } from '../lib/branchWorksApi';
import { openPrintedLabel, preparePrintedLabel } from '../lib/inventoryCodes';
import { openQrLabelFrameEditor } from '../lib/qrLabelFrame';
import { resolveInventoryItem } from '../lib/inventoryLookup';

type PieceResult = {
  pieceItemId: string;
  qrCodeDataUrl: string | null;
  addedToExisting: boolean;
};

type ScannedRoll = {
  id: string;
  type: string;
  meters?: number | string | null;
  qrCodeDataUrl?: string | null;
};

export default function RollCutTaskStep({
  work,
  onSaved,
}: {
  work: BranchWork;
  onSaved: (work: BranchWork) => void;
}) {
  const { t } = useTranslation();
  const [rollId, setRollId] = useState('');
  const [meters, setMeters] = useState('');
  const [rollLabel, setRollLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PieceResult | null>(null);
  const [fresh, setFresh] = useState(false);

  useEffect(() => {
    if (!work.rollCutPieceId) return;
    let cancelled = false;
    resolveInventoryItem<ScannedRoll>(work.rollCutPieceId, work.branch, {})
      .then((item) => {
        if (cancelled) return;
        setResult({
          pieceItemId: item?.id || work.rollCutPieceId || '',
          qrCodeDataUrl: item?.qrCodeDataUrl ?? null,
          addedToExisting: true,
        });
      })
      .catch(() => {
        if (!cancelled && work.rollCutPieceId) {
          setResult({ pieceItemId: work.rollCutPieceId, qrCodeDataUrl: null, addedToExisting: true });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [work.branch, work.rollCutPieceId]);

  const onScan = async (value: string) => {
    setError(null);
    setRollLabel('');
    try {
      const item = await resolveInventoryItem<ScannedRoll>(value, work.branch, {});
      if (!item || item.type !== 'ROLL') {
        setError(t('works.errors.ROLL_REQUIRED'));
        return;
      }
      const left = item.meters == null || item.meters === '' ? '' : String(item.meters);
      setRollLabel(left ? `${item.id} · ${left} m` : item.id);
    } catch {
      setError(t('works.errors.ROLL_REQUIRED'));
    }
  };

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const data = await cutTaskRollApi(work.id, { rollId, cutMeters: Number(meters) });
      setFresh(true);
      setResult({
        pieceItemId: data.pieceItemId,
        qrCodeDataUrl: data.qrCodeDataUrl,
        addedToExisting: data.addedToExisting,
      });
      onSaved(data.work);
    } catch (err) {
      setError(workErrorMessage(err, t));
    } finally {
      setBusy(false);
    }
  };

  const savedId = result?.pieceItemId || work.rollCutPieceId;

  const resolveQrDataUrl = async () => {
    if (!savedId) return null;
    return (
      result?.qrCodeDataUrl ||
      (await QRCode.toDataURL(savedId, { errorCorrectionLevel: 'M', margin: 1, width: 240 }))
    );
  };

  const printQr = async () => {
    if (!savedId) return;
    setError(null);
    preparePrintedLabel();
    try {
      const qrDataUrl = await resolveQrDataUrl();
      if (!qrDataUrl) return;
      const opened = openPrintedLabel(savedId, qrDataUrl);
      if (!opened) setError(t('errors.allowPopups'));
    } catch {
      setError(t('works.rollCut.printFailed'));
    }
  };

  const editQrFrame = async () => {
    if (!savedId) return;
    setError(null);
    try {
      const qrDataUrl = await resolveQrDataUrl();
      if (!qrDataUrl) return;
      openQrLabelFrameEditor([{ itemId: savedId, qrDataUrl }]);
    } catch {
      setError(t('works.rollCut.printFailed'));
    }
  };

  return (
    <div className="mt-4 grid gap-3">
      <p className="whitespace-pre-wrap text-sm">{t('works.rollCut.steps')}</p>
      {savedId ? null : (
        <>
          <QrScanInput
            value={rollId}
            onChange={setRollId}
            onScan={(value) => void onScan(value)}
            placeholder={t('works.rollCut.scan')}
          />
          {rollLabel ? <p className="break-all text-sm font-semibold">{rollLabel}</p> : null}
          <label className="text-sm font-medium">
            {t('works.rollCut.meters')}
            <input
              type="number"
              min="2"
              step="0.01"
              inputMode="decimal"
              value={meters}
              onChange={(event) => setMeters(event.target.value)}
              className="mt-1 w-full rounded-xl border border-gray-300 px-3 py-3 text-sm"
            />
          </label>
          <button
            type="button"
            disabled={busy || !rollId.trim() || !meters.trim()}
            className="rounded-xl bg-magenta-500 px-3 py-3 text-sm font-semibold text-white disabled:opacity-50"
            onClick={() => void save()}
          >
            {busy ? t('works.rollCut.saving') : t('works.rollCut.save')}
          </button>
        </>
      )}
      {error ? <p className="text-sm text-red-700">{error}</p> : null}
      {result && savedId ? (
        <div className="rounded-2xl border border-green-200 bg-green-50 p-3 text-sm">
          <p className="break-all">
            {fresh
              ? result.addedToExisting
                ? t('works.rollCut.added', { id: savedId })
                : t('works.rollCut.created', { id: savedId })
              : t('works.rollCut.saved', { id: savedId })}
          </p>
          {result.qrCodeDataUrl ? (
            <img src={result.qrCodeDataUrl} alt={savedId} className="mt-2 h-40 w-40 bg-white" />
          ) : null}
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              className="rounded-xl bg-black px-3 py-3 text-sm font-semibold text-white"
              onClick={() => void printQr()}
            >
              {t('works.rollCut.printQr')}
            </button>
            <button
              type="button"
              className="rounded-xl border border-gray-300 px-3 py-3 text-sm font-semibold text-gray-800"
              onClick={() => void editQrFrame()}
            >
              {t('inventory.editQrFrame')}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
