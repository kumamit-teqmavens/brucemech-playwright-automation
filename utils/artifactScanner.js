// Searches run output for logins and tokens: plain files, zip files (traces,
// the HTML report's data folder) and the data embedded in the HTML report.
// It reports counts and file names only, never the values.
//
// - Passwords from .env.<env> must never appear (blocking).
// - Session cookies that still work (the ones saved in .auth/) must never
//   appear (blocking).
// - Access tokens are found by shape (JWT), in "Bearer" headers and in
//   "accessToken" fields, whatever their format. Each file holding one is
//   listed with how long its tokens stay valid. They last 10 minutes and
//   can't be revoked, so a file holding a valid one isn't safe to share yet.
// - Older session cookies (not the ones in .auth/) are listed too. They stop
//   working once the session is rotated at the end of the run.
// - Usernames are listed but not blocking: the app itself shows them, for
//   example in GET /api/v1/auth/me and the employee list.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const env = require('../config/env');

const JWT = /eyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]{10,}/g;
const BEARER = /bearer\s+([A-Za-z0-9._~+/=-]{20,})/gi;
const ACCESS_TOKEN_FIELD = /"access_?token"\s*:\s*"([^"]{20,})"/gi;
const EMBEDDED_ZIP = /data:application\/zip;base64,([A-Za-z0-9+/=]+)/g;

/** Login values from .env.<env>, in every form they could be written in. */
function loginSecrets() {
  const secrets = [];
  for (const role of env.roles) {
    const { username, password } = env.credentials(role);
    if (password) secrets.push({ kind: 'password', label: `${env.roleLabel(role)} password`, forms: encodings(password) });
    if (username) {
      secrets.push({ kind: 'username', label: `${env.roleLabel(role)} username`, forms: encodings(username.toLowerCase()), ignoreCase: true });
    }
  }
  return secrets;
}

/** Cookies in the saved sessions: they work right now, without a password. */
function liveCookies() {
  const cookies = [];
  for (const file of env.sessionFiles()) {
    try {
      const state = JSON.parse(fs.readFileSync(file, 'utf8'));
      for (const cookie of state.cookies ?? []) if (cookie.value) cookies.push({ name: cookie.name, value: cookie.value });
    } catch {
      // An unreadable session file has nothing to compare.
    }
  }
  return cookies;
}

