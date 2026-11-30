import type { SteerInput } from '@albedian/camera-rig';
import { readoutDistance, readoutFigures } from './nearStar.js';

/**
 * pilot-1e (D26 item 6, with the lead's answer of 08:55: a press on the flight hands over and takes back the steering,
 * Space stays Ask out loud): what the person's hands do while they steer. W and S change the speed while held, the
 * arrow keys turn at a steady rate, a drag turns with the hand and after release keeps its last turn, slowing by the
 * motion record's rule for drags (k10: a factor of 0.8 per sixtieth of a second, settled in about 0.22 s), stopping at
 * once under Reduce Motion.
 */

/** Where steering starts: one light year a second [proposed: the record names no starting speed]. */
export const STEER_START_SPEED_PC_S = 1 / 3.261563777;
/**
 * The arrow keys' turn rate, radians per second, and at the floor their rate round the star (floor-turn-key-one).
 * [verified] by MOTION's measure (`.lead/kiro/inbox/done/MOTION-key-turn-NOTE.md`, 29 Nov; the lead kept the number at
 * 16:30): on the laptop on rp-b-01 it sweeps 0.518 of the window's width a second, a little above the owner's
 * reference's fastest sustained second (0.445); the reference's faster moves are swings of under half a second at a
 * brake, which a held key never is.
 */
export const STEER_KEY_TURN_RAD_S = 0.6;
/** How far a drag turns, radians per CSS pixel [proposed]. */
export const STEER_DRAG_RAD_PER_PX = 0.003;
/** k10: a released drag's turn slows by this factor every sixtieth of a second. */
export const DRAG_DECAY_PER_60TH = 0.8;
/**
 * craft-alive-drag-one (DECIDED-BY-LEAD 25 Nov 06:55, on MOTION's craft-alive-phone report): a drag banks the craft by
 * its own speed, fully at this many CSS pixels a second across (1.8 radians a second of turn), the keys unchanged.
 */
export const DRAG_FULL_BANK_PX_S = 600;
/** The drag's own speed is followed with this time constant while the finger is down, seconds. */
export const DRAG_BANK_TAU_S = 0.08;

/** What the hands do in one frame: the turn rates, the speed's direction, and the turn's share of a full bank. */
export interface SteerFrame {
  readonly input: SteerInput;
  /** phone-orbit-one: the drag's own part of `input` (its move this frame, or its carry after a release), the keys' left out. */
  readonly dragInput: SteerInput;
  readonly speedDirection: -1 | 0 | 1;
  /**
   * The turn as a share of each hand's full bank, unclamped: the arrow keys' share of their turn rate, and a drag's
   * share of `DRAG_FULL_BANK_PX_S` (its own speed while the finger is down, its carry after release).
   */
  readonly turnShare: number;
  /** Whether a finger (or the mouse) is down on the sky, the drag's speed then already followed on its own time constant. */
  readonly dragHeld: boolean;
}

/** D30 item 6: the phone's one steering line, under the first sentence (no keys on a touch screen), with no star (S6). */
export const PHONE_STEER_LINE = 'Drag: turn';

/** D26 item 6's lines while steering, which free flight keeps (UIUX-flight-READY.md S4): a drag there turns. */
export const STEER_LINES = ['W and S: faster and slower', 'Drag or arrow keys: turn', 'Press the sky: autopilot again', 'Esc: Back to Moment'] as const;

/**
 * phone-orbit-one's words (UIUX-flight-READY.md S1 to S7, DECIDED-BY-LEAD 11:58 and 12:09 on 27 Nov): in a flight to a
 * star a drag goes round the star, so the laptop's drag and keys get a line each, the drag's naming the star (S3).
 * `starName` is the readout's own name in a flight to a star, null in free flight. floor-turn-key-one (F6, ruled 05:32 on
 * 29 Nov): `atFloor`, the flight standing at the star's floor, where the keys go round the star as the drag does, so the
 * two lines join in S3's words as S4 joins them; away from the floor S3's five lines stand.
 */
