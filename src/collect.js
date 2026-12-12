import { basename, relative } from 'node:path';
import { cpus } from 'node:os';
import { git, gitSafe, parseLog, parseActivity, parseStatus, refToBranch, LOG_FORMAT } from './git.js';
import { limiter, addDays, startOfDay } from './util.js';

export const ACTIVITY_DAYS = 365;

/** Build an author predicate from options. */
export function authorMatcher({ all = false, emails = [], patterns = [] } = {}) {
  if (all) return () => true;
  const e = emails.map((x) => x.toLowerCase());
  const p = patterns.map((x) => x.toLowerCase());
  return (author) => {
    const email = (author.email || '').toLowerCase();
    const name = (author.name || '').toLowerCase();
    if (e.includes(email)) return true;
    return p.some((pat) => email.includes(pat) || name.includes(pat));
  };
}

const isoSeconds = (d) => `@${Math.floor(d.getTime() / 1000)}`;

/** Gather everything we know about one repository. */
async function scanRepo(path, { root, range, matches, now, limit }) {
  const g = (args, fallback = '') => limit(() => gitSafe(path, args, fallback));
  const status = parseStatus(await g(['status', '--porcelain=v1', '--branch', '--untracked-files=normal']));
  const rel = relative(root, path);
  const repo = {
    name: rel && !rel.startsWith('..') ? rel : basename(path),
    path,
    currentBranch: status.branch,
    empty: status.empty,
    dirtyFiles: status.dirtyFiles,
    hasRemote: false,
    unpushed: [],
    commits: [],
    activity: [],
  };
  if (status.empty) return repo;

  const refs = ['--branches'];
  if (status.detached) refs.push('HEAD');
  // git's --since walks by committer date; give it a day of slack and filter by author date below.
  const slack = addDays(range.since, -1);
  const activityStart = addDays(startOfDay(now), -ACTIVITY_DAYS);

  const [remotes, logOut, actOut] = await Promise.all([
    g(['remote']),
    g(['log', ...refs, '--source', '--no-merges', '--numstat', `--format=${LOG_FORMAT}`, `--since=${isoSeconds(slack)}`]),
    g(['log', ...refs, '--no-merges', '--format=%at%x1f%an%x1f%ae', `--since=${isoSeconds(activityStart)}`]),
  ]);

  repo.hasRemote = remotes.trim().length > 0;
  repo.commits = parseLog(logOut)
    .filter((c) => c.date >= range.since && c.date <= range.until && matches(c.author))
    .sort((a, b) => a.date - b.date);
  repo.activity = parseActivity(actOut)
    .filter((r) => r.date <= now && matches({ name: r.name, email: r.email }))
    .map((r) => r.date);

  if (repo.hasRemote) {
    const out = await g(['log', '--branches', '--not', '--remotes', '--no-merges', '--source', '--format=%S']);
    const counts = new Map();
    for (const line of out.split('\n')) {
      if (!line) continue;
      const b = refToBranch(line);
      counts.set(b, (counts.get(b) || 0) + 1);
    }
    repo.unpushed = [...counts].map(([branch, commits]) => ({ branch, commits })).sort((a, b) => b.commits - a.commits);
  }
  return repo;
}

/**
 * Scan all repos in parallel (git calls share a concurrency cap).
 */
export async function collect(paths, { root, range, author, now, concurrency } = {}) {
  const limit = limiter(concurrency || Math.max(4, cpus().length * 4));
  const matches = authorMatcher(author);
  const repos = await Promise.all(paths.map((p) => scanRepo(p, { root, range, matches, now, limit })));
  return repos;
}

/** Read the default identity from git config (global/system, or the root repo). */
export async function defaultEmail(cwd) {
  try {
    return (await git(cwd, ['config', 'user.email'])).trim() || null;
  } catch {
    return null;
  }
}
