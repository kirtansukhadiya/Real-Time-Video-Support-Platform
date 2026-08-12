import mongoose from 'mongoose';
import { nanoid } from 'nanoid';

const participantSchema = new mongoose.Schema({
  userId:   { type: String, required: true },
  name:     { type: String, default: 'Anonymous' },
  role:     { type: String, enum: ['agent', 'customer'], required: true },
  joinedAt: { type: Date, default: Date.now },
  leftAt:   { type: Date, default: null },
}, { _id: false });

const sessionSchema = new mongoose.Schema({
  sessionId:       { type: String, default: () => nanoid(10), unique: true, index: true },
  title:           { type: String, default: 'Support Session', trim: true },
  agentId:         { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  status:          { type: String, enum: ['waiting', 'active', 'ended'], default: 'waiting' },
  joinToken:       { type: String, default: () => nanoid(20), unique: true },
  participants:    [participantSchema],
  recordingUrl:    { type: String, default: null },
  recordingStatus: { type: String, enum: ['none', 'recording', 'processing', 'ready'], default: 'none' },
  startedAt:       { type: Date, default: Date.now },
  endedAt:         { type: Date, default: null },
}, { timestamps: true });

export default mongoose.model('Session', sessionSchema);
