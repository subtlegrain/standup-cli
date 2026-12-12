export const JSON_SCHEMA_VERSION = 1;

/** Plain, stable JSON shape (dates as ISO strings). */
export function toJSON(report) {
  return {
    schema: JSON_SCHEMA_VERSION,
    version: report.version,
    generatedAt: report.generatedAt.toISOString(),
    root: report.root,
    author: report.author,
    range: {
      kind: report.range.kind,
      since: report.range.since.toISOString(),
      until: report.range.until.toISOString(),
      label: report.range.label,
    },
    scanned: report.scanned,
    totals: report.totals,
    repos: report.repos.map((r) => ({
      name: r.name,
      path: r.path,
      currentBranch: r.currentBranch,
      branches: r.branches,
      additions: r.additions,
      deletions: r.deletions,
      files: r.files,
      commits: r.commits.map((c) => ({
        hash: c.hash,
        shortHash: c.shortHash,
        date: c.date.toISOString(),
        author: c.author,
        branch: c.branch,
        subject: c.subject,
        additions: c.additions,
        deletions: c.deletions,
        files: c.files,
      })),
    })),
    activity: {
      weeks: report.activity.weeks,
      start: report.activity.start,
      total: report.activity.total,
      activeDays: report.activity.activeDays,
      streak: report.activity.streak,
      busiestHour: report.activity.busiestHour,
      hours: report.activity.hours,
      days: report.activity.days.filter((d) => !d.future).map((d) => ({ date: d.date, count: d.count })),
    },
    warnings: report.warnings,
  };
}

export const renderJSON = (report) => JSON.stringify(toJSON(report), null, 2) + '\n';
