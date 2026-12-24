import { Router, Request, Response } from 'express';
import { authenticate } from '../middleware/authenticate';
import {
  approveDeviceSignIn,
  listPendingDeviceSignIns,
  listSignedInDevices,
  rejectDeviceSignIn,
  removeSignedInDevice,
} from '../lib/deviceSignIn';

const router = Router();

router.use(authenticate);
router.use((req, res, next) => {
  if (req.user?.role !== 'ADMIN') {
    res.status(403).json({ error: 'Only the system admin can manage devices' });
    return;
  }
  next();
});

router.get('/pending', async (_req: Request, res: Response) => {
  try {
    const requests = await listPendingDeviceSignIns();
    return res.status(200).json({ requests });
  } catch (error: any) {
    return res.status(500).json({ error: error.message || 'Failed to list sign-in requests' });
  }
});

router.get('/devices', async (_req: Request, res: Response) => {
  try {
    const devices = await listSignedInDevices();
    return res.status(200).json({ devices });
  } catch (error: any) {
    return res.status(500).json({ error: error.message || 'Failed to list signed-in devices' });
  }
});

router.post('/devices/:id/remove', async (req: Request, res: Response) => {
  try {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    await removeSignedInDevice({ id, removedById: req.user!.userId });
    return res.status(200).json({ message: 'Device removed. That account must be approved again to enter.' });
  } catch (error: any) {
    const status = error.message === 'Device not found' ? 404 : 400;
    return res.status(status).json({ error: error.message || 'Failed to remove device' });
  }
});

router.post('/:id/approve', async (req: Request, res: Response) => {
  try {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const request = await approveDeviceSignIn(id, req.user!.userId);
    return res.status(200).json({ message: 'Device sign-in approved', request });
  } catch (error: any) {
    const status = error.message === 'Pending sign-in request not found' ? 404 : 400;
    return res.status(status).json({ error: error.message || 'Failed to approve sign-in' });
  }
});

router.post('/:id/reject', async (req: Request, res: Response) => {
  try {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    await rejectDeviceSignIn(id, req.user!.userId);
    return res.status(200).json({ message: 'Device sign-in rejected' });
  } catch (error: any) {
    const status = error.message === 'Pending sign-in request not found' ? 404 : 400;
    return res.status(status).json({ error: error.message || 'Failed to reject sign-in' });
  }
});

export default router;
