#!/usr/bin/env node
// `pnpm field`: starts the API and the web app on this laptop for use away from home, with no internet needed.
//
// By default both answer only this machine: the API on 127.0.0.1:8000 and the web app's dev server on localhost:5173.
// `pnpm field --lan` is the opt-in for a phone on the same network. It builds the web app and serves that build
// with `vite preview` on every interface, never the dev server, which hands out any file in the repository by its
// /@fs/ path. The API stays on 127.0.0.1 behind the web app's /api proxy, which refuses media discover to any client
// that is not this machine (scripts/field-proxy-guard.mjs), and the API accepts exactly one more origin, this
// laptop's private network address on the web port.
//
// In both modes it also starts the music sources server (apps/web/spike/music/serveSources.mjs) on 127.0.0.1, and the
// web app's /music-sources/ proxy hands its samples to the laptop and the phone from the app's own origin.
// See docs/FIELD_USE.md.

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { fieldCheck, formatReport, realProbes } from './field-check.mjs';
import { encodeQr } from './qr.mjs';

export const API_PORT = 8000;
export const WEB_PORT = 5173;
/** serveSources.mjs's own default port */
export const MUSIC_PORT = 5199;
/** Where the app fetches the music from: a path on its own origin, which apps/web/vite.config.ts proxies */
export const MUSIC_BASE = '/music-sources/';
const MUSIC_SERVER = 'apps/web/spike/music/serveSources.mjs';
const MUSIC_SOURCES_DIR = '.cache/music/sources';
export const DEFAULT_ORIGINS = Object.freeze([`http://localhost:${WEB_PORT}`, `http://127.0.0.1:${WEB_PORT}`]);
const API_HOST = '127.0.0.1';
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const USAGE = `Usage: pnpm field [--check] [--lan] [--api-port <port>] [--web-port <port>] [--music-port <port>]

Starts the Albedian API (http://${API_HOST}:${API_PORT}) and web app (http://localhost:${WEB_PORT}) on this laptop.
  --lan              build the web app and also serve that build to a phone on the same network at this
                     laptop's network address. Any device on that network can then open it, upload, solve
                     and send voice commands. Use it only on a network you trust. Off unless given.
  --check            start nothing: report what a field run needs on this laptop and what is missing.
  --api-port <port>  API port (default ${API_PORT}); --web-port <port> web app port (default ${WEB_PORT});
  --music-port <port> music sources server port on 127.0.0.1 (default ${MUSIC_PORT}).
Stop all three with Ctrl+C.`;

function parsePort(flag, value) {
  const port = Number(value);
  if (!/^\d+$/.test(String(value)) || port < 1024 || port > 65535) {
    throw new Error(`${flag} needs a port from 1024 to 65535, not ${value ?? 'nothing'}.`);
  }
  return port;
}

/** Parses the command line: only --lan, --check, --api-port, --web-port, --music-port and --help are accepted. */
export function parseFieldArgs(argv) {
  const options = { lan: false, help: false, check: false, apiPort: API_PORT, webPort: WEB_PORT, musicPort: MUSIC_PORT };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--lan') options.lan = true;
    else if (arg === '--help' || arg === '-h') options.help = true;
    else if (arg === '--check') options.check = true;
    else if (arg === '--api-port') options.apiPort = parsePort(arg, argv[++i]);
    else if (arg === '--web-port') options.webPort = parsePort(arg, argv[++i]);
    else if (arg === '--music-port') options.musicPort = parsePort(arg, argv[++i]);
    else throw new Error(`Unknown option ${arg}. ${USAGE}`);
  }
  return options;
}

/** True for an IPv4 address in 10.0.0.0/8, 172.16.0.0/12 or 192.168.0.0/16. */
export function isPrivateIPv4(address) {
  const parts = String(address).split('.').map(Number);
  if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) return false;
  const [a, b] = parts;
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

/** The first private IPv4 address among the interfaces, or null. Loopback, link-local and IPv6 are skipped. */
export function pickLanAddress(interfaces = os.networkInterfaces()) {
  for (const entries of Object.values(interfaces)) {
    for (const entry of entries ?? []) {
      const ipv4 = entry.family === 'IPv4' || entry.family === 4;
      if (ipv4 && !entry.internal && isPrivateIPv4(entry.address)) return entry.address;
    }
  }
  return null;
}

