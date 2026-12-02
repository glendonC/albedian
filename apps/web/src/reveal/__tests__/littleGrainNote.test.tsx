// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import postcss from 'postcss';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DISCLOSURES, NOTE_LITTLE_GRAIN_PHOTO, orientedSize, type ObservationSession, type UploadJob } from '@albedian/contracts';
import { poseSession, sample } from '../../components/__tests__/poseSessions.js';
import { LOOK_ICON_PATHS } from '../../look/index.js';
import { readRestorations, readVariantShown } from '../../services/apiClient.js';
import { phoneSlotCrop } from '../phoneSlot.js';
import { RestorePhoneFoot } from '../RestoreParts.js';
import { RevealPhoto } from '../RevealPhoto.js';

vi.mock('../RealSkyLayer.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('../RealSkyLayer.js')>();
  return { ...original, RealSkyLayer: () => null };
});

// little-grain-note-one part 3 (LEAD ANSWER 16:01 and 16:31 on 1 Dec; UIUX-little-grain-READY.md): when the restoration
// on screen carries RESTORE-PHOTO's note (a photo restore that moved under a quarter of its picture by two codes), the
// note stands as a second line under the fixed sentence, 8 px under it, with its own info icon, before Download, 13 px
// at ink 66 percent, on the laptop's two status places and the phone's foot; always in view while that restoration is
// shown; a restoration with no such note (one stored before it existed, or a strong restore) shows as today.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const here = path.dirname(fileURLToPath(import.meta.url));
const css = fs.readFileSync(path.resolve(here, '../../styles/reveal.css'), 'utf8');
const fixtures = path.resolve(here, '../../../../../tests/fixtures');
const media = JSON.parse(fs.readFileSync(path.join(fixtures, 'media_contract.json'), 'utf8')) as { valid: { MediaVariant: Array<Record<string, unknown>> } };
const template = media.valid.MediaVariant.find((v) => v.kind === 'restoration' && v.mimeType === 'image/png')!;
const jobs = (JSON.parse(fs.readFileSync(path.join(fixtures, 'job_contract.json'), 'utf8')) as { valid: UploadJob[] }).valid;
const succeeded = structuredClone(jobs.find((job) => job.kind === 'restoration' && job.state === 'succeeded')!);
const laptopSession = poseSession(sample('plate_calibrated'));
const sha = laptopSession.sourceAsset!.sha256;
const variant = (id: string, attemptId: string) => ({
  ...template,
  id,
  attemptId,
  sourceSha256: sha,
  sourceAssetId: `src_${sha.slice(0, 16)}`,
  uri: `/api/media/${sha}/variants/${id}/file`,
});
const GRAINY = variant(succeeded.variantId!, 'att_00000000000000a1');
const attempt = (id: string, notes: string[]) => ({ id, measured: { notes } });

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});
const q = (s: string) => container.querySelector(s);
/** The variants route answering with these variants and attempts, and one variant's own answer with its attempt. */
const answer = (variants: unknown[], attempts: unknown[]) =>
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input);
    const one = /variants\/(var_[0-9a-f]+)$/.exec(url);
    if (one) {
      const v = (variants as Array<{ id: string; attemptId: string }>).find((x) => x.id === one[1]);
      return new Response(JSON.stringify({ variant: v, graph: {}, attempt: (attempts as Array<{ id: string }>).find((a) => a.id === v?.attemptId) ?? null }), { status: 200 });
    }
    return new Response(JSON.stringify({ variants, attempts }), { status: 200 });
  });
const settle = async () => {
  for (let i = 0; i < 6; i++) await act(async () => await new Promise((r) => setTimeout(r, 0)));
};
const drawn = () => act(() => void q('[data-testid="restore-compare"] .restore-compare__pic img')!.dispatchEvent(new Event('load')));
const lines = (selector: string) => [...container.querySelectorAll(selector)].map((el) => [el.className, el.textContent]);
const DONE = { phase: 'done' as const, job: succeeded, variantUrl: `/api/media/${sha}/variants/${succeeded.variantId}/file`, orientation: { quarterTurnsClockwise: 0 as const, mirrored: false } };

