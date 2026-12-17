import { BrowserQRCodeReader } from '@zxing/browser';
import { DecodeHintType } from '@zxing/library';

const hints = new Map<DecodeHintType, unknown>([[DecodeHintType.TRY_HARDER, true]]);

type Region = { x: number; y: number; width: number; height: number };

type Frame = {
  source: CanvasImageSource;
  width: number;
  height: number;
};

type QrDetector = {
  detect: (source: CanvasImageSource) => Promise<Array<{ rawValue?: string }>>;
};

function detector(): QrDetector | null {
  const available = (globalThis as { BarcodeDetector?: new (options?: { formats?: string[] }) => QrDetector })
    .BarcodeDetector;
  if (!available) return null;
  try {
    return new available({ formats: ['qr_code'] });
  } catch {
    return null;
  }
}

async function loadBitmap(file: Blob): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    const url = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      return await createImageBitmap(image);
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

function drawRegion(frame: Frame, region: Region, maxSide: number): HTMLCanvasElement {
  const longSide = Math.max(region.width, region.height);
  const scale = longSide < 900 ? 900 / longSide : Math.min(1, maxSide / longSide);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(region.width * scale));
  canvas.height = Math.max(1, Math.round(region.height * scale));
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context?.drawImage(
    frame.source,
    region.x,
    region.y,
    region.width,
    region.height,
    0,
    0,
    canvas.width,
    canvas.height
  );
  return canvas;
}

function rotateFrame(frame: Frame, quarterTurns: number): Frame {
  const turns = ((quarterTurns % 4) + 4) % 4;
  if (turns === 0) return frame;
  const swap = turns % 2 === 1;
  const canvas = document.createElement('canvas');
  canvas.width = swap ? frame.height : frame.width;
  canvas.height = swap ? frame.width : frame.height;
  const context = canvas.getContext('2d');
  if (!context) return { source: canvas, width: canvas.width, height: canvas.height };
  context.translate(canvas.width / 2, canvas.height / 2);
  context.rotate((turns * Math.PI) / 2);
  context.drawImage(frame.source, -frame.width / 2, -frame.height / 2);
  return { source: canvas, width: canvas.width, height: canvas.height };
}

function grayVariant(source: HTMLCanvasElement, mode: 'contrast' | 'invert'): HTMLCanvasElement {
  const sourceContext = source.getContext('2d', { willReadFrequently: true });
  const canvas = document.createElement('canvas');
  canvas.width = source.width;
  canvas.height = source.height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!sourceContext || !context) return source;
  const image = sourceContext.getImageData(0, 0, source.width, source.height);
  const { data } = image;
  let min = 255;
  let max = 0;
  for (let index = 0; index < data.length; index += 16) {
    const tone = (data[index] + data[index + 1] + data[index + 2]) / 3;
    if (tone < min) min = tone;
    if (tone > max) max = tone;
  }
  const span = Math.max(1, max - min);
  for (let index = 0; index < data.length; index += 4) {
    const tone = (data[index] + data[index + 1] + data[index + 2]) / 3;
    let value = Math.max(0, Math.min(255, Math.round(((tone - min) / span) * 255)));
    if (mode === 'invert') value = 255 - value;
    data[index] = value;
    data[index + 1] = value;
    data[index + 2] = value;
  }
  context.putImageData(image, 0, 0);
  return canvas;
}

function textFromCanvas(canvas: HTMLCanvasElement): string | null {
  try {
    const text = new BrowserQRCodeReader(hints).decodeFromCanvas(canvas).getText().trim();
    return text || null;
  } catch {
    return null;
  }
}

async function textFromDetector(source: CanvasImageSource, native: QrDetector | null): Promise<string | null> {
  if (!native) return null;
  try {
    const text = (await native.detect(source))[0]?.rawValue?.trim();
    return text || null;
  } catch {
    return null;
  }
}

function region(width: number, height: number, x: number, y: number, regionWidth: number, regionHeight: number): Region {
  const left = Math.max(0, Math.round(x));
  const top = Math.max(0, Math.round(y));
  return {
    x: left,
    y: top,
    width: Math.max(1, Math.min(width - left, Math.round(regionWidth))),
    height: Math.max(1, Math.min(height - top, Math.round(regionHeight))),
  };
}

function centerRegion(width: number, height: number, fraction: number): Region {
  const regionWidth = width * fraction;
  const regionHeight = height * fraction;
  return region(width, height, (width - regionWidth) / 2, (height - regionHeight) / 2, regionWidth, regionHeight);
}

function tileRegions(width: number, height: number, fraction: number, steps: number): Region[] {
  const tile = Math.min(width, height) * fraction;
  const regions: Region[] = [];
  for (let row = 0; row < steps; row += 1) {
    for (let column = 0; column < steps; column += 1) {
      const across = steps === 1 ? 0 : column / (steps - 1);
      const down = steps === 1 ? 0 : row / (steps - 1);
      regions.push(region(width, height, (width - tile) * across, (height - tile) * down, tile, tile));
    }
  }
  return regions;
}

function searchRegions(width: number, height: number): Region[] {
  return [
    region(width, height, 0, 0, width, height),
    centerRegion(width, height, 0.62),
    centerRegion(width, height, 0.36),
    ...tileRegions(width, height, 0.42, 3),
    ...tileRegions(width, height, 0.24, 3),
    ...tileRegions(width, height, 0.14, 3),
  ];
}

function fittedFrame(frame: Frame, maxSide: number): Frame {
  const longSide = Math.max(frame.width, frame.height);
  if (longSide <= maxSide) return frame;
  const scale = maxSide / longSide;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(frame.width * scale));
  canvas.height = Math.max(1, Math.round(frame.height * scale));
  canvas.getContext('2d')?.drawImage(frame.source, 0, 0, canvas.width, canvas.height);
  return { source: canvas, width: canvas.width, height: canvas.height };
}

async function scanFrame(frame: Frame, native: QrDetector | null, maxSide: number): Promise<string | null> {
  for (const area of searchRegions(frame.width, frame.height)) {
    const canvas = drawRegion(frame, area, maxSide);
    const found = textFromCanvas(canvas) ?? (await textFromDetector(canvas, native));
    if (found) return found;
  }
  return null;
}

/** Read a QR from a phone photo of a printed label. */
export async function readQrFromPhoto(file: Blob): Promise<string | null> {
  const bitmap = await loadBitmap(file);
  try {
    const native = detector();
    const direct = await textFromDetector(bitmap, native);
    if (direct) return direct;

    const frame: Frame = { source: bitmap, width: bitmap.width, height: bitmap.height };
    const upright = await scanFrame(frame, native, 1000);
    if (upright) return upright;

    const center = drawRegion(frame, centerRegion(frame.width, frame.height, 0.62), 1000);
    const contrasted = grayVariant(center, 'contrast');
    const contrastText = textFromCanvas(contrasted) ?? (await textFromDetector(contrasted, native));
    if (contrastText) return contrastText;
    const inverted = grayVariant(center, 'invert');
    const invertText = textFromCanvas(inverted) ?? (await textFromDetector(inverted, native));
    if (invertText) return invertText;

    const rotatable = fittedFrame(frame, 2200);
    for (const turns of [1, 3]) {
      const turned = await scanFrame(rotateFrame(rotatable, turns), native, 1000);
      if (turned) return turned;
    }
    const turned = await scanFrame(rotateFrame(rotatable, 2), native, 1000);
    if (turned) return turned;
    return null;
  } finally {
    bitmap.close();
  }
}
