// The log of the last trip, kept in a file on the phone so it can be shared after the drive, even after the app was
// closed. Only one trip is kept: the next trip replaces it.
//
// A trip's log starts when the engine is first seen running (rpm or speed above 0), with the connection lines written
// since connecting. It ends when the trip is saved. Adapter traffic is summed up once a second (commands, answers,
// NO DATA, errors, speed, rpm, GPS fixes); errors, app and recording-service events (screen on/off, Doze, service
// start or failure) are written as they happen.
//
// Lines are written by whatever runs: the polling loop, but also GPS fixes and Android events, which still reach the
// app when its timers are stopped. So a frozen polling loop shows up as GPS lines with no adapter traffic, and a
// "no polling for N s" line.
import { AppState, Platform, Share } from 'react-native';
import * as Application from 'expo-application';

const FILE_NAME = 'last-trip-log.txt';
const MAX_BYTES = 4_000_000; // past this, only events and errors are written
const PRE_MAX = 400; // connection lines kept until the trip starts

let pre: string[] = []; // since connecting, before the engine runs
let queue: string[] = []; // waiting to be written to the file
let active = false;
let startedAt = 0;
let bytes = 0;
let flushedAt = 0;
let writing: Promise<unknown> = Promise.resolve();
let memText = ''; // web: no file system, kept in memory

// traffic since the last summary line
let sent = 0, answers = 0, noData = 0, errors = 0, fixes = 0, lastSummary = 0;
let lastPoll = 0; // last answer to the polling loop
let stallNoted = 0;
let values: () => string = () => '';

const p2 = (n: number, w = 2) => String(n).padStart(w, '0');
const stamp = (d = new Date()) => `${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}.${p2(d.getMilliseconds(), 3)}`;
const day = (d: Date) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;

let fs: typeof import('expo-file-system') | null = null;
function file() {
  if (Platform.OS === 'web') return null;
  try {
    fs ??= require('expo-file-system') as typeof import('expo-file-system');
    return new fs.File(fs.Paths.document, FILE_NAME);
  } catch { return null; }
}

function write(text: string, append: boolean) {
  const f = file();
  if (!f) { memText = append ? memText + text : text; return; }
  writing = writing.then(() => f.write(text, { append })).catch(() => {});
}

function flush(force = false) {
  if (!active || !queue.length || (!force && Date.now() - flushedAt < 15_000)) return;
  flushedAt = Date.now();
  const text = queue.join('\n') + '\n';
  queue = [];
  write(text, true);
}

function push(dir: string, text: string, important = true) {
  const line = `${stamp()} ${dir} ${String(text).replace(/\r\n?|\n/g, ' | ')}`;
  if (!active) {
    pre.push(line);
    if (pre.length > PRE_MAX) pre.shift();
    return;
  }
  if (!important && bytes > MAX_BYTES) return;
  bytes += line.length + 1;
  queue.push(line);
  flush(dir === '!');
}

// The live values shown in the summary lines (speed, rpm…), given by lib/live.ts.
export function tripLogValues(f: () => string) { values = f; }

// A new connection: what was kept before it belongs to no trip.
export function tripLogConnect() {
  if (!active) pre = [];
  lastPoll = 0;
}

// dir: '#' event, '!' error.
export function tripLog(dir: '#' | '!', text: string) {
  push(dir, text);
}

// Every adapter line (lib/adapterLog.ts): counted, errors and notes written.
export function tripLogAdapter(dir: string, text: string) {
  if (dir === '>') sent++;
  else if (dir === '<') { answers++; if (/NO DATA/.test(text)) noData++; }
  else if (dir === '!') { errors++; push('!', text); }
  else push('#', text);
  summary();
}

// The polling loop got an answer (NO DATA counts).
export function tripLogPoll() {
  const now = Date.now();
  if (lastPoll && now - lastPoll > 10_000) push('!', `polling resumed after ${Math.round((now - lastPoll) / 1000)} s without an answer`);
  lastPoll = now;
  stallNoted = 0;
}

// A GPS fix. Fixes keep coming when the app's timers are stopped, so they show a frozen polling loop.
export function tripLogGps() {
  fixes++;
  const now = Date.now();
  if (lastPoll && now - lastPoll > 10_000 && now - stallNoted > 30_000) {
    stallNoted = now;
    push('!', `GPS fix, but no answer to the polling loop for ${Math.round((now - lastPoll) / 1000)} s (app ${AppState.currentState})`);
  }
  summary();
}

function summary() {
  const now = Date.now();
  if (!active || now - lastSummary < 1000) return;
  if (lastSummary && sent + answers + errors + fixes > 0) {
    const v = values();
    push('=', `${sent} sent, ${answers} answers${noData ? ` (${noData} NO DATA)` : ''}${errors ? `, ${errors} errors` : ''}, ${fixes} GPS${v ? ' · ' + v : ''}`, false);
  }
  sent = answers = noData = errors = fixes = 0;
  lastSummary = now;
}

// The engine runs: a new trip log replaces the last one, starting with the lines kept since connecting.
export function tripLogStart(header: string) {
  if (active) return;
  const d = new Date();
  startedAt = d.getTime();
  const c = (Platform.constants ?? {}) as { Brand?: string; Manufacturer?: string; Model?: string; Release?: string };
  const head = [
    `Vindici trip log · ${day(d)} ${stamp(d)}`,
    `App ${Application.nativeApplicationVersion ?? '?'} (build ${Application.nativeBuildVersion ?? '?'}) · ${Platform.OS} ${Platform.Version}` +
      (c.Model ? ` · ${[c.Manufacturer ?? c.Brand, c.Model].filter(Boolean).join(' ')}` : ''),
    header,
    'Lines: # event, ! error, = summary of the last second (adapter commands and answers, GPS fixes, live values)',
    '',
  ].join('\n') + '\n';
  const body = pre.length ? pre.join('\n') + '\n' : '';
  pre = [];
  queue = [];
  bytes = head.length + body.length;
  write(head + body, false);
  active = true;
  flushedAt = Date.now();
  sent = answers = noData = errors = fixes = 0;
  lastSummary = Date.now();
  push('#', 'trip started (engine running)');
}

// The trip was saved (or dropped): the log is complete until the next trip.
export function tripLogEnd(why: string) {
  if (!active) return;
  push('#', 'trip ended: ' + why);
  flush(true);
  active = false;
  pre = [];
}

export const tripLogActive = () => active;

// Added to the saved log even when no trip is running (e.g. a trip recovered at start-up after the app was killed).
export function tripLogNote(text: string) {
  if (active) { push('#', text); return; }
  if (file()?.exists || memText) write(`${stamp()} # ${text}\n`, true);
}

// The date of the saved log, or null when there is none.
export function lastTripLogAt(): number | null {
  if (startedAt) return startedAt;
  const f = file();
  try { return f?.exists ? (f.modificationTime ?? null) : memText ? Date.now() : null; } catch { return null; }
}

export async function shareTripLog() {
  flush(true);
  await writing;
  const f = file();
  if (!f) {
    if (!memText) throw new Error('The log is empty.');
    if (Platform.OS === 'web') console.log(memText);
    else await Share.share({ message: memText, title: 'Trip log' });
    return;
  }
  if (!f.exists) throw new Error('The log is empty.');
  const Sharing = require('expo-sharing') as typeof import('expo-sharing');
  await Sharing.shareAsync(f.uri, { mimeType: 'text/plain', dialogTitle: 'Trip log' });
}

// App going to the background or back: written, and the file brought up to date before Android may stop the app.
AppState.addEventListener('change', s => {
  push('#', 'app ' + s);
  if (s !== 'active') flush(true);
});
