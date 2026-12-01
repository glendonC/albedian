import { spawn, spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  API_PORT,
  DEFAULT_ORIGINS,
  MUSIC_BASE,
  MUSIC_PORT,
  SAMPLE_WAIT_BOUND_MS,
  SCAN_LINE,
  WAIT_LINE_AFTER_MS,
  WEB_PORT,
  fieldPlan,
  musicSourcesLine,
  parseFieldArgs,
  pickLanAddress,
  readyLines,
  runBuild,
  passOutputThrough,
  sampleWaitingLine,
  startStep,
  terminalQrLines,
  waitForApi,
  waitingLine,
  waitingReporter,
} from '../field.mjs';
import { encodeQr } from '../qr.mjs';
import { elapsedWords } from '../../apps/web/src/reveal/elapsedRows';

const REPO_ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');

/** A field build step written as the web package's own build script writes it, run from apps/web. */
function asPackageStep(step) {
  if (step.command === process.execPath) return ['node', ...step.args.map((a) => path.relative('apps/web', a))].join(' ');
  expect(step.command).toBe('pnpm');
  expect(step.args.slice(0, 3)).toEqual(['--filter', '@albedian/web', 'exec']);
  return step.args.slice(3).join(' ');
}

const interfaces = {
  lo0: [
    { address: '127.0.0.1', family: 'IPv4', internal: true },
    { address: '::1', family: 'IPv6', internal: true },
  ],
  awdl0: [{ address: 'fe80::1', family: 'IPv6', internal: false }],
  bridge0: [{ address: '169.254.10.4', family: 'IPv4', internal: false }],
  en0: [
    { address: 'fe80::2', family: 'IPv6', internal: false },
    { address: '192.168.1.20', family: 'IPv4', internal: false },
  ],
};

function hostArg(args) {
  const i = args.indexOf('--host');
  return i === -1 ? undefined : args[i + 1];
}

describe('field start plan', () => {
  it('keeps the API and the web app on this machine by default', () => {
    const plan = fieldPlan({ lan: false, env: {} });
    expect(hostArg(plan.api.args)).toBe('127.0.0.1');
    expect(plan.api.args).toContain(String(API_PORT));
    expect(hostArg(plan.web.args)).toBe('localhost');
    expect(plan.web.args).toContain('--strictPort');
    expect(plan.api.env.ALBEDIAN_CORS_ORIGINS).toBe(DEFAULT_ORIGINS.join(','));
    // first-use-sample-three: the field run's laptop makes the sample night at its own start when it is not there yet
    expect(plan.api.env.ALBEDIAN_SAMPLES_AT_START).toBe('1');
    expect(plan.web.env.ALBEDIAN_API_TARGET).toBe(`http://127.0.0.1:${API_PORT}`);
    expect(plan.phoneUrl).toBeNull();
  });

  it('runs the dev server on this machine by default, with no build first', () => {
    const plan = fieldPlan({ lan: false, env: {} });
    expect(plan.build).toBeNull();
    expect(plan.web.args.slice(0, 4)).toEqual(['--filter', '@albedian/web', 'exec', 'vite']);
    expect(plan.web.args).not.toContain('preview');
  });

  it('with --lan builds the web app first and serves only that build with vite preview', () => {
    const plan = fieldPlan({ lan: true, lanAddress: '192.168.1.20', env: { KEEP: '1' } });
    expect(plan.build.steps.map(asPackageStep)).toEqual(['vite build --logLevel error', 'node ../../scripts/check-built-page.mjs dist']);
    expect(plan.build.env.KEEP).toBe('1');
    // phone-code-home-one (UIUX-phone-code-READY.md Q3, the lead's line of 22:20 on 27 Nov): the build made at this start
    // carries the phone's address for the laptop's home to offer as a code; the plain start makes no build and has none
    expect(plan.build.env.VITE_ALBEDIAN_PHONE_URL).toBe(`http://192.168.1.20:${WEB_PORT}`);
    expect(plan.build.env.VITE_ALBEDIAN_PHONE_URL).toBe(plan.phoneUrl);
    expect(plan.web.env.VITE_ALBEDIAN_PHONE_URL).toBeUndefined();
    // The dev server hands out any file in the repository by its /@fs/ path; preview serves apps/web/dist alone
    expect(plan.web.args.slice(0, 5)).toEqual(['--filter', '@albedian/web', 'exec', 'vite', 'preview']);
    expect(hostArg(plan.web.args)).toBe('0.0.0.0');
    expect(plan.web.args).toContain('--strictPort');
    expect(plan.web.args).toContain(String(WEB_PORT));
  });

  it('starts uvicorn without its access log, which would print query strings', () => {
    for (const lan of [false, true]) {
      const plan = fieldPlan({ lan, lanAddress: '192.168.1.20', env: {} });
      expect(plan.api.args).toContain('--no-access-log');
    }
  });

  it('replaces an inherited origin list, so a wildcard in the shell never reaches the API', () => {
    const plan = fieldPlan({ lan: false, env: { ALBEDIAN_CORS_ORIGINS: '*', ALBEDIAN_TRUSTED_HOSTS: '*' } });
    expect(plan.api.env.ALBEDIAN_CORS_ORIGINS).toBe(DEFAULT_ORIGINS.join(','));
    expect(plan.api.env.ALBEDIAN_TRUSTED_HOSTS).toBeUndefined();
  });

  it('with --lan opens only the web app to the network and adds exactly one origin', () => {
    const plan = fieldPlan({ lan: true, lanAddress: '192.168.1.20', env: {} });
    expect(hostArg(plan.api.args)).toBe('127.0.0.1');
    expect(hostArg(plan.web.args)).toBe('0.0.0.0');
    const origins = plan.api.env.ALBEDIAN_CORS_ORIGINS.split(',');
    expect(origins).toEqual([...DEFAULT_ORIGINS, `http://192.168.1.20:${WEB_PORT}`]);
    expect(origins.some((origin) => origin.includes('*'))).toBe(false);
    expect(plan.phoneUrl).toBe(`http://192.168.1.20:${WEB_PORT}`);
  });

  it('refuses --lan without a private network address', () => {
    expect(() => fieldPlan({ lan: true, lanAddress: null, env: {} })).toThrow(/no private network address/);
    expect(() => fieldPlan({ lan: true, lanAddress: '8.8.8.8', env: {} })).toThrow(/not a private network address/);
  });

  it('picks the private IPv4 address and skips loopback, link-local and IPv6', () => {
    expect(pickLanAddress(interfaces)).toBe('192.168.1.20');
    expect(pickLanAddress({ lo0: interfaces.lo0, bridge0: interfaces.bridge0 })).toBeNull();
    expect(pickLanAddress({ en1: [{ address: '172.20.10.3', family: 'IPv4', internal: false }] })).toBe('172.20.10.3');
    expect(pickLanAddress({ en1: [{ address: '203.0.113.9', family: 'IPv4', internal: false }] })).toBeNull();
  });

  it('accepts only --lan, --help, --check and the three port options', () => {
    const defaults = { lan: false, help: false, check: false, apiPort: API_PORT, webPort: WEB_PORT, musicPort: MUSIC_PORT };
    expect(parseFieldArgs([])).toEqual(defaults);
    expect(parseFieldArgs(['--lan'])).toEqual({ ...defaults, lan: true });
    expect(parseFieldArgs(['--help'])).toEqual({ ...defaults, help: true });
    expect(parseFieldArgs(['--check', '--lan'])).toEqual({ ...defaults, check: true, lan: true });
    expect(parseFieldArgs(['--api-port', '8100', '--web-port', '5180'])).toEqual({ ...defaults, apiPort: 8100, webPort: 5180 });
    expect(() => parseFieldArgs(['--host', '0.0.0.0'])).toThrow(/Unknown option --host/);
    expect(() => parseFieldArgs(['--api-port'])).toThrow(/needs a port/);
    expect(() => parseFieldArgs(['--web-port', '80'])).toThrow(/needs a port/);
    expect(parseFieldArgs(['--music-port', '5299'])).toEqual({ ...defaults, musicPort: 5299 });
    expect(() => parseFieldArgs(['--music-port', 'x'])).toThrow(/needs a port/);
  });

  it('starts the music sources server on this machine only, at the music port', () => {
    for (const lan of [false, true]) {
      const plan = fieldPlan({ lan, lanAddress: '192.168.1.20', env: {}, musicPort: 5299 });
      expect(plan.music.command).toBe(process.execPath);
      // serveSources.mjs binds 127.0.0.1 itself and takes no host option
      expect(plan.music.args).toEqual(['apps/web/spike/music/serveSources.mjs', '--port', '5299']);
      expect(plan.web.env.ALBEDIAN_MUSIC_TARGET).toBe('http://127.0.0.1:5299');
    }
    expect(MUSIC_PORT).toBe(5199);
  });

  it('points the app at the music through its own origin, in the dev server and in the --lan build', () => {
    expect(MUSIC_BASE).toBe('/music-sources/');
    const shell = { VITE_ALBEDIAN_MUSIC_SOURCES: 'http://127.0.0.1:5199/' };
    const plain = fieldPlan({ lan: false, env: shell });
    expect(plain.web.env.VITE_ALBEDIAN_MUSIC_SOURCES).toBe(MUSIC_BASE);
    const lan = fieldPlan({ lan: true, lanAddress: '192.168.1.20', env: shell });
    // Vite bakes VITE_ values into the build, so the build step is where the phone's music base is set
    expect(lan.build.env.VITE_ALBEDIAN_MUSIC_SOURCES).toBe(MUSIC_BASE);
    expect(lan.web.env.VITE_ALBEDIAN_MUSIC_SOURCES).toBe(MUSIC_BASE);
  });

  it('carries other ports into the origins, the proxy target and the health check', () => {
    const plan = fieldPlan({ lan: true, lanAddress: '10.0.0.7', env: {}, apiPort: 8100, webPort: 5180 });
    expect(plan.api.env.ALBEDIAN_CORS_ORIGINS).toBe('http://localhost:5180,http://127.0.0.1:5180,http://10.0.0.7:5180');
    expect(plan.web.env.ALBEDIAN_API_TARGET).toBe('http://127.0.0.1:8100');
    expect(plan.healthUrl).toBe('http://127.0.0.1:8100/api/health');
    expect(plan.web.args).toContain('5180');
  });
});

