import { BrowserQRCodeReader } from '@zxing/browser';
import { DecodeHintType } from '@zxing/library';

const hints = new Map<DecodeHintType, unknown>([[DecodeHintType.TRY_HARDER, true]]);

type Region = { x: number; y: number; width: number; height: number };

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

function drawRegion(bitmap: ImageBitmap, region: Region, maxSide: number): HTMLCanvasElement {
  const scale = Math.min(1, maxSide / Math.max(region.width, region.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(region.width * scale));
  canvas.height = Math.max(1, Math.round(region.height * scale));
  const context = canvas.getContext('2d');
  context?.drawImage(
    bitmap,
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

function rotateCanvas(source: HTMLCanvasElement, quarterTurns: number): HTMLCanvasElement {
  const turns = ((quarterTurns % 4) + 4) % 4;
  const canvas = document.createElement('canvas');
  const swap = turns % 2 === 1;
  canvas.width = swap ? source.height : source.width;
  canvas.height = swap ? source.width : source.height;
  const context = canvas.getContext('2d');
  if (!context) return canvas;
  context.translate(canvas.width / 2, canvas.height / 2);
  context.rotate((turns * Math.PI) / 2);
  context.drawImage(source, -source.width / 2, -source.height / 2);
  return canvas;
}

function stretchContrast(source: HTMLCanvasElement): HTMLCanvasElement {
  const sourceContext = source.getContext('2d');
  const canvas = document.createElement('canvas');
  canvas.width = source.width;
  canvas.height = source.height;
  const context = canvas.getContext('2d');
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
    const value = Math.max(0, Math.min(255, Math.round(((tone - min) / span) * 255)));
    data[index] = value;
    data[index + 1] = value;
    data[index + 2] = value;
  }
  context.putImageData(image, 0, 0);
  return canvas;
}

function textFromCanvas(reader: BrowserQRCodeReader, canvas: HTMLCanvasElement): string | null {
  try {
    const text = reader.decodeFromCanvas(canvas).getText().trim();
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

/** Read a QR from a phone photo of a printed label. */
export async function readQrFromPhoto(file: Blob): Promise<string | null> {
  const bitmap = await loadBitmap(file);
  try {
    const native = detector();
    const direct = await textFromDetector(bitmap, native);
    if (direct) return direct;

    const reader = new BrowserQRCodeReader(hints);
    const width = bitmap.width;
    const height = bitmap.height;
    const regions: Region[] = [
      { x: 0, y: 0, width, height },
      { x: width * 0.12, y: height * 0.08, width: width * 0.76, height: height * 0.76 },
      { x: 0, y: 0, width, height: height * 0.65 },
      { x: 0, y: 0, width: width * 0.65, height },
    ];

    for (const maxSide of [1400, 900, 2000]) {
      for (const region of regions) {
        const canvas = drawRegion(bitmap, region, maxSide);
        const found = textFromCanvas(reader, canvas) ?? (await textFromDetector(canvas, native));
        if (found) return found;
      }
    }

    const windowSide = Math.round(Math.min(width, height) * 0.5);
    const origins = [0.5, 0, 1];
    for (const yOrigin of origins) {
      for (const xOrigin of origins) {
        const region = {
          x: Math.max(0, Math.round((width - windowSide) * xOrigin)),
          y: Math.max(0, Math.round((height - windowSide) * yOrigin)),
          width: Math.min(windowSide, width),
          height: Math.min(windowSide, height),
        };
        const canvas = drawRegion(bitmap, region, 1100);
        const found = textFromCanvas(reader, canvas) ?? (await textFromDetector(canvas, native));
        if (found) return found;
      }
    }

    const full = drawRegion(bitmap, { x: 0, y: 0, width, height }, 1000);
    const boosted = stretchContrast(full);
    const boostedText = textFromCanvas(reader, boosted);
    if (boostedText) return boostedText;

    for (const turns of [1, 3, 2]) {
      const turned = rotateCanvas(full, turns);
      const found = textFromCanvas(reader, turned) ?? (await textFromDetector(turned, native));
      if (found) return found;
    }
    return null;
  } finally {
    bitmap.close();
  }
}
