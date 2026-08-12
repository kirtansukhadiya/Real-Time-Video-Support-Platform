import mongoose from 'mongoose';
import dotenv from 'dotenv';
import User from './models/User.js';

dotenv.config();

async function seed() {
  await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/video-support');
  console.log('Connected to MongoDB');

  // Clear existing users
  await User.deleteMany({});

  // Create demo users
  const users = await User.create([
    { name: 'Agent Smith', email: 'agent@demo.com', password: 'agent123', role: 'agent' },
    { name: 'Admin User', email: 'admin@demo.com', password: 'admin123', role: 'admin' },
    { name: 'John Customer', email: 'customer@demo.com', password: 'customer123', role: 'customer' },
  ]);

  console.log('✅ Seed complete:');
  users.forEach((u) => console.log(`   ${u.role}: ${u.email} / password: ${u.role}123`));

  await mongoose.disconnect();
}

seed().catch(console.error);
