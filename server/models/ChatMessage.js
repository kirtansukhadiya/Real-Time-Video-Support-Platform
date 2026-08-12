import mongoose from 'mongoose';

const chatMessageSchema = new mongoose.Schema({
  sessionId:  { type: String, required: true, index: true },
  sender:     { type: String, required: true },
  senderName: { type: String, default: 'Unknown' },
  senderRole: { type: String, enum: ['agent', 'customer'] },
  message:    { type: String, required: true },
  type:       { type: String, enum: ['text', 'file', 'system'], default: 'text' },
  fileUrl:    { type: String, default: null },
  fileName:   { type: String, default: null },
}, { timestamps: true });

export default mongoose.model('ChatMessage', chatMessageSchema);
