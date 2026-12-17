import fs from 'fs';
import { Router, Request, Response } from 'express';
import { authenticate, requireRole } from '../middleware/authenticate';
import { roleHasFullAccess } from '../lib/employeeSections';
import { WorkFlowError } from '../lib/branchWorkFlow';
import {
  acceptAfterWorkPhotos,
  acceptBeforeWorkPhotos,
  cutAssignedRoll,
  assignBranchWorks,
  countBranchWorks,
  createBranchWork,
  finishBranchWork,
  getWorkPhotoPath,
  listBranchWorks,
  removeBranchWork,
  revokeCompletedWork,
  saveAfterPhoto,
  saveBeforePhoto,
  sendWorkBackForChange,
  setWorkTimer,
  takeBranchWork,
  updateBranchWorkMinutes,
} from '../lib/branchWorks';

const router = Router();

router.use(authenticate);

function sendError(res: Response, error: unknown) {
  if (error instanceof WorkFlowError) {
    const status =
      error.code === 'WORK_NOT_FOUND' || error.code === 'BRANCH_NOT_FOUND' || error.code === 'PHOTO_MISSING'
        ? 404
        : 400;
    return res.status(status).json({ error: error.message, code: error.code });
  }
  const message = error instanceof Error ? error.message : 'Failed';
  return res.status(500).json({ error: message });
}

router.get('/open-count', async (req: Request, res: Response) => {
  try {
    const counts = await countBranchWorks(req.user!.userId);
    return res.status(200).json(counts);
  } catch (error) {
    return sendError(res, error);
  }
});

router.get('/', async (req: Request, res: Response) => {
  try {
    const manager = roleHasFullAccess(req.user!.role);
    const requested = typeof req.query.scope === 'string' ? req.query.scope : manager ? 'all' : 'open';
    if (!manager && (requested === 'all' || requested === 'listed')) {
      return res.status(403).json({ error: 'Forbidden', code: 'FORBIDDEN' });
    }
    if (
      requested !== 'listed' &&
      requested !== 'open' &&
      requested !== 'mine' &&
      requested !== 'all' &&
      requested !== 'completed'
    ) {
      return res.status(400).json({ error: 'Unknown scope', code: 'BAD_SCOPE' });
    }
    const branch = typeof req.query.branch === 'string' ? req.query.branch : undefined;
    const works = await listBranchWorks({
      branch,
      scope: requested,
      userId: req.user!.userId,
    });
    return res.status(200).json({ works });
  } catch (error) {
    return sendError(res, error);
  }
});

router.post('/', requireRole('ADMIN', 'MANAGER'), async (req: Request, res: Response) => {
  try {
    const work = await createBranchWork({
      branch: String(req.body?.branch || ''),
      title: String(req.body?.title || ''),
      note: typeof req.body?.note === 'string' ? req.body.note : '',
      requirement: req.body?.requirement === 'optional' ? 'optional' : 'required',
      minutes: Number(req.body?.minutes),
    });
    return res.status(201).json({ work });
  } catch (error) {
    return sendError(res, error);
  }
});

router.post('/assign', requireRole('ADMIN', 'MANAGER'), async (req: Request, res: Response) => {
  try {
    const workIds = Array.isArray(req.body?.workIds) ? req.body.workIds.map(String) : [];
    const works = await assignBranchWorks({
      branch: String(req.body?.branch || ''),
      workIds,
      all: req.body?.all === true,
    });
    return res.status(200).json({ works });
  } catch (error) {
    return sendError(res, error);
  }
});

router.delete('/:id', requireRole('ADMIN', 'MANAGER'), async (req: Request, res: Response) => {
  try {
    const work = await removeBranchWork(String(req.params.id));
    return res.status(200).json({ work });
  } catch (error) {
    return sendError(res, error);
  }
});

router.post('/:id/minutes', requireRole('ADMIN', 'MANAGER'), async (req: Request, res: Response) => {
  try {
    const work = await updateBranchWorkMinutes(String(req.params.id), Number(req.body?.minutes));
    return res.status(200).json({ work });
  } catch (error) {
    return sendError(res, error);
  }
});

router.post('/:id/take', async (req: Request, res: Response) => {
  try {
    const work = await takeBranchWork(String(req.params.id), req.user!.userId);
    return res.status(200).json({ work });
  } catch (error) {
    return sendError(res, error);
  }
});

router.post('/:id/before-photo', async (req: Request, res: Response) => {
  try {
    const work = await saveBeforePhoto(
      String(req.params.id),
      req.user!.userId,
      String(req.body?.imageBase64 || '')
    );
    return res.status(200).json({ work });
  } catch (error) {
    return sendError(res, error);
  }
});

router.post('/:id/before-accept', async (req: Request, res: Response) => {
  try {
    const work = await acceptBeforeWorkPhotos(String(req.params.id), req.user!.userId);
    return res.status(200).json({ work });
  } catch (error) {
    return sendError(res, error);
  }
});

router.post('/:id/timer', async (req: Request, res: Response) => {
  try {
    const action = req.body?.action === 'pause' ? 'pause' : req.body?.action === 'play' ? 'play' : null;
    if (!action) {
      return res.status(400).json({ error: 'Unknown timer action', code: 'TIMER_ACTION' });
    }
    const work = await setWorkTimer(String(req.params.id), req.user!.userId, action);
    return res.status(200).json({ work });
  } catch (error) {
    return sendError(res, error);
  }
});

router.post('/:id/done', async (req: Request, res: Response) => {
  try {
    const work = await finishBranchWork(String(req.params.id), req.user!.userId);
    return res.status(200).json({ work });
  } catch (error) {
    return sendError(res, error);
  }
});

router.post('/:id/roll-cut', async (req: Request, res: Response) => {
  try {
    const result = await cutAssignedRoll(
      String(req.params.id),
      req.user!.userId,
      String(req.body?.rollId || ''),
      Number(req.body?.cutMeters)
    );
    return res.status(200).json(result);
  } catch (error) {
    return sendError(res, error);
  }
});

router.post('/:id/after-photo', async (req: Request, res: Response) => {
  try {
    const work = await saveAfterPhoto(
      String(req.params.id),
      req.user!.userId,
      String(req.body?.imageBase64 || '')
    );
    return res.status(200).json({ work });
  } catch (error) {
    return sendError(res, error);
  }
});

router.post('/:id/change', requireRole('ADMIN', 'MANAGER'), async (req: Request, res: Response) => {
  try {
    const work = await sendWorkBackForChange(String(req.params.id));
    return res.status(200).json({ work });
  } catch (error) {
    return sendError(res, error);
  }
});

router.post('/:id/revoke', requireRole('ADMIN', 'MANAGER'), async (req: Request, res: Response) => {
  try {
    const work = await revokeCompletedWork(String(req.params.id));
    return res.status(200).json({ work });
  } catch (error) {
    return sendError(res, error);
  }
});

router.post('/:id/after-accept', async (req: Request, res: Response) => {
  try {
    const work = await acceptAfterWorkPhotos(String(req.params.id), req.user!.userId);
    return res.status(200).json({ work });
  } catch (error) {
    return sendError(res, error);
  }
});

router.get('/:id/photos/:photoId', async (req: Request, res: Response) => {
  try {
    const filePath = await getWorkPhotoPath(String(req.params.id), String(req.params.photoId));
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Cache-Control', 'private, no-store');
    fs.createReadStream(filePath).pipe(res);
    return;
  } catch (error) {
    return sendError(res, error);
  }
});

export default router;
