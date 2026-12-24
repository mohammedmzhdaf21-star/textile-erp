import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { openPrintedLabels, preparePrintedLabel } from '../lib/inventoryCodes';
import {
  DEFAULT_QR_LABEL_FRAME,
  QR_LABEL_FRAME_EDITOR_EVENT,
  clampQrLabelFrameValue,
  loadQrLabelFrame,
  normalizeQrLabelFrame,
  saveQrLabelFrame,
  type QrLabelFrame,
  type QrLabelPrintItem,
} from '../lib/qrLabelFrame';

const PREVIEW_PX_PER_MM = 4.2;

type FrameDraft = Record<keyof QrLabelFrame, string>;

const frameToDraft = (frame: QrLabelFrame): FrameDraft => ({
  widthMm: String(frame.widthMm),
  heightMm: String(frame.heightMm),
  paddingMm: String(frame.paddingMm),
  qrSizeMm: String(frame.qrSizeMm),
  idFontMm: String(frame.idFontMm),
  offsetXMm: String(frame.offsetXMm),
  offsetYMm: String(frame.offsetYMm),
});

const draftToFrame = (draft: FrameDraft): QrLabelFrame =>
  normalizeQrLabelFrame({
    widthMm: Number(draft.widthMm),
    heightMm: Number(draft.heightMm),
    paddingMm: Number(draft.paddingMm),
    qrSizeMm: Number(draft.qrSizeMm),
    idFontMm: Number(draft.idFontMm),
    offsetXMm: Number(draft.offsetXMm),
    offsetYMm: Number(draft.offsetYMm),
  });

const previewFrameFromDraft = (draft: FrameDraft): QrLabelFrame => {
  const parsed = (key: keyof QrLabelFrame) => {
    const value = Number(draft[key]);
    return Number.isFinite(value) ? value : DEFAULT_QR_LABEL_FRAME[key];
  };
  return {
    widthMm: parsed('widthMm'),
    heightMm: parsed('heightMm'),
    paddingMm: parsed('paddingMm'),
    qrSizeMm: parsed('qrSizeMm'),
    idFontMm: parsed('idFontMm'),
    offsetXMm: parsed('offsetXMm'),
    offsetYMm: parsed('offsetYMm'),
  };
};