// field-start-fast-one: the typecheck changes nothing the build serves and took 8.8 s of a 15.4 s field build with no
// line printed; it stays in pnpm typecheck, the web package's own build and CI's gates
describe('the --lan build', () => {
  it("is the web package's own build without its typecheck, step for step", () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'apps/web/package.json'), 'utf8'));
    const packageSteps = pkg.scripts.build.split(' && ');
    // When the package's build gains or loses a step, the field's build is looked at again here
    expect(packageSteps).toEqual([
      'node ../../scripts/verify-public-tracked.mjs',
      'tsc --noEmit',
      'vite build',
      'node ../../scripts/check-built-page.mjs dist',
    ]);
    const plan = fieldPlan({ lan: true, lanAddress: '192.168.1.20', env: {} });
    // lan-build-lines-one: nor the public folder's check as a step of its own, which the vite build runs again at
    // build start (the next test); and the vite build speaks only to say why it failed
    const asField = (step) => (step === 'vite build' ? 'vite build --logLevel error' : step);
    const kept = packageSteps.filter((step) => step !== 'tsc --noEmit' && step !== 'node ../../scripts/verify-public-tracked.mjs');
    expect(plan.build.steps.map(asPackageStep)).toEqual(kept.map(asField));
    for (const step of plan.build.steps) expect([step.command, ...step.args].join(' ')).not.toMatch(/tsc|typecheck/);
  });

  // lan-build-lines-one (the lead's yes at 23:25 on 30 Nov): the walk of 30 Nov saw the public folder's OK line twice on
  // a judge's first screen, from the step and again from the vite build, and Vite's own advice on chunk sizes under a
  // table of built files. The check stays in the build itself, and a failing build still says why
  it('checks the public folder once, inside the vite build, and keeps only what says why a build failed', () => {
    const plan = fieldPlan({ lan: true, lanAddress: '192.168.1.20', env: {} });
    const lines = plan.build.steps.map((step) => [step.command, ...step.args].join(' '));
    expect(lines.filter((line) => line.includes('verify-public-tracked'))).toEqual([]);
    // The web app's Vite config runs the same check as a plugin at build start and refuses the build on a file git does
    // not track (verify-public-tracked.test.mjs loads every Vite config and builds the app's own to show it); its OK line
    // goes through Vite's logger, so error level drops it while a refusal, thrown, still prints
    const viteConfig = fs.readFileSync(path.join(REPO_ROOT, 'apps/web/vite.config.ts'), 'utf8');
    expect(viteConfig).toMatch(/import \{ verifyPublicTracked \} from '\.\.\/\.\.\/scripts\/verify-public-tracked\.mjs'/);
    expect(viteConfig).toMatch(/plugins: \[[^\]]*verifyPublicTracked\(\)/);
    const vite = plan.build.steps.find((step) => step.args.includes('vite'));
    expect(vite.args.slice(-3)).toEqual(['build', '--logLevel', 'error']);
    // Every other step prints as it did: the built page's check says OK or why it refused
    expect(plan.build.steps.filter((step) => step.args.includes('--logLevel'))).toEqual([vite]);
    expect(lines.at(-1)).toBe(`${process.execPath} scripts/check-built-page.mjs apps/web/dist`);
    // The plain start makes no build at all
    expect(fieldPlan({ lan: false, env: {} }).build).toBeNull();
  });

  it('runs its steps in order from the repository with the build environment, and stops at the first that fails', () => {
    const { build } = fieldPlan({ lan: true, lanAddress: '192.168.1.20', env: { KEEP: '1' } });
    const outcome = (results) => {
      const calls = [];
      const run = (command, args, options) => {
        calls.push({ command, args, cwd: options.cwd, env: options.env, stdio: options.stdio });
        return results[calls.length - 1];
      };
      return { why: runBuild(build, '/repo', run), calls };
    };
    const passed = outcome([{ status: 0 }, { status: 0 }]);
    expect(passed.why).toBeNull();
    expect(passed.calls.map((c) => [c.command, ...c.args])).toEqual(build.steps.map((s) => [s.command, ...s.args]));
    for (const call of passed.calls) {
      expect(call.cwd).toBe('/repo');
      expect(call.env).toBe(build.env);
    }
    // field-music-quiet-one: the vite build on the terminal; the built page's check with its OK line dropped and its
    // refusals kept (it says OK on stdout and why it refused on stderr)
    expect(passed.calls.map((c) => c.stdio)).toEqual(['inherit', ['inherit', 'ignore', 'inherit']]);
    const first = outcome([{ status: 1 }, { status: 0 }]);
    expect(first.why).toBe('exit code 1');
    expect(first.calls).toHaveLength(1);
    const second = outcome([{ status: 0 }, { status: 3 }]);
    expect(second.why).toBe('exit code 3');
    expect(second.calls).toHaveLength(2);
    expect(outcome([{ status: null, signal: 'SIGTERM' }]).why).toBe('SIGTERM');
    // The vite build, run by pnpm, is the first step
    const missing = outcome([{ error: new Error('spawn pnpm ENOENT'), status: null }, { status: 0 }]);
    expect(missing.why).toBe('spawn pnpm ENOENT');
    expect(missing.calls).toHaveLength(1);
    // spawnSync's own failure is the reason even beside a status of 0 or the signal it killed the step with
    expect(outcome([{ error: new Error('spawnSync node ENOBUFS'), status: 0 }]).why).toBe('spawnSync node ENOBUFS');
    expect(outcome([{ error: new Error('spawnSync node ETIMEDOUT'), status: null, signal: 'SIGTERM' }]).why).toBe('spawnSync node ETIMEDOUT');
  });
});

