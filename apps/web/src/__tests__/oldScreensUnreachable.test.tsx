// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ObservationSolutionSchema, type ObservationSolution } from '@albedian/contracts';
import { POSE, poseReceipt } from '../components/__tests__/poseSessions.js';

// old-screens-unreachable-one (AUDIT-C's verdict on sun-line-predicted-one, LEAD ANSWER 30 Nov 07:01): on a photo whose
// stars did not match, with no pose estimate and no predicted sky's view, words asking to fly (typed, or spoken) reached
// space.enter past the card's own gate, the reducer flew with no camera to leave from, the reveal went, and the old
// screens showed (the solve receipt, the mixed evidence strip, the old target card). Now the reducer refuses that flight
// in its words for a sky not worked out: the refusal stands where answers show, the reveal stays, and no old screen mounts.

// Where the portal looks (getCameraSkyPose): none unless a test gives one
const portal = vi.hoisted(() => ({ pose: null as unknown }));

vi.mock('../spatial/SparkPortalRenderer.js', () => ({
  SparkPortalRenderer: class {
    setObserverCoordinates() {}
    clearObserverCoordinates() {}
    setShowcaseMode() {}
    transitionToShowcaseScene() {}
    showSkyView() {}
    setDrawing() {}
    holdClock() {}
    nudgeMovement() {}
    nudgeLook() {}
    dragLook() {}
    zoomByWheel() {}
    resize() {}
    dispose() {}
    getRenderLayers() {
      return null;
    }
    getCameraSkyPose() {
      return portal.pose;
    }
  },
}));
vi.mock('../audio/ObservatoryAudioEngine.js', () => ({
  observatoryAudio: { toggle: vi.fn(() => false), setMasterVolume: vi.fn(), setScaleRegime: vi.fn(), playDetentClick: vi.fn() },
}));
vi.mock('../audio/SkyAudioFeed.js', () => ({ skyAudio: { follow: vi.fn(), setEvidenceClass: vi.fn() } }));
vi.mock('../components/CoalescingBar.js', () => ({ CoalescingBar: () => null }));

const { App } = await import('../App.js');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// The pose sample with its pose estimate and its WCS taken away: a photo whose stars did not match, its predicted stars
// kept with their catalog rows and distances, which the flight rule allows
const { poseEstimate: _pose, wcs: _wcs, ...rest } = POSE as ObservationSolution & Record<string, unknown>;
const noCamera = ObservationSolutionSchema.parse({ ...rest, status: 'predicted_only' });
const receipt = poseReceipt(noCamera, 'image');
const sha256 = receipt.sourceAsset.sha256;
const fomalhaut = noCamera.findings.find((f) => f.id === 'finding-predicted-star-fomalhaut')!;
const NOT_WORKED_OUT = 'The sky in this photo has not been worked out, so nothing in it can be flown to.';
const OLD_SCREENS = [
  '[data-testid="observation-solve-compare-hud"]',
  '.alb-layer-disclosure',
  '[data-testid="celestial-target-card"]',
  '[data-testid="flight-and-restore-hud"]',
  '[data-testid="ask-palette"]',
];

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  Object.defineProperty(URL, 'createObjectURL', { value: () => 'blob:chosen', configurable: true, writable: true });
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.history.replaceState({}, '', '/');
  delete (URL as unknown as Record<string, unknown>).createObjectURL;
});

const q = (selector: string) => container.querySelector(selector);
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

async function openUpload() {
  window.history.replaceState({}, '', `/?upload=${sha256}`);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/api/media/discover') return json({ items: [] });
      if (url === `/api/ingest/${sha256}`) return json(receipt);
      if (url === `/api/ingest/${sha256}/solution`) return json(noCamera);
      // the voice backend, which the app may ask when its parser cannot carry the words out: it proposes nothing
      if (url.startsWith('/api/voice/')) return json({ status: 'not_understood' });
      return json({ detail: 'not found' }, 404);
    })
  );
  await act(async () => {
    root.render(createElement(App));
  });
}
async function waitUntil(check: () => void) {
  for (let waited = 0; ; waited += 10) {
    await act(async () => await new Promise((r) => setTimeout(r, 10)));
    try {
      return check();
    } catch (error) {
      if (waited >= 2000) throw error;
    }
  }
}
const settle = () => act(async () => await new Promise((r) => setTimeout(r, 30)));

/** Types the words into the approved field (the keyboard button opens it) and sends them, as askApp.test.tsx does. */
async function typeAndSend(words: string) {
  const usable = (selector: string) => [...container.querySelectorAll<HTMLElement>(selector)].find((el) => !el.closest('.is-leaving, [inert]')) ?? null;
  await waitUntil(() => expect(usable('.ask-bar__field input') ?? usable('.ask-bar__type') ?? usable('.ask-bar__ask')).not.toBeNull());
  if (!usable('.ask-bar__field input')) await act(async () => (usable('.ask-bar__type') ?? usable('.ask-bar__ask'))!.click());
  const input = usable('.ask-bar__field input') as HTMLInputElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, words);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => {
    (input.form as HTMLFormElement).requestSubmit();
  });
  await settle();
}

const NAME = fomalhaut.title.split(' (')[0]!;

