# standup-cli

> **What you actually did yesterday, across every repo.** One command, zero config, offline, instant.

<!-- screenshot: ANSI output of scripts/make-demo.js rendered to PNG; swap in a native terminal capture any time -->
![standup-cli terminal screenshot](docs/screenshot.png)

```sh
npx github:subtlegrain/standup-cli
```

Run it from your code folder (e.g. `~/code`). It finds every git repo underneath, keeps only *your* commits since
the last working day (on Monday that covers Friday through Sunday), and prints this:

```text
  ╭─ standup ───────────────────────────────────────────────────────── v0.1.0 ─╮
  │ Fri 11 Dec → Mon 14 Dec 10:30  ·  ada@example.com                          │
  │ 9 commits  ·  3 repos  ·  +574 −77  ·  10 files                            │
  ╰────────────────────────────────────────────────────────────────────────────╯

  ▍work/web                                                  3 commits   +80 −77
  │ ⎇ main  ·  3 files touched
  ├─ Fri 14:05  ef87129  Chart tooltips follow the cursor                +38  −0
  ├─ Mon 08:55  89559d3  Show session expiry banner                      +42  −0
  └─ Mon 09:40  1e7cd72  Delete legacy login page                         +0 −77

  ▍work/api-server                                           5 commits   +472 −0
  │ ⎇ main · feat/sso  ·  6 files touched
  ├─ Fri 09:14  375dcab  Add JWT refresh endpoint                        +126 −0
  ├─ Fri 11:47  ff021c5  Rate-limit login attempts per IP                 +54 −0
  ├─ Fri 15:32  98d15b4  Return 429 with Retry-After header               +55 −0
  ├─ Sat 11:30  d9b7df9  Sketch SAML SSO flow                            +140 −0
  └─ Sun 20:10  d92797e  Handle IdP metadata refresh                      +97 −0

  ▍infra/terraform                                             1 commit   +22 −0
  │ ⎇ main  ·  1 file touched
  └─ Fri 16:20  f9c49a9  Bump staging node pool to 4 nodes                +22 −0

  3 other repos scanned with nothing new.

  ACTIVITY  last 12 weeks                           188 commits · 62 active days
            Oct         Nov            Dec
    Mon  ░░ ▒▒ ░░ ▒▒ ▒▒ ▒▒ ▒▒ ▒▒ ·· ▒▒ ░░ ░░
    Tue  ·· ░░ ▒▒ ·· ██ ██ ▒▒ ░░ ░░ ░░ ▒▒
    Wed  ░░ ░░ ▒▒ ░░ ▒▒ ▒▒ ▒▒ ·· ░░ ▓▓ ··
    Thu  ▒▒ ▒▒ ▒▒ ██ ░░ ░░ ▒▒ ░░ ░░ ▒▒ ▒▒
    Fri  ░░ ░░ ▓▓ ▓▓ ░░ ░░ ░░ ▒▒ ░░ ▒▒ ▒▒
    Sat  ░░ ·· ·· ·· ·· ·· ░░ ·· ·· ░░ ░░
    Sun  ░░ ·· ·· ░░ ░░ ░░ ░░ ·· ░░ ·· ░░
         less ·· ░░ ▒▒ ▓▓ ██ more

  streak 5 days (best 10)     busiest 14:00  ▁▁▁▁▁▁▁▁▂▆▆▇▁▂█▆▆▄▁▁▂▃▁▁
                                             0     6     12    18   23

  HEADS-UP
  ▲ you forgot to push work/api-server  feat/sso · 2 commits not on any remote
  ● work/web has 3 uncommitted files on main

  scanned 6 repos in 0.06s
```

## Usage

```sh
npx github:subtlegrain/standup-cli                 # since the last working day, every repo under cwd
npx github:subtlegrain/standup-cli --week          # last 7 days
npx github:subtlegrain/standup-cli --since 2026-12-01
npx github:subtlegrain/standup-cli --md | pbcopy   # paste-ready standup
npx github:subtlegrain/standup-cli --json          # pipe it somewhere
npx github:subtlegrain/standup-cli --html          # writes standup-YYYY-MM-DD.html
```

| Option | |
| --- | --- |
| `-r, --root <dir>` | where to look (default: cwd; a positional path also works) |
| `-d, --depth <n>` | how deep to search for repos (default 4; `node_modules` and dot-dirs are skipped) |
| `-a, --author <pattern>` | match author email or name (repeatable). Default: `git config user.email` |
| `-A, --all-authors` | include everyone |
| `-w, --week` / `-s, --since <date>` | change the window (`2026-12-01`, `3d`, `2w`, `yesterday`) |
| `-m, --md` / `-j, --json` / `--html` | output format |
| `-o, --out <file>` | write to a file |
| `--no-color` | plain output (`NO_COLOR` is honoured, and colour is off when piped) |

`--md` gives you something you can paste straight into Slack:

```markdown
**Standup — Mon 14 Dec**

**Yesterday** _(since Fri 11 Dec)_
- **work/web** (`main`) — 3 commits, +80/−77
  - Chart tooltips follow the cursor
  - Show session expiry banner
  - Delete legacy login page
- **work/api-server** (`main`, `feat/sso`) — 5 commits, +472/−0
  - Add JWT refresh endpoint
  - Rate-limit login attempts per IP
  - Return 429 with Retry-After header
  - Sketch SAML SSO flow
  - Handle IdP metadata refresh
- **infra/terraform** (`main`) — 1 commit, +22/−0
  - Bump staging node pool to 4 nodes

_9 commits across 3 repos, +574/−77 in 10 files._

**Today**
- Push `feat/sso` in **work/api-server** (2 unpushed commits)
- Finish work in progress in **work/web** (3 uncommitted files)

**Blockers**
- None
```

The **Today** section is pre-filled from what you left lying around: unpushed branches and uncommitted work.

## How it works

1. Walks the directory tree (depth 4, skipping `node_modules` and dot-dirs) looking for `.git`.
2. For each repo it runs `git log --branches --numstat` with `%x1f`/`%x1e`-separated fields, plus `git status`. That is a few git calls per repo, run in parallel under a concurrency cap.
3. Commits are filtered by author date and identity, then grouped by repo with +/- lines, files and branch names.
4. A cheap year-long `git log` feeds the 12-week heatmap, your streak and your busiest hour.
5. `git log --branches --not --remotes` finds commits you forgot to push. Nothing leaves your machine.

## Development

```sh
npm test                        # node:test, builds throwaway fixture repos
node scripts/make-demo.js /tmp/standup-demo   # realistic demo workspace
```

Zero runtime dependencies. Requires Node 22+ and git.

## License

MIT