describe('the music line pnpm field prints', () => {
  it('counts the sample files without naming any, and says plainly when the folder is missing', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'albedian-field-music-'));
    try {
      const sources = path.join(root, 'sources');
      expect(musicSourcesLine(sources)).toMatch(/is missing, so the music stays silent/);
      fs.mkdirSync(path.join(sources, 'vcsl/Chimes'), { recursive: true });
      fs.writeFileSync(path.join(sources, 'vcsl/Chimes/C#4.wav'), 'a');
      fs.writeFileSync(path.join(sources, 'notes.txt'), 'b');
      fs.symlinkSync(path.join(sources, 'notes.txt'), path.join(sources, 'link.txt'));
      const line = musicSourcesLine(sources);
      expect(line).toContain('2 sample files');
      for (const name of ['C#4', 'notes', 'link', 'vcsl']) expect(line).not.toContain(name);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});

// UIUX-phone-code-READY.md Q2 (DECIDED-BY-LEAD 27 Nov 19:25): under --lan only, once the API answers, the phone's
// address as a code after the music line, then Expo's sentence, then the lines as they were, the address among them
describe('the lines pnpm field prints once ready', () => {
  const music = 'Music: 3 sample files in .cache/music/sources, served at /music-sources/.';
  const PLAIN_HTTP = [
    'Over plain http the phone gets upload, solve and the sky, but no WebGPU views, microphone or speech.',
    'Any device on this network can open it, upload, solve and send voice commands; stop it when you are done.',
  ];

  /** The module grid a terminal code's lines draw, light margin included, read back from each cell's two colours. */
  function drawnGrid(lines) {
    const grid = [];
    for (const line of lines) {
      expect(line.endsWith('\x1b[0m'), 'each line ends with the reset').toBe(true);
      const body = line.slice(0, -'\x1b[0m'.length);
      const cells = [...body.matchAll(/\x1b\[(\d+);(\d+)m\u2580/g)];
      expect(cells.map((cell) => cell[0]).join(''), 'nothing on a line but its coloured half blocks').toBe(body);
      for (const [, top, bottom] of cells) {
        expect(['30', '37'], 'the upper module black or white').toContain(top);
        expect(['40', '47', '49'], 'the lower module black or white, or none').toContain(bottom);
      }
      grid.push(cells.map(([, top]) => top === '30'));
      if (cells.every(([, , bottom]) => bottom === '49')) continue;
      expect(cells.some(([, , bottom]) => bottom === '49'), 'a line has its lower row whole or not at all').toBe(false);
      grid.push(cells.map(([, , bottom]) => bottom === '40'));
    }
    return grid;
  }

  it('prints no code and no scan line for pnpm field alone', () => {
    const plan = fieldPlan({ lan: false, env: {} });
    expect(readyLines(plan, music)).toEqual([
      '',
      `Albedian is ready. On this laptop (full experience): ${plan.laptopUrl}`,
      music,
      'Stop all three with Ctrl+C.',
      '',
    ]);
  });

  it('with --lan draws the phone address as a code after the music line, then the scan line, then the lines as they were', () => {
    const plan = fieldPlan({ lan: true, lanAddress: '192.168.1.20', env: {} });
    expect(readyLines(plan, music)).toEqual([
      '',
      `Albedian is ready. On this laptop (full experience): ${plan.laptopUrl}`,
      music,
      ...terminalQrLines(plan.phoneUrl),
      'Scan the QR code above to open Albedian on your phone.',
      `Phone on the same network: ${plan.phoneUrl}`,
      ...PLAIN_HTTP,
      'Stop all three with Ctrl+C.',
      '',
    ]);
    expect(SCAN_LINE).toBe('Scan the QR code above to open Albedian on your phone.');
  });

  it("draws the encoder's code of the address with one light module all round, two module rows a line", () => {
    for (const address of [`http://192.168.1.20:${WEB_PORT}`, 'http://192.168.255.255:65535', 'http://10.0.0.2:5173', 'http://172.20.10.3:5173']) {
      const { size, modules } = encodeQr(address);
      const side = size + 2;
      const grid = drawnGrid(terminalQrLines(address));
      const expected = Array.from({ length: side }, (_, y) =>
        Array.from({ length: side }, (_, x) => x >= 1 && y >= 1 && x <= size && y <= size && modules[y - 1][x - 1]),
      );
      expect(grid, address).toEqual(expected);
    }
  });

  it('draws the longest phone address in version 2, 27 columns by 14 lines, the last line with no lower row', () => {
    const lines = terminalQrLines('http://192.168.255.255:65535');
    expect(lines).toHaveLength(14);
    for (const line of lines) expect([...line.matchAll(/\u2580/g)]).toHaveLength(27);
    expect([...lines[13].matchAll(/;49m/g)]).toHaveLength(27);
    expect(lines.slice(0, 13).every((line) => !line.includes(';49m'))).toBe(true);
  });
});

// field-cold-start-one (DECIDED-BY-LEAD 27 Nov 22:20): on a fresh clone the first import of the service took 109 s
// under load (SUBMISSION, cold-start note), past the fixed 90 s wait, and the start stopped itself. The wait now lasts
// while the API's process lives, and one line says that a first start prepares Python, with the seconds passed.
describe('waiting for the API', () => {
  /** A clock the test moves: each sleep moves it on, nothing waits for real. */
  function clock() {
    let t = 0;
    return { now: () => t, sleep: async (ms) => { t += ms; } };
  }
  const HEALTH = 'http://127.0.0.1:8183/api/health';
  /** A stream that keeps what is written to it. */
  function stream(isTTY) {
    const written = [];
    return { isTTY, written, write: (text) => { written.push(text); return true; } };
  }
  /** The health route's answer as services/api.py gives it: 200 and the status the server is in. */
  const answer = (status, ok = true) => ({ ok, json: async () => ({ status, service: 'albedian-observation-media-runtime' }) });
  const refusedUntil = (time, ms) => async () => {
    if (time.now() < ms) throw new Error('connection refused');
    return answer('ok');
  };

  it('waits past any fixed time while the API process lives, until the health route answers', async () => {
    const time = clock();
    const seconds = [];
    const answered = await waitForApi({ healthUrl: HEALTH, isStopped: () => false, fetch: refusedUntil(time, 300_000),
      now: time.now, sleep: time.sleep, onWaiting: (s) => seconds.push(s) });
    expect(answered).toBe(true);
    expect(time.now()).toBeGreaterThanOrEqual(300_000);
    // From the grace on, once a second, each second once
    expect(seconds[0]).toBe(WAIT_LINE_AFTER_MS / 1000);
    expect(seconds.at(-1)).toBeGreaterThanOrEqual(299);
    expect(seconds).toEqual([...seconds].sort((a, b) => a - b));
    expect(new Set(seconds).size).toBe(seconds.length);
  });

  it('stops waiting at once when the API process has stopped, or on Ctrl+C', async () => {
    const time = clock();
    let tries = 0;
    const answered = await waitForApi({ healthUrl: HEALTH, isStopped: () => time.now() >= 30_000,
      fetch: async () => { tries += 1; throw new Error('connection refused'); }, now: time.now, sleep: time.sleep, onWaiting: () => {} });
    expect(answered).toBe(false);
    expect(time.now()).toBeLessThan(31_000);
    expect(tries).toBeLessThanOrEqual(61);
  });

  it('asks nothing once stopped before the first try, and neither waits nor speaks after a try it was stopped in', async () => {
    const time = clock();
    let tries = 0;
    const heard = [];
    const refused = async () => { tries += 1; throw new Error('connection refused'); };
    expect(await waitForApi({ healthUrl: HEALTH, isStopped: () => true, fetch: refused, now: time.now, sleep: time.sleep,
      onWaiting: (s) => heard.push(s) })).toBe(false);
    expect(tries).toBe(0);
    // Ctrl+C pressed while a try is out, at the sixth second: the try's failure is the end of it
    let stopped = false;
    const answered = await waitForApi({ healthUrl: HEALTH, isStopped: () => stopped, now: time.now, sleep: time.sleep,
      onWaiting: (s) => heard.push(s),
      fetch: async () => { tries += 1; if (time.now() >= 6_000) stopped = true; throw new Error('connection refused'); } });
    expect(answered).toBe(false);
    expect(time.now()).toBe(6_000);
    expect(heard).toEqual([5]);
  });

  it('shows the line from five seconds exactly, the ruled grace, and not before', async () => {
    expect(WAIT_LINE_AFTER_MS).toBe(5_000);
    const atFive = clock();
    const heard = [];
    expect(await waitForApi({ healthUrl: HEALTH, isStopped: () => false, fetch: refusedUntil(atFive, 5_001),
      now: atFive.now, sleep: atFive.sleep, onWaiting: (s) => heard.push(s) })).toBe(true);
    expect(heard).toEqual([5]);
    const justBefore = clock();
    expect(await waitForApi({ healthUrl: HEALTH, isStopped: () => false, fetch: refusedUntil(justBefore, 4_999),
      now: justBefore.now, sleep: justBefore.sleep, onWaiting: (s) => heard.push(s) })).toBe(true);
    expect(heard).toEqual([5]);
  });

  it('says nothing for a start that answers within the grace, as a warm one does', async () => {
    const time = clock();
    const seconds = [];
    expect(await waitForApi({ healthUrl: HEALTH, isStopped: () => false, fetch: refusedUntil(time, 2_000),
      now: time.now, sleep: time.sleep, onWaiting: (s) => seconds.push(s) })).toBe(true);
    expect(seconds).toEqual([]);
  });

  it('counts an answer that is not ok as no answer, and gives each try its own bound', async () => {
    const time = clock();
    const signals = [];
    const answered = await waitForApi({ healthUrl: HEALTH, isStopped: () => false, now: time.now, sleep: time.sleep, onWaiting: () => {},
      fetch: async (url, init) => { expect(url).toBe(HEALTH); signals.push(init?.signal); return answer('ok', time.now() >= 10_000); } });
    expect(answered).toBe(true);
    expect(time.now()).toBeGreaterThanOrEqual(10_000);
    expect(signals.every((signal) => signal instanceof AbortSignal)).toBe(true);
  });

  // sample-ready-at-start-one: the API answers within seconds of its start, but the sample night it makes at that start
  // takes about 12 s more on a clean clone (UIUX's first minute on main f0b4a8047), and a page opened at the ready line
  // before it showed Upload alone. The route says starting until that make has ended, and the start waits for ok.
  it('waits while the health route says the server is still starting, the line counting on, and is ready at ok', async () => {
    const time = clock();
    const seconds = [];
    const answered = await waitForApi({ healthUrl: HEALTH, isStopped: () => false, now: time.now, sleep: time.sleep,
      onWaiting: (s) => seconds.push(s),
      fetch: async () => {
        if (time.now() < 2_000) throw new Error('connection refused');
        return answer(time.now() < 40_000 ? 'starting' : 'ok');
      } });
    expect(answered).toBe(true);
    expect(time.now()).toBeGreaterThanOrEqual(40_000);
    expect(time.now()).toBeLessThan(41_000);
    expect(seconds[0]).toBe(5);
    expect(seconds.at(-1)).toBe(39);
  });

  // Q7a (UIUX-phone-code-READY.md, DECIDED-BY-LEAD 29 Nov 07:30): while the API answers but is still making the sample
  // night, Q7's line gives way to the sample's, on Q7's own clock from the field start, which never starts again
  it('says which wait it is in: the API\'s until it answers, the sample night\'s while it says starting, one clock', async () => {
    const time = clock();
    const heard = [];
    const answered = await waitForApi({ healthUrl: HEALTH, isStopped: () => false, now: time.now, sleep: time.sleep,
      onWaiting: (s, kind) => heard.push([s, kind]),
      fetch: async () => {
        if (time.now() < 12_200) throw new Error('connection refused');
        return answer(time.now() < 30_000 ? 'starting' : 'ok');
      } });
    expect(answered).toBe(true);
    const kinds = heard.map(([, kind]) => kind);
    expect(heard[0]).toEqual([5, 'api']);
    expect(heard.filter(([, kind]) => kind === 'api').at(-1)).toEqual([12, 'api']);
    // The change is said at once, in the same second, and the clock carries on from there
    expect(heard[kinds.indexOf('sample')]).toEqual([12, 'sample']);
    expect(kinds.slice(kinds.indexOf('sample')).every((kind) => kind === 'sample')).toBe(true);
    expect(heard.at(-1)).toEqual([29, 'sample']);
    expect(heard.map(([s]) => s)).toEqual([...heard.map(([s]) => s)].sort((a, b) => a - b));
    // Each second once for each kind it was in
    expect(new Set(heard.map(([s, kind]) => `${s} ${kind}`)).size).toBe(heard.length);
  });

  // AUDIT-C's N1 on sample-ready-at-start-one, DECIDED-BY-LEAD 29 Nov 16:45: the make has an end but a loose one (the
  // photo's fetch may take 7200 s), so the sample's wait ends at the solve job's own time limit, counted from the first
  // starting answer, and the start is ready as it was before the wait was added: Upload alone until the make ends
  it('ends the sample night\'s wait at the solve job\'s own time limit and is ready, the route still saying starting', async () => {
    const time = clock();
    const heard = [];
    const answered = await waitForApi({ healthUrl: HEALTH, isStopped: () => time.now() >= 1_000_000,
      now: time.now, sleep: time.sleep, onWaiting: (s, kind) => heard.push([s, kind]),
      fetch: async () => {
        if (time.now() < 3_000) throw new Error('connection refused');
        return answer('starting');
      } });
    expect(answered).toBe(true);
    expect(time.now()).toBe(3_000 + SAMPLE_WAIT_BOUND_MS);
    expect(heard.at(-1)).toEqual([(3_000 + SAMPLE_WAIT_BOUND_MS) / 1000 - 1, 'sample']);
  });

  it('waits for the API itself with no such end, and holds the sample\'s bound to services/ingest/jobs.py', async () => {
    const time = clock();
    expect(await waitForApi({ healthUrl: HEALTH, isStopped: () => false, fetch: refusedUntil(time, 3 * SAMPLE_WAIT_BOUND_MS),
      now: time.now, sleep: time.sleep, onWaiting: () => {} })).toBe(true);
    expect(time.now()).toBe(3 * SAMPLE_WAIT_BOUND_MS);
    const jobs = fs.readFileSync(path.join(REPO_ROOT, 'services', 'ingest', 'jobs.py'), 'utf8');
    const limit = /^SOLVE_JOB_TIME_LIMIT_SEC = ([0-9.]+)$/m.exec(jobs);
    expect(limit).not.toBeNull();
    expect(SAMPLE_WAIT_BOUND_MS).toBe(Number(limit[1]) * 1000);
  });

  it('says nothing of the sample night for a start whose sample is made within the grace', async () => {
    const time = clock();
    const heard = [];
    expect(await waitForApi({ healthUrl: HEALTH, isStopped: () => false, now: time.now, sleep: time.sleep,
      onWaiting: (s, kind) => heard.push([s, kind]),
      fetch: async () => answer(time.now() < 4_000 ? 'starting' : 'ok') })).toBe(true);
    expect(heard).toEqual([]);
  });

  it('counts only the status starting as the sample night\'s wait; any other answer is the API\'s', async () => {
    for (const reply of [answer('STARTING'), answer(undefined), answer('starting', false), { ok: true, json: async () => 'starting' }]) {
      const time = clock();
      const kinds = new Set();
      await waitForApi({ healthUrl: HEALTH, isStopped: () => time.now() >= 8_000, now: time.now, sleep: time.sleep,
        onWaiting: (s, kind) => kinds.add(kind), fetch: async () => reply });
      expect([...kinds]).toEqual(['api']);
    }
  });

  it('says the sample night is being prepared once for each version, with the time passed (Q7a)', () => {
    expect(sampleWaitingLine(37)).toBe('Preparing the sample night. Each version of Albedian makes it once: 37 s');
    expect(sampleWaitingLine(65)).toBe('Preparing the sample night. Each version of Albedian makes it once: 1 min 5 s');
    expect(sampleWaitingLine(59.9)).toBe('Preparing the sample night. Each version of Albedian makes it once: 59 s');
    for (let s = 0; s <= 3_700; s++) expect(sampleWaitingLine(s), String(s)).toBe(`Preparing the sample night. Each version of Albedian makes it once: ${elapsedWords(s)}`);
  });

  it('on a terminal the sample night\'s line takes the API\'s place in the same line', () => {
    const out = stream(true);
    const report = waitingReporter(out);
    report.show(11, 'api');
    report.show(12, 'api');
    report.show(12, 'sample');
    report.show(13, 'sample');
    report.end();
    expect(out.written).toEqual([`\r\x1b[K${waitingLine(11)}`, `\r\x1b[K${waitingLine(12)}`,
      `\r\x1b[K${sampleWaitingLine(12)}`, `\r\x1b[K${sampleWaitingLine(13)}`, '\n']);
  });

  it('when the output is not a terminal writes the sample night\'s line at the change, then every ten seconds', () => {
    const out = stream(false);
    const report = waitingReporter(out);
    for (let s = 5; s <= 12; s++) report.show(s, 'api');
    for (let s = 12; s <= 33; s++) report.show(s, 'sample');
    expect(out.written).toEqual([`${waitingLine(5)}\n`, `${sampleWaitingLine(12)}\n`, `${sampleWaitingLine(22)}\n`,
      `${sampleWaitingLine(32)}\n`]);
  });

  it('counts an answer whose status is not ok, or that is not the route\'s JSON, as no answer yet', async () => {
    for (const reply of [answer('starting'), answer(undefined), { ok: true, json: async () => { throw new SyntaxError('not JSON'); } },
      { ok: true, json: async () => null }, { ok: true, json: async () => 'ok' }, { ok: true, json: async () => ({ status: 'OK' }) }]) {
      const time = clock();
      const answered = await waitForApi({ healthUrl: HEALTH, isStopped: () => time.now() >= 30_000, now: time.now,
        sleep: time.sleep, onWaiting: () => {}, fetch: async () => reply });
      expect(answered).toBe(false);
    }
  });

  it('bounds each try at two seconds', async () => {
    const time = clock();
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    try {
      await waitForApi({ healthUrl: HEALTH, isStopped: () => false, fetch: refusedUntil(time, 1_500), now: time.now,
        sleep: time.sleep, onWaiting: () => {} });
      expect(timeout.mock.calls).toEqual([[2_000], [2_000], [2_000], [2_000]]);
    } finally {
      timeout.mockRestore();
    }
  });

  it('says in one line that a first start prepares Python, with the time passed (UIUX-phone-code-READY.md Q7)', () => {
    expect(waitingLine(37)).toBe('Starting the API. A first start prepares Python and takes longer: 37 s');
    expect(waitingLine(65)).toBe('Starting the API. A first start prepares Python and takes longer: 1 min 5 s');
    // Whole seconds passed, never rounded up to one not yet passed
    expect(waitingLine(37.6)).toBe('Starting the API. A first start prepares Python and takes longer: 37 s');
    expect(waitingLine(59.9)).toBe('Starting the API. A first start prepares Python and takes longer: 59 s');
  });

  it("writes the time passed in the app's own words (C19 item 1, apps/web/src/reveal/elapsedRows.ts)", () => {
    for (let s = 0; s <= 3_700; s++) expect(waitingLine(s), String(s)).toBe(`Starting the API. A first start prepares Python and takes longer: ${elapsedWords(s)}`);
  });

  it('on a terminal keeps the line in place, its seconds counting, and ends it once', () => {
    const out = stream(true);
    const report = waitingReporter(out);
    report.show(5);
    report.show(6);
    report.end();
    report.end();
    expect(out.written).toEqual([`\r\x1b[K${waitingLine(5)}`, `\r\x1b[K${waitingLine(6)}`, '\n']);
  });

  it('on a terminal clears the line for the API\'s own output and draws it again after', () => {
    const out = stream(true);
    const report = waitingReporter(out);
    report.show(5);
    report.clear();
    report.clear();
    report.show(6);
    expect(out.written).toEqual([`\r\x1b[K${waitingLine(5)}`, '\r\x1b[K', `\r\x1b[K${waitingLine(6)}`]);
  });

  it('when the output is not a terminal writes a whole line every ten seconds and nothing to clear', () => {
    const out = stream(false);
    const report = waitingReporter(out);
    for (let s = 5; s <= 31; s++) report.show(s);
    report.clear();
    report.end();
    expect(out.written).toEqual([5, 15, 25].map((s) => `${waitingLine(s)}\n`));
  });

  it("passes the API's output through, clearing the line before each piece", () => {
    const out = stream(true);
    const report = waitingReporter(out);
    const child = { stdout: new EventEmitter(), stderr: new EventEmitter() };
    const toOut = stream(true);
    const toErr = stream(true);
    passOutputThrough(child, report, toOut, toErr);
    report.show(5);
    child.stderr.emit('data', Buffer.from('INFO:     Started server process\n'));
    child.stdout.emit('data', Buffer.from('a print\n'));
    expect(out.written).toEqual([`\r\x1b[K${waitingLine(5)}`, '\r\x1b[K']);
    expect(toErr.written.map(String)).toEqual(['INFO:     Started server process\n']);
    expect(toOut.written.map(String)).toEqual(['a print\n']);
  });

  it("clears the line before the API's output on either stream, each time the line is back", () => {
    const order = [];
    const into = (name, isTTY) => ({ isTTY, write: (text) => { order.push([name, String(text)]); return true; } });
    const report = waitingReporter(into('line', true));
    const child = { stdout: new EventEmitter(), stderr: new EventEmitter() };
    passOutputThrough(child, report, into('out', true), into('err', true));
    report.show(5);
    child.stdout.emit('data', Buffer.from('a print\n'));
    report.show(6);
    child.stderr.emit('data', Buffer.from('INFO:     Waiting for application startup.\n'));
    expect(order).toEqual([
      ['line', `\r\x1b[K${waitingLine(5)}`], ['line', '\r\x1b[K'], ['out', 'a print\n'],
      ['line', `\r\x1b[K${waitingLine(6)}`], ['line', '\r\x1b[K'], ['err', 'INFO:     Waiting for application startup.\n'],
    ]);
  });

  it("keeps the API's own output unbuffered, as it is when it writes to the terminal", () => {
    expect(fieldPlan({ lan: false, env: {} }).api.env.PYTHONUNBUFFERED).toBe('1');
  });
});

// AUDIT-C's proposed test on field-cold-start-one (.lead/kiro/verdicts/field-cold-start-one.md, its surviving mutant
// C1): only the API's output comes through this script, which clears the waiting line before each piece of it; the
// web app and the music server write straight to the terminal, so no pipe of theirs can fill and stall them.
describe('whose output the field start reads', () => {
  it('plans a pipe for the API\'s stdout and stderr, the music server\'s stderr alone, and the terminal for the web app', () => {
    for (const plan of [fieldPlan({ lan: false, env: {} }), fieldPlan({ lan: true, lanAddress: '192.168.1.20', env: {} })]) {
      expect(plan.api.stdio).toEqual(['inherit', 'pipe', 'pipe']);
      expect(plan.web.stdio).toBe('inherit');
      // field-music-quiet-one: its one stdout line is its address; why it could not start comes on stderr
      expect(plan.music.stdio).toEqual(['inherit', 'ignore', 'pipe']);
    }
  });

  it('starts each step with its planned output and passes only a piped one through', () => {
    const plan = fieldPlan({ lan: false, env: {} });
    for (const step of [plan.api, plan.web, plan.music]) {
      const calls = [];
      const child = new EventEmitter();
      // As spawn gives them: a stream only where the plan asks for a pipe
      const piped = (fd) => Array.isArray(step.stdio) && step.stdio[fd] === 'pipe';
      child.stdout = piped(1) ? new EventEmitter() : null;
      child.stderr = piped(2) ? new EventEmitter() : null;
      const cleared = [];
      const out = { write: (chunk) => calls.push(['out', String(chunk)]) };
      const started = startStep(step, '/repo', { clear: () => cleared.push(true) }, {
        spawn: (command, args, options) => { calls.push(['spawn', command, args, options.cwd, options.env, options.stdio]); return child; },
        out, err: out,
      });
      expect(started).toBe(child);
      expect(calls[0]).toEqual(['spawn', step.command, step.args, '/repo', step.env, step.stdio]);
      child.stdout?.emit('data', 'a line\n');
      child.stderr?.emit('data', 'why\n');
      const through = calls.slice(1).map((c) => c[1]);
      expect(through).toEqual(step === plan.api ? ['a line\n', 'why\n'] : step === plan.music ? ['why\n'] : []);
      expect(cleared.length).toBe(through.length);
    }
  });
});

// field-music-quiet-one (the lead's order at 14:11 on 1 Dec, from FIELD's walk of main 52ed7a77b): the music server's
// one stdout line, "music sources on http://127.0.0.1:5199/ ...", came before the ready line, an address that opens an
// empty 404; the ready line already says whether the music's files are there. Its stdout is dropped and its stderr
// passed through, so a start that fails still says why. The server is started here as the plan starts it.
describe('the music server on the field start\'s screen', () => {
  function loopbackAccepts(port) {
    return new Promise((resolve) => {
      const socket = net.connect({ host: '127.0.0.1', port });
      socket.once('connect', () => { socket.destroy(); resolve(true); });
      socket.once('error', () => resolve(false));
    });
  }

  /** What reaches this terminal from the music step started by startStep, until it listens and a moment after. */
  async function musicScreen(step) {
    // A stdout left on the terminal itself would reach the screen unread here
    expect(step.stdio === 'inherit' || step.stdio[1] === 'inherit').toBe(false);
    const written = [];
    const out = { write: (chunk) => written.push(String(chunk)) };
    const child = startStep(step, REPO_ROOT, { clear: () => {} }, { out, err: out });
    const exited = new Promise((resolve) => child.once('exit', resolve));
    const port = Number(step.args[step.args.indexOf('--port') + 1]);
    try {
      const deadline = Date.now() + 30_000;
      while (!(await loopbackAccepts(port))) {
        if (child.exitCode !== null || Date.now() > deadline) throw new Error(`the music server never listened: ${written.join('')}`);
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      await new Promise((resolve) => setTimeout(resolve, 300));
    } finally {
      child.kill('SIGTERM');
      await exited;
    }
    return written.join('');
  }

  it('puts nothing on the screen once it listens, where at stdout\'s own place it names its address', async () => {
    const port = await freeLoopbackPort();
    const plan = fieldPlan({ lan: false, env: process.env, musicPort: port });
    // The same server with its stdout piped shows the line in this harness, so the absence below is not a slow read
    const before = await musicScreen({ ...plan.music, stdio: ['inherit', 'pipe', 'pipe'] });
    expect(before).toContain(`music sources on http://127.0.0.1:${port}/`);
    expect(await musicScreen(plan.music)).toBe('');
  }, 60_000);

  it('still says why when it cannot start, and stops with an exit code', async () => {
    const holder = net.createServer();
    await new Promise((resolve, reject) => {
      holder.once('error', reject);
      holder.listen(0, '127.0.0.1', resolve);
    });
    const { port } = holder.address();
    try {
      const plan = fieldPlan({ lan: false, env: process.env, musicPort: port });
      const written = [];
      const out = { write: (chunk) => written.push(String(chunk)) };
      const child = startStep(plan.music, REPO_ROOT, { clear: () => {} }, { out, err: out });
      const code = await new Promise((resolve) => child.once('exit', resolve));
      expect(code).not.toBe(0);
      expect(written.join('')).toContain('EADDRINUSE');
    } finally {
      await new Promise((resolve) => holder.close(resolve));
    }
  }, 60_000);

  it("drops the --lan check's OK line and keeps its refusals: it says OK on stdout and why it refused on stderr", () => {
    const plan = fieldPlan({ lan: true, lanAddress: '192.168.1.20', env: {} });
    const check = plan.build.steps.find((step) => step.args.some((arg) => arg.endsWith('check-built-page.mjs')));
    expect(check.stdio).toEqual(['inherit', 'ignore', 'inherit']);
    const run = (html) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'field-check-'));
      try {
        fs.writeFileSync(path.join(dir, 'index.html'), html);
        const result = spawnSync(process.execPath, [path.join(REPO_ROOT, 'scripts/check-built-page.mjs'), dir], { encoding: 'utf8' });
        return { status: result.status, stdout: result.stdout, stderr: result.stderr };
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    };
    const ok = run('<!doctype html><html><head><title>t</title></head><body></body></html>');
    expect(ok).toMatchObject({ status: 0, stderr: '' });
    expect(ok.stdout).toContain('[check-built-page] OK');
    const refused = run('<!doctype html><html><head><script src="https://elsewhere.example/a.js"></script></head></html>');
    expect(refused).toMatchObject({ status: 1, stdout: '' });
    expect(refused.stderr).toContain('[check-built-page] 1 address(es)');
  });
});

