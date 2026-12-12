import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { join, dirname } from 'node:path';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { discoverRepos } from '../src/discover.js';
import { resolveRange, lastWorkingDay, parseSince } from '../src/range.js';
import { collect } from '../src/collect.js';
import { buildReport, activityStats } from '../src/report.js';
import { parseLog, parseStatus } from '../src/git.js';
import { run } from '../src/cli.js';
import { stripAnsi, width, truncate } from '../src/util.js';
import { buildWorkspace, makeRepo, tempDir, cleanup, useIdentity, lines, git, ADA, BOB, NOW } from './fixtures.js';

process.env.TZ = 'UTC';
const HERE = dirname(fileURLToPath(import.meta.url));
const BIN = join(HERE, '..', 'bin', 'standup.js');
const SNAP = join(HERE, '__snapshots__', 'standup.md');

/** Capture run() output in-process. */
async function cli(args, { cwd, now = NOW, env = {} } = {}) {
  let out = '';
  let err = '';
  const code = await run(args, {
    cwd,
    now,
    env: { ...process.env, ...env },
    stdout: { write: (s) => (out += s), isTTY: false, columns: 100 },
    stderr: { write: (s) => (err += s) },
  });
  return { code, out, err };
}

let root;
before(() => {
  root = tempDir();
  useIdentity(root, ADA);
  buildWorkspace(join(root, 'ws'));
});
after(() => cleanup(root));

describe('discovery', () => {
  test('finds repos, skips node_modules and dot-dirs, includes empty repos', async () => {
    const found = await discoverRepos(join(root, 'ws'));
    const rel = found.map((p) => p.slice(join(root, 'ws').length + 1));
    assert.deepEqual(rel, ['personal/dotfiles', 'personal/scratch', 'work/api-server', 'work/web']);
  });

  test('respects the depth limit (default 4)', async () => {
    const base = join(root, 'deep');
    makeRepo(join(base, 'a'));
    makeRepo(join(base, 'a1', 'b', 'c', 'd4'));
    makeRepo(join(base, 'a1', 'b', 'c', 'd', 'e5'));
    assert.equal((await discoverRepos(base)).length, 2);
    assert.equal((await discoverRepos(base, { maxDepth: 5 })).length, 3);
    assert.equal((await discoverRepos(base, { maxDepth: 1 })).length, 1);
  });

  test('root itself can be a repo', async () => {
    const found = await discoverRepos(join(root, 'ws', 'work', 'web'));
    assert.equal(found.length, 1);
  });
});

describe('ranges', () => {
  const at = (s) => new Date(s);
  test('Monday → previous Friday (covers the weekend)', () => {
    const r = resolveRange({ now: at('2026-12-14T10:30:00Z') });
    assert.equal(r.since.toISOString(), '2026-12-11T00:00:00.000Z');
    assert.equal(r.kind, 'default');
    assert.equal(r.label, 'Fri 11 Dec → Mon 14 Dec 10:30');
  });
  test('Tuesday → Monday, Sunday → Friday, Saturday → Friday', () => {
    assert.equal(lastWorkingDay(at('2026-12-15T09:00:00Z')).toISOString(), '2026-12-14T00:00:00.000Z');
    assert.equal(lastWorkingDay(at('2026-12-13T09:00:00Z')).toISOString(), '2026-12-11T00:00:00.000Z');
    assert.equal(lastWorkingDay(at('2026-12-12T09:00:00Z')).toISOString(), '2026-12-11T00:00:00.000Z');
  });
  test('--week is the last 7 days including today', () => {
    const r = resolveRange({ now: at('2026-12-14T10:30:00Z'), week: true });
    assert.equal(r.since.toISOString(), '2026-12-08T00:00:00.000Z');
  });
  test('--since accepts dates and relative values', () => {
    const now = at('2026-12-14T10:30:00Z');
    assert.equal(parseSince('2026-12-01', now).toISOString(), '2026-12-01T00:00:00.000Z');
    assert.equal(parseSince('3d', now).toISOString(), '2026-12-11T00:00:00.000Z');
    assert.equal(parseSince('2w', now).toISOString(), '2026-11-30T00:00:00.000Z');
    assert.equal(parseSince('yesterday', now).toISOString(), '2026-12-13T00:00:00.000Z');
    assert.throws(() => parseSince('whenever', now), /Could not understand/);
    assert.throws(() => resolveRange({ now, since: '2027-01-01' }), /future/);
  });
});

