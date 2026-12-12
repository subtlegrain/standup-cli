import { fmtDay, fmtTime, dayName, fmtNum, plural, monthName, dateKey } from '../util.js';
import { level } from './terminal.js';

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const CSS = `
:root{--bg:#0d1117;--panel:#161b22;--line:#30363d;--fg:#e6edf3;--dim:#8b949e;--accent:#58a6ff;--add:#3fb950;--del:#f85149;--warn:#d29922;
--l0:#1c2129;--l1:#0e4429;--l2:#006d32;--l3:#26a641;--l4:#39d353}
@media (prefers-color-scheme:light){:root{--bg:#ffffff;--panel:#f6f8fa;--line:#d0d7de;--fg:#1f2328;--dim:#656d76;--accent:#0969da;--add:#1a7f37;--del:#cf222e;--warn:#9a6700;
--l0:#ebedf0;--l1:#9be9a8;--l2:#40c463;--l3:#30a14e;--l4:#216e39}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:14px/1.5 ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:920px;margin:0 auto;padding:40px 24px 64px}
code,.mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12.5px}
header h1{margin:0;font-size:28px;letter-spacing:-.02em}header p{margin:4px 0 0;color:var(--dim)}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:12px;margin:24px 0}
.tile{background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:14px 16px}
.tile b{display:block;font-size:24px;font-variant-numeric:tabular-nums}.tile>span{color:var(--dim);font-size:12px;text-transform:uppercase;letter-spacing:.06em}
section{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:20px;margin:16px 0}
section h2{margin:0 0 14px;font-size:13px;text-transform:uppercase;letter-spacing:.08em;color:var(--dim)}
.heat{display:grid;grid-template-columns:34px repeat(var(--weeks),18px);grid-template-rows:16px repeat(7,18px);gap:4px}
.heat .m{font-size:11px;color:var(--dim);white-space:nowrap}.heat .wd{font-size:11px;color:var(--dim);align-self:center}
.c{width:18px;height:18px;border-radius:4px;background:var(--l0);outline:1px solid rgba(127,127,127,.08)}
.c.l1{background:var(--l1)}.c.l2{background:var(--l2)}.c.l3{background:var(--l3)}.c.l4{background:var(--l4)}.c.f{visibility:hidden}
.legend{display:flex;gap:4px;align-items:center;color:var(--dim);font-size:11px;margin-top:10px}.legend .c{width:12px;height:12px;border-radius:3px}
.row{display:flex;gap:40px;flex-wrap:wrap;align-items:flex-end;justify-content:space-between}
.hours{display:flex;align-items:flex-end;gap:2px;height:64px}.hours div{width:9px;background:var(--accent);border-radius:2px 2px 0 0;min-height:2px;opacity:.85}
.axis{display:flex;justify-content:space-between;color:var(--dim);font-size:10px;width:262px}
.kv{color:var(--dim)}.kv b{color:var(--fg);font-size:20px;display:block}
.repo h3{margin:0;font-size:16px;display:flex;justify-content:space-between;gap:12px}
.br{display:inline-block;background:rgba(88,166,255,.12);color:var(--accent);border-radius:20px;padding:1px 9px;margin:6px 4px 10px 0;font-size:12px}
ul.commits{list-style:none;margin:0;padding:0}ul.commits li{display:grid;grid-template-columns:86px 64px 1fr auto;gap:10px;padding:6px 0;border-top:1px solid var(--line);align-items:baseline}
.t{color:var(--dim)}.h{color:var(--warn)}.add{color:var(--add)}.del{color:var(--del)}.s{overflow-wrap:anywhere}
.warn li{margin:6px 0}.warn{margin:0;padding-left:18px}.empty{color:var(--dim)}
footer{color:var(--dim);font-size:12px;text-align:center;margin-top:32px}
`;

function heatmap(act) {
  const weeks = [];
  for (let i = 0; i < act.days.length; i += 7) weeks.push(act.days.slice(i, i + 7));
  const cells = ['<div></div>'];
  weeks.forEach((wk, i) => {
    const [y, m] = wk[0].date.split('-').map(Number);
    const prev = i > 0 ? Number(weeks[i - 1][0].date.split('-')[1]) : null;
    const nextStartsMonth = i === 0 && weeks[1] && Number(weeks[1][0].date.split('-')[1]) !== m;
    const show = prev !== m && !nextStartsMonth;
    cells.push(`<div class="m">${show ? monthName(new Date(y, m - 1, 1)) : ''}</div>`);
  });
  ['Mon', '', 'Wed', '', 'Fri', '', 'Sun'].forEach((wd, r) => {
    cells.push(`<div class="wd">${wd}</div>`);
    for (const wk of weeks) {
      const d = wk[r];
      if (d.future) cells.push('<div class="c f"></div>');
      else
        cells.push(
          `<div class="c l${level(d.count, act.max)}" title="${d.date}: ${plural(d.count, 'commit')}"></div>`,
        );
    }
  });
  const legend = [0, 1, 2, 3, 4].map((l) => `<div class="c l${l}"></div>`).join('');
  return `<div class="heat" style="--weeks:${act.weeks}">${cells.join('')}</div>
<div class="legend">less ${legend} more</div>`;
}

