import { Router, Request, Response } from 'express';
import { authenticate, requireRole } from '../middleware/authenticate';
import { prisma } from '../lib/prisma';
import {
  deletePushSubscription,
  getVapidKeys,
  parsePushSubscription,
  savePushSubscription,
} from '../lib/webPush';
import { acceptTailorCall, tailorHasAcceptedCall } from '../lib/tailorCallConsent';
import { getTailorCallSound, parseTailorCallSound, saveTailorCallSound, TAILOR_CALL_SOUNDS } from '../lib/tailorCallSound';

const router = Router();

router.use(authenticate);

router.get('/sound', async (_req: Request, res: Response) => {
  try {
    const sound = await getTailorCallSound();
    return res.status(200).json({ sound, sounds: TAILOR_CALL_SOUNDS });
  } catch (error: any) {
    return res.status(500).json({ error: error.message || 'Failed to load the tailor call sound' });
  }
});

router.put('/sound', requireRole('ADMIN', 'MANAGER', 'OWNER'), async (req: Request, res: Response) => {
  try {
    const sound = parseTailorCallSound(req.body?.sound);
    if (!sound) {
      return res.status(400).json({ error: 'Choose one of the tailor call sounds' });
    }
    await saveTailorCallSound(sound, req.user!.userId);
    return res.status(200).json({ sound, message: 'Tailor call sound saved' });
  } catch (error: any) {
    return res.status(400).json({ error: error.message || 'Failed to save the tailor call sound' });
  }
});

router.get('/call-consent', async (req: Request, res: Response) => {
  try {
    const accepted = await tailorHasAcceptedCall(req.user!.userId);
    return res.status(200).json({ accepted });
  } catch (error: any) {
    return res.status(500).json({ error: error.message || 'Failed to load the call acceptance' });
  }
});

router.post('/call-consent', async (req: Request, res: Response) => {
  try {
    const viewer = await prisma.employee.findUnique({
      where: { id: req.user!.userId },
      select: { isTailor: true, isActive: true, deletedAt: true },
    });
    if (!viewer?.isTailor || !viewer.isActive || viewer.deletedAt) {
      return res.status(403).json({ error: 'Only a tailor can accept incoming calls' });
    }
    await acceptTailorCall(req.user!.userId);
    return res.status(200).json({ accepted: true });
  } catch (error: any) {
    return res.status(400).json({ error: error.message || 'Failed to accept incoming calls' });
  }
});

router.get('/public-key', async (_req: Request, res: Response) => {
  try {
    const keys = await getVapidKeys();
    return res.status(200).json({ publicKey: keys.publicKey });
  } catch (error: any) {
    return res.status(500).json({ error: error.message || 'Failed to load the notification key' });
  }
});

router.post('/subscribe', async (req: Request, res: Response) => {
  try {
    const parsed = parsePushSubscription(req.body);
    if (!parsed) {
      return res.status(400).json({ error: 'A valid push subscription is required' });
    }
    await savePushSubscription({
      employeeId: req.user!.userId,
      ...parsed,
      userAgent: req.get('user-agent') || null,
    });
    return res.status(201).json({ message: 'Notifications enabled on this phone' });
  } catch (error: any) {
    return res.status(400).json({ error: error.message || 'Failed to save the notification subscription' });
  }
});

router.post('/unsubscribe', async (req: Request, res: Response) => {
  try {
    const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint.trim() : '';
    if (!endpoint) {
      return res.status(400).json({ error: 'endpoint is required' });
    }
    await deletePushSubscription(req.user!.userId, endpoint);
    return res.status(200).json({ message: 'Notifications turned off on this phone' });
  } catch (error: any) {
    return res.status(400).json({ error: error.message || 'Failed to remove the notification subscription' });
  }
});

export default router;
