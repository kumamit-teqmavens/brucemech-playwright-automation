// Checks run output for logins and tokens, for example before you share a
// report. Prints counts and file names only, never the values.
//   npm run scan                  scans reports/
//   npm run scan -- <folder> ...  scans other folders
// Exit code 1 (not safe to share) if it finds a password, a session cookie that
// still works, or an access token that is still valid or of unknown expiry.
const path = require('path');
const env = require('../config/env');
const { scanArtifacts, formatScan, isSafeToShare } = require('../utils/artifactScanner');

const folders = process.argv.slice(2).map(folder => path.resolve(folder));
const summary = scanArtifacts(folders.length ? folders : [path.join(env.root, 'reports')]);
const safe = isSafeToShare(summary);
console.log(formatScan(summary));
console.log(safe ? 'Safe to share: yes' : 'Safe to share: NO');
process.exitCode = safe ? 0 : 1;