describe('git parsing', () => {
  test('parseLog handles numstat, binaries and %x1f separators', () => {
    const out =
      '\x1eaaa\x1fa1\x1f1765444440\x1fAda\x1fada@example.com\x1frefs/heads/main\x1fFix: a\x1fb\n\n3\t1\tsrc/x.js\n-\t-\timg.png\n' +
      '\x1ebbb\x1fb1\x1f1765444500\x1fBob\x1fbob@example.com\x1frefs/heads/feat/y\x1fEmpty commit\n';
    const [a, b] = parseLog(out);
    assert.equal(a.subject, 'Fix: a\x1fb');
    assert.equal(a.additions, 3);
    assert.equal(a.deletions, 1);
    assert.deepEqual(a.files, ['src/x.js', 'img.png']);
    assert.equal(b.branch, 'feat/y');
    assert.equal(b.files.length, 0);
  });
  test('parseStatus reads branch, tracking and dirty count', () => {
    const s = parseStatus('## main...origin/main [ahead 2, behind 1]\n M a.js\n?? b.js\n');
    assert.deepEqual([s.branch, s.upstream, s.ahead, s.behind, s.dirtyFiles], ['main', 'origin/main', 2, 1, 2]);
    assert.equal(parseStatus('## No commits yet on main\n').empty, true);
  });
});

describe('collection', () => {
  const ws = () => join(root, 'ws');
  const range = resolveRange({ now: NOW });

  async function report(author) {
    const paths = await discoverRepos(ws());
    const repos = await collect(paths, { root: ws(), range, author, now: NOW });
    return buildReport({ repos, range, now: NOW, root: ws(), author, version: 'test' });
  }

  test('default author filter keeps only my commits', async () => {
    const r = await report({ emails: [ADA.email], label: ADA.email });
    const subjects = r.repos.flatMap((x) => x.commits.map((c) => c.subject));
    assert.ok(!subjects.includes('Fix CI cache key'), 'Bob’s commit excluded');
    assert.equal(r.totals.commits, 6);
  });

  test('--author pattern and --all-authors', async () => {
    const bob = await report({ patterns: ['bob'], label: 'bob' });
    assert.deepEqual(bob.repos.flatMap((x) => x.commits.map((c) => c.subject)), ['Fix CI cache key']);
    const all = await report({ all: true, label: 'all' });
    assert.equal(all.totals.commits, 7);
  });

  test('line-stat totals, files touched and branch names', async () => {
    const r = await report({ emails: [ADA.email] });
    const api = r.repos.find((x) => x.name === 'work/api-server');
    // auth.js +120, server.js +4, limit.js +35, auth.js +6, sso.js +80, sso.js +15, test +40
    assert.equal(api.additions, 300);
    assert.equal(api.deletions, 0);
    assert.deepEqual(api.files, ['src/auth.js', 'src/limit.js', 'src/server.js', 'src/sso.js', 'test/sso.test.js']);
    assert.deepEqual(api.branches, ['feat/sso', 'main']);
    const web = r.repos.find((x) => x.name === 'work/web');
    assert.equal(web.additions, 46);
    assert.equal(web.deletions, 3);
    assert.deepEqual(r.totals, { commits: 6, repos: 2, additions: 346, deletions: 3, files: 7 });
  });

  test('unpushed and dirty-tree warnings', async () => {
    const r = await report({ emails: [ADA.email] });
    assert.deepEqual(r.warnings, [
      { type: 'unpushed', repo: 'work/api-server', branch: 'feat/sso', commits: 2 },
      { type: 'dirty', repo: 'work/web', branch: 'main', files: 2 },
    ]);
    const { out } = await cli(['--root', ws()]);
    assert.match(out, /you forgot to push work\/api-server\s+feat\/sso · 2 commits/);
    assert.match(out, /work\/web has 2 uncommitted files on main/);
  });

  test('empty repos and repos with no commits in range do not crash', async () => {
    const r = await report({ emails: [ADA.email] });
    assert.equal(r.scanned, 4);
    assert.equal(r.emptyRepos, 1);
    const { code, out } = await cli(['--root', join(ws(), 'personal')]);
    assert.equal(code, 0);
    assert.match(out, /No commits in this window/);
    const md = await cli(['--root', join(ws(), 'personal', 'scratch'), '--md']);
    assert.equal(md.code, 0);
    assert.match(md.out, /No commits in this window/);
  });

  test('commits made with GIT_AUTHOR_DATE / GIT_COMMITTER_DATE land in range', async () => {
    const dir = join(root, 'plain', 'repo');
    mkdirSync(dir, { recursive: true });
    git(dir, ['init', '-q', '-b', 'main']);
    const commit = (date, msg, who) => {
      writeFileSync(join(dir, 'f.txt'), lines(msg.length));
      git(dir, ['add', '-A']);
      execFileSync('git', ['-C', dir, 'commit', '-qm', msg], {
        env: {
          ...process.env,
          GIT_AUTHOR_DATE: date,
          GIT_COMMITTER_DATE: date,
          GIT_AUTHOR_NAME: who.name,
          GIT_AUTHOR_EMAIL: who.email,
          GIT_COMMITTER_NAME: who.name,
          GIT_COMMITTER_EMAIL: who.email,
        },
      });
    };
    commit('2026-12-10T12:00:00Z', 'too old', ADA); // Thursday
    commit('2026-12-11T08:00:00Z', 'friday work', ADA);
    commit('2026-12-12T08:00:00Z', 'bob on saturday', BOB);
    const { out } = await cli(['--root', join(root, 'plain'), '--json']);
    const j = JSON.parse(out);
    assert.deepEqual(j.repos[0].commits.map((c) => c.subject), ['friday work']);
  });
});

