// @vitest-environment node
// The dev server's three-line warning "Assets in public directory cannot be imported from JavaScript"
// (hangar-import-warning-one): Vite prints it for every import request whose address starts with /public/, and
// crafts.ts imports the hangar's one list, public/models/hangar/hangar.json, so a person starting the app read it on
// each page load as a broken build. The web app's own config, served as `pnpm field` serves it, must name that import
// by an address outside /public/, serve there the module Vite makes from the file where it lies, and print no such
// warning.
import { readFileSync } from 'node:fs';
import { createServer as createHttpServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLogger, createServer, type ViteDevServer } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const webDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const HANGAR = path.join(webDir, 'public/models/hangar/hangar.json');
const UA = { 'user-agent': 'Albedian/0.1 (research prototype)' };
const warnings: string[] = [];
let vite: ViteDevServer | undefined;
let http: Server | undefined;
let base = '';

beforeAll(async () => {
  const logger = createLogger('warn');
  logger.warn = (message) => void warnings.push(message);
  logger.warnOnce = (message) => void warnings.push(message);
  vite = await createServer({
    configFile: path.join(webDir, 'vite.config.ts'),
    root: webDir,
    customLogger: logger,
    server: { middlewareMode: true, hmr: false, ws: false },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  http = createHttpServer(vite.middlewares);
  await new Promise<void>((resolve) => http?.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
}, 60_000);

afterAll(async () => {
  await new Promise((resolve) => (http ? http.close(resolve) : resolve(undefined)));
  await vite?.close();
});

async function hangarAddress(): Promise<string> {
  const crafts = await (await fetch(`${base}/src/spatial/flight/crafts.ts`, { headers: UA })).text();
  const address = crafts.match(/import hangar from "([^"]+)"/)?.[1];
  expect(address, 'crafts.ts as the dev server serves it imports the hangar').toBeTruthy();
  return address as string;
}

describe("the hangar's list, imported by crafts.ts from the public folder, on the dev server", () => {
  it('is named by an address outside /public/', async () => {
    expect(await hangarAddress()).not.toMatch(/^\/public\//);
  });

  it('is served there as the module of the file where it lies', async () => {
    const served = await (await fetch(`${base}${await hangarAddress()}`, { headers: UA })).text();
    const module = await import(`data:text/javascript;base64,${Buffer.from(served).toString('base64')}`);
    expect(module.default).toEqual(JSON.parse(readFileSync(HANGAR, 'utf8')));
  });

  it('prints no warning about the public directory', async () => {
    await fetch(`${base}${await hangarAddress()}`, { headers: UA });
    expect(warnings.filter((message) => /public directory/i.test(message))).toEqual([]);
  });
});
