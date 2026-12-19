import { Router, Request, Response } from 'express';
import { authenticate } from '../middleware/authenticate';
import { prisma } from '../lib/prisma';
import {
  isTailorCallOpen,
  listRecentTailorCalls,
  markTailorCallHandled,
  recordTailorCall,
  tailorCallsForViewer,
} from '../lib/tailorCall';
import { startTailorCallRinging, stopTailorCallRinging } from '../lib/tailorCallRing';
import { persistOpenTailorCalls } from '../lib/tailorCallStore';
import { tailorHasAcceptedCall } from '../lib/tailorCallConsent';

const router = Router();

router.use(authenticate);

router.get('/latest', async (req: Request, res: Response) => {
  const viewer = await prisma.employee.findUnique({
    where: { id: req.user!.userId },
    select: { isTailor: true, isActive: true, deletedAt: true },
  });
  const viewerIsTailor = Boolean(viewer?.isTailor && viewer.isActive && !viewer.deletedAt);
  const accepted = viewerIsTailor ? await tailorHasAcceptedCall(req.user!.userId) : false;
  return res.status(200).json({
    calls: tailorCallsForViewer(listRecentTailorCalls(), viewerIsTailor, accepted),
  });
});

router.post('/:id/respond', async (req: Request, res: Response) => {
  const viewer = await prisma.employee.findUnique({
    where: { id: req.user!.userId },
    select: { isTailor: true, isActive: true, deletedAt: true },
  });
  if (!viewer?.isTailor || !viewer.isActive || viewer.deletedAt) {
    return res.status(403).json({ error: 'Only a tailor can answer this call' });
  }
  if (!(await tailorHasAcceptedCall(req.user!.userId))) {
    return res.status(403).json({ error: 'Accept incoming calls before answering' });
  }

  const callId = String(req.params.id || '').trim();
  if (!callId || !isTailorCallOpen(callId)) {
    return res.status(404).json({ error: 'Call not found' });
  }

  markTailorCallHandled(callId);
  stopTailorCallRinging(callId);
  await persistOpenTailorCalls().catch((error) => {
    console.error('Failed to save the answered tailor call', error);
  });
  return res.status(200).json({ ok: true });
});

router.post('/', async (req: Request, res: Response) => {
  try {
    const branchId = typeof req.body?.branchId === 'string' ? req.body.branchId.trim() : '';
    const saleId = typeof req.body?.saleId === 'string' ? req.body.saleId.trim() : '';
    if (!branchId) {
      return res.status(400).json({ error: 'branchId is required' });
    }

    const branch = await prisma.branch.findFirst({
      where: { id: branchId, isActive: true, deletedAt: null },
      select: { id: true },
    });
    if (!branch) {
      return res.status(400).json({ error: 'Branch not found' });
    }

    if (saleId) {
      const sale = await prisma.sale.findFirst({
        where: { id: saleId, branchId },
        select: { id: true },
      });
      if (!sale) {
        return res.status(400).json({ error: 'Sale not found' });
      }
    }

    const employee = await prisma.employee.findUnique({
      where: { id: req.user!.userId },
      select: { name: true, email: true },
    });

    const call = recordTailorCall({
      branchId,
      saleId: saleId || null,
      calledById: req.user!.userId,
      calledByName: employee?.name || employee?.email || 'Sales',
    });
    const tailorCount = await prisma.employee.count({
      where: { isTailor: true, isActive: true, deletedAt: null },
    });
    await persistOpenTailorCalls().catch((error) => {
      console.error('Failed to save the open tailor call', error);
    });
    startTailorCallRinging(call);

    return res.status(201).json({ call, tailorCount });
  } catch (error: any) {
    return res.status(400).json({ error: error.message || 'Failed to call the tailor' });
  }
});

export default router;
