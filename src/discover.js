import { readdir } from 'node:fs/promises';
import { join } from 'node:path';

const SKIP = new Set(['node_modules', 'bower_components', '__pycache__']);

/**
 * Find git repositories under `root` (inclusive), at most `maxDepth` levels
 * below it. Skips dot-directories, node_modules and friends, and symlinks.
 * Does not descend into a repo it found (except the root itself).
 */
export async function discoverRepos(root, { maxDepth = 4 } = {}) {
  const found = [];
  async function walk(dir, depth) {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return; // unreadable: ignore
    }
    const isRepo = entries.some((e) => e.name === '.git' && (e.isDirectory() || e.isFile()));
    if (isRepo) {
      found.push(dir);
      if (depth > 0) return;
    }
    if (depth >= maxDepth) return;
    const subdirs = entries.filter((e) => e.isDirectory() && !e.name.startsWith('.') && !SKIP.has(e.name));
    await Promise.all(subdirs.map((e) => walk(join(dir, e.name), depth + 1)));
  }
  await walk(root, 0);
  return found.sort();
}
