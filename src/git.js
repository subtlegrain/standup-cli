import { execFile } from 'node:child_process';

const US = '\x1f'; // unit separator: between fields
const RS = '\x1e'; // record separator: between commits

const GIT_ENV = {
  GIT_TERMINAL_PROMPT: '0',
  GIT_OPTIONAL_LOCKS: '0',
  GIT_PAGER: 'cat',
  LC_ALL: 'C',
};

/** Run git in `cwd`; resolves stdout, rejects with stderr on failure. */
export function git(cwd, args, { run = execFile } = {}) {
  return new Promise((resolve, reject) => {
    run(
      'git',
      ['-C', cwd, '-c', 'core.quotepath=off', '-c', 'log.showSignature=false', ...args],
      { env: { ...process.env, ...GIT_ENV }, maxBuffer: 256 * 1024 * 1024, encoding: 'utf8' },
      (err, stdout, stderr) => {
        if (err) {
          err.stderr = stderr;
          reject(err);
        } else resolve(stdout);
      },
    );
  });
}

/** Like git() but resolves `fallback` instead of rejecting. */
export const gitSafe = (cwd, args, fallback = '') => git(cwd, args).catch(() => fallback);

export const LOG_FORMAT = `${RS}%H${US}%h${US}%at${US}%an${US}%ae${US}%S${US}%s`;

/** Strip ref prefixes from a %S source value. */
export function refToBranch(ref) {
  if (!ref) return null;
  return ref.replace(/^refs\/heads\//, '').replace(/^refs\/remotes\//, '').replace(/^refs\/tags\//, 'tag:');
}

/**
 * Parse `git log --format=LOG_FORMAT --numstat` output into commit objects.
 */
export function parseLog(out) {
  const commits = [];
  for (const chunk of out.split(RS)) {
    if (!chunk.trim()) continue;
    const nl = chunk.indexOf('\n');
    const header = nl === -1 ? chunk : chunk.slice(0, nl);
    const body = nl === -1 ? '' : chunk.slice(nl + 1);
    const [hash, shortHash, at, name, email, source, ...subjectParts] = header.split(US);
    const commit = {
      hash,
      shortHash,
      date: new Date(Number(at) * 1000),
      author: { name, email },
      branch: refToBranch(source),
      subject: subjectParts.join(US),
      additions: 0,
      deletions: 0,
      files: [],
    };
    for (const line of body.split('\n')) {
      if (!line) continue;
      const m = /^(-|\d+)\t(-|\d+)\t(.*)$/.exec(line);
      if (!m) continue;
      if (m[1] !== '-') commit.additions += Number(m[1]);
      if (m[2] !== '-') commit.deletions += Number(m[2]);
      commit.files.push(m[3]);
    }
    commits.push(commit);
  }
  return commits;
}

/** Parse the cheap activity log: one "%at US %an US %ae" line per commit. */
export function parseActivity(out) {
  const rows = [];
  for (const line of out.split('\n')) {
    if (!line) continue;
    const [at, name, email] = line.split(US);
    rows.push({ date: new Date(Number(at) * 1000), name, email });
  }
  return rows;
}

/**
 * Parse `git status --porcelain=v1 --branch`.
 * Returns { branch, detached, empty, dirtyFiles, ahead, behind, upstream }.
 */
export function parseStatus(out) {
  const lines = out.split('\n').filter(Boolean);
  const res = { branch: null, detached: false, empty: false, dirtyFiles: 0, upstream: null, ahead: 0, behind: 0 };
  for (const line of lines) {
    if (line.startsWith('## ')) {
      const h = line.slice(3);
      let m;
      if ((m = /^No commits yet on (.+)$/.exec(h)) || (m = /^Initial commit on (.+)$/.exec(h))) {
        res.branch = m[1];
        res.empty = true;
      } else if (h.startsWith('HEAD (no branch)')) {
        res.detached = true;
        res.branch = 'HEAD';
      } else {
        m = /^(.+?)(?:\.\.\.(\S+))?(?: \[(.*)\])?$/.exec(h);
        if (m) {
          res.branch = m[1];
          res.upstream = m[2] || null;
          const track = m[3] || '';
          const a = /ahead (\d+)/.exec(track);
          const b = /behind (\d+)/.exec(track);
          if (a) res.ahead = Number(a[1]);
          if (b) res.behind = Number(b[1]);
        }
      }
    } else {
      res.dirtyFiles++;
    }
  }
  return res;
}