/** The two commands to run, their environments and the URLs to print. Starts nothing. */
export function fieldPlan({ lan, lanAddress = null, env, apiPort = API_PORT, webPort = WEB_PORT, musicPort = MUSIC_PORT }) {
  if (lan && !lanAddress) {
    throw new Error('--lan found no private network address on this laptop. Join the same Wi-Fi or hotspot as the phone first.');
  }
  if (lan && !isPrivateIPv4(lanAddress)) {
    throw new Error(`--lan: ${lanAddress} is not a private network address; refusing to open the app on it.`);
  }
  const phoneUrl = lan ? `http://${lanAddress}:${webPort}` : null;
  const local = [`http://localhost:${webPort}`, `http://127.0.0.1:${webPort}`];
  const origins = lan ? [...local, phoneUrl] : local;

  // The shell's own origin and host lists never reach the API here: a wildcard set there must not open it.
  // first-use-sample-three: the laptop makes the sample night at its own start when it is not there yet (in the
  // background, by the setup step itself: services/samples/make.py)
  // The API's output passes through this script (passOutputThrough), so Python writes it unbuffered, as to a terminal
  const apiEnv = { ...env, ALBEDIAN_CORS_ORIGINS: origins.join(','), ALBEDIAN_SAMPLES_AT_START: '1', PYTHONUNBUFFERED: '1' };
  delete apiEnv.ALBEDIAN_TRUSTED_HOSTS;

  return {
    // Under --lan the network gets the built app alone: the dev server would hand out any repository file by /@fs/ path
    // Vite bakes VITE_ values into the build, so the music base for the --lan build is set here
    // field-start-fast-one: the web package's own build (apps/web/package.json) without its typecheck, which changes
    // nothing the build serves and took 8.8 s of a 15.4 s field build with no line printed [tested, discovery walk];
    // it stays in pnpm typecheck, the package's own build and CI's gates
    // lan-build-lines-one: nor the public folder's check as a step of its own, since the web app's Vite config runs the
    // same check as a plugin at build start and refuses the build itself (scripts/verify-public-tracked.mjs); and the
    // vite build at error level, so a judge's first screen holds no table of built files, no advice on chunk sizes and
    // no OK line twice, while a failing build still prints why
    build: lan
      ? {
          steps: [
            { command: 'pnpm', args: ['--filter', '@albedian/web', 'exec', 'vite', 'build', '--logLevel', 'error'] },
            // field-music-quiet-one: the check says OK on stdout, a long line a judge need not read, and why it refused
            // on stderr, which stays on the screen with the build's own failure line after it
            { command: process.execPath, args: ['scripts/check-built-page.mjs', 'apps/web/dist'], stdio: ['inherit', 'ignore', 'inherit'] },
          ],
          // phone-code-home-one (UIUX-phone-code-READY.md Q3): the phone's address, baked into this start's build, for the
          // laptop's home to offer as a code at its own host (apps/web/src/components/phoneAddress.ts)
          env: { ...env, VITE_ALBEDIAN_MUSIC_SOURCES: MUSIC_BASE, VITE_ALBEDIAN_PHONE_URL: phoneUrl },
        }
      : null,
    api: {
      command: 'uv',
      // No access log: it prints each request line with its query string, so a GET route that took a capture time
      // or place there, now or later, would put it on the screen
      // field-vite-quiet-one: at warning level, uvicorn's own lines (its address among them, which answers JSON 404 in a
      // browser) stay off the screen before the ready line; the level covers uvicorn's loggers only, so its errors and
      // the app's own warnings still print
      args: [
        'run', 'uvicorn', 'services.api:app', '--host', API_HOST, '--port', String(apiPort), '--no-access-log',
        '--log-level', 'warning',
      ],
      env: apiEnv,
      // Its output comes through this script (startStep), so the waiting line is cleared before each piece of it
      stdio: ['inherit', 'pipe', 'pipe'],
    },
    web: {
      command: 'pnpm',
      args: [
        '--filter',
        '@albedian/web',
        'exec',
        'vite',
        ...(lan ? ['preview'] : []),
        '--host',
        lan ? '0.0.0.0' : 'localhost',
        '--port',
        String(webPort),
        '--strictPort',
        // field-vite-quiet-one: at warn level, Vite's banner with its own Local and Network addresses stays off the
        // screen, so the one address a judge sees is the ready line's, given once the sample night is made; Vite's
        // banner came 47 s before it on a first start, and a page opened from it had Upload alone until a reload
        '--logLevel',
        'warn',
      ],
      // The dev server and preview both read the proxy targets from here (apps/web/vite.config.ts)
      env: {
        ...env,
        ALBEDIAN_API_TARGET: `http://${API_HOST}:${apiPort}`,
        ALBEDIAN_MUSIC_TARGET: `http://${API_HOST}:${musicPort}`,
        VITE_ALBEDIAN_MUSIC_SOURCES: MUSIC_BASE,
      },
      // Straight to the terminal: no pipe of its own that this script would have to drain
      stdio: 'inherit',
    },
    // serveSources.mjs binds 127.0.0.1 itself; only the web app's /music-sources/ proxy reaches it.
    // field-music-quiet-one: its one stdout line is its own address, which opens an empty 404, before the ready line
    // (whose music line says whether the files are there), so stdout is dropped; stderr, where a start that fails says
    // why, comes through this script like the API's, the waiting line cleared first
    music: { command: process.execPath, args: [MUSIC_SERVER, '--port', String(musicPort)], env: { ...env }, stdio: ['inherit', 'ignore', 'pipe'] },
    healthUrl: `http://${API_HOST}:${apiPort}/api/health`,
    laptopUrl: `http://localhost:${webPort}`,
    phoneUrl,
  };
}

