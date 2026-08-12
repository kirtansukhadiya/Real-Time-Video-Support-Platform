import { Router } from 'express';
import Session from '../models/Session.js';
import { authMiddleware, roleGuard } from '../middleware/auth.js';
import { getAllRooms, closeRoom } from '../services/roomManager.js';

const router = Router();

// All admin routes require admin role
router.use(authMiddleware, roleGuard('admin'));

// GET /api/admin/live-sessions — Currently active rooms
router.get('/live-sessions', (req, res) => {
  const rooms = getAllRooms();
  res.json(rooms);
});

// GET /api/admin/stats — Platform metrics
router.get('/stats', async (req, res) => {
  try {
    const totalSessions = await Session.countDocuments();
    const activeSessions = await Session.countDocuments({ status: 'active' });
    const endedSessions = await Session.countDocuments({ status: 'ended' });

    res.json({
      ...global.metrics,
      totalSessions,
      activeSessions,
      endedSessions,
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch stats' });
  }
});

// POST /api/admin/sessions/:sessionId/end — Force end a session
router.post('/sessions/:sessionId/end', async (req, res) => {
  try {
    const session = await Session.findOneAndUpdate(
      { sessionId: req.params.sessionId },
      { status: 'ended', endedAt: new Date() },
      { new: true }
    );

    if (!session) return res.status(404).json({ error: 'Session not found' });

    // Close the mediasoup room
    closeRoom(req.params.sessionId);

    res.json({ message: 'Session ended', session });
  } catch (err) {
    res.status(500).json({ error: 'Failed to end session' });
  }
});

export default router;
