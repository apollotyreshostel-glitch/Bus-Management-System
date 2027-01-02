const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const env = require('./config/env');
const app = require('./app');
const User = require('./models/User');
const SuperAdmin = require('./models/SuperAdmin');
const Bus = require('./models/Bus');
const BusTransaction = require('./models/BusTransaction');
const RouteModel = require('./models/Route');
const Shift = require('./models/Shift');
const Setting = require('./models/Setting');
const Role = require('./models/Role');
const TripRecord = require('./models/TripRecord');
const ImportBatch = require('./models/ImportBatch');
const { ROLES } = require('./config/constants');
const { seedSuperAdmin, seedUsers, seedMasterData } = require('./scripts/seed');
const { initDefaultRoles } = require('./services/roleService');

async function bootstrap() {
  await initDefaultRoles();
  await seedMasterData();
  await seedSuperAdmin();
  await seedUsers();
}

async function start() {
  mongoose.set('strictQuery', true);
  mongoose.connection.on('error', (err) => console.error('[MongoDB] Connection error:', err.message));
  mongoose.connection.on('disconnected', () => console.warn('[MongoDB] Disconnected'));
  mongoose.connection.on('reconnected', () => console.log('[MongoDB] Reconnected'));
  await mongoose.connect(env.mongoUri, { serverSelectionTimeoutMS: 5000 });
  console.log('MongoDB connected');
  await Promise.all([SuperAdmin, User, Bus, BusTransaction, RouteModel, Shift, Setting, Role, TripRecord, ImportBatch].map((m) => m.syncIndexes()));
  await bootstrap();
  const server = app.listen(env.port, () => console.log(`API listening on http://localhost:${env.port}`));
  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`Port ${env.port} is already in use. Stop the existing process or change PORT in Back-end/.env.`);
    } else {
      console.error('Server error:', err.message);
    }
    process.exit(1);
  });
}

start().catch((e) => {
  console.error('Failed to start:', e.message);
  if (e.name === 'MongooseServerSelectionError') {
    console.error('Check that MongoDB is running or set a valid MongoDB Atlas MONGO_URI in Back-end/.env.');
  }
  process.exit(1);
});
