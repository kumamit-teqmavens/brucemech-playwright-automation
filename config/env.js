// Loads the environment file and exposes typed settings.
// The file is .env.<BM_ENV> (default qa). Real environment variables,
// such as CI secrets, win over the file. Never log credential values.
const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');

const ROOT = path.resolve(__dirname, '..');
const envName = process.env.BM_ENV || 'qa';
const envFile = path.join(ROOT, `.env.${envName}`);
if (fs.existsSync(envFile)) dotenv.config({ path: envFile, quiet: true });

// The primary role is the default for tests: if its sign-in fails, the run
// stops. Other roles only skip their own tests (see auth/auth.setup.js).
const ROLES = {
  admin: { label: 'Admin', prefix: 'BM_ADMIN', primary: true },
  fieldManager: { label: 'Field Manager', prefix: 'BM_FIELD_MANAGER' },
  technician: { label: 'Technician', prefix: 'BM_TECHNICIAN' },
};

const AUTH_DIR = path.join(ROOT, '.auth');

function required(name) {
  const value = (process.env[name] || '').trim();
  if (!value) throw new Error(`${name} is not set. Add it to .env.${envName} (see .env.example).`);
  return value;
}

function optional(name, fallback) {
  return (process.env[name] || '').trim() || fallback;
}

const BASE_URL = required('BM_BASE_URL').replace(/\/+$/, '');

// Each tenant (company) has its own host. Saved sessions are kept in a folder
// per host, so pointing BM_BASE_URL at another tenant never reuses the
// previous tenant's sessions: that tenant's files are simply not looked at.
function hostOf(url) {
  try {
    return new URL(url).hostname;
  } catch {
    throw new Error(`BM_BASE_URL is not a valid URL. Check .env.${envName}.`);
  }
}
const TENANT_HOST = hostOf(BASE_URL);
const SESSION_DIR = path.join(AUTH_DIR, TENANT_HOST);

// Antivirus HTTPS scanning (Kaspersky on the QA PCs) re-signs traffic with its
// own root certificate. Windows and the browser trust it; Node does not, so API
// calls fail with SELF_SIGNED_CERT_IN_CHAIN. Opting in adds the Windows store to
// Node's trusted roots. Certificates are still checked.
if (optional('BM_TRUST_SYSTEM_CA', 'false') === 'true') {
  const tls = require('tls');
  if (typeof tls.setDefaultCACertificates !== 'function') {
    throw new Error('BM_TRUST_SYSTEM_CA=true needs Node 22.19+ or 24.5+.');
  }
  tls.setDefaultCACertificates([...tls.getCACertificates('default'), ...tls.getCACertificates('system')]);
}

function makeRunId() {
  const d = new Date();
  const pad = n => String(n).padStart(2, '0');
  const stamp = `${String(d.getFullYear()).slice(2)}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
  return `${stamp}-${Math.random().toString(36).slice(2, 5)}`;
}

// Set once in the main process; workers inherit it, so a run shares one ID.
process.env.BM_RUN_ID ||= makeRunId();

function credentials(role) {
  const { prefix } = ROLES[role];
  return {
    username: (process.env[`${prefix}_USERNAME`] || '').trim(),
    password: process.env[`${prefix}_PASSWORD`] || '',
  };
}

module.exports = {
  root: ROOT,
  envName,
  baseURL: BASE_URL,
  /** Host of the tenant under test, for example brucemech-qa-auto.crm.brucemech.com. */
  tenantHost: TENANT_HOST,
  timezoneId: optional('BM_TIMEZONE', 'Asia/Kolkata'),
  locale: optional('BM_LOCALE', 'en-IN'),
  headless: optional('BM_HEADLESS', 'true') !== 'false',
  channel: optional('BM_BROWSER_CHANNEL', undefined),
  testEmailDomain: optional('BM_TEST_EMAIL_DOMAIN', 'yopmail.com'),
  runId: process.env.BM_RUN_ID,
  roles: Object.keys(ROLES),
  roleLabel: role => ROLES[role].label,
  credentials,
  hasCredentials: role => Boolean(credentials(role).username && credentials(role).password),
  isPrimaryRole: role => Boolean(ROLES[role].primary),
  /**
   * One saved session per role and parallel worker slot (refresh tokens are
   * single-use), in the tenant's folder: .auth/<tenant host>/<env>-<role>-<slot>.json.
   */
  storageStatePath: (role, slot) => path.join(SESSION_DIR, `${envName}-${role}-${slot}.json`),
  authDir: AUTH_DIR,
  /** Sign-in and session-refresh calls allowed per minute from this PC (see utils/authPacer.js). */
  authCallsPerMinute: Number(optional('BM_AUTH_CALLS_PER_MINUTE', '12')) || 12,
  /** Saved session files of this environment and tenant, or of one role. */
  sessionFiles(role) {
    if (!fs.existsSync(SESSION_DIR)) return [];
    const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = new RegExp(`^${escape(envName)}-(${role ? escape(role) : Object.keys(ROLES).join('|')})-\\d+\\.json$`);
    return fs
      .readdirSync(SESSION_DIR)
      .filter(file => pattern.test(file))
      .map(file => path.join(SESSION_DIR, file));
  },
};
