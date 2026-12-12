import { parseArgs } from 'node:util';
import { readFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { discoverRepos } from './discover.js';
import { collect, defaultEmail } from './collect.js';
import { resolveRange } from './range.js';
import { buildReport } from './report.js';
import { gitSafe } from './git.js';
import { colorEnabled, dateKey } from './util.js';
import { renderTerminal } from './render/terminal.js';
import { renderMarkdown } from './render/markdown.js';
import { renderJSON } from './render/json.js';
import { renderHTML } from './render/html.js';

export const VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

export const HELP = `standup — what you actually did yesterday, across every repo.

Usage
  npx standup-cli [root] [options]

Range (default: since the last working day; on Monday that covers Fri–Sun)
  -w, --week              last 7 days
  -s, --since <date>      2026-01-31, 3d, 2w, yesterday, or any ISO date

Who
  -a, --author <pattern>  email or name substring (repeatable); default: git config user.email
  -A, --all-authors       everyone's commits

Where
  -r, --root <dir>        directory to scan (default: cwd)
  -d, --depth <n>         max directory depth to search (default: 4)

Output (default: coloured terminal digest)
  -m, --md                paste-ready Markdown standup
  -j, --json              machine-readable JSON
      --html              self-contained HTML report (written to a file)
  -o, --out <file>        write output to <file> instead of stdout
      --no-color          disable colour (NO_COLOR is honoured too)
  -h, --help              show this help
  -v, --version           show version

Examples
  npx standup-cli                   # yesterday, every repo under here
  npx standup-cli --week --md | pbcopy
  npx standup-cli ~/code --since 2w --html
`;

const OPTIONS = {
  root: { type: 'string', short: 'r' },
  depth: { type: 'string', short: 'd' },
  author: { type: 'string', short: 'a', multiple: true },
  'all-authors': { type: 'boolean', short: 'A' },
  week: { type: 'boolean', short: 'w' },
  since: { type: 'string', short: 's' },
  md: { type: 'boolean', short: 'm' },
  json: { type: 'boolean', short: 'j' },
  html: { type: 'boolean' },
  out: { type: 'string', short: 'o' },
  color: { type: 'boolean' },
  'no-color': { type: 'boolean' },
  now: { type: 'string' }, // hidden: for tests and reproducible screenshots
  concurrency: { type: 'string' }, // hidden
  help: { type: 'boolean', short: 'h' },
  version: { type: 'boolean', short: 'v' },
};

/**
 * Programmatic entry point. Returns an exit code; never calls process.exit.
 */
export async function run(argv, io = {}) {
  const {
    cwd = process.cwd(),
    env = process.env,
    stdout = process.stdout,
    stderr = process.stderr,
    now: injectedNow,
  } = io;
  const write = (s) => stdout.write(s);
  const fail = (msg) => {
    stderr.write(`standup: ${msg}\n`);
    return 2;
  };

  let values;
  let positionals;
  try {
    ({ values, positionals } = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true, strict: true }));
  } catch (err) {
    return fail(`${err.message}\nRun with --help for usage.`);
  }
  if (values.help) return write(HELP), 0;
  if (values.version) return write(`${VERSION}\n`), 0;

  const nowStr = values.now || env.STANDUP_NOW;
  const now = injectedNow || (nowStr ? new Date(nowStr) : new Date());
  if (Number.isNaN(now.getTime())) return fail(`invalid --now "${nowStr}"`);

  const root = resolve(cwd, values.root || positionals[0] || '.');
  const depth = values.depth === undefined ? 4 : Number(values.depth);
  if (!Number.isInteger(depth) || depth < 0) return fail('--depth must be a non-negative integer');

  let range;
  try {
    range = resolveRange({ now, week: values.week, since: values.since });
  } catch (err) {
    return fail(err.message);
  }

  const started = performance.now();
  let paths = await discoverRepos(root, { maxDepth: depth });
  if (paths.length === 0) {
    // Running from inside a repo's subdirectory: use the enclosing repo.
    const top = (await gitSafe(root, ['rev-parse', '--show-toplevel'])).trim();
    if (top) paths = [top];
  }
  if (paths.length === 0) {
    stderr.write(`standup: no git repositories found under ${root} (depth ${depth})\n`);
    return 1;
  }

  let author;
  if (values['all-authors']) author = { all: true, label: 'all authors' };
  else if (values.author?.length) author = { all: false, patterns: values.author, label: values.author.join(', ') };
  else {
    const email = await defaultEmail(root);
    if (email) author = { all: false, emails: [email], label: email };
    else {
      stderr.write('standup: git config user.email is not set; showing all authors (use --author to filter)\n');
      author = { all: true, label: 'all authors' };
    }
  }

  const repos = await collect(paths, {
    root,
    range,
    author,
    now,
    concurrency: values.concurrency ? Number(values.concurrency) : undefined,
  });
  const report = buildReport({ repos, range, now, root, author, version: VERSION });
  report.elapsedMs = performance.now() - started;

  let output;
  let defaultFile = null;
  if (values.json) output = renderJSON(report);
  else if (values.md) output = renderMarkdown(report);
  else if (values.html) {
    output = renderHTML(report);
    defaultFile = `standup-${dateKey(now)}.html`;
  } else {
    const flag = values['no-color'] ? false : values.color ? true : undefined;
    const color = values.out ? false : colorEnabled({ stream: stdout, env, flag });
    output = renderTerminal(report, { color, columns: stdout.columns || Number(env.COLUMNS) || 80 });
  }

  const outFile = values.out || defaultFile;
  if (outFile) {
    const target = resolve(cwd, outFile);
    await writeFile(target, output);
    write(`${target}\n`);
  } else {
    write(output);
  }
  return 0;
}
