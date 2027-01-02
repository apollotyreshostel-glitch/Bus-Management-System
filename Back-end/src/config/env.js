const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env') });

const DEFAULT_PROD_CLIENT_ORIGIN = 'https://bus-management-0112.vercel.app';
const isProd = (process.env.NODE_ENV || 'development') === 'production';
const defaultOrigins = isProd
  ? DEFAULT_PROD_CLIENT_ORIGIN
  : `${DEFAULT_PROD_CLIENT_ORIGIN},http://localhost:5173,https://localhost:5173`;

const envOrigins = (process.env.CLIENT_ORIGIN || defaultOrigins)
  .split(',')
  .map((s) => s.trim().replace(/\/+$/, ''))
  .filter(Boolean);
const mergedOrigins = Array.from(new Set([DEFAULT_PROD_CLIENT_ORIGIN, ...envOrigins]));

const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT) || 5000,
  mongoUri: process.env.MONGO_URI || (isProd ? '' : 'mongodb://127.0.0.1:27017/bus_gate'),
  jwtSecret: process.env.JWT_SECRET,
  jwtExpires: process.env.JWT_EXPIRES_IN || '12h',
  clientOrigins: mergedOrigins,
  superAdmin: {
    id: (process.env.SUPERADMIN_ID || '').trim().toUpperCase() || undefined,
    name: (process.env.SUPERADMIN_NAME || '').trim() || undefined,
    username: (process.env.SUPERADMIN_USERNAME || '').trim().toLowerCase() || undefined,
    email: (process.env.SUPERADMIN_EMAIL || '').trim().toLowerCase() || undefined,
    password: process.env.SUPERADMIN_PASSWORD || undefined,
  },
};

if (!env.mongoUri) {
  throw new Error('MONGO_URI must be set in environment variables for production.');
}

if (!env.jwtSecret || env.jwtSecret.length < 32) {
  throw new Error('JWT_SECRET must be set in Back-end/.env (or environment variables) and be at least 32 characters long.');
}

module.exports = env;