describe('outputs', () => {
  const ws = () => join(root, 'ws');

  test('--json schema', async () => {
    const { code, out } = await cli(['--root', ws(), '--json']);
    assert.equal(code, 0);
    const j = JSON.parse(out);
    assert.equal(j.schema, 1);
    assert.equal(typeof j.version, 'string');
    assert.equal(j.generatedAt, NOW.toISOString());
    assert.deepEqual(Object.keys(j.range).sort(), ['kind', 'label', 'since', 'until']);
    assert.deepEqual(j.author, { all: false, emails: [ADA.email], label: ADA.email });
    assert.equal(j.scanned, 4);
    assert.deepEqual(Object.keys(j.totals).sort(), ['additions', 'commits', 'deletions', 'files', 'repos']);
    for (const r of j.repos) {
      assert.deepEqual(Object.keys(r).sort(), ['additions', 'branches', 'commits', 'currentBranch', 'deletions', 'files', 'name', 'path']);
      for (const c of r.commits) {
        assert.match(c.hash, /^[0-9a-f]{40}$/);
        assert.ok(!Number.isNaN(Date.parse(c.date)));
        assert.equal(typeof c.subject, 'string');
        assert.equal(typeof c.additions, 'number');
        assert.ok(Array.isArray(c.files));
        assert.deepEqual(Object.keys(c.author).sort(), ['email', 'name']);
      }
    }
    assert.equal(j.activity.days.length, 7 * 11 + 1); // 11 full weeks + Monday
    assert.deepEqual(j.activity.streak, { current: 4, longest: 4 });
    assert.equal(j.activity.hours.length, 24);
    assert.ok(Array.isArray(j.warnings));
  });

  test('--md snapshot', async () => {
    const { out } = await cli(['--root', ws(), '--md']);
    if (process.env.UPDATE_SNAPSHOTS || !existsSync(SNAP)) {
      mkdirSync(dirname(SNAP), { recursive: true });
      writeFileSync(SNAP, out);
    }
    assert.equal(out, readFileSync(SNAP, 'utf8'));
  });

  test('--html writes a self-contained report', async () => {
    const file = join(root, 'report.html');
    const { out } = await cli(['--root', ws(), '--html', '-o', file]);
    assert.equal(out.trim(), file);
    const html = readFileSync(file, 'utf8');
    assert.match(html, /^<!doctype html>/);
    assert.match(html, /class="heat"/);
    assert.match(html, /Add JWT refresh endpoint/);
    assert.doesNotMatch(html, /<script|<link|https?:\/\//);
  });

  test('terminal output aligns and degrades without colour', async () => {
    const { out } = await cli(['--root', ws()]);
    assert.equal(out, stripAnsi(out), 'no ANSI when not a TTY');
    const commitLines = out.split('\n').filter((l) => /[├└]─/.test(l));
    assert.ok(commitLines.length >= 6);
    const widths = new Set(commitLines.map((l) => width(l)));
    assert.equal(widths.size, 1, 'right-aligned stats');
    assert.match(out, /Mon {2}(·· ){11}(██|▓▓|▒▒|░░)/);
  });

  test('truncate respects display width', () => {
    assert.equal(width(truncate('日本語のコミットメッセージ', 10)), 9);
    assert.equal(truncate('short', 10), 'short');
  });
});

describe('activity stats', () => {
  test('streak continues through an empty today and busiest hour is found', () => {
    const d = (s) => new Date(s);
    const s = activityStats([d('2026-12-11T14:00:00Z'), d('2026-12-12T14:30:00Z'), d('2026-12-13T09:00:00Z'), d('2026-12-01T14:00:00Z')], d('2026-12-14T08:00:00Z'));
    assert.deepEqual(s.streak, { current: 3, longest: 3 });
    assert.deepEqual(s.busiestHour, { hour: 14, commits: 3 });
    assert.equal(s.days.length, 84);
  });
});

describe('binary', () => {
  const runBin = (args, env = {}) =>
    spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8', env: { ...process.env, ...env } });

  test('--help and --version', () => {
    const h = runBin(['--help']);
    assert.equal(h.status, 0);
    assert.match(h.stdout, /Usage/);
    const v = runBin(['--version']);
    assert.match(v.stdout.trim(), /^\d+\.\d+\.\d+$/);
  });

  test('NO_COLOR wins over FORCE_COLOR-less TTY detection; FORCE_COLOR adds colour', () => {
    const args = ['--root', join(root, 'ws'), '--now', NOW.toISOString()];
    const coloured = runBin(args, { FORCE_COLOR: '1', NO_COLOR: '' });
    assert.match(coloured.stdout, /\x1b\[/);
    const plain = runBin(args, { FORCE_COLOR: '', NO_COLOR: '1' });
    assert.equal(plain.status, 0);
    assert.doesNotMatch(plain.stdout, /\x1b\[/);
  });

  test('unknown flags fail with a helpful message', () => {
    const r = runBin(['--bogus']);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /--help/);
  });
});

describe('performance', () => {
  test('50 repos scanned in under 3 s', async () => {
    const base = join(root, 'many');
    for (let i = 0; i < 50; i++) {
      const commits = [];
      for (let k = 0; k < 20; k++) {
        commits.push({
          date: new Date(Date.UTC(2026, 11, 14) - (k * 4 + (i % 3)) * 86400000 + 36000000).toISOString(),
          author: k % 3 ? ADA : BOB,
          message: `change ${k} in repo ${i}`,
          files: { [`src/f${k % 5}.js`]: lines(10 + k) },
        });
      }
      makeRepo(join(base, `group${i % 5}`, `repo${String(i).padStart(2, '0')}`), commits);
    }
    const t0 = performance.now();
    const { code, out } = await cli(['--root', base, '--json']);
    const ms = performance.now() - t0;
    assert.equal(code, 0);
    assert.equal(JSON.parse(out).scanned, 50);
    console.log(`    50 repos scanned in ${ms.toFixed(0)} ms`);
    assert.ok(ms < 3000, `took ${ms} ms`);
  });
});