export default function QrLabelFrameEditor() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [labels, setLabels] = useState<QrLabelPrintItem[]>([]);
  const [draft, setDraft] = useState<FrameDraft>(() => frameToDraft(loadQrLabelFrame()));
  const [message, setMessage] = useState<string | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);

  useEffect(() => {
    const onOpen = (event: Event) => {
      const detail = (event as CustomEvent<{ labels?: QrLabelPrintItem[] }>).detail;
      setLabels(detail?.labels ?? []);
      setDraft(frameToDraft(loadQrLabelFrame()));
      setMessage(null);
      setOpen(true);
    };
    window.addEventListener(QR_LABEL_FRAME_EDITOR_EVENT, onOpen);
    return () => window.removeEventListener(QR_LABEL_FRAME_EDITOR_EVENT, onOpen);
  }, []);

  const preview = previewFrameFromDraft(draft);
  const activeLabel = labels[0];
  const previewWidth = Math.max(preview.widthMm, 20) * PREVIEW_PX_PER_MM;
  const previewHeight = Math.max(preview.heightMm, 20) * PREVIEW_PX_PER_MM;

  const fields = useMemo(
    () =>
      [
        ['widthMm', t('inventory.qrFrameWidth')],
        ['heightMm', t('inventory.qrFrameHeight')],
        ['paddingMm', t('inventory.qrFramePadding')],
        ['qrSizeMm', t('inventory.qrFrameQrSize')],
        ['idFontMm', t('inventory.qrFrameTextSize')],
        ['offsetXMm', t('inventory.qrFrameMoveX')],
        ['offsetYMm', t('inventory.qrFrameMoveY')],
      ] as Array<[keyof QrLabelFrame, string]>,
    [t]
  );

  const updateDraft = (key: keyof QrLabelFrame, value: string) => {
    setDraft((current) => ({ ...current, [key]: value }));
    setMessage(null);
  };

  const persistFrame = () => {
    const saved = saveQrLabelFrame(draftToFrame(draft));
    setDraft(frameToDraft(saved));
    setMessage(t('inventory.qrFrameSaved'));
    return saved;
  };

  const handlePrint = () => {
    if (labels.length === 0) return;
    persistFrame();
    preparePrintedLabel();
    const printed = openPrintedLabels(labels);
    if (!printed) {
      setMessage(t('errors.allowPopups'));
      return;
    }
    setOpen(false);
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: preview.offsetXMm,
      originY: preview.offsetYMm,
    };
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const nextX = clampQrLabelFrameValue(
      'offsetXMm',
      drag.originX + (event.clientX - drag.startX) / PREVIEW_PX_PER_MM
    );
    const nextY = clampQrLabelFrameValue(
      'offsetYMm',
      drag.originY + (event.clientY - drag.startY) / PREVIEW_PX_PER_MM
    );
    setDraft((current) => ({
      ...current,
      offsetXMm: String(nextX),
      offsetYMm: String(nextY),
    }));
  };

  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId === event.pointerId) dragRef.current = null;
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/70 p-4 sm:items-center">
      <div
        className="flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-3xl bg-white shadow-2xl"
        role="dialog"
        aria-modal="true"
        aria-label={t('inventory.qrFrameTitle')}
      >
        <div className="flex items-start justify-between gap-3 p-4 pb-2">
          <div>
            <h3 className="text-lg font-semibold text-black">{t('inventory.qrFrameTitle')}</h3>
            <p className="mt-1 text-sm text-gray-500">{t('inventory.qrFrameHint')}</p>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded-xl border border-gray-200 px-3 py-2 text-sm font-semibold text-gray-700"
          >
            {t('common.close')}
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-3">
        <div className="mt-2 flex justify-center rounded-2xl bg-gray-100 p-3">
          <div
            className="relative overflow-hidden border-2 border-dashed border-black bg-white"
            style={{ width: previewWidth, height: previewHeight }}
          >
            <div
              className="flex h-full w-full cursor-move touch-none flex-col items-center justify-center"
              style={{
                padding: `${preview.paddingMm * PREVIEW_PX_PER_MM}px`,
                transform: `translate(${preview.offsetXMm * PREVIEW_PX_PER_MM}px, ${preview.offsetYMm * PREVIEW_PX_PER_MM}px)`,
              }}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
            >
              {activeLabel ? (
                <img
                  src={activeLabel.qrDataUrl}
                  alt={activeLabel.itemId}
                  draggable={false}
                  style={{
                    width: preview.qrSizeMm * PREVIEW_PX_PER_MM,
                    height: preview.qrSizeMm * PREVIEW_PX_PER_MM,
                    imageRendering: 'pixelated',
                  }}
                />
              ) : (
                <div
                  className="bg-black"
                  style={{
                    width: preview.qrSizeMm * PREVIEW_PX_PER_MM,
                    height: preview.qrSizeMm * PREVIEW_PX_PER_MM,
                  }}
                />
              )}
              <div
                className="mt-1 text-center font-bold leading-tight text-black"
                style={{
                  fontSize: `${Math.max(preview.idFontMm * PREVIEW_PX_PER_MM, 8)}px`,
                  maxWidth: `${Math.max(preview.widthMm - preview.paddingMm * 2, 8) * PREVIEW_PX_PER_MM}px`,
                  wordBreak: 'break-all',
                }}
              >
                {activeLabel?.itemId ?? t('inventory.qrFramePreviewId')}
              </div>
            </div>
          </div>
        </div>
        <p className="mt-2 text-center text-xs text-gray-500">{t('inventory.qrFrameDragHint')}</p>
        {labels.length > 1 ? (
          <p className="mt-1 text-center text-xs text-gray-500">
            {t('inventory.qrFrameMultiHint', { count: labels.length })}
          </p>
        ) : null}

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {fields.map(([key, label]) => (
            <label key={key} className="text-sm font-medium text-gray-700">
              {label}
              <input
                type="text"
                inputMode="decimal"
                value={draft[key]}
                onChange={(event) => updateDraft(key, event.target.value)}
                className="mt-1 w-full rounded-xl border border-gray-300 px-3 py-2 text-sm"
              />
            </label>
          ))}
        </div>

        {message ? <p className="mt-3 text-sm text-green-700">{message}</p> : null}
        </div>

        <div className="flex flex-wrap gap-2 border-t border-gray-200 p-4">
          <button
            type="button"
            className="rounded-xl border border-gray-300 px-4 py-2 text-sm font-semibold text-gray-700"
            onClick={() => {
              setDraft(frameToDraft(DEFAULT_QR_LABEL_FRAME));
              setMessage(null);
            }}
          >
            {t('inventory.qrFrameReset')}
          </button>
          <button
            type="button"
            className="rounded-xl border border-gray-300 px-4 py-2 text-sm font-semibold text-gray-700"
            onClick={() => persistFrame()}
          >
            {t('inventory.qrFrameSave')}
          </button>
          {labels.length > 0 ? (
            <button
              type="button"
              className="rounded-xl bg-black px-4 py-2 text-sm font-semibold text-white"
              onClick={handlePrint}
            >
              {t('inventory.qrFramePrint')}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
