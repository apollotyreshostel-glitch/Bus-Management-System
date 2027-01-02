const ApiError = require('../utils/ApiError');

const notFound = (req, res, next) => next(new ApiError(404, `Route not found: ${req.method} ${req.originalUrl}`));

// eslint-disable-next-line no-unused-vars
const errorHandler = (err, req, res, next) => {
  if (err.code === 11000) {
    const field = Object.keys(err.keyPattern || err.keyValue || {})[0] || 'value';
    const labels = { regNoKey: 'bus registration number', qrId: 'QR identifier', username: 'username', email: 'email', superAdminId: 'Super Admin ID', name: 'name', code: 'code' };
    return res.status(409).json({ message: `Duplicate ${labels[field] || field}: this already exists`, code: 'DUPLICATE' });
  }
  if (err.name === 'ValidationError') {
    return res.status(400).json({ message: Object.values(err.errors).map((e) => e.message).join(', ') });
  }
  if (err.name === 'CastError') return res.status(400).json({ message: 'Invalid identifier supplied' });
  if (err.code === 'LIMIT_FILE_SIZE') return res.status(400).json({ message: 'File is too large (max 2 MB)' });
  if (
    err.name === 'MongooseServerSelectionError' ||
    err.name === 'MongoNetworkError' ||
    err.name === 'MongoNotConnectedError' ||
    err.name === 'MongoServerSelectionError'
  ) {
    console.error(`[DB ERROR] ${req.method} ${req.originalUrl}:`, err.message);
    return res.status(503).json({
      message: 'Database unavailable. Ensure MongoDB is running and MONGO_URI is configured correctly.',
      code: 'DB_UNAVAILABLE',
    });
  }
  const status = err.status || 500;
  if (status >= 500) {
    console.error(`[API ERROR] ${status} ${req.method} ${req.originalUrl}:`, err);
  }
  res.status(status).json({ message: status >= 500 ? 'Internal server error' : err.message, code: err.code, ...(err.extra || {}) });
};

module.exports = { notFound, errorHandler };
