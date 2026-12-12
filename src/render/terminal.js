import {
  makePainter, width, truncate, padEnd, padStart, fmtNum, plural, fmtDay, fmtTime, dayName, monthName, dateKey,
} from '../util.js';

const SPARK = '▁▂▃▄▅▆▇█';
const SHADES = ['··', '░░', '▒▒', '▓▓', '██'];
const LEVEL_STYLE = [['gray'], ['green'], ['green'], ['greenBright'], ['bold', 'greenBright']];
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function level(count, max) {
  if (!count) return 0;
  const r = count / max;
  return r <= 0.25 ? 1 : r <= 0.5 ? 2 : r <= 0.75 ? 3 : 4;
}

export function sparkline(values) {
  const max = Math.max(...values);
  if (max === 0) return SPARK[0].repeat(values.length);
  return values.map((v) => (v === 0 ? SPARK[0] : SPARK[Math.max(1, Math.round((v / max) * 7))])).join('');
}

function heatmapLines(act, paint) {
  const lines = [];
  const weeks = [];
  for (let i = 0; i < act.days.length; i += 7) weeks.push(act.days.slice(i, i + 7));
  // Month labels: above each column whose Monday starts a new month (GitHub style).
  const labels = [];
  weeks.forEach((wk, i) => {
    const [y, m] = wk[0].date.split('-').map(Number);
    const prev = i > 0 ? Number(weeks[i - 1][0].date.split('-')[1]) : null;
    if (prev !== m) labels.push({ col: i * 3, text: monthName(new Date(y, m - 1, 1)) });
  });
  if (labels.length > 1 && labels[1].col - labels[0].col < 4) labels.shift();
  let header = '';
  for (const l of labels) if (header.length < l.col) header = header.padEnd(l.col) + l.text;
  lines.push('       ' + paint('dim', header));
  for (let wd = 0; wd < 7; wd++) {
    let row = paint('dim', `  ${WEEKDAYS[wd]}  `);
    weeks.forEach((wk) => {
      const d = wk[wd];
      if (!d || d.future) row += '   ';
      else {
        const lv = level(d.count, act.max);
        row += paint(LEVEL_STYLE[lv], SHADES[lv]) + ' ';
      }
    });
    lines.push(row.trimEnd());
  }
  const legend = SHADES.map((s, i) => paint(LEVEL_STYLE[i], s)).join(' ');
  lines.push('       ' + paint('dim', 'less ') + legend + paint('dim', ' more'));
  return lines;
}

function box(lines, w, paint, title, right) {
  const inner = w - 2;
  let top = '╭─ ' + paint(['bold', 'cyan'], title) + ' ';
  const rightPart = right ? ' ' + paint('dim', right) + ' ─╮' : '─╮';
  top += '─'.repeat(Math.max(1, w - width(top) - width(rightPart))) + rightPart;
  const out = [top.replace(/[╭─╮]+/g, (m) => paint('gray', m))];
  for (const l of lines) {
    out.push(paint('gray', '│') + ' ' + padEnd(l, inner - 2) + ' ' + paint('gray', '│'));
  }
  out.push(paint('gray', '╰' + '─'.repeat(inner) + '╯'));
  return out;
}

const stat = (paint, add, del) => paint('green', `+${fmtNum(add)}`) + ' ' + paint('red', `−${fmtNum(del)}`);