describe('little-grain-note-one: the client reads the note from the restoration\'s attempt', () => {
  it('marks a listed restoration and a shown one as changed little only when its attempt carries the note', async () => {
    const plain = variant('var_00000000000000b2', 'att_00000000000000b2');
    answer([GRAINY, plain], [attempt('att_00000000000000a1', ['Clipped regions were left out of the gate.', NOTE_LITTLE_GRAIN_PHOTO]), attempt('att_00000000000000b2', ['Clipped regions were left out of the gate.'])]);
    expect((await readRestorations(sha)).map((r) => [r.id, r.littleGrain])).toEqual([
      [GRAINY.id, true],
      [plain.id, false],
    ]);
    expect((await readVariantShown(sha, GRAINY.id)).littleGrain).toBe(true);
    expect((await readVariantShown(sha, plain.id)).littleGrain).toBe(false);
  });
});

describe("little-grain-note-one: the laptop's status place", () => {
  async function showDone(extra: Record<string, unknown> = {}) {
    act(() =>
      root.render(createElement(RevealPhoto, { session: laptopSession, onSelectFinding: () => {}, onHome: () => {}, viewportWidthPx: 1440, viewportHeightPx: 900, restoration: DONE, ...extra }))
    );
    await settle();
  }

  it('stands the note under the fixed sentence, with its own info icon, before Download, once the restored picture is drawn', async () => {
    answer([GRAINY], [attempt('att_00000000000000a1', [NOTE_LITTLE_GRAIN_PHOTO])]);
    await showDone();
    expect(q('.reveal-status__grain')).toBeNull();
    drawn();
    const status = q('[data-testid="reveal-status"]')!;
    const note = status.querySelector('.reveal-status__note')!;
    expect(note.textContent).toBe(DISCLOSURES.restoration);
    const grain = note.nextElementSibling!;
    expect(grain.className).toBe('reveal-status__grain');
    expect(grain.textContent).toBe('The restore changed little in this photo, so the two sides look almost the same.');
    expect(grain.querySelector('svg.look-i path')!.getAttribute('d')).toBe(LOOK_ICON_PATHS.info);
    // Before Download: Download comes after it in the column
    const download = [...status.querySelectorAll('button')].find((b) => b.textContent === 'Download')!;
    expect(grain.compareDocumentPosition(download) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // No tag of its own
    expect(grain.querySelector('.look-tag')).toBeNull();
  });

  it('shows no second line for a restoration whose attempt has no such note, or one stored before notes were read', async () => {
    answer([GRAINY], [attempt('att_00000000000000a1', ['Clipped regions were left out of the gate.'])]);
    await showDone();
    drawn();
    expect(q('.reveal-status__note')).not.toBeNull();
    expect(q('.reveal-status__grain')).toBeNull();
    act(() => root.unmount());
    vi.restoreAllMocks();
    root = createRoot(container);
    answer([GRAINY], []);
    await showDone();
    drawn();
    expect(q('.reveal-status__grain')).toBeNull();
  });

  it('stands it for a restoration that has just finished, before its versions are listed', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise<Response>(() => {}));
    await showDone({ restoration: { ...DONE, littleGrain: true } });
    drawn();
    expect(lines('[data-testid="reveal-status"] > p').map(([cls]) => cls)).toEqual(['reveal-status__note', 'reveal-status__grain']);
  });

  // download-at-once (VIDEO's break, 2 Dec): the line comes with the sentence at the restored picture's first drawn
  // frame, so its room is kept, unseen, with the sentence's, and Download stands where it stays
  it('keeps its room with the sentence\'s until the restored picture is drawn, so Download never moves', async () => {
    answer([GRAINY], [attempt('att_00000000000000a1', [NOTE_LITTLE_GRAIN_PHOTO])]);
    await showDone();
    const status = q('[data-testid="reveal-status"]')!;
    const download = [...status.querySelectorAll('button')].find((b) => b.textContent === 'Download')!;
    const at = [...status.children].indexOf(download);
    expect(lines('[data-testid="reveal-status"] > p')).toEqual([
      ['reveal-status__room', DISCLOSURES.restoration],
      ['reveal-status__room-grain', NOTE_LITTLE_GRAIN_PHOTO],
    ]);
    const roomGrain = q('.reveal-status__room-grain')!;
    expect(roomGrain.getAttribute('aria-hidden')).toBe('true');
    expect(roomGrain.querySelector('svg.look-i path')!.getAttribute('d')).toBe(LOOK_ICON_PATHS.info);
    expect(roomGrain.nextElementSibling).toBe(download);
    drawn();
    expect(lines('[data-testid="reveal-status"] > p').map(([cls]) => cls)).toEqual(['reveal-status__note', 'reveal-status__grain']);
    expect(roomGrain.isConnected).toBe(false);
    expect([...status.querySelectorAll('button')].find((b) => b.textContent === 'Download')).toBe(download);
    expect([...status.children].indexOf(download)).toBe(at);
  });

  it('keeps no room for a line the restoration shown does not carry', async () => {
    answer([GRAINY], [attempt('att_00000000000000a1', ['Clipped regions were left out of the gate.'])]);
    await showDone();
    expect(lines('[data-testid="reveal-status"] > p').map(([cls]) => cls)).toEqual(['reveal-status__room']);
  });

  it("stands it the same in the no-match column's restored place", async () => {
    const unmatched = poseSession(sample('horizon_predicted_only'));
    const usha = unmatched.sourceAsset!.sha256;
    const v = { ...GRAINY, sourceSha256: usha, sourceAssetId: `src_${usha.slice(0, 16)}`, uri: `/api/media/${usha}/variants/${GRAINY.id}/file` };
    answer([v], [attempt('att_00000000000000a1', [NOTE_LITTLE_GRAIN_PHOTO])]);
    await showDone({ session: unmatched, restoration: { ...DONE, variantUrl: v.uri } });
    drawn();
    const status = q('[data-testid="reveal-status"][data-moment="unmatched"]')!;
    expect(status).not.toBeNull();
    expect(status.querySelector('.reveal-status__note + .reveal-status__grain')!.textContent).toBe(NOTE_LITTLE_GRAIN_PHOTO);
  });
});