describe('the old screens are out of reach of words on a photo whose stars did not match (old-screens-unreachable-one)', () => {
  // AUDIT-C's four phrases (AUDIT-C-commands-to-old-screens.md, every rule of the voice grammar typed on main): the flight
  // by name, the flight to the star picked ("take me there", "take me into space"), and the viewpoint
  const PHRASES: Array<[string, string | null]> = [
    [`take me to ${NAME}`, null],
    ['take me there', `Select ${NAME}`],
    ['take me into space', `Select ${NAME}`],
    [`another viewpoint of ${NAME}`, null],
  ];
  for (const [words, first] of PHRASES.slice(3)) {
    it(`"${words}"${first ? ` after "${first}"` : ''}: the refusal where answers show, the reveal stays, no old screen`, async () => {
      await openUpload();
      await waitUntil(() => expect(q('[data-testid="reveal-status"]')).not.toBeNull());
      for (const old of OLD_SCREENS) expect(q(old)).toBeNull();
      if (first) await typeAndSend(first);
      await typeAndSend(words);
      // whichever comes, the answer or a screen that should not: then no old screen, then the answer
      await waitUntil(() => expect(q('[data-testid="reveal-answer"]') ?? OLD_SCREENS.map(q).find(Boolean) ?? null).not.toBeNull());
      for (const old of OLD_SCREENS) expect(q(old), `${old} mounted after "${words}"`).toBeNull();
      expect(q('[data-testid="reveal-answer"]')).not.toBeNull();
      expect(q('.reveal-answer__q')!.textContent).toBe(words);
      expect(q('.reveal-answer__s')!.textContent).toBe(NOT_WORKED_OUT);
      expect(q('[data-testid="reveal-status"]')).not.toBeNull();
      for (const old of OLD_SCREENS) expect(q(old), old).toBeNull();
    });
  }

  // predicted-flight-words-one (UIUX's line, RULED 07:32): the photo has a time and a place and the star is in its
  // predicted sky with a catalogue distance, so the three flight phrases open the predicted sky as Show predicted sky does
  // and, once the sky gives its view, fly from it as Go there on that sky does; never an old screen, no refusal
  for (const [words, first] of PHRASES.slice(0, 3)) {
    it(`"${words}"${first ? ` after "${first}"` : ''}: the predicted sky opens and the flight leaves from it, no old screen`, async () => {
      // the browser draws the real sky (WebGL 2), as Chrome and Safari do; the portal looks where the predicted sky opens
      (window as unknown as Record<string, unknown>).WebGL2RenderingContext = class {};
      portal.pose = { cameraWorldQuaternion: [0, 0, 0, 1], icrsWorldQuaternion: [0, 0, 0, 1], fovDeg: 60, aspect: 1.6 };
      try {
        await openUpload();
        await waitUntil(() => expect(q('[data-testid="reveal-status"]')).not.toBeNull());
        if (first) await typeAndSend(first);
        await typeAndSend(words);
        await waitUntil(() => expect(q('[data-testid="flight-stars"]') ?? OLD_SCREENS.map(q).find(Boolean) ?? null).not.toBeNull());
        for (const old of OLD_SCREENS) expect(q(old), `${old} mounted after "${words}"`).toBeNull();
        expect(q('[data-testid="flight-stars"]')).not.toBeNull();
        expect(q('[data-testid="reveal-answer"]')).toBeNull();
        // it left from the predicted sky: Back to Moment returns there, as it does after Go there on that sky
        let back: HTMLButtonElement | undefined;
        await waitUntil(() => {
          back = [...container.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Back to Moment' && !b.closest('[inert], .is-leaving'));
          expect(back).toBeDefined();
        });
        await act(async () => back!.click());
        await waitUntil(() => expect(q('[data-testid="predicted-sky"]')).not.toBeNull());
        for (const old of OLD_SCREENS) expect(q(old), `${old} mounted on the way back`).toBeNull();
      } finally {
        delete (window as unknown as Record<string, unknown>).WebGL2RenderingContext;
        portal.pose = null;
      }
    });
  }

  it('a flight the rule refuses for its own reason (Saturn, beyond the flight) keeps the reveal and the rule\'s own sentence: no predicted sky, no old screen', async () => {
    portal.pose = { cameraWorldQuaternion: [0, 0, 0, 1], icrsWorldQuaternion: [0, 0, 0, 1], fovDeg: 60, aspect: 1.6 };
    try {
      await openUpload();
      await waitUntil(() => expect(q('[data-testid="reveal-status"]')).not.toBeNull());
      await typeAndSend('take me to Saturn');
      await waitUntil(() => expect(q('[data-testid="reveal-answer"]') ?? q('[data-testid="predicted-sky"]') ?? OLD_SCREENS.map(q).find(Boolean) ?? null).not.toBeNull());
      for (const old of OLD_SCREENS) expect(q(old), old).toBeNull();
      expect(q('[data-testid="predicted-sky"]')).toBeNull();
      expect(q('[data-testid="reveal-status"]')).not.toBeNull();
      const said = q('.reveal-answer__s')!.textContent!;
      expect(said.length).toBeGreaterThan(0);
      expect(said).not.toBe(NOT_WORKED_OUT);
    } finally {
      portal.pose = null;
    }
  });

  it('with no view from the portal, the predicted sky opens and stays: no flight, no old screen', async () => {
    await openUpload();
    await waitUntil(() => expect(q('[data-testid="reveal-status"]')).not.toBeNull());
    await typeAndSend(`take me to ${NAME}`);
    await waitUntil(() => expect(q('[data-testid="predicted-sky"]') ?? OLD_SCREENS.map(q).find(Boolean) ?? null).not.toBeNull());
    for (const old of OLD_SCREENS) expect(q(old), old).toBeNull();
    expect(q('[data-testid="predicted-sky"]')).not.toBeNull();
    expect(q('[data-testid="flight-stars"]')).toBeNull();
  });
});