/** Render the report for a terminal. Returns a string. */
export function renderTerminal(report, { color = false, columns = 80 } = {}) {
  const paint = makePainter(color);
  const W = Math.max(60, Math.min(columns || 80, 110)) - 2; // usable width after 2-space indent
  const out = [];
  const push = (s = '') => out.push(s === '' ? '' : '  ' + s);
  const { totals, range, activity: act } = report;
  const who = report.author.all ? 'all authors' : report.author.label;

  // ── Header ──────────────────────────────────────────────
  const summary = totals.commits
    ? [
        paint('bold', plural(totals.commits, 'commit')),
        paint('bold', plural(totals.repos, 'repo')),
        stat(paint, totals.additions, totals.deletions),
        plural(totals.files, 'file'),
      ].join(paint('gray', '  ·  '))
    : paint('yellow', 'No commits in this window — quiet day?');
  const headerLines = [
    paint('bold', range.label) + paint('gray', '  ·  ') + paint('magenta', who),
    summary,
  ];
  box(headerLines, W, paint, 'standup', `v${report.version}`).forEach((l) => push(l));
  push('');

  // ── Repos ───────────────────────────────────────────────
  const multiDay = dateKey(range.since) !== dateKey(range.until);
  for (const repo of report.repos) {
    const right = `${plural(repo.commits.length, 'commit')}   ${stat(paint, repo.additions, repo.deletions)}`;
    const left = paint(['bold', 'cyan'], '▍' + repo.name);
    push(padEnd(left, W - width(right)) + right);
    const branches = repo.branches.map((b, i) => paint(i === 0 ? 'magenta' : 'dim', b)).join(paint('gray', ' · '));
    push(paint('gray', '│ ') + '⎇ ' + branches + paint('gray', `  ·  ${plural(repo.files.length, 'file')} touched`));

    const addW = Math.max(...repo.commits.map((c) => width(`+${fmtNum(c.additions)}`)));
    const delW = Math.max(...repo.commits.map((c) => width(`−${fmtNum(c.deletions)}`)));
    repo.commits.forEach((c, i) => {
      const last = i === repo.commits.length - 1;
      const branchGlyph = paint('gray', last ? '└─ ' : '├─ ');
      const when = multiDay ? `${dayName(c.date)} ${fmtTime(c.date)}` : fmtTime(c.date);
      const st =
        paint('green', padStart(`+${fmtNum(c.additions)}`, addW)) + ' ' + paint('red', padStart(`−${fmtNum(c.deletions)}`, delW));
      const fixed = 3 + width(when) + 2 + 7 + 2 + 2 + addW + 1 + delW;
      const subject = truncate(c.subject, Math.max(10, W - fixed));
      const line =
        branchGlyph + paint('dim', when) + '  ' + paint('yellow', c.shortHash.padEnd(7).slice(0, 7)) + '  ' + subject;
      push(padEnd(line, W - width(st)) + st);
    });
    push('');
  }
  if (!totals.commits) {
    push(paint('dim', `Scanned ${plural(report.scanned, 'repo')}; nothing by ${who} since ${fmtDay(range.since)}.`));
    push(paint('dim', 'Try --week, --since 2w or --all-authors.'));
    push('');
  } else {
    const quiet = report.scanned - report.repos.length;
    if (quiet > 0) {
      push(paint('dim', `${plural(quiet, 'other repo')} scanned with nothing new.`));
      push('');
    }
  }

  // ── Activity ────────────────────────────────────────────
  const actRight = `${plural(act.total, 'commit')} · ${plural(act.activeDays, 'active day')}`;
  push(padEnd(paint(['bold'], 'ACTIVITY') + paint('dim', `  last ${act.weeks} weeks`), W - width(actRight)) + paint('dim', actRight));
  heatmapLines(act, paint).forEach((l) => push(l));
  push('');
  const streakTxt =
    paint('dim', 'streak ') +
    paint(['bold', act.streak.current ? 'yellow' : 'gray'], plural(act.streak.current, 'day')) +
    paint('dim', ` (best ${act.streak.longest})`);
  const busy = act.busiestHour
    ? paint('dim', 'busiest ') + paint('bold', `${String(act.busiestHour.hour).padStart(2, '0')}:00`) + '  '
    : '';
  const spark = paint('cyan', sparkline(act.hours));
  const lead = padEnd(streakTxt, 28) + busy;
  push(lead + spark);
  push(' '.repeat(width(lead)) + paint('dim', '0     6     12    18   23'));

  // ── Warnings ────────────────────────────────────────────
  if (report.warnings.length) {
    push('');
    push(paint(['bold'], 'HEADS-UP'));
    const shown = report.warnings.slice(0, 10);
    for (const w of shown) {
      if (w.type === 'unpushed') {
        push(
          paint('yellow', '▲ ') + 'you forgot to push ' + paint(['bold', 'cyan'], w.repo) + paint('dim', '  ') +
            paint('magenta', w.branch) + paint('dim', ` · ${plural(w.commits, 'commit')} not on any remote`),
        );
      } else {
        push(
          paint('blue', '● ') + paint(['bold', 'cyan'], w.repo) + ' has ' + paint('bold', plural(w.files, 'uncommitted file')) +
            paint('dim', w.branch ? ` on ${w.branch}` : ''),
        );
      }
    }
    if (report.warnings.length > shown.length) push(paint('dim', `…and ${report.warnings.length - shown.length} more (see --json)`));
  }
  if (report.elapsedMs !== undefined) {
    push('');
    push(paint('dim', `scanned ${plural(report.scanned, 'repo')} in ${(report.elapsedMs / 1000).toFixed(2)}s`));
  }
  push('');
  return out.join('\n') + '\n';
}
