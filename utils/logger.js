// Minimal levelled console logger. Set BM_LOG_LEVEL=debug for more detail.
//
// Safety net: every message goes through redact() before it is printed, so a
// session cookie or token that slips into a message never reaches the terminal
// or a CI log. Only the secret value is replaced; header names, URLs and the
// rest of the message stay, so the line is still useful for debugging. Code
// should still not log these values; this only catches mistakes.
const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
const threshold = LEVELS[(process.env.BM_LOG_LEVEL || 'info').toLowerCase()] ?? LEVELS.info;

const REDACTED = '[redacted]';
const SECRET_HEADERS = 'set-cookie|cookie|proxy-authorization|authorization';
const TOKEN_NAMES = 'bruce_rt|access_?token|refresh_?token';

const RULES = [
  // Header lines, as in Playwright's call logs: "cookie: bruce_rt=…", "authorization: Bearer …"
  [new RegExp(`\\b(${SECRET_HEADERS})(\\s*:\\s*)[^\\r\\n]+`, 'gi'), `$1$2${REDACTED}`],
  // The same headers as JSON: "cookie": "…" or { "name": "cookie", "value": "…" }
  [new RegExp(`("(?:${SECRET_HEADERS}|${TOKEN_NAMES})"\\s*:\\s*")[^"]*"`, 'gi'), `$1${REDACTED}"`],
  [new RegExp(`("name"\\s*:\\s*"(?:${SECRET_HEADERS}|${TOKEN_NAMES})"\\s*,\\s*"value"\\s*:\\s*")[^"]*"`, 'gi'), `$1${REDACTED}"`],
  // The refresh cookie and token parameters anywhere: bruce_rt=…, access_token=…, refreshToken=…
  [new RegExp(`\\b(${TOKEN_NAMES})=[^\\s;&"',]+`, 'gi'), `$1=${REDACTED}`],
  // Bearer tokens outside a header line
  [/\b(bearer\s+)[A-Za-z0-9._~+/-]{16,}=*/gi, `$1${REDACTED}`],
  // JWTs, the app's access tokens, anywhere
  [/eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{10,}/g, REDACTED],
];

/** Replaces cookie, Authorization, Bearer, access-token and refresh-token values with [redacted]. */
function redact(message) {
  let text = String(message);
  for (const [pattern, replacement] of RULES) text = text.replace(pattern, replacement);
  return text;
}

function write(level, message) {
  if (LEVELS[level] < threshold) return;
  console.log(`[${new Date().toISOString()}] ${level.toUpperCase()} ${redact(message)}`);
}

module.exports = {
  debug: message => write('debug', message),
  info: message => write('info', message),
  warn: message => write('warn', message),
  error: message => write('error', message),
  redact,
};