/** Self-contained HTML report. */
export function renderHTML(report) {
  const { totals, range, activity: act } = report;
  const who = report.author.all ? 'all authors' : report.author.label;
  const multiDay = dateKey(range.since) !== dateKey(range.until);
  const hmax = Math.max(1, ...act.hours);
  const hours = act.hours
    .map((n, h) => `<div style="height:${Math.round((n / hmax) * 100)}%" title="${String(h).padStart(2, '0')}:00 — ${plural(n, 'commit')}"></div>`)
    .join('');
  const repos = report.repos
    .map(
      (r) => `<section class="repo">
<h3><span>${esc(r.name)}</span><span class="mono">${plural(r.commits.length, 'commit')} · <span class="add">+${fmtNum(r.additions)}</span> <span class="del">−${fmtNum(r.deletions)}</span></span></h3>
<div>${r.branches.map((b) => `<span class="br mono">⎇ ${esc(b)}</span>`).join('')}<span class="t">${plural(r.files.length, 'file')} touched</span></div>
<ul class="commits">${r.commits
        .map(
          (c) => `<li><span class="t mono">${multiDay ? dayName(c.date) + ' ' : ''}${fmtTime(c.date)}</span><span class="h mono">${esc(c.shortHash)}</span><span class="s">${esc(c.subject)}</span><span class="mono"><span class="add">+${fmtNum(c.additions)}</span> <span class="del">−${fmtNum(c.deletions)}</span></span></li>`,
        )
        .join('')}</ul></section>`,
    )
    .join('\n');
  const warnings = report.warnings.length
    ? `<section><h2>Heads-up</h2><ul class="warn">${report.warnings
        .map((w) =>
          w.type === 'unpushed'
            ? `<li>▲ You forgot to push <b>${esc(w.repo)}</b> <code>${esc(w.branch)}</code> — ${plural(w.commits, 'commit')} not on any remote</li>`
            : `<li>● <b>${esc(w.repo)}</b> has ${plural(w.files, 'uncommitted file')}${w.branch ? ` on <code>${esc(w.branch)}</code>` : ''}</li>`,
        )
        .join('')}</ul></section>`
    : '';
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Standup · ${esc(fmtDay(range.until))}</title><style>${CSS}</style></head>
<body><main>
<header><h1>Standup · ${esc(fmtDay(range.until))}</h1><p>${esc(range.label)} · ${esc(who)} · ${plural(report.scanned, 'repo')} scanned</p></header>
<div class="tiles">
<div class="tile"><b>${fmtNum(totals.commits)}</b><span>commits</span></div>
<div class="tile"><b>${fmtNum(totals.repos)}</b><span>repos</span></div>
<div class="tile"><b><span class="add">+${fmtNum(totals.additions)}</span></b><span>lines added</span></div>
<div class="tile"><b><span class="del">−${fmtNum(totals.deletions)}</span></b><span>lines removed</span></div>
<div class="tile"><b>${fmtNum(totals.files)}</b><span>files</span></div>
</div>
<section><h2>Activity · last ${act.weeks} weeks</h2>
<div class="row"><div>${heatmap(act)}</div>
<div><div class="row" style="gap:24px;margin-bottom:14px"><div class="kv"><b>${plural(act.streak.current, 'day')}</b>current streak</div><div class="kv"><b>${plural(act.streak.longest, 'day')}</b>longest</div><div class="kv"><b>${act.busiestHour ? String(act.busiestHour.hour).padStart(2, '0') + ':00' : '—'}</b>busiest hour</div></div>
<div class="hours">${hours}</div><div class="axis"><span>0</span><span>6</span><span>12</span><span>18</span><span>23</span></div></div></div>
</section>
${repos || '<section class="empty">No commits in this window.</section>'}
${warnings}
<footer>Generated by standup-cli v${esc(report.version)} · ${esc(report.generatedAt.toISOString())}</footer>
</main></body></html>
`;
}
