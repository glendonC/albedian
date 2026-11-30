// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { HOME_BACKDROP } from '../components/homeBackdrop.js';

// home-sky-ahead-one (the lead's order of 04:42 on 30 Nov): the home drew its controls on black and its sky arrived
// after, because the sky is a CSS background asked for only when the home mounts. The page's first-frame script now
// asks for that one file at the home's address, as the parser reaches it, and nowhere the home is not drawn.

const web = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const page = new DOMParser().parseFromString(fs.readFileSync(path.join(web, 'index.html'), 'utf8'), 'text/html');
const firstFrameScript = () => [...page.querySelectorAll('script')].filter((s) => !s.hasAttribute('src'));
const SHA = 'b'.repeat(64);

/** The image preloads in the document's head after the page's own inline script has run at this address. */
function preloadsAt(search: string, fonts: boolean = true): Element[] {
  document.head.innerHTML = '';
  document.body.innerHTML = '<div id="root"><div id="first-frame" class="home-screen first-frame"></div></div>';
  window.history.replaceState(null, '', `/${search}`);
  Object.defineProperty(document, 'fonts', { configurable: true, value: fonts ? { load: () => Promise.resolve([]) } : undefined });
  new Function(firstFrameScript()[0]!.textContent!)();
  return [...document.head.querySelectorAll('link[rel="preload"][as="image"]')];
}

afterEach(() => {
  window.history.replaceState(null, '', '/');
  delete (document as unknown as { fonts?: unknown }).fonts;
  document.head.innerHTML = '';
});

describe("the home's sky is asked for before the home mounts", () => {
  it('at the home address, it preloads the exact file the home draws, as a plain image request', () => {
    const links = preloadsAt('');
    expect(links).toHaveLength(1);
    expect(links[0]!.getAttribute('href')).toBe(HOME_BACKDROP.url);
    // A CSS background is a no-cors request: a crossorigin preload would not match it and the file would come twice
    expect(links[0]!.hasAttribute('crossorigin')).toBe(false);
    // The home draws this one file at every width
    expect(links[0]!.hasAttribute('media')).toBe(false);
  });

  it('preloads the sky even where the browser cannot say which fonts it has, since the home still draws its sky', () => {
    expect(preloadsAt('', false)).toHaveLength(1);
  });

  it('preloads nothing at an upload or sample address, where the first frame is black and no home is drawn', () => {
    expect(preloadsAt(`?upload=${SHA}`)).toHaveLength(0);
    expect(preloadsAt('?sample=night-starry-sky-2')).toHaveLength(0);
    // Values that name no upload or sample open the home, so they keep the preload
    expect(preloadsAt('?upload=nothing')).toHaveLength(1);
    expect(preloadsAt('?sample=Night-starry')).toHaveLength(1);
  });

  it('adds no other image preload to the page, so no address loads a file it does not draw', () => {
    expect(page.querySelectorAll('link[rel="preload"][as="image"]')).toHaveLength(0);
  });
});
