import { addDays, startOfDay, fmtDay, fmtTime, dateKey } from './util.js';

/** Most recent weekday strictly before `now`'s calendar day. */
export function lastWorkingDay(now) {
  let d = addDays(startOfDay(now), -1);
  while (d.getDay() === 0 || d.getDay() === 6) d = addDays(d, -1);
  return d;
}

/**
 * Parse a --since value. Accepts YYYY-MM-DD (local midnight), any ISO
 * timestamp, "today", "yesterday", or relative "3d" / "2w".
 */
export function parseSince(value, now) {
  const v = String(value).trim().toLowerCase();
  if (v === 'today') return startOfDay(now);
  if (v === 'yesterday') return addDays(startOfDay(now), -1);
  const rel = /^(\d+)\s*(d|day|days|w|week|weeks)$/.exec(v);
  if (rel) {
    const n = Number(rel[1]) * (rel[2].startsWith('w') ? 7 : 1);
    return addDays(startOfDay(now), -n);
  }
  const ymd = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (ymd) return new Date(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3]));
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) throw new Error(`Could not understand --since "${value}" (try 2026-01-31, 3d, 2w or yesterday)`);
  return d;
}

/**
 * Resolve the reporting window. Returns { since, until, kind, label }.
 *  - default: since 00:00 of the last working day (Monday → Friday, covering the weekend)
 *  - week:    the last 7 calendar days including today
 *  - since:   explicit start
 */
export function resolveRange({ now, week = false, since } = {}) {
  let start;
  let kind;
  if (since) {
    start = parseSince(since, now);
    kind = 'since';
  } else if (week) {
    start = addDays(startOfDay(now), -6);
    kind = 'week';
  } else {
    start = lastWorkingDay(now);
    kind = 'default';
  }
  if (start > now) throw new Error('--since is in the future');
  const sameDay = dateKey(start) === dateKey(now);
  const label = sameDay
    ? `${fmtDay(start)} ${fmtTime(start)} → ${fmtTime(now)}`
    : `${fmtDay(start)} → ${fmtDay(now)} ${fmtTime(now)}`;
  return { since: start, until: now, kind, label };
}
