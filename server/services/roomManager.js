import { createRouter } from './mediasoupManager.js';

/**
 * In-memory room state.
 * Map<sessionId, {
 *   router: mediasoup.Router,
 *   peers: Map<socketId, PeerState>,
 *   disconnectedPeers: Map<userId, { timeout, peerState }>,
 *   createdAt: Date
 * }>
 */
const rooms = new Map();

const RECONNECT_GRACE_MS = 15_000; // 15 seconds

// ─── Global metrics ──────────────────────────────────
global.metrics = { activeSessions: 0, totalConnections: 0 };

// ─── Room Lifecycle ──────────────────────────────────

export async function getOrCreateRoom(sessionId) {
  if (rooms.has(sessionId)) return rooms.get(sessionId);

  const router = await createRouter();
  const room = {
    router,
    peers: new Map(),
    disconnectedPeers: new Map(),
    createdAt: new Date(),
  };
  rooms.set(sessionId, room);
  global.metrics.activeSessions = rooms.size;

  console.log(`🏠 Room created: ${sessionId}`);
  return room;
}

export function getRoom(sessionId) {
  return rooms.get(sessionId);
}

export function closeRoom(sessionId) {
  const room = rooms.get(sessionId);
  if (!room) return;

  // Close all peer transports
  room.peers.forEach((peer) => {
    peer.transports.forEach((t) => t.close());
  });

  // Clear grace timers
  room.disconnectedPeers.forEach(({ timeout }) => clearTimeout(timeout));

  room.router.close();
  rooms.delete(sessionId);
  global.metrics.activeSessions = rooms.size;

  console.log(`🏠 Room closed: ${sessionId}`);
}

// ─── Peer Management ────────────────────────────────

export function addPeer(sessionId, socketId, userId, role, name = 'Anonymous') {
  const room = rooms.get(sessionId);
  if (!room) throw new Error(`Room ${sessionId} not found`);

  // Check if this user is reconnecting within grace window
  const disconnected = room.disconnectedPeers.get(userId);
  if (disconnected) {
    clearTimeout(disconnected.timeout);
    room.disconnectedPeers.delete(userId);
    console.log(`♻️ User ${userId} reconnected within grace window`);
  }

  room.peers.set(socketId, {
    userId,
    name,
    role,
    transports: new Map(),
    producers: new Map(),
    consumers: new Map(),
    joinedAt: new Date(),
  });

  global.metrics.totalConnections++;
  return room;
}

export function removePeer(sessionId, socketId, graceful = false) {
  const room = rooms.get(sessionId);
  if (!room) return null;

  const peer = room.peers.get(socketId);
  if (!peer) return null;

  if (!graceful) {
    // Unexpected disconnect — start grace window for reconnect
    const timeout = setTimeout(() => {
      // Grace expired — fully cleanup
      peer.transports.forEach((t) => {
        try { t.close(); } catch (e) { /* already closed */ }
      });
      room.disconnectedPeers.delete(peer.userId);
      console.log(`⏰ Grace expired for ${peer.userId} in room ${sessionId}`);

      // If room is now truly empty, close it
      if (room.peers.size === 0 && room.disconnectedPeers.size === 0) {
        room.router.close();
        rooms.delete(sessionId);
        global.metrics.activeSessions = rooms.size;
      }
    }, RECONNECT_GRACE_MS);

    room.disconnectedPeers.set(peer.userId, { timeout, peerState: peer });
  } else {
    // Graceful leave — close immediately
    peer.transports.forEach((t) => {
      try { t.close(); } catch (e) { /* already closed */ }
    });
  }

  room.peers.delete(socketId);
  return peer;
}

// ─── Queries ─────────────────────────────────────────

export function getRoomPeers(sessionId) {
  const room = rooms.get(sessionId);
  if (!room) return [];
  return Array.from(room.peers.entries()).map(([socketId, peer]) => ({
    socketId,
    userId: peer.userId,
    name: peer.name,
    role: peer.role,
  }));
}

export function getAllRooms() {
  const result = [];
  rooms.forEach((room, sessionId) => {
    result.push({
      sessionId,
      peerCount: room.peers.size,
      peers: getRoomPeers(sessionId),
      createdAt: room.createdAt,
    });
  });
  return result;
}
