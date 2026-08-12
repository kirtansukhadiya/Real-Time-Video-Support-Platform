import { createWebRtcTransport } from '../services/mediasoupManager.js';
import {
  getOrCreateRoom, addPeer, removePeer, getRoom, getRoomPeers, closeRoom,
} from '../services/roomManager.js';
import ChatMessage from '../models/ChatMessage.js';
import Session from '../models/Session.js';

export function setupSocketHandlers(io) {
  io.on('connection', (socket) => {
    console.log(`🔌 Connected: ${socket.id}`);

    let currentSessionId = null;
    let currentUserId = null;
    let currentRole = null;
    let currentName = null;

    // ─── JOIN ROOM ──────────────────────────────────
    socket.on('joinRoom', async ({ sessionId, userId, role, name }, callback) => {
      try {
        currentSessionId = sessionId;
        currentUserId = userId;
        currentRole = role;
        currentName = name || 'Anonymous';

        const room = await getOrCreateRoom(sessionId);
        addPeer(sessionId, socket.id, userId, role, currentName);
        socket.join(sessionId);

        // Update session in DB
        await Session.findOneAndUpdate(
          { sessionId },
          {
            status: 'active',
            $push: {
              participants: { userId, name: currentName, role, joinedAt: new Date() },
            },
          }
        );

        // System message
        await ChatMessage.create({
          sessionId,
          sender: 'system',
          senderName: 'System',
          senderRole: role,
          message: `${currentName} (${role}) joined the session`,
          type: 'system',
        });

        const peers = getRoomPeers(sessionId).filter((p) => p.socketId !== socket.id);

        callback({
          rtpCapabilities: room.router.rtpCapabilities,
          peers,
        });

        // Notify others
        socket.to(sessionId).emit('peerJoined', {
          peerId: socket.id,
          userId,
          name: currentName,
          role,
        });

        // Broadcast updated peer list
        io.to(sessionId).emit('peersUpdate', getRoomPeers(sessionId));
      } catch (err) {
        console.error('joinRoom error:', err);
        callback({ error: err.message });
      }
    });

    // ─── CREATE TRANSPORT ───────────────────────────
    socket.on('createTransport', async ({ sessionId, direction }, callback) => {
      try {
        const room = getRoom(sessionId);
        if (!room) return callback({ error: 'Room not found' });

        const { transport, params } = await createWebRtcTransport(room.router);
        transport.appData = { direction, peerId: socket.id };

        const peer = room.peers.get(socket.id);
        if (!peer) return callback({ error: 'Peer not found' });
        peer.transports.set(transport.id, transport);

        callback(params);
      } catch (err) {
        console.error('createTransport error:', err);
        callback({ error: err.message });
      }
    });

    // ─── CONNECT TRANSPORT ──────────────────────────
    socket.on('connectTransport', async ({ transportId, dtlsParameters, sessionId }, callback) => {
      try {
        const room = getRoom(sessionId);
        const peer = room.peers.get(socket.id);
        const transport = peer.transports.get(transportId);
        await transport.connect({ dtlsParameters });
        callback({ connected: true });
      } catch (err) {
        console.error('connectTransport error:', err);
        callback({ error: err.message });
      }
    });

    // ─── PRODUCE ────────────────────────────────────
    socket.on('produce', async ({ transportId, kind, rtpParameters, sessionId }, callback) => {
      try {
        const room = getRoom(sessionId);
        const peer = room.peers.get(socket.id);
        const transport = peer.transports.get(transportId);

        const producer = await transport.produce({ kind, rtpParameters });
        peer.producers.set(producer.id, producer);

        producer.on('transportclose', () => {
          producer.close();
          peer.producers.delete(producer.id);
        });

        // Notify all other peers to consume this new producer
        socket.to(sessionId).emit('newProducer', {
          producerId: producer.id,
          peerId: socket.id,
          kind,
        });

        callback({ producerId: producer.id });
      } catch (err) {
        console.error('produce error:', err);
        callback({ error: err.message });
      }
    });

    // ─── CONSUME ────────────────────────────────────
    socket.on('consume', async ({ producerId, rtpCapabilities, sessionId, transportId }, callback) => {
      try {
        const room = getRoom(sessionId);
        if (!room.router.canConsume({ producerId, rtpCapabilities })) {
          return callback({ error: 'Cannot consume' });
        }

        const peer = room.peers.get(socket.id);
        const transport = peer.transports.get(transportId);

        if (!transport) {
          return callback({ error: 'Transport not found' });
        }

        const consumer = await transport.consume({
          producerId,
          rtpCapabilities,
          paused: true, // Start paused, client will resume
        });

        peer.consumers.set(consumer.id, consumer);

        consumer.on('transportclose', () => {
          consumer.close();
          peer.consumers.delete(consumer.id);
        });

        consumer.on('producerclose', () => {
          consumer.close();
          peer.consumers.delete(consumer.id);
          socket.emit('consumerClosed', { consumerId: consumer.id });
        });

        callback({
          consumerId: consumer.id,
          producerId,
          kind: consumer.kind,
          rtpParameters: consumer.rtpParameters,
        });
      } catch (err) {
        console.error('consume error:', err);
        callback({ error: err.message });
      }
    });

    // ─── RESUME CONSUMER ────────────────────────────
    socket.on('resumeConsumer', async ({ consumerId, sessionId }, callback) => {
      try {
        const room = getRoom(sessionId);
        const peer = room.peers.get(socket.id);
        const consumer = peer.consumers.get(consumerId);
        if (consumer) {
          await consumer.resume();
        }
        callback({ resumed: true });
      } catch (err) {
        console.error('resumeConsumer error:', err);
        callback({ error: err.message });
      }
    });

    // ─── GET PRODUCERS (for late-joining peers) ─────
    socket.on('getProducers', ({ sessionId }, callback) => {
      try {
        const room = getRoom(sessionId);
        if (!room) return callback({ producers: [] });

        const producers = [];
        room.peers.forEach((peer, peerId) => {
          if (peerId === socket.id) return; // Skip self
          peer.producers.forEach((producer, producerId) => {
            producers.push({
              producerId,
              peerId,
              kind: producer.kind,
            });
          });
        });

        callback({ producers });
      } catch (err) {
        console.error('getProducers error:', err);
        callback({ producers: [] });
      }
    });

    // ─── CHAT MESSAGE ───────────────────────────────
    socket.on('chatMessage', async ({ sessionId, message }) => {
      try {
        const chatMsg = await ChatMessage.create({
          sessionId,
          sender: currentUserId,
          senderName: currentName,
          senderRole: currentRole,
          message,
          type: 'text',
        });

        io.to(sessionId).emit('chatMessage', {
          id: chatMsg._id,
          message,
          sender: currentUserId,
          senderName: currentName,
          senderRole: currentRole,
          timestamp: chatMsg.createdAt,
          type: 'text',
        });
      } catch (err) {
        console.error('chatMessage error:', err);
      }
    });

    // ─── FILE SHARED ────────────────────────────────
    socket.on('fileShared', async ({ sessionId, fileName, fileUrl }) => {
      try {
        const chatMsg = await ChatMessage.create({
          sessionId,
          sender: currentUserId,
          senderName: currentName,
          senderRole: currentRole,
          message: fileName,
          fileUrl,
          fileName,
          type: 'file',
        });

        io.to(sessionId).emit('chatMessage', {
          id: chatMsg._id,
          message: fileName,
          fileUrl,
          fileName,
          sender: currentUserId,
          senderName: currentName,
          senderRole: currentRole,
          timestamp: chatMsg.createdAt,
          type: 'file',
        });
      } catch (err) {
        console.error('fileShared error:', err);
      }
    });

    // ─── TOGGLE MEDIA ───────────────────────────────
    socket.on('toggleMedia', ({ sessionId, kind, enabled }) => {
      socket.to(sessionId).emit('peerToggleMedia', {
        peerId: socket.id,
        kind,
        enabled,
      });
    });

    // ─── END SESSION (Agent only) ───────────────────
    socket.on('endSession', async ({ sessionId }) => {
      if (currentRole !== 'agent' && currentRole !== 'admin') return;

      try {
        await Session.findOneAndUpdate(
          { sessionId },
          { status: 'ended', endedAt: new Date() }
        );

        await ChatMessage.create({
          sessionId,
          sender: 'system',
          senderName: 'System',
          senderRole: currentRole,
          message: 'Session ended by agent',
          type: 'system',
        });

        io.to(sessionId).emit('sessionEnded', { endedBy: currentUserId });

        // Close the mediasoup room
        closeRoom(sessionId);
      } catch (err) {
        console.error('endSession error:', err);
      }
    });

    // ─── DISCONNECT ─────────────────────────────────
    socket.on('disconnect', async () => {
      console.log(`🔌 Disconnected: ${socket.id}`);

      if (currentSessionId) {
        const peer = removePeer(currentSessionId, socket.id, false);

        socket.to(currentSessionId).emit('peerLeft', {
          peerId: socket.id,
          userId: currentUserId,
          name: currentName,
        });

        // Broadcast updated peer list
        io.to(currentSessionId).emit('peersUpdate', getRoomPeers(currentSessionId));

        // Update participant's leftAt in DB
        try {
          await Session.findOneAndUpdate(
            { sessionId: currentSessionId, 'participants.userId': currentUserId },
            { $set: { 'participants.$.leftAt': new Date() } }
          );
        } catch (err) {
          console.error('disconnect db update error:', err);
        }
      }
    });
  });
}