export function steerLines(starName: string | null, atFloor = false): readonly string[] {
  if (starName === null) return STEER_LINES;
  // floor-keys-line-one (UIUX's F7, RULED 06:50 on 30 Nov): at the floor W held hovers (w-held-floor-one) and S has
  // nothing to slow, so the line that says they go faster and slower leaves there, the lines below closing up
  if (atFloor) return [`Drag or arrow keys: orbit ${starName}`, 'Press the sky: autopilot again', 'Esc: Back to Moment'];
  return ['W and S: faster and slower', `Drag: orbit ${starName}`, 'Arrow keys: turn', 'Press the sky: autopilot again', 'Esc: Back to Moment'];
}

/** The phone's one steering line: the orbit round the star in a flight to a star (S2), the turn with none (S6). */
export function phoneSteerLine(starName: string | null): string {
  return starName === null ? PHONE_STEER_LINE : `Drag: orbit ${starName}`;
}

/**
 * The rest hint at the readout's foot, by what a drag does in the view it stands in: round the star in a flight to it
 * (S1), round Earth on Your photo's view (S7, coneView.ts dragConeOrbit), the turn in place in free flight (S4).
 */
export function restHintLine(view: { readonly cone: boolean; readonly starName: string | null }): string {
  if (view.cone) return 'Drag to orbit Earth.';
  return view.starName === null ? 'Drag to look around.' : `Drag to orbit ${view.starName}.`;
}

const TURN_KEYS: Readonly<Record<string, [number, number]>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, 1],
  ArrowDown: [0, -1],
};

/** The keys held and the drag, read once a frame. */
export class SteerHands {
  private readonly held = new Set<string>();
  private pendingYaw = 0;
  private pendingPitch = 0;
  private lastYawRate = 0;
  private lastPitchRate = 0;
  private residualYaw = 0;
  private residualPitch = 0;
  private dragging = false;
  /** The drag's own turn rate while the finger is down, followed on `DRAG_BANK_TAU_S`. */
  private dragYawRate = 0;

  /**
   * `reduced` says whether Reduce Motion is on: then a released drag stops at once with no carry (MOTION-READY-web.md
   * section seven, DECIDED-BY-LEAD 22 Nov 21:50, as section six A steps the wheel's glide); the drag itself and the
   * arrow keys are the hand and stay as they are.
   */
  constructor(private readonly reduced: () => boolean = () => false) {}

  /** Whether a key is one steering takes (so the page's own use of it waits while steering). */
  static takes(code: string): boolean {
    return code === 'KeyW' || code === 'KeyS' || code in TURN_KEYS;
  }

  keyDown(code: string): void {
    if (SteerHands.takes(code)) this.held.add(code);
  }

  keyUp(code: string): void {
    this.held.delete(code);
  }

  /** A drag of (dx, dy) CSS pixels, `dt` seconds after the last one: the view turns with the hand. */
  drag(dxPx: number, dyPx: number, dt: number): void {
    if (!this.dragging) this.dragYawRate = 0;
    this.dragging = true;
    this.residualYaw = 0;
    this.residualPitch = 0;
    const yaw = -dxPx * STEER_DRAG_RAD_PER_PX;
    const pitch = dyPx * STEER_DRAG_RAD_PER_PX;
    this.pendingYaw += yaw;
    this.pendingPitch += pitch;
    const step = Math.max(dt, 1 / 240);
    this.lastYawRate = yaw / step;
    this.lastPitchRate = pitch / step;
  }

  /** The hand lets go: its last turn carries on and slows. */
  release(): void {
    if (!this.dragging) return;
    this.dragging = false;
    this.residualYaw = this.lastYawRate;
    this.residualPitch = this.lastPitchRate;
  }

