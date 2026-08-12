import { Router } from 'express';
import Session from '../models/Session.js';
import ChatMessage from '../models/ChatMessage.js';
import { authMiddleware, roleGuard } from '../middleware/auth.js';

const router = Router();

// POST /api/sessions — Create session (Agent only)
router.post('/', authMiddleware, roleGuard('agent', 'admin'), async (req, res) => {
  try {
    const session = await Session.create({
      title: req.body.title || 'Support Session',
      agentId: req.user._id,
    });
    res.status(201).json(session);
  } catch (err) {
    console.error('Create session error:', err);
    res.status(500).json({ error: 'Failed to create session' });
  }
});

// GET /api/sessions — List sessions
router.get('/', authMiddleware, async (req, res) => {
  try {
    const filter = req.user.role === 'admin'
      ? {}
      : { agentId: req.user._id };

    const sessions = await Session.find(filter)
      .sort({ createdAt: -1 })
      .limit(50);

    res.json(sessions);
  } catch (err) {
    console.error('List sessions error:', err);
    res.status(500).json({ error: 'Failed to fetch sessions' });
  }
});

// GET /api/sessions/join/:joinToken — Validate invite link (public)
router.get('/join/:joinToken', async (req, res) => {
  try {
    const session = await Session.findOne({ joinToken: req.params.joinToken });

    if (!session) {
      return res.status(404).json({ error: 'Invalid invite link' });
    }
    if (session.status === 'ended') {
      return res.status(410).json({ error: 'This session has already ended' });
    }

    res.json({
      sessionId: session.sessionId,
      title: session.title,
      status: session.status,
    });
  } catch (err) {
    console.error('Join validation error:', err);
    res.status(500).json({ error: 'Failed to validate link' });
  }
});

// GET /api/sessions/:sessionId — Get single session details
router.get('/:sessionId', authMiddleware, async (req, res) => {
  try {
    const session = await Session.findOne({ sessionId: req.params.sessionId });
    if (!session) return res.status(404).json({ error: 'Session not found' });
    res.json(session);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch session' });
  }
});

// GET /api/sessions/:sessionId/history — Session history with chat
router.get('/:sessionId/history', authMiddleware, async (req, res) => {
  try {
    const session = await Session.findOne({ sessionId: req.params.sessionId });
    if (!session) return res.status(404).json({ error: 'Session not found' });

    const messages = await ChatMessage.find({ sessionId: req.params.sessionId })
      .sort({ createdAt: 1 });

    res.json({ session, messages });
  } catch (err) {
    console.error('History error:', err);
    res.status(500).json({ error: 'Failed to fetch history' });
  }
});

export default router;