/** Runs the --lan build's steps in order from `cwd`, each with the build's environment and its output on the
 * terminal; null once every step has passed, or why the first that failed did (and the steps after it never run). */
export function runBuild(build, cwd, run = spawnSync) {
  for (const step of build.steps) {
    const result = run(step.command, step.args, { cwd, env: build.env, stdio: step.stdio ?? 'inherit' });
    if (result.error || result.status !== 0) return result.error?.message ?? result.signal ?? `exit code ${result.status}`;
  }
  return null;
}

function portIsFree(port, host) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.listen({ port, host, exclusive: true }, () => server.close(() => resolve(true)));
  });
}

/** How long the start waits for the API before its line shows: a warm start answers in about 2 s (SUBMISSION, 27 Nov). */
export const WAIT_LINE_AFTER_MS = 5_000;
/** Seconds between the line's copies when the output is not a terminal, where it cannot be redrawn in place. */
const WAIT_LINE_EVERY_S = 10;
/**
 * The longest the start waits for the sample night once the API answers: the solve job's own time limit
 * (SOLVE_JOB_TIME_LIMIT_SEC in services/ingest/jobs.py, which field.test.mjs holds equal), since the make's fetch of
 * the photo may take far longer (AUDIT-C's N1 on sample-ready-at-start-one, DECIDED-BY-LEAD 29 Nov 16:45).
 */
export const SAMPLE_WAIT_BOUND_MS = 420_000;

/**
 * The one line shown while the API has not answered (field-cold-start-one; UIUX-phone-code-READY.md Q7, DECIDED-BY-LEAD
 * 27 Nov 22:48), the time passed in the app's own words: apps/web/src/reveal/elapsedRows.ts elapsedWords, which this
 * plain Node script cannot import, so field.test.mjs holds the two equal.
 */
export function waitingLine(seconds) {
  return `Starting the API. A first start prepares Python and takes longer: ${passedWords(seconds)}`;
}

/**
 * The line that takes Q7's place while the API answers but is still making the sample night (sample-ready-at-start-one;
 * UIUX-phone-code-READY.md Q7a, DECIDED-BY-LEAD 29 Nov 07:30), on Q7's own clock and by its rules.
 */
export function sampleWaitingLine(seconds) {
  return `Preparing the sample night. Each version of Albedian makes it once: ${passedWords(seconds)}`;
}

