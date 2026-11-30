import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * esbuild-box-one (the judges' path walk, 30 Nov; the lead's yes 09:22): README's first install command, `pnpm install`,
 * printed a framed warning, "Ignored build scripts: esbuild. Run "pnpm approve-builds" ...", on every fresh clone, on
 * macOS and in the Linux VM, though nothing needs that script (the web app built and ran on both). pnpm 10 keeps a
 * dependency's build script off unless it is allowed; naming esbuild in `ignoredBuiltDependencies` says the project keeps
 * it off on purpose, so pnpm prints no box. Nothing new runs and nothing is downloaded; the lockfile is unchanged.
 */
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

describe("the install's first screen", () => {
  it("keeps esbuild's build script off on purpose, so pnpm install shows no warning box", () => {
    expect(pkg.pnpm?.ignoredBuiltDependencies).toEqual(['esbuild']);
  });

  it('allows no dependency to run its build script: the setting quiets the box and runs nothing new', () => {
    expect(pkg.pnpm?.onlyBuiltDependencies).toBeUndefined();
    expect(pkg.pnpm?.neverBuiltDependencies).toBeUndefined();
  });

  it('names a dependency the lockfile really holds, and the pinned pnpm the setting is read by', () => {
    const lock = fs.readFileSync(path.join(root, 'pnpm-lock.yaml'), 'utf8');
    expect(lock).toMatch(/^ {2}esbuild@\d/m);
    expect(pkg.packageManager).toBe('pnpm@10.7.1');
  });
});
