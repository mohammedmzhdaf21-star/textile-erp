export type QrLabelFrame = {
  widthMm: number;
  heightMm: number;
  paddingMm: number;
  qrSizeMm: number;
  idFontMm: number;
  offsetXMm: number;
  offsetYMm: number;
};

/** Shop-wide sticker frame. Every printed QR uses these saved values. */
export const DEFAULT_QR_LABEL_FRAME: QrLabelFrame = {
  widthMm: 80,
  heightMm: 90,
  paddingMm: 0,
  qrSizeMm: 70,
  idFontMm: 6,
  offsetXMm: 0.4,
  offsetYMm: 0.7,
};

const FRAME_LIMITS: Record<keyof QrLabelFrame, { min: number; max: number }> = {
  widthMm: { min: 20, max: 80 },
  heightMm: { min: 20, max: 100 },
  paddingMm: { min: 0, max: 10 },
  qrSizeMm: { min: 10, max: 70 },
  idFontMm: { min: 1, max: 6 },
  offsetXMm: { min: -15, max: 15 },
  offsetYMm: { min: -15, max: 15 },
};

const roundMm = (value: number) => Math.round(value * 10) / 10;

export const clampQrLabelFrameValue = (key: keyof QrLabelFrame, value: number) => {
  const limits = FRAME_LIMITS[key];
  if (!Number.isFinite(value)) return DEFAULT_QR_LABEL_FRAME[key];
  return roundMm(Math.min(limits.max, Math.max(limits.min, value)));
};

export const normalizeQrLabelFrame = (input?: Partial<QrLabelFrame> | null): QrLabelFrame => {
  const source = input ?? {};
  return {
    widthMm: clampQrLabelFrameValue('widthMm', Number(source.widthMm ?? DEFAULT_QR_LABEL_FRAME.widthMm)),
    heightMm: clampQrLabelFrameValue('heightMm', Number(source.heightMm ?? DEFAULT_QR_LABEL_FRAME.heightMm)),
    paddingMm: clampQrLabelFrameValue('paddingMm', Number(source.paddingMm ?? DEFAULT_QR_LABEL_FRAME.paddingMm)),
    qrSizeMm: clampQrLabelFrameValue('qrSizeMm', Number(source.qrSizeMm ?? DEFAULT_QR_LABEL_FRAME.qrSizeMm)),
    idFontMm: clampQrLabelFrameValue('idFontMm', Number(source.idFontMm ?? DEFAULT_QR_LABEL_FRAME.idFontMm)),
    offsetXMm: clampQrLabelFrameValue('offsetXMm', Number(source.offsetXMm ?? DEFAULT_QR_LABEL_FRAME.offsetXMm)),
    offsetYMm: clampQrLabelFrameValue('offsetYMm', Number(source.offsetYMm ?? DEFAULT_QR_LABEL_FRAME.offsetYMm)),
  };
};

export const loadQrLabelFrame = (): QrLabelFrame => ({ ...DEFAULT_QR_LABEL_FRAME });

export const qrLabelFrameToCss = (frame: QrLabelFrame) => {
  const next = normalizeQrLabelFrame(frame);
  return {
    page: `@page { size: ${next.widthMm}mm ${next.heightMm}mm; margin: 0; }`,
    label: `width: ${next.widthMm}mm; height: ${next.heightMm}mm; padding: ${next.paddingMm}mm;`,
    inner: `transform: translate(${next.offsetXMm}mm, ${next.offsetYMm}mm);`,
    qr: `width: ${next.qrSizeMm}mm; height: ${next.qrSizeMm}mm;`,
    id: `font-size: ${next.idFontMm}mm; max-width: ${Math.max(next.widthMm - next.paddingMm * 2, 8)}mm;`,
  };
};