describe("little-grain-note-one: the phone's foot", () => {
  const W = 390;
  const H = 844;
  const asset = laptopSession.sourceAsset!;
  const shown = orientedSize(asset.width, asset.height, asset.displayOrientation);
  const phoneSession = { ...laptopSession, cropTransform: { ...laptopSession.cropTransform, ...phoneSlotCrop(shown.widthPx, shown.heightPx, W, H) } } as ObservationSession;
  async function showPhone() {
    act(() => root.render(createElement(RevealPhoto, { session: phoneSession, onSelectFinding: () => {}, onHome: () => {}, viewportWidthPx: W, viewportHeightPx: H, phone: true })));
    await settle();
  }

  it('stands both lines in one block in the fixed sentence\'s place, the note under it, Download where it was', async () => {
    answer([GRAINY], [attempt('att_00000000000000a1', [NOTE_LITTLE_GRAIN_PHOTO])]);
    await showPhone();
    // As the fixed sentence, from the restored picture's first drawn frame, not before
    expect(q('.restore-phone-notes')).toBeNull();
    expect(q('.restore-phone-grain')).toBeNull();
    drawn();
    const block = q('.restore-phone-notes')!;
    expect([...block.children].map((c) => [c.className, c.textContent])).toEqual([
      ['restore-phone-note', DISCLOSURES.restoration],
      ['restore-phone-grain', NOTE_LITTLE_GRAIN_PHOTO],
    ]);
    expect(block.querySelector('.restore-phone-grain svg.look-i path')!.getAttribute('d')).toBe(LOOK_ICON_PATHS.info);
    expect(q('.restore-phone-go button')!.textContent).toBe('Download');
  });

  it('keeps a clip\'s foot as today: a clip\'s restore carries no such note, and none is drawn for one', () => {
    act(() => root.render(createElement(RestorePhoneFoot, { onDownload: () => {}, clip: true, restoredDrawn: true, littleGrain: true })));
    expect(q('.restore-phone-notes')).toBeNull();
    expect(q('.restore-phone-grain')).toBeNull();
    expect(q('.restore-phone-note')!.className).toBe('restore-phone-note is-clip');
  });

  it('keeps today\'s foot, with no block, for a restoration with no such note', async () => {
    answer([GRAINY], [attempt('att_00000000000000a1', [])]);
    await showPhone();
    drawn();
    expect(q('.restore-phone-notes')).toBeNull();
    expect(q('.restore-phone-grain')).toBeNull();
    expect(q('.restore-phone-note')!.parentElement!.className).not.toBe('restore-phone-notes');
  });
});

