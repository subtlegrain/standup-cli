import { addDays, dateKey, startOfDay } from './util.js';

export const HEATMAP_WEEKS = 12;

/** Monday 00:00 of the week containing d. */
const mondayOf = (d) => addDays(startOfDay(d), -((d.getDay() + 6) % 7));

function rankBranches(commits, fallback) {
  const counts = new Map();
  for (const c of commits) if (c.branch) counts.set(c.branch, (counts.get(c.branch) || 0) + 1);
  const ranked = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([b]) => b);
  if (ranked.length === 0 && fallback) ranked.push(fallback);
  return ranked;
}

/** Compute heatmap cells, streaks and hour histogram from commit dates. */
export function activityStats(dates, now, weeks = HEATMAP_WEEKS) {
  const perDay = new Map();
  for (const d of dates) {
    const k = dateKey(d);
    perDay.set(k, (perDay.get(k) || 0) + 1);
  }
  const today = startOfDay(now);
  const start = addDays(mondayOf(now), -7 * (weeks - 1));
  const days = [];
  for (let d = start; d < addDays(start, weeks * 7); d = addDays(d, 1)) {
    const key = dateKey(d);
    days.push({ date: key, weekday: (d.getDay() + 6) % 7, count: perDay.get(key) || 0, future: d > today });
  }

  // Current streak: consecutive active days ending today (or yesterday, if today is still empty).
  let cursor = today;
  if (!perDay.get(dateKey(cursor))) cursor = addDays(cursor, -1);
  let current = 0;
  while (perDay.get(dateKey(cursor))) {
    current++;
    cursor = addDays(cursor, -1);
  }
  // Longest streak across all known activity.
  const keys = [...perDay.keys()].sort();
  let longest = 0;
  let run = 0;
  let prev = null;
  for (const k of keys) {
    const [y, m, dd] = k.split('-').map(Number);
    const d = new Date(y, m - 1, dd);
    run = prev && dateKey(addDays(prev, 1)) === k ? run + 1 : 1;
    longest = Math.max(longest, run);
    prev = d;
  }

  // Hours histogram over the heatmap window.
  const hours = new Array(24).fill(0);
  let windowTotal = 0;
  for (const d of dates) {
    if (d >= start && d <= now) {
      hours[d.getHours()]++;
      windowTotal++;
    }
  }
  let busiest = null;
  hours.forEach((n, h) => {
    if (n > 0 && (busiest === null || n > hours[busiest])) busiest = h;
  });
  const activeDays = days.filter((d) => d.count > 0).length;
  const max = Math.max(0, ...days.map((d) => d.count));
  return {
    weeks,
    start: dateKey(start),
    days,
    max,
    total: windowTotal,
    activeDays,
    streak: { current, longest },
    hours,
    busiestHour: busiest === null ? null : { hour: busiest, commits: hours[busiest] },
  };
}

/** Assemble the report model consumed by every renderer. */
export function buildReport({ repos, range, now, root, author, version }) {
  const active = repos
    .filter((r) => r.commits.length > 0)
    .map((r) => {
      const files = new Set();
      let additions = 0;
      let deletions = 0;
      for (const c of r.commits) {
        additions += c.additions;
        deletions += c.deletions;
        c.files.forEach((f) => files.add(f));
      }
      return {
        name: r.name,
        path: r.path,
        currentBranch: r.currentBranch,
        branches: rankBranches(r.commits, r.currentBranch),
        commits: r.commits,
        additions,
        deletions,
        files: [...files].sort(),
        last: r.commits[r.commits.length - 1].date,
      };
    })
    .sort((a, b) => b.last - a.last || a.name.localeCompare(b.name));

  const allFiles = new Set();
  for (const r of active) r.files.forEach((f) => allFiles.add(`${r.name}\0${f}`));

  const warnings = [];
  for (const r of [...repos].sort((a, b) => a.name.localeCompare(b.name))) {
    for (const u of r.unpushed) {
      warnings.push({ type: 'unpushed', repo: r.name, branch: u.branch, commits: u.commits });
    }
    if (r.dirtyFiles > 0) warnings.push({ type: 'dirty', repo: r.name, branch: r.currentBranch, files: r.dirtyFiles });
  }

  return {
    version,
    generatedAt: now,
    root,
    author,
    range,
    scanned: repos.length,
    emptyRepos: repos.filter((r) => r.empty).length,
    repos: active,
    totals: {
      commits: active.reduce((n, r) => n + r.commits.length, 0),
      repos: active.length,
      additions: active.reduce((n, r) => n + r.additions, 0),
      deletions: active.reduce((n, r) => n + r.deletions, 0),
      files: allFiles.size,
    },
    activity: activityStats(repos.flatMap((r) => r.activity), now),
    warnings,
  };
}
