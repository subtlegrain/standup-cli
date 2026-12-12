#!/usr/bin/env node
import { run } from '../src/cli.js';

process.stdout.on('error', (err) => {
  if (err.code === 'EPIPE') process.exit(0); // e.g. `standup | head`
  throw err;
});

run(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (err) => {
    process.stderr.write(`standup: ${err?.stack || err}\n`);
    process.exitCode = 1;
  },
);
