import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import mongoose from 'mongoose';
import dotenv from 'dotenv';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import multer from 'multer';

import { initMediasoup } from './services/mediasoupManager.js';
import { setupSocketHandlers } from './socket/handler.js';
import authRoutes from './routes/auth.js';
import sessionRoutes from './routes/sessions.js';
import recordingRoutes from './routes/recordings.js';
import adminRoutes from './routes/admin.js';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: {
    origin: process.env.CLIENT_URL || 'http://localhost:5173',
    methods: ['GET', 'POST'],
  },
});

// ─── Middleware ──────────────────────────────────────
app.use(cors());
app.use(express.json());
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));
app.use('/recordings', express.static(path.join(__dirname, 'recordings')));

// File upload config
const upload = multer({
  storage: multer.diskStorage({
    destination: path.join(__dirname, 'uploads'),
    filename: (req, file, cb) => {
      const uniqueName = `${Date.now()}-${file.originalname}`;
      cb(null, uniqueName);
    },
  }),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB max
});

// ─── REST Routes ────────────────────────────────────
app.use('/api/auth', authRoutes);
app.use('/api/sessions', sessionRoutes);
app.use('/api/recordings', recordingRoutes);
app.use('/api/admin', adminRoutes);

// File upload endpoint
app.post('/api/upload', upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
  const fileUrl = `/uploads/${req.file.filename}`;
  res.json({ fileUrl, fileName: req.file.originalname });
});

// Health + observability
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    uptime: Math.round(process.uptime()),
    activeSessions: global.metrics?.activeSessions || 0,
    totalConnections: global.metrics?.totalConnections || 0,
    connectedClients: io.engine?.clientsCount || 0,
    timestamp: new Date().toISOString(),
  });
});

// ─── Bootstrap ──────────────────────────────────────
async function start() {
  // Connect MongoDB
  try {
    await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/video-support');
    console.log('✅ MongoDB connected');
  } catch (err) {
    console.error('❌ MongoDB connection failed:', err.message);
    console.log('⚠️  Server will continue without DB — some features won\'t work');
  }

  // Initialize mediasoup workers
  try {
    const mediasoupWorkers = await initMediasoup();
    console.log(`✅ mediasoup: ${mediasoupWorkers.length} worker(s) ready`);
  } catch (err) {
    console.error('❌ mediasoup initialization failed:', err.message);
    console.log('⚠️  Video features won\'t work without mediasoup');
  }

  // Socket.io signaling
  setupSocketHandlers(io);

  const PORT = process.env.PORT || 3001;
  httpServer.listen(PORT, () => {
    console.log('');
    console.log('╔══════════════════════════════════════════════╗');
    console.log('║  🚀 Video Support Platform — Server Ready   ║');
    console.log(`║  📡 HTTP:   http://localhost:${PORT}            ║`);
    console.log(`║  🔌 WS:     ws://localhost:${PORT}              ║`);
    console.log(`║  💊 Health: http://localhost:${PORT}/api/health  ║`);
    console.log('╚══════════════════════════════════════════════╝');
    console.log('');
  });
}

start().catch(console.error);