/** Scans the folders. Returns counts and file names only. */
function scanArtifacts(folders, { secrets = loginSecrets(), cookies = liveCookies(), now = Date.now() } = {}) {
  const found = { files: 0, items: 0, unreadable: [], hits: [], tokenFiles: new Map(), tokens: new Map(), oldCookies: new Set() };
  const liveValues = new Set(cookies.map(cookie => cookie.value));
  const cookiePatterns = [...new Set(cookies.map(cookie => cookie.name))].flatMap(name => [
    new RegExp(`${escapeRegExp(name)}=([^;\\s"',}\\\\]+)`, 'g'), // Cookie / Set-Cookie headers
    new RegExp(`"name"\\s*:\\s*"${escapeRegExp(name)}"\\s*,\\s*"value"\\s*:\\s*"([^"]+)"`, 'g'), // trace cookie lists
  ]);

  for (const folder of folders) {
    if (!fs.existsSync(folder)) continue;
    for (const file of walk(folder)) {
      found.files += 1;
      const fileName = path.relative(env.root, file);
      const inFile = { accessTokens: new Set(), oldCookies: new Set() };
      for (const { where, text } of expand(fileName, fs.readFileSync(file), found.unreadable)) {
        found.items += 1;
        let lowerCase;
        for (const secret of secrets) {
          const haystack = secret.ignoreCase ? (lowerCase ??= text.toLowerCase()) : text;
          const count = secret.forms.reduce((sum, form) => sum + occurrences(haystack, form), 0);
          if (count) found.hits.push({ kind: secret.kind, label: secret.label, where, count });
        }
        for (const cookie of cookies) {
          const count = occurrences(text, cookie.value);
          if (count) found.hits.push({ kind: 'live-cookie', label: `${cookie.name} cookie that still works`, where, count });
        }
        for (const pattern of cookiePatterns) {
          for (const [, value] of text.matchAll(pattern)) {
            if (liveValues.has(value)) continue; // already a blocking hit above
            inFile.oldCookies.add(value);
            found.oldCookies.add(value);
          }
        }
        for (const token of accessTokensIn(text)) {
          inFile.accessTokens.add(token);
          if (!found.tokens.has(token)) found.tokens.set(token, expiryOf(token));
        }
      }
      if (inFile.accessTokens.size || inFile.oldCookies.size) found.tokenFiles.set(fileName, inFile);
    }
  }

  const expiries = [...found.tokens.values()];
  const valid = expiries.filter(expiry => expiry !== null && expiry > now);
  const tokenFiles = [...found.tokenFiles].map(([file, { accessTokens, oldCookies }]) => {
    const own = [...accessTokens].map(token => found.tokens.get(token));
    const ownValid = own.filter(expiry => expiry !== null && expiry > now);
    return {
      file,
      accessTokens: accessTokens.size,
      validAccessTokens: ownValid.length,
      unknownExpiry: own.filter(expiry => expiry === null).length,
      validUntil: ownValid.length ? Math.max(...ownValid) : null,
      oldCookies: oldCookies.size,
    };
  });
  return {
    folders,
    files: found.files,
    items: found.items,
    unreadable: found.unreadable,
    hits: found.hits,
    olderCookies: found.oldCookies.size,
    accessTokens: {
      count: found.tokens.size,
      valid: valid.length,
      unknownExpiry: expiries.filter(expiry => expiry === null).length,
      validUntil: valid.length ? Math.max(...valid) : null,
    },
    tokenFiles,
  };
}

/** A password or a session cookie that still works: the run fails. */
function isBlocking(summary) {
  return summary.hits.some(hit => hit.kind === 'password' || hit.kind === 'live-cookie');
}

/** Nothing that still works: no password, no working cookie, no access token that is valid (or of unknown expiry). */
function isSafeToShare(summary) {
  return !isBlocking(summary) && summary.accessTokens.valid === 0 && summary.accessTokens.unknownExpiry === 0;
}

function formatScan(summary) {
  const time = ms => new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const list = lines => `${lines.slice(0, 20).join('\n      ')}${lines.length > 20 ? `\n      … and ${lines.length - 20} more` : ''}`;
  const places = kind => {
    const hits = summary.hits.filter(hit => hit.kind === kind);
    if (!hits.length) return 'none found';
    const where = [...new Set(hits.map(hit => `${hit.label} in ${hit.where}`))];
    return `FOUND ${hits.reduce((sum, hit) => sum + hit.count, 0)} time(s):\n      ${list(where)}`;
  };
  const { accessTokens: tokens } = summary;
  const validFiles = summary.tokenFiles.filter(file => file.validAccessTokens || file.unknownExpiry);
  let accessLine = 'none found';
  if (tokens.count && !tokens.valid && !tokens.unknownExpiry) accessLine = `${tokens.count} found, all expired`;
  if (tokens.valid || tokens.unknownExpiry) {
    const until = tokens.valid ? `valid until ${time(tokens.validUntil)}` : '';
    const unknown = tokens.unknownExpiry ? `${tokens.unknownExpiry} with unknown expiry` : '';
    accessLine = `STILL VALID in ${validFiles.length} file(s) (${[until, unknown].filter(Boolean).join(', ')}): don't share those files before then`;
  }
  const describeFile = file => {
    const parts = [];
    if (file.accessTokens) {
      const expired = file.accessTokens - file.validAccessTokens - file.unknownExpiry;
      const states = [
        file.validAccessTokens && `${file.validAccessTokens} valid until ${time(file.validUntil)}`,
        file.unknownExpiry && `${file.unknownExpiry} of unknown expiry`,
        expired && `${expired} expired`,
      ].filter(Boolean);
      parts.push(`${file.accessTokens} access token(s): ${states.join(', ')}`);
    }
    if (file.oldCookies) parts.push(`${file.oldCookies} older session cookie(s)`);
    return `${file.file}: ${parts.join('; ')}`;
  };
  const lines = [
    `Scanned ${summary.files} file(s), ${summary.items} item(s) including zip contents, in ${summary.folders.map(folder => path.relative(env.root, folder) || '.').join(', ')}`,
    `Passwords: ${places('password')}`,
    `Session cookies that still work: ${places('live-cookie')}`,
    `Access tokens: ${accessLine}`,
    `Older session cookies (rotated at the end of their run): ${summary.olderCookies}`,
    `Token-bearing files: ${summary.tokenFiles.length ? `${summary.tokenFiles.length}\n      ${list(summary.tokenFiles.map(describeFile))}` : 'none'}`,
    `Usernames (not secret, shown for checking): ${places('username')}`,
  ];
  if (summary.unreadable.length) lines.push(`Could not read: ${summary.unreadable.slice(0, 10).join(', ')}`);
  return lines.join('\n');
}

