// Build deterministic fixture repos quickly via `git fast-import`.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const ADA = { name: 'Ada Lovelace', email: 'ada@example.com' };
export const BOB = { name: 'Bob Builder', email: 'bob@example.com' };

const GIT_ENV = {
  ...process.env,
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: ADA.name,
  GIT_AUTHOR_EMAIL: ADA.email,
  GIT_COMMITTER_NAME: ADA.name,
  GIT_COMMITTER_EMAIL: ADA.email,
  GIT_AUTHOR_DATE: '2026-01-01T00:00:00Z',
  GIT_COMMITTER_DATE: '2026-01-01T00:00:00Z',
};

export function git(cwd, args, input) {
  return execFileSync('git', ['-C', cwd, ...args], { env: GIT_ENV, input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
}

export function tempDir(prefix = 'standup-test-') {
  return mkdtempSync(join(tmpdir(), prefix));
}
export const cleanup = (dir) => rmSync(dir, { recursive: true, force: true });

/**
 * Write a global gitconfig with the given identity and point git at it.
 * Returns the path; affects process.env so the code under test sees it.
 */
export function useIdentity(dir, { name, email }) {
  const file = join(dir, '.gitconfig-test');
  writeFileSync(file, `[user]\n\tname = ${name}\n\temail = ${email}\n[init]\n\tdefaultBranch = main\n`);
  process.env.GIT_CONFIG_GLOBAL = file;
  process.env.GIT_CONFIG_NOSYSTEM = '1';
  GIT_ENV.GIT_CONFIG_GLOBAL = file;
  return file;
}

const data = (s) => `data ${Buffer.byteLength(s)}\n${s}\n`;

/**
 * Create a repo at `dir`.
 * commits: [{ date: ISO, author?: {name,email}, message, files: { path: content|null }, branch?: 'main' }]
 * opts: { head?: branch, remote?: { [branch]: revToMarkAsPushed }, dirty?: { path: content } }
 */
export function makeRepo(dir, commits = [], opts = {}) {
  mkdirSync(dir, { recursive: true });
  git(dir, ['init', '-q', '-b', 'main']);
  if (commits.length) {
    let stream = '';
    const tips = {};
    commits.forEach((c, i) => {
      const mark = i + 1;
      const branch = c.branch || 'main';
      const who = c.author || ADA;
      const ts = Math.floor(new Date(c.date).getTime() / 1000);
      stream += `commit refs/heads/${branch}\nmark :${mark}\n`;
      stream += `author ${who.name} <${who.email}> ${ts} +0000\n`;
      stream += `committer ${who.name} <${who.email}> ${ts} +0000\n`;
      stream += data(c.message);
      if (!tips[branch] && Object.keys(tips).length) {
        const base = c.from || 'main';
        stream += `from :${tips[base]}\n`;
      }
      for (const [path, content] of Object.entries(c.files || {})) {
        if (content === null) stream += `D ${path}\n`;
        else stream += `M 100644 inline ${path}\n${data(content)}`;
      }
      stream += '\n';
      tips[branch] = mark;
    });
    git(dir, ['fast-import', '--quiet'], stream);
    git(dir, ['checkout', '-q', '-f', opts.head || 'main']);
  }
  if (opts.remote) {
    git(dir, ['remote', 'add', 'origin', 'https://example.invalid/repo.git']);
    for (const [branch, rev] of Object.entries(opts.remote)) {
      const sha = git(dir, ['rev-parse', rev]).trim();
      git(dir, ['update-ref', `refs/remotes/origin/${branch}`, sha]);
    }
  }
  for (const [path, content] of Object.entries(opts.dirty || {})) {
    writeFileSync(join(dir, path), content);
  }
  return dir;
}

export const lines = (n, prefix = 'line') => Array.from({ length: n }, (_, i) => `${prefix} ${i + 1}`).join('\n') + '\n';

/**
 * A realistic little workspace used by several tests and the README sample.
 * "now" is Monday 2026-12-14 10:30 UTC.
 */
export const NOW = new Date('2026-12-14T10:30:00Z');

export function buildWorkspace(root) {
  // api-server: Ada's Friday + weekend work, a feature branch, unpushed commits.
  makeRepo(
    join(root, 'work', 'api-server'),
    [
      { date: '2026-11-20T10:00:00Z', message: 'Initial API skeleton', files: { 'src/server.js': lines(40), 'package.json': lines(12) } },
      { date: '2026-12-03T15:20:00Z', message: 'Add health check', files: { 'src/health.js': lines(18) } },
      { date: '2026-12-10T11:00:00Z', author: BOB, message: 'Bump dependencies', files: { 'package.json': lines(14) } },
      { date: '2026-12-11T09:14:00Z', message: 'Add JWT refresh endpoint', files: { 'src/auth.js': lines(120), 'src/server.js': lines(44) } },
      { date: '2026-12-11T14:02:00Z', message: 'Rate-limit login attempts', files: { 'src/limit.js': lines(35), 'src/auth.js': lines(126) } },
      { date: '2026-12-11T16:45:00Z', author: BOB, message: 'Fix CI cache key', files: { '.ci.yml': lines(9) } },
      { date: '2026-12-12T11:30:00Z', branch: 'feat/sso', message: 'Sketch SAML SSO flow', files: { 'src/sso.js': lines(80) } },
      { date: '2026-12-13T20:10:00Z', branch: 'feat/sso', message: 'Handle IdP metadata refresh', files: { 'src/sso.js': lines(95), 'test/sso.test.js': lines(40) } },
    ],
    { remote: { main: 'main' }, dirty: {} },
  );
  // web: Monday morning, a dirty working tree.
  makeRepo(
    join(root, 'work', 'web'),
    [
      { date: '2026-11-25T13:00:00Z', message: 'Scaffold dashboard', files: { 'app.tsx': lines(60) } },
      { date: '2026-12-09T10:00:00Z', message: 'Dark mode tokens', files: { 'theme.css': lines(30) } },
      { date: '2026-12-14T08:55:00Z', message: 'Show session expiry banner', files: { 'banner.tsx': lines(42), 'app.tsx': lines(64) } },
      { date: '2026-12-14T09:40:00Z', message: 'Delete legacy login page', files: { 'legacy.tsx': null, 'app.tsx': lines(61) } },
    ],
    { remote: { main: 'main' }, dirty: { 'banner.tsx': lines(50), 'notes.md': 'todo\n' } },
  );
  // dotfiles: personal, local-only, nothing this window.
  makeRepo(join(root, 'personal', 'dotfiles'), [
    { date: '2026-10-02T21:00:00Z', message: 'zshrc tweaks', files: { '.zshrc': lines(20) } },
  ]);
  // A brand-new empty repo.
  makeRepo(join(root, 'personal', 'scratch'));
  // Repos that must be ignored.
  makeRepo(join(root, 'work', 'node_modules', 'leftpad'), [{ date: '2026-12-11T10:00:00Z', message: 'ignored', files: { a: 'a\n' } }]);
  makeRepo(join(root, '.cache', 'hidden'), [{ date: '2026-12-11T10:00:00Z', message: 'ignored', files: { a: 'a\n' } }]);
  return root;
}
