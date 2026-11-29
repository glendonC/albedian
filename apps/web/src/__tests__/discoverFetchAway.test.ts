import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as apiClient from '../services/apiClient';

// discover-fetch-away-one (the lead's line stamped 17:19 on 29 Nov, from PLATFORM's judge walk): PLATFORM's
// discover-route-away-one took away the service's route that listed every upload's name, hash, capture time and place
// (its GET listing of the media folder), so the web's call to it is dead and goes, with its test. No source file of the
// web names the route; the App tests that answer it still answer a request nobody makes (homeAsksLessApp.test.tsx
// checks the home never makes it).

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.resolve(here, '..');
const ROUTE = ['/api/media', 'discover'].join('/');

function filesUnder(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : filesUnder(full);
    return /\.(ts|tsx)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

describe('discover-fetch-away-one: the web no longer asks the removed route', () => {
  it('exports no call to the discovery listing', () => {
    expect('fetchDiscoveredMedia' in apiClient).toBe(false);
  });

  it('names the removed route in no source file of the web', () => {
    expect(filesUnder(src).length).toBeGreaterThan(100);
    const naming = filesUnder(src).filter((file) => fs.readFileSync(file, 'utf8').includes(ROUTE));
    expect(naming.map((file) => path.relative(src, file))).toEqual([]);
  });
});