// field-vite-quiet-one (PLATFORM's judge walk of main 5fe7afd71 on 1 Dec): Vite's own banner put
// "Local: http://localhost:5173/" on the judge's screen 47 s before "Albedian is ready" on a first start, while the
// sample night was still being made, and a page opened from it had Upload alone, with no Try a sample night until a
// reload. The web step starts at warn level, so the one address the start prints is the ready line's, while Vite's
// warnings and errors still print. The dev server is started here as the plan starts it, on a port of its own.
async function freeLoopbackPort() {
  const probe = net.createServer();
  await new Promise((resolve, reject) => {
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', resolve);
  });
  const { port } = probe.address();
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

function accepts(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: 'localhost', port });
    socket.once('connect', () => { socket.destroy(); resolve(true); });
    socket.once('error', () => resolve(false));
  });
}

/** What the web step's own Vite writes from its start until it is listening and a moment after, then stopped. */
async function webStepScreen(args, env) {
  const webRequire = createRequire(path.join(REPO_ROOT, 'apps/web/package.json'));
  const viteBin = path.join(path.dirname(webRequire.resolve('vite/package.json')), 'bin/vite.js');
  expect(args.slice(0, 4)).toEqual(['--filter', '@albedian/web', 'exec', 'vite']);
  const child = spawn(process.execPath, [viteBin, ...args.slice(4)], {
    cwd: path.join(REPO_ROOT, 'apps/web'),
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let screen = '';
  child.stdout.on('data', (chunk) => { screen += chunk; });
  child.stderr.on('data', (chunk) => { screen += chunk; });
  const exited = new Promise((resolve) => child.once('exit', resolve));
  const port = Number(args[args.indexOf('--port') + 1]);
  try {
    const deadline = Date.now() + 50_000;
    while (!(await accepts(port))) {
      if (child.exitCode !== null || Date.now() > deadline) throw new Error(`the dev server never listened:\n${screen}`);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    // Vite's CLI prints its banner as soon as the server listens; a moment more lets the pipe deliver it
    await new Promise((resolve) => setTimeout(resolve, 500));
  } finally {
    child.kill('SIGTERM');
    await exited;
  }
  // As read on the screen: without the colour codes Vite writes where colour is forced (CI), which split the banner's
  // "localhost:" from its bold port
  return screen.replace(/\x1b\[[0-9;]*m/g, '');
}

describe("what the field start's screen holds before its ready line", () => {
  it("puts no address of the web app on the screen but the ready line's: Vite starts at warn level", async () => {
    const port = await freeLoopbackPort();
    const plan = fieldPlan({ lan: false, env: {}, webPort: port });
    const lan = fieldPlan({ lan: true, lanAddress: '192.168.1.20', env: {}, webPort: port });
    for (const step of [plan.web, lan.web]) expect(step.args.slice(-2)).toEqual(['--logLevel', 'warn']);
    // The same server at Vite's own level shows the banner in this harness, so the absence below is not a slow read
    const asBefore = plan.web.args.slice(0, -2);
    const before = await webStepScreen(asBefore, plan.web.env);
    expect(before).toContain(`localhost:${port}`);
    const screen = await webStepScreen(plan.web.args, plan.web.env);
    expect(screen).not.toMatch(/https?:\/\/|Local:|Network:|press h/);
    // The ready line names the address, once the API and the sample night are ready
    expect(readyLines(plan, 'music').join('\n')).toContain(`http://localhost:${port}`);
  }, 120_000);

  // The lead's yes at 13:17 on 1 Dec: uvicorn's own "Uvicorn running on http://127.0.0.1:8000" came before the ready
  // line too, an address that answers JSON 404 in a browser. Its level covers only uvicorn's own loggers (uvicorn's
  // Config.configure_logging sets uvicorn.error, uvicorn.access and uvicorn.asgi), so its errors and the app's own
  // warnings still print; CI's web job has no Python to start it, so the plan's arguments are what this holds
  it("starts uvicorn at warning level, so its own address line stays off the screen, with --lan or not", () => {
    for (const lan of [false, true]) {
      const plan = fieldPlan({ lan, lanAddress: '192.168.1.20', env: {} });
      expect(plan.api.args.slice(0, 3)).toEqual(['run', 'uvicorn', 'services.api:app']);
      expect(plan.api.args.slice(-2)).toEqual(['--log-level', 'warning']);
      expect(plan.api.args.filter((arg) => arg.startsWith('--log'))).toEqual(['--log-level']);
    }
  });

  it('still prints why the web app could not start, at warn level', async () => {
    const holder = net.createServer();
    await new Promise((resolve, reject) => {
      holder.once('error', reject);
      holder.listen(0, 'localhost', resolve);
    });
    const { port } = holder.address();
    try {
      const plan = fieldPlan({ lan: false, env: {}, webPort: port });
      const webRequire = createRequire(path.join(REPO_ROOT, 'apps/web/package.json'));
      const viteBin = path.join(path.dirname(webRequire.resolve('vite/package.json')), 'bin/vite.js');
      const child = spawn(process.execPath, [viteBin, ...plan.web.args.slice(4)], {
        cwd: path.join(REPO_ROOT, 'apps/web'),
        env: { ...process.env, ...plan.web.env },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let screen = '';
      child.stdout.on('data', (chunk) => { screen += chunk; });
      child.stderr.on('data', (chunk) => { screen += chunk; });
      const code = await new Promise((resolve) => child.once('exit', resolve));
      expect(code).not.toBe(0);
      expect(screen).toContain(`Port ${port} is already in use`);
    } finally {
      await new Promise((resolve) => holder.close(resolve));
    }
  }, 120_000);
});