describe('little-grain-note-one: its look', () => {
  function declarationsOf(selector: string): Record<string, string> {
    const found: Record<string, string> = {};
    let rules = 0;
    postcss.parse(css).walkRules((rule) => {
      if (rule.selector.replace(/\s+/g, ' ') !== selector || rule.parent?.type !== 'root') return;
      rules += 1;
      rule.walkDecls((decl) => {
        found[decl.prop] = decl.value.replace(/\s+/g, ' ');
      });
    });
    expect(rules, selector).toBe(1);
    return found;
  }

  it('sets the line at 13 px in ink 66 percent, 8 px under the fixed sentence, the gap before Download as today', () => {
    expect(declarationsOf('.reveal-status__note:has(+ .reveal-status__grain)')).toEqual({ 'margin-bottom': '8px' });
    expect(declarationsOf('.reveal-status__grain')).toEqual({ '--look-ic': '13px', display: 'flex', gap: '7px', margin: '0 0 18px', 'font-size': '13px', 'line-height': '1.45', color: 'var(--look-ink-2)' });
    expect(declarationsOf('.reveal-status__grain .look-i')).toEqual({ flex: 'none', 'margin-top': '3px' });
    // download-at-once: its room is set as the line is, line for line, and not seen
    expect(declarationsOf('.reveal-status__room-grain')).toEqual({ ...declarationsOf('.reveal-status__grain'), visibility: 'hidden' });
    expect(declarationsOf('.reveal-status__room-grain .look-i')).toEqual(declarationsOf('.reveal-status__grain .look-i'));
    expect(declarationsOf('.reveal-status__room:has(+ .reveal-status__room-grain)')).toEqual(declarationsOf('.reveal-status__note:has(+ .reveal-status__grain)'));
  });

  it("holds the phone's block at the fixed sentence's place, the sentence in its flow and the note 8 px under it", () => {
    expect(declarationsOf('.restore-phone-notes')).toEqual({ position: 'absolute', left: '24px', right: '24px', top: 'calc(100% - 182px)' });
    expect(declarationsOf('.restore-phone-notes .restore-phone-note')).toEqual({ position: 'static' });
    expect(declarationsOf('.restore-phone-grain')).toEqual({ '--look-ic': '13px', display: 'flex', gap: '7px', margin: '8px 0 0', font: '400 13px / 1.45 var(--look-font-sans)', color: 'var(--look-ink-2)' });
    expect(declarationsOf('.restore-phone-grain .look-i')).toEqual({ flex: 'none', 'margin-top': '3px' });
  });
});
