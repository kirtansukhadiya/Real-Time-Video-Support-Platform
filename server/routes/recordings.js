import { Router } from 'express';
import Session from '../models/Session.js';
import { authMiddleware, roleGuard } from '../middleware/auth.js';

const router = Router();

// GET /api/recordings — List sessions with recordings
router.get('/', authMiddleware, async (req, res) => {
  try {
    const filter = { recordingStatus: 'ready' };
    if (req.user.role !== 'admin') {
      filter.agentId = req.user._id;
    }

    const sessions = await Session.find(filter)
      .sort({ endedAt: -1 })
      .select('sessionId title recordingUrl recordingStatus endedAt participants');

    res.json(sessions);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch recordings' });
  }
});

export default router;
