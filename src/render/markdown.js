import { fmtDay, fmtNum, plural } from '../util.js';

const RANGE_TITLE = { default: 'Yesterday', week: 'This week', since: 'Done' };

/** Paste-ready standup in Markdown (Slack / GitHub / Linear friendly). */
export function renderMarkdown(report) {
  const { range, totals } = report;
  const lines = [];
  lines.push(`**Standup — ${fmtDay(range.until)}**`);
  lines.push('');
  lines.push(`**${RANGE_TITLE[range.kind] || 'Done'}** _(since ${fmtDay(range.since)})_`);
  if (!report.repos.length) {
    lines.push('- No commits in this window.');
  }
  for (const repo of report.repos) {
    const branches = repo.branches.map((b) => `\`${b}\``).join(', ');
    lines.push(
      `- **${repo.name}** (${branches}) — ${plural(repo.commits.length, 'commit')}, +${fmtNum(repo.additions)}/−${fmtNum(repo.deletions)}`,
    );
    for (const c of repo.commits) lines.push(`  - ${c.subject.replace(/([*_`])/g, '\\$1')}`);
  }
  if (totals.commits) {
    lines.push('');
    lines.push(
      `_${plural(totals.commits, 'commit')} across ${plural(totals.repos, 'repo')}, +${fmtNum(totals.additions)}/−${fmtNum(totals.deletions)} in ${plural(totals.files, 'file')}._`,
    );
  }
  lines.push('');
  lines.push('**Today**');
  const today = [];
  for (const w of report.warnings) {
    if (w.type === 'unpushed') today.push(`- Push \`${w.branch}\` in **${w.repo}** (${plural(w.commits, 'unpushed commit')})`);
    else today.push(`- Finish work in progress in **${w.repo}** (${plural(w.files, 'uncommitted file')})`);
  }
  if (!today.length) today.push('- ');
  lines.push(...today);
  lines.push('');
  lines.push('**Blockers**');
  lines.push('- None');
  return lines.join('\n') + '\n';
}
