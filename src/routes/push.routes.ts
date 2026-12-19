import { Router, Request, Response } from 'express';
import { authenticate } from '../middleware/authenticate';
import {
  deletePushSubscription,
  getVapidKeys,
  parsePushSubscription,
  savePushSubscription,
} from '../lib/webPush';

const router = Router();

router.use(authenticate);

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
