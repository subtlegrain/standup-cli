#!/usr/bin/env node
// Build a realistic demo workspace (used for README output and screenshots).
//   node scripts/make-demo.js /tmp/standup-demo
//   cd /tmp/standup-demo && GIT_CONFIG_GLOBAL=$PWD/.gitconfig npx standup-cli --now 2026-12-14T10:30:00Z
import { rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { makeRepo, lines, ADA, BOB } from '../test/fixtures.js';

const root = resolve(process.argv[2] || '/tmp/standup-demo');
const NOW = new Date('2026-12-14T10:30:00Z');
rmSync(root, { recursive: true, force: true });
mkdirSync(root, { recursive: true });
writeFileSync(join(root, '.gitconfig'), `[user]\n\tname = ${ADA.name}\n\temail = ${ADA.email}\n`);

let seed = 42;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const pick = (a) => a[Math.floor(rand() * a.length)];

const VERBS = ['Refactor', 'Fix', 'Add', 'Tidy', 'Speed up', 'Document', 'Test', 'Simplify', 'Harden', 'Rename'];
const NOUNS = {
  'work/api-server': ['auth middleware', 'billing webhooks', 'rate limiter', 'db pool config', 'error envelopes', 'OpenAPI spec'],
  'work/web': ['settings page', 'chart tooltips', 'form validation', 'nav drawer', 'empty states', 'i18n strings'],
  'work/mobile-app': ['push tokens', 'offline cache', 'onboarding flow', 'deep links', 'crash reporting'],
  'infra/terraform': ['VPC peering', 'alert thresholds', 'IAM roles', 'staging cluster'],
  'oss/tiny-parser': ['tokenizer', 'error messages', 'benchmarks', 'README examples'],
};

// Rhythm: weekday work, the odd weekend, afternoon-heavy hours.
const HOURS = [9, 9, 10, 10, 11, 11, 13, 14, 14, 14, 15, 15, 16, 16, 17, 21];
function history(name, weight) {
  const commits = [];
  for (let day = 84; day >= 4; day--) {
    const d = new Date(NOW.getTime() - day * 86400000);
    const weekend = d.getUTCDay() === 0 || d.getUTCDay() === 6;
    const n = weekend ? (rand() < 0.15 ? 1 : 0) : Math.floor(rand() * rand() * 5 * weight);
    for (let i = 0; i < n; i++) {
      const at = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), pick(HOURS), Math.floor(rand() * 60)));
      commits.push({
        date: at.toISOString(),
        author: rand() < 0.2 ? BOB : ADA,
        message: `${pick(VERBS)} ${pick(NOUNS[name])}`,
        files: { [`src/${Math.floor(rand() * 8)}.ts`]: lines(10 + Math.floor(rand() * 200), pick(['a', 'b', 'c'])) },
      });
    }
  }
  return commits.sort((a, b) => a.date.localeCompare(b.date));
}

const recent = {
  'work/api-server': [
    ['2026-12-11T09:14:00Z', 'Add JWT refresh endpoint', { 'src/auth/refresh.ts': lines(96), 'src/auth/index.ts': lines(30) }],
    ['2026-12-11T11:47:00Z', 'Rate-limit login attempts per IP', { 'src/limit.ts': lines(54) }],
    ['2026-12-11T15:32:00Z', 'Return 429 with Retry-After header', { 'src/limit.ts': lines(61), 'test/limit.test.ts': lines(48) }],
    ['2026-12-12T11:30:00Z', 'Sketch SAML SSO flow', { 'src/sso/saml.ts': lines(140) }, 'feat/sso'],
    ['2026-12-13T20:10:00Z', 'Handle IdP metadata refresh', { 'src/sso/saml.ts': lines(162), 'src/sso/metadata.ts': lines(75) }, 'feat/sso'],
  ],
  'work/web': [
    ['2026-12-11T14:05:00Z', 'Chart tooltips follow the cursor', { 'src/chart/tooltip.tsx': lines(38) }],
    ['2026-12-14T08:55:00Z', 'Show session expiry banner', { 'src/banner.tsx': lines(42) }],
    ['2026-12-14T09:40:00Z', 'Delete legacy login page', { 'src/legacy-login.tsx': null }],
  ],
  'infra/terraform': [['2026-12-11T16:20:00Z', 'Bump staging node pool to 4 nodes', { 'staging/nodes.tf': lines(22) }]],
};

for (const [name, weight] of [['work/api-server', 1.6], ['work/web', 1.3], ['work/mobile-app', 0.8], ['infra/terraform', 0.5], ['oss/tiny-parser', 0.4]]) {
  const commits = history(name, weight);
  commits.unshift({ date: '2026-09-01T09:00:00Z', message: 'Initial commit', files: { 'README.md': '# ' + name + '\n', 'src/legacy-login.tsx': lines(77) } });
  for (const [date, message, files, branch] of recent[name] || []) commits.push({ date, message, files, branch });
  const opts = { remote: { main: 'main' } };
  if (name === 'work/web') opts.dirty = { 'src/banner.tsx': lines(50), 'notes.md': 'todo\n', 'src/new.tsx': 'x\n' };
  if (name === 'oss/tiny-parser') opts.remote = undefined;
  makeRepo(join(root, name), commits, opts);
}
makeRepo(join(root, 'scratch'));
console.log(root);