function accessTokensIn(text) {
  const tokens = new Set();
  for (const [token] of text.matchAll(JWT)) tokens.add(token);
  for (const [, token] of text.matchAll(BEARER)) tokens.add(token);
  for (const [, token] of text.matchAll(ACCESS_TOKEN_FIELD)) tokens.add(token);
  return tokens;
}

function* expand(where, buffer, unreadable) {
  const text = buffer.toString('utf8');
  yield { where, text };
  if (buffer.length > 4 && buffer.readUInt32LE(0) === 0x04034b50) yield* expandZip(where, buffer, unreadable);
  for (const [, base64] of text.matchAll(EMBEDDED_ZIP)) yield* expandZip(`${where} (embedded data)`, Buffer.from(base64, 'base64'), unreadable);
}

function* expandZip(where, buffer, unreadable) {
  let entries;
  try {
    entries = unzip(buffer);
  } catch (error) {
    unreadable.push(`${where} (${error.message})`);
    return;
  }
  for (const entry of entries) {
    if (entry.data === null) unreadable.push(`${where} > ${entry.name}`);
    else yield* expand(`${where} > ${entry.name}`, entry.data, unreadable);
  }
}

/** Minimal zip reader (central directory; stored or deflated entries). */
function unzip(buffer) {
  let end = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 65_557); i -= 1) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new Error('not a readable zip');
  const count = buffer.readUInt16LE(end + 10);
  let offset = buffer.readUInt32LE(end + 16);
  const entries = [];
  for (let n = 0; n < count; n += 1) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) throw new Error('broken zip directory');
    const method = buffer.readUInt16LE(offset + 10);
    const size = buffer.readUInt32LE(offset + 20);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const local = buffer.readUInt32LE(offset + 42);
    const name = buffer.toString('utf8', offset + 46, offset + 46 + nameLength);
    const start = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
    const raw = buffer.subarray(start, start + size);
    let data = null;
    if (size !== 0xffffffff && method === 0) data = raw;
    if (size !== 0xffffffff && method === 8) data = zlib.inflateRawSync(raw);
    entries.push({ name, data });
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

function encodings(value) {
  const uri = encodeURIComponent(value);
  return [...new Set([value, JSON.stringify(value).slice(1, -1), uri, uri.replace(/%20/g, '+')])];
}

function occurrences(haystack, needle) {
  let count = 0;
  for (let i = haystack.indexOf(needle); i !== -1; i = haystack.indexOf(needle, i + needle.length)) count += 1;
  return count;
}

/** The token's expiry in ms if it is a JWT with an `exp` claim, otherwise null (unknown). */
function expiryOf(token) {
  try {
    return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).exp * 1000 || null;
  } catch {
    return null;
  }
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

module.exports = { scanArtifacts, formatScan, isBlocking, isSafeToShare };
