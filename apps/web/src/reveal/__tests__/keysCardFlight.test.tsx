// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { KeyboardHelp } from '../KeyboardHelp.js';
import { steerKeyRows, steerLines } from '../../spatial/flight/steering.js';

// keys-card-flight-one (SPATIAL's walk of the flight, 30 Nov, point three; the lead's rulings 06:49 and 08:33, (b)): over
// the flight the keys card named the arrows as changing the views ("Sample photo, Real sky, 3D ← →"), where in the flight
// they go round the star or turn, and left out W and S. RevealPhoto now tells the viewport the flown star's name and
// whether the flight stands at the floor, the viewport passes them to the card, and the card says what each key does
// there in the words of the flight's own lines.

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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
});
function open(props: Partial<Parameters<typeof KeyboardHelp>[0]> = {}) {
  act(() => {
    root.render(createElement(KeyboardHelp, { threeD: false, photoView: 'Sample photo', ...props }));
  });
  act(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: '?', shiftKey: true, bubbles: true, cancelable: true }));
  });
}
const rows = () => [...container.querySelectorAll('.keys-help__row')].map((row) => [row.querySelector('span')!.textContent, [...row.querySelectorAll('kbd')].map((k) => k.textContent).join(' ')]);
const ARROWS = '← ↑ ↓ →';
const ALWAYS = [
  ['Ask out loud', 'Space'],
  ['Type a question', '/'],
  ['Go there', 'G'],
  ['Back to Moment', 'Esc'],
  ['Close', 'Esc'],
];

describe('the keys card over the flight (keys-card-flight-one)', () => {
  it('at the star\'s floor: the arrows go round the star, as the floor\'s line says, and no views row', () => {
    open({ flight: { starName: 'Rigel', atFloor: true } });
    expect(rows()).toEqual([...ALWAYS, ['Orbit Rigel', ARROWS], ['Keyboard', '?']]);
  });

  it('away from the floor: W and S faster and slower, the arrows turn', () => {
    open({ flight: { starName: 'Rigel', atFloor: false } });
    expect(rows()).toEqual([...ALWAYS, ['Faster and slower', 'W S'], ['Turn', ARROWS], ['Keyboard', '?']]);
  });

  it('in free flight: W and S faster and slower, the arrows turn', () => {
    open({ flight: { starName: null, atFloor: false } });
    expect(rows()).toEqual([...ALWAYS, ['Faster and slower', 'W S'], ['Turn', ARROWS], ['Keyboard', '?']]);
  });

  it('off the flight the card is as before: the views row, named by the photo view\'s pill', () => {
    open({ flight: null });
    expect(rows()).toEqual([...ALWAYS, ['Sample photo, Real sky, 3D', '← →'], ['Keyboard', '?']]);
  });

  it('follows the floor as it changes while open', () => {
    open({ flight: { starName: 'Rigel', atFloor: false } });
    act(() => {
      root.render(createElement(KeyboardHelp, { threeD: false, photoView: 'Sample photo', flight: { starName: 'Rigel', atFloor: true } }));
    });
    expect(rows().map(([label]) => label)).toContain('Orbit Rigel');
    expect(rows().map(([label]) => label)).not.toContain('Faster and slower');
  });
});

describe('the card\'s rows are the flight\'s own lines (steerKeyRows)', () => {
  const cases: [string | null, boolean][] = [
    ['Rigel', true],
    ['Rigel', false],
    [null, false],
    [null, true],
  ];
  it('gives a row for every line a key does, in the line\'s own words, and none for a drag or a press on the sky', () => {
    for (const [name, atFloor] of cases) {
      const lines = steerLines(name, atFloor);
      const keyed = lines.filter((line) => /^(W and S|Arrow keys|Drag or arrow keys|Esc):/.test(line));
      const got = steerKeyRows(lines);
      expect(got.length, `${name} ${atFloor}`).toBe(keyed.length);
      for (const [i, line] of keyed.entries()) {
        const does = line.slice(line.indexOf(': ') + 2);
        expect(got[i]![0].toLowerCase()).toBe(does.toLowerCase());
      }
    }
  });

  it('reads each line\'s keys as the card shows them', () => {
    expect(steerKeyRows(['W and S: faster and slower', 'Drag: orbit Rigel', 'Arrow keys: turn', 'Press the sky: autopilot again', 'Esc: Back to Moment'])).toEqual([
      ['Faster and slower', ['W', 'S']],
      ['Turn', ['←', '↑', '↓', '→']],
      ['Back to Moment', ['Esc']],
    ]);
    expect(steerKeyRows(['Drag or arrow keys: orbit Rigel'])).toEqual([['Orbit Rigel', ['←', '↑', '↓', '→']]]);
  });
});
