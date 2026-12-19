import { Router, Request, Response } from 'express';
import { authenticate } from '../middleware/authenticate';
import {
  canViewAttendanceTablet,
  getOrCreateDailyAttendanceQr,
  listAttendanceRecords,
  recordAttendanceCheckIn,
  recordAttendanceCheckOut,
  hasOpenCheckIn,
  parseCheckoutQrValue,
  readAttendancePhoto,
} from '../lib/attendance';
import { handOffQueueIfCurrent } from '../lib/greetingQueue';

const router = Router();

router.use(authenticate);

router.get('/qr', async (req: Request, res: Response) => {
  try {
    const allowed = await canViewAttendanceTablet(req.user!.userId, req.user!.role);
    if (!allowed) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    const branchId = typeof req.query.branchId === 'string' ? req.query.branchId.trim() : '';
    if (!branchId) {
      return res.status(400).json({ error: 'branchId is required' });
    }

    const qr = await getOrCreateDailyAttendanceQr(branchId);
    return res.status(200).json({ qr });
  } catch (error: any) {
    return res.status(400).json({ error: error.message || 'Failed to load attendance QR' });
  }
});

router.post('/check-in', async (req: Request, res: Response) => {
  try {
    const qrValue =
      typeof req.body?.qrValue === 'string'
        ? req.body.qrValue
        : typeof req.body?.code === 'string'
          ? req.body.code
          : '';

    if (!qrValue.trim()) {
      return res.status(400).json({ error: 'qrValue is required' });
    }

    const result = await recordAttendanceCheckIn({
      employeeId: req.user!.userId,
      employeeRole: req.user!.role,
      qrValue,
      photo: req.body?.photo,
    });

    return res.status(200).json(result);
  } catch (error: any) {
    return res.status(400).json({ error: error.message || 'Check-in failed' });
  }
});

router.post('/check-out', async (req: Request, res: Response) => {
  try {
    const qrValue = typeof req.body?.qrValue === 'string' ? req.body.qrValue : '';
    if (!qrValue.trim()) {
      return res.status(400).json({ error: 'qrValue is required' });
    }

    readAttendancePhoto(req.body?.photo);
    const parsed = parseCheckoutQrValue(qrValue);
    if (parsed && (await hasOpenCheckIn(req.user!.userId, qrValue))) {
      await handOffQueueIfCurrent(parsed.branchId, req.user!.userId);
    }

    const result = await recordAttendanceCheckOut({
      employeeId: req.user!.userId,
      qrValue,
      photo: req.body?.photo,
    });

    return res.status(200).json(result);
  } catch (error: any) {
    return res.status(400).json({ error: error.message || 'Check-out failed' });
  }
});

router.get('/records', async (req: Request, res: Response) => {
  try {
    const branchId = typeof req.query.branchId === 'string' ? req.query.branchId.trim() : undefined;
    const attendanceDay =
      typeof req.query.attendanceDay === 'string' ? req.query.attendanceDay.trim() : undefined;
    const employeeId =
      typeof req.query.employeeId === 'string' ? req.query.employeeId.trim() : undefined;

    const canViewBranchTablet = await canViewAttendanceTablet(req.user!.userId, req.user!.role);
    const records = await listAttendanceRecords({
      viewerId: req.user!.userId,
      viewerRole: req.user!.role,
      branchId,
      attendanceDay,
      employeeId,
      canViewBranchTablet,
    });

    return res.status(200).json({ records });
  } catch (error: any) {
    return res.status(400).json({ error: error.message || 'Failed to list attendance records' });
  }
});

export default router;
