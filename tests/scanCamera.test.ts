import test from 'node:test';
import assert from 'node:assert/strict';
import {
  backCameraConstraints,
  plainCameraConstraints,
  requestScanCamera,
  scanCameraMessageKey,
} from '../frontend/src/lib/qrScan';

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

test('opens any camera first, then switches to the back camera', async () => {
  const calls: MediaStreamConstraints[] = [];
  const plain = { id: 'plain', getTracks: () => [{ stop() {} }] } as MediaStream;
  const back = { id: 'back', getTracks: () => [] } as MediaStream;
  const result = await requestScanCamera(async (constraints) => {
    calls.push(constraints);
    return calls.length === 1 ? plain : back;
  });
  assert.equal(result, back);
  assert.deepEqual(calls[0], plainCameraConstraints);
  assert.deepEqual(calls[1], backCameraConstraints);
});

test('keeps a camera when the back camera cannot start', async () => {
  const calls: MediaStreamConstraints[] = [];
  const plain = { id: 'plain', getTracks: () => [{ stop() {} }] } as MediaStream;
  const again = { id: 'again', getTracks: () => [] } as MediaStream;
  const result = await requestScanCamera(async (constraints) => {
    calls.push(constraints);
    if (calls.length === 2) {
      const error = new Error('blocked facing mode');
      error.name = 'NotAllowedError';
      throw error;
    }
    return calls.length === 1 ? plain : again;
  });
  assert.equal(result, again);
  assert.equal(calls.length, 3);
  assert.deepEqual(calls[0], plainCameraConstraints);
  assert.deepEqual(calls[2], plainCameraConstraints);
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
