import test from 'node:test';
import assert from 'node:assert/strict';
import { requestScanCamera, scanCameraConstraints, scanCameraMessageKey } from '../frontend/src/lib/qrScan';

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

test('asks for the camera once, during the tap', async () => {
  const calls: MediaStreamConstraints[] = [];
  const stream = { id: 'cam' } as MediaStream;
  const result = await requestScanCamera((constraints) => {
    calls.push(constraints);
    return Promise.resolve(stream);
  });
  assert.equal(result, stream);
  assert.deepEqual(calls, [scanCameraConstraints]);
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
