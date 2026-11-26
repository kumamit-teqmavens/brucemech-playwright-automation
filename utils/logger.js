// Minimal levelled console logger. Set BM_LOG_LEVEL=debug for more detail.
const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
const threshold = LEVELS[(process.env.BM_LOG_LEVEL || 'info').toLowerCase()] ?? LEVELS.info;

function write(level, message) {
  if (LEVELS[level] < threshold) return;
  console.log(`[${new Date().toISOString()}] ${level.toUpperCase()} ${message}`);
}

module.exports = {
  debug: message => write('debug', message),
  info: message => write('info', message),
  warn: message => write('warn', message),
  error: message => write('error', message),
};