  /** The turn rates, the speed's direction and the turn's share of a full bank for a frame of `dt` seconds. */
  frame(dt: number): SteerFrame {
    let yaw = 0;
    let pitch = 0;
    for (const code of this.held) {
      const t = TURN_KEYS[code];
      if (t) {
        yaw += t[0] * STEER_KEY_TURN_RAD_S;
        pitch += t[1] * STEER_KEY_TURN_RAD_S;
      }
    }
    const keysYaw = yaw;
    const keysPitch = pitch;
    let dragYaw = 0;
    if (dt > 0) {
      // What the hand turned since the last frame, applied in this one
      yaw += this.pendingYaw / dt;
      pitch += this.pendingPitch / dt;
      // The drag's own speed, followed while the finger is down: a frame with no move in it does not drop the bank
      if (this.dragging) this.dragYawRate += (this.pendingYaw / dt - this.dragYawRate) * (1 - Math.exp(-dt / DRAG_BANK_TAU_S));
    }
    this.pendingYaw = 0;
    this.pendingPitch = 0;
    if (this.dragging) {
      dragYaw = this.dragYawRate;
    } else {
      if (this.reduced()) {
        this.residualYaw = 0;
        this.residualPitch = 0;
      }
      yaw += this.residualYaw;
      pitch += this.residualPitch;
      // After the release the bank follows the drag's carry down
      dragYaw = this.residualYaw;
      const decay = Math.pow(DRAG_DECAY_PER_60TH, dt * 60);
      this.residualYaw *= decay;
      this.residualPitch *= decay;
    }
    const w = this.held.has('KeyW');
    const s = this.held.has('KeyS');
    return {
      input: { yawRadPerS: yaw, pitchRadPerS: pitch },
      dragInput: { yawRadPerS: yaw - keysYaw, pitchRadPerS: pitch - keysPitch },
      speedDirection: w === s ? 0 : w ? 1 : -1,
      turnShare: keysYaw / STEER_KEY_TURN_RAD_S + dragYaw / (DRAG_FULL_BANK_PX_S * STEER_DRAG_RAD_PER_PX),
      dragHeld: this.dragging,
    };
  }
}

/**
 * D26 item 7: the steering speed, under the Simulated tag; readout-units-one: the distance flown each second in the
 * readout's own bands and figures (nearStar.ts readoutDistance, readoutFigures), "0 km each second" at rest.
 */
export function steeringSpeedLine(speedPcPerS: number): string {
  const near = readoutDistance(speedPcPerS * 3.261563777);
  return `this flight: ${readoutFigures(near.value)} ${near.unit} each second`;
}

/** The keys each line's hands name, as the keys card shows them; a drag and a press on the sky are not keys. */
const LINE_KEYS: ReadonlyArray<readonly [string, readonly string[]]> = [
  ['W and S', ['W', 'S']],
  ['Drag or arrow keys', ['←', '↑', '↓', '→']],
  ['Arrow keys', ['←', '↑', '↓', '→']],
  ['Esc', ['Esc']],
];

/**
 * keys-card-flight-one (SPATIAL's walk of the flight, 30 Nov, point three; the lead's rulings 06:49 and 08:33): the keys
 * card's rows over the flight, in the words of the flight's own lines (steerLines). Each line whose hands are keys gives
 * a row: what it does, as the line says it, and its keys; a line for a drag or a press on the sky gives none.
 */
export function steerKeyRows(lines: readonly string[]): ReadonlyArray<readonly [string, readonly string[]]> {
  const rows: (readonly [string, readonly string[]])[] = [];
  for (const line of lines) {
    const at = line.indexOf(': ');
    if (at < 0) continue;
    const keys = LINE_KEYS.find(([hands]) => hands === line.slice(0, at))?.[1];
    if (!keys) continue;
    const does = line.slice(at + 2);
    rows.push([does.charAt(0).toUpperCase() + does.slice(1), keys]);
  }
  return rows;
}