function passedWords(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`;
}

/**
 * Waits for the API's health route for as long as the API's process lives and no one pressed Ctrl+C (`isStopped`):
 * no fixed end, which a slow first import outran (109 s under load on a fresh clone against a 90 s wait, SUBMISSION's
 * cold-start note). Each try has its own 2 s bound. From WAIT_LINE_AFTER_MS on, `onWaiting` hears each whole second
 * passed, once, with the wait it is in: 'api' until the route answers ok, 'sample' while it answers that the server is
 * still starting (making the sample night, Q7a), heard again at once in the second the wait changes. True once the route answers ok with the status ok, which the server gives only once the sample night
 * it makes at its own start has been made (sample-ready-at-start-one: until then it says starting, and a page opened
 * at the ready line had Upload alone), or once it has said starting for SAMPLE_WAIT_BOUND_MS; false once stopped,
 * whose reason the exit handler has already said.
 */
export async function waitForApi({
  healthUrl,
  isStopped,
  onWaiting,
  fetch: get = fetch,
  now = Date.now,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}) {
  const started = now();
  let told = -1;
  let toldKind = null;
  let sampleSince = null;
  while (!isStopped()) {
    let kind = 'api';
    try {
      const res = await get(healthUrl, { signal: AbortSignal.timeout(2_000) });
      const status = res.ok ? (await res.json())?.status : undefined;
      if (status === 'ok') return true;
      if (status === 'starting') {
        kind = 'sample';
        sampleSince ??= now();
        // Past the bound the API still answers: ready as before the sample's wait, with Upload alone until it is made
        if (now() - sampleSince >= SAMPLE_WAIT_BOUND_MS) return true;
      }
    } catch {
      // not up yet
    }
    if (isStopped()) break;
    const passed = now() - started;
    const seconds = Math.floor(passed / 1000);
    if (passed >= WAIT_LINE_AFTER_MS && (seconds !== told || kind !== toldKind)) {
      told = seconds;
      toldKind = kind;
      onWaiting(seconds, kind);
    }
    await sleep(500);
  }
  return false;
}

/**
 * The waiting line on `out`, the API's or the sample night's (`kind`): on a terminal one line redrawn in place as its
 * seconds count, cleared for the API's own output and ended once; elsewhere a whole line every WAIT_LINE_EVERY_S
 * seconds, and at once when the sample night's line takes the API's place, with nothing to clear.
 */
export function waitingReporter(out = process.stdout) {
  let open = false;
  let written = null;
  let writtenKind = null;
  return {
    show(seconds, kind = 'api') {
      const line = kind === 'sample' ? sampleWaitingLine(seconds) : waitingLine(seconds);
      if (out.isTTY) {
        out.write(`\r\x1b[K${line}`);
        open = true;
      } else if (written === null || kind !== writtenKind || seconds - written >= WAIT_LINE_EVERY_S) {
        out.write(`${line}\n`);
        written = seconds;
        writtenKind = kind;
      }
    },
    clear() {
      if (!open) return;
      out.write('\r\x1b[K');
      open = false;
    },
    end() {
      if (!open) return;
      out.write('\n');
      open = false;
    },
  };
}

/**
 * Starts one step of the plan from `cwd` with its own output (`step.stdio`), and passes a piped one through to this
 * terminal by `reporter`: only the API's (AUDIT-C on field-cold-start-one: an undrained pipe could stall a server).
 */
export function startStep(step, cwd, reporter, { spawn: start = spawn, out = process.stdout, err = process.stderr } = {}) {
  const child = start(step.command, step.args, { cwd, env: step.env, stdio: step.stdio });
  if (step.stdio !== 'inherit') passOutputThrough(child, reporter, out, err);
  return child;
}

/** Passes a child's output through to this terminal, clearing the waiting line before each piece of it. */
export function passOutputThrough(child, reporter, out = process.stdout, err = process.stderr) {
  child.stdout?.on('data', (chunk) => {
    reporter.clear();
    out.write(chunk);
  });
  child.stderr?.on('data', (chunk) => {
    reporter.clear();
    err.write(chunk);
  });
}

/** The line under the phone address's code (UIUX-phone-code-READY.md Q2, Expo's sentence). */
export const SCAN_LINE = 'Scan the QR code above to open Albedian on your phone.';
// ANSI colours of a half block: foreground black or white for its upper module, background black or white for its
// lower one, the terminal's own background below a code with an odd number of rows; then the reset
const TOP = { dark: 30, light: 37 };
const BOTTOM = { dark: 40, light: 47, none: 49 };
const RESET = '\x1b[0m';
const UPPER_HALF_BLOCK = '▀';

/**
 * `text` as a QR code for the terminal (UIUX-phone-code-READY.md Q2): the encoder's code (scripts/qr.mjs, level L)
 * with one light module all round, two module rows a line in upper half blocks and one module a column, each
 * module's colour set explicitly, light ANSI white and dark ANSI black, and reset at each line's end, so it reads
 * the same in a light terminal and a dark one.
 */
export function terminalQrLines(text) {
  const { size, modules } = encodeQr(text);
  const side = size + 2;
  const dark = (x, y) => x >= 1 && y >= 1 && x <= size && y <= size && modules[y - 1][x - 1];
  const lines = [];
  for (let y = 0; y < side; y += 2) {
    let line = '';
    for (let x = 0; x < side; x++) {
      const top = dark(x, y) ? TOP.dark : TOP.light;
      const bottom = y + 1 >= side ? BOTTOM.none : dark(x, y + 1) ? BOTTOM.dark : BOTTOM.light;
      line += `\x1b[${top};${bottom}m${UPPER_HALF_BLOCK}`;
    }
    lines.push(line + RESET);
  }
  return lines;
}

/**
 * What the field start prints once the API answers, line by line: the laptop's address and the music; and under
 * --lan the phone's address as a code, the line that says to scan it, then the address itself, still printed for
 * typing, and what a phone gets over plain http.
 */
export function readyLines(plan, musicLine) {
  const lines = ['', `Albedian is ready. On this laptop (full experience): ${plan.laptopUrl}`, musicLine];
  if (plan.phoneUrl) {
    lines.push(...terminalQrLines(plan.phoneUrl), SCAN_LINE);
    lines.push(`Phone on the same network: ${plan.phoneUrl}`);
    lines.push('Over plain http the phone gets upload, solve and the sky, but no WebGPU views, microphone or speech.');
    lines.push('Any device on this network can open it, upload, solve and send voice commands; stop it when you are done.');
  }
  lines.push('Stop all three with Ctrl+C.', '');
  return lines;
}

/** How many sample files the music has, by count only: their names are not printed. */
export function musicSourcesLine(sourcesDir) {
  if (!fs.existsSync(sourcesDir)) {
    return `Music: ${MUSIC_SOURCES_DIR} is missing, so the music stays silent (docs/FIELD_USE.md says how to fetch it).`;
  }
  const files = fs.readdirSync(sourcesDir, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile());
  return `Music: ${files.length} sample files in ${MUSIC_SOURCES_DIR}, served at ${MUSIC_BASE}.`;
}

async function main() {
  let options;
  try {
    options = parseFieldArgs(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exit(2);
  }
  if (options.help) {
    console.log(USAGE);
    return;
  }
  if (options.check) {
    const ports = { api: options.apiPort, web: options.webPort, music: options.musicPort };
    const result = await fieldCheck({ probes: realProbes(REPO_ROOT), ports, lan: options.lan });
    console.log(formatReport(result));
    process.exit(result.exitCode);
  }

  let plan;
  try {
    plan = fieldPlan({
      lan: options.lan,
      lanAddress: options.lan ? pickLanAddress() : null,
      env: process.env,
      apiPort: options.apiPort,
      webPort: options.webPort,
      musicPort: options.musicPort,
    });
  } catch (error) {
    console.error(error.message);
    process.exit(2);
  }

  for (const [port, host, what] of [
    [options.apiPort, API_HOST, 'the API'],
    [options.webPort, options.lan ? '0.0.0.0' : 'localhost', 'the web app'],
    [options.musicPort, API_HOST, 'the music sources server'],
  ]) {
    if (!(await portIsFree(port, host))) {
      console.error(`Port ${port} is already in use, so ${what} cannot start. Stop whatever is using it and run pnpm field again.`);
      process.exit(1);
    }
  }

  if (plan.build) {
    console.log('Building the web app for --lan; only this build is served to the network.');
    const started = Date.now();
    const why = runBuild(plan.build, REPO_ROOT);
    if (why !== null) {
      console.error(`The web app build failed (${why}), so --lan started nothing. Fix the build, or run pnpm field without --lan.`);
      process.exit(1);
    }
    console.log(`Built in ${Math.round((Date.now() - started) / 1000)} s.`);
  }

  const children = [];
  let stopping = false;
  const waiting = waitingReporter();
  const stopAll = (signal = 'SIGTERM') => {
    stopping = true;
    for (const child of children) if (child.exitCode === null && child.signalCode === null) child.kill(signal);
  };

  for (const [name, step] of [
    ['API', plan.api],
    ['music sources server', plan.music],
    ['web app', plan.web],
  ]) {
    const child = startStep(step, REPO_ROOT, waiting);
    child.on('error', (error) => {
      waiting.end();
      console.error(`Could not start the ${name} (${step.command}): ${error.message}`);
      stopAll();
      process.exitCode = 1;
    });
    child.on('exit', (code, signal) => {
      if (!stopping) {
        waiting.end();
        console.error(`The ${name} stopped (${signal ?? `exit code ${code}`}); stopping the rest.`);
        process.exitCode = code ?? 1;
        stopAll();
      }
    });
    children.push(child);
  }

  process.on('SIGINT', () => stopAll('SIGINT'));
  process.on('SIGTERM', () => stopAll('SIGTERM'));

  const answered = await waitForApi({ healthUrl: plan.healthUrl, isStopped: () => stopping, onWaiting: waiting.show });
  waiting.end();
  // Not answered: a process stopped and its exit line said so, or Ctrl+C was pressed
  if (!answered) return;

  console.log(readyLines(plan, musicSourcesLine(path.join(REPO_ROOT, MUSIC_SOURCES_DIR))).join('\n'));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
