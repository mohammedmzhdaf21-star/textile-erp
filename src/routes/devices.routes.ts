import { Router, Request, Response } from 'express';
import { authenticate } from '../middleware/authenticate';
import { pushSignal, readInbox, registerDevice } from '../lib/deviceMailbox';

const router = Router();

router.use(authenticate);

router.post('/hello', (req: Request, res: Response) => {
  const deviceId = typeof req.body?.deviceId === 'string' ? req.body.deviceId.trim() : '';
  if (!deviceId || deviceId.length > 80) {
    res.status(400).json({ error: 'DEVICE_REQUIRED' });
    return;
  }
  res.status(200).json({ peers: registerDevice(deviceId, req.user!.userId) });
});

router.post('/signal', (req: Request, res: Response) => {
  const deviceId = typeof req.body?.deviceId === 'string' ? req.body.deviceId.trim() : '';
  const to = typeof req.body?.to === 'string' ? req.body.to.trim() : '';
  const kind = typeof req.body?.kind === 'string' ? req.body.kind : '';
  if (!deviceId || !to || deviceId.length > 80 || to.length > 80) {
    res.status(400).json({ error: 'SIGNAL_REQUIRED' });
    return;
  }
  const id = pushSignal({ from: deviceId, to, kind, data: req.body?.data ?? null });
  if (!id) {
    res.status(400).json({ error: 'SIGNAL_REJECTED' });
    return;
  }
  res.status(200).json({ ok: true, id });
});

router.get('/inbox', (req: Request, res: Response) => {
  const deviceId = typeof req.query.deviceId === 'string' ? req.query.deviceId.trim() : '';
  const after = Number(req.query.after || 0);
  if (!deviceId || deviceId.length > 80) {
    res.status(400).json({ error: 'DEVICE_REQUIRED' });
    return;
  }
  res.status(200).json({ signals: readInbox(deviceId, Number.isFinite(after) ? after : 0) });
});

export default router;
