import { Router, Request, Response } from 'express';
import { authenticate } from '../middleware/authenticate';
import { prisma } from '../lib/prisma';
import { listRecentTailorCalls, recordTailorCall, tailorCallsForViewer } from '../lib/tailorCall';
import { sendTailorCallPush } from '../lib/webPush';

const router = Router();

router.use(authenticate);

router.get('/latest', async (req: Request, res: Response) => {
  const viewer = await prisma.employee.findUnique({
    where: { id: req.user!.userId },
    select: { isTailor: true, isActive: true, deletedAt: true },
  });
  const viewerIsTailor = Boolean(viewer?.isTailor && viewer.isActive && !viewer.deletedAt);
  return res.status(200).json({
    calls: tailorCallsForViewer(listRecentTailorCalls(), viewerIsTailor),
  });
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
    void sendTailorCallPush(call).catch((error) => {
      console.error('Failed to send tailor call notification', error);
    });

    return res.status(201).json({ call, tailorCount });
  } catch (error: any) {
    return res.status(400).json({ error: error.message || 'Failed to call the tailor' });
  }
});

export default router;
