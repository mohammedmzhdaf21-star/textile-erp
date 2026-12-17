import test from 'node:test';
import assert from 'node:assert/strict';
import { requestScanCamera, scanCameraMessageKey } from '../frontend/src/lib/qrScan';

test('maps the browser permission refusal to the camera-denied message', () => {
  const denied = new Error(
    'The request is not allowed by the user agent or the platform in the current context, possibly because the user denied permission.'
  );
  denied.name = 'NotAllowedError';
  assert.equal(scanCameraMessageKey(denied), 'qrScanner.cameraDenied');
  assert.equal(scanCameraMessageKey({ name: 'SecurityError' }), 'qrScanner.cameraDenied');
  assert.equal(scanCameraMessageKey({ name: 'NotFoundError' }), 'qrScanner.cameraMissing');
  assert.equal(scanCameraMessageKey(new Error('other')), 'qrScanner.cameraError');
});

test('asks for the back camera during the tap and falls back when that camera is missing', async () => {
  const calls: MediaStreamConstraints[] = [];
  const stream = { id: 'cam' } as MediaStream;
  const result = await requestScanCamera(async (constraints) => {
    calls.push(constraints);
    if (calls.length === 1) {
      const error = new Error('overconstrained');
      error.name = 'OverconstrainedError';
      throw error;
    }
    return stream;
  });
  assert.equal(result, stream);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0], { audio: false, video: { facingMode: { ideal: 'environment' } } });
  assert.deepEqual(calls[1], { audio: false, video: true });
});

test('does not ask again after the platform blocks the camera', async () => {
  let calls = 0;
  await assert.rejects(
    requestScanCamera(async () => {
      calls += 1;
      const error = new Error('blocked');
      error.name = 'NotAllowedError';
      throw error;
    }),
    (error: unknown) => error instanceof Error && error.name === 'NotAllowedError'
  );
  assert.equal(calls, 1);
});
