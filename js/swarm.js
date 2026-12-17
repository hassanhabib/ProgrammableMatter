/**
 * The swarm: a fixed population of atoms and the blueprint they are building.
 *
 * Assembly is local and incremental, the way modular self-reconfiguring
 * robots are usually described:
 *
 *   1. The blueprint is broadcast to every atom as a list of lattice slots.
 *   2. A seed atom anchors the first slot on the floor.
 *   3. Every docked atom advertises its empty neighboring slots (beacons).
 *   4. The nearest idle atom answers a beacon, claims that slot and flies to it.
 *   5. On arrival it docks, bonds with docked face neighbors and starts
 *      advertising its own empty neighbors, so the shape grows outward.
 *
 * Without a thinking pause, atoms already sitting where the new shape
 * needs them simply stay put,
 * which is what makes reshaping one object into another fast.
 *
 * This module has no rendering code and runs in any JavaScript runtime.
 */
import { Atom, AtomState } from './atom.js';

const SlotState = Object.freeze({ HIDDEN: 0, OPEN: 1, CLAIMED: 2, FILLED: 3 });

// A committed atom relays beacons for its neighboring slots shortly after
// it claims its own (or once it is close), so the next wave of atoms is
// already on its way while it is still flying in.
const RELAY_DELAY = 0.4;
const RELAY_DISTANCE = 4;

const IDLE_COLOR = [0.65, 0.71, 0.78];
const SEEKING_COLOR = [0.39, 0.85, 0.61];

// While the model is thinking, free atoms form a giant spinning atom:
// a pulsing nucleus with three orbital rings, lit by traveling waves.
const THINKING = Object.freeze({ nucleusShare: 0.14, ringRadius: 12, spin: 1.7 });
const RING_TILTS = [0, (Math.PI * 2) / 3, (Math.PI * 4) / 3];
const WAVE_COLORS = [[0.65, 0.71, 0.78], [0.27, 0.76, 0.52], [0.73, 0.95, 0.83]];

const gridKey = ({ x, y, z }) => `${x},${y},${z}`;

function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

const mix = (a, b, f) => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];

/** A small seeded random generator so every run looks the same. */
function createRandom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Turns voxels into slots and links each slot to its lattice neighbors. */
function createSlots(voxels) {
  const slots = voxels.map((v, index) => ({
    index,
    grid: { x: v.x, y: v.y, z: v.z },
    position: { x: v.x, y: v.y + 0.5, z: v.z },
    rgb: hexToRgb(v.color),
    state: SlotState.HIDDEN,
    atom: null,
    advertised: false,
    neighbors: [],
    faces: [],
  }));

  const byKey = new Map(slots.map((s) => [gridKey(s.grid), s]));
  for (const slot of slots) {
    const { x, y, z } = slot.grid;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dz = -1; dz <= 1; dz++) {
          if (!dx && !dy && !dz) continue;
          const other = byKey.get(gridKey({ x: x + dx, y: y + dy, z: z + dz }));
          if (!other) continue;
          slot.neighbors.push(other);
          if (Math.abs(dx) + Math.abs(dy) + Math.abs(dz) === 1) slot.faces.push(other);
        }
      }
    }
  }
  return { slots, byKey };
}

export class Swarm {
  /**
   * @param {object} options
   * @param {number} options.atomCount
   * @param {{x:number,y:number,z:number}} options.cloudCenter
   * @param {{x:number,y:number,z:number}} options.cloudRadius
   * @param {(message: string) => void} [options.onEvent]
   */
  constructor({ atomCount, cloudCenter, cloudRadius, onEvent = () => {} }) {
    this.cloudCenter = cloudCenter;
    this.thinkingCenter = { x: cloudCenter.x, y: cloudCenter.y - 6, z: cloudCenter.z };
    this.onEvent = onEvent;
    this.random = createRandom(7);
    this.time = 0;
    this.maxSpeed = 22;
    this.agility = 5;

    this.atoms = Array.from({ length: atomCount }, (_, id) => {
      const home = this.#randomHome(cloudRadius);
      return new Atom(id, this.#homePosition(home, 0), home);
    });

    this.label = null;
    this.slots = [];
    this.openSlots = [];
    this.bonds = [];
    this.bondsChanged = true;
    this.filled = 0;
    this.buildStart = 0;
    this.complete = true;
    this.thinking = false;
    this.thinkStart = 0;
  }

  /**
   * Every atom lets go of the current object, lifts up and joins the
   * spinning thinking pattern until the next blueprint arrives.
   */
  startThinking() {
    for (const atom of this.atoms) atom.release();
    this.slots = [];
    this.openSlots = [];
    this.filled = 0;
    this.complete = true;
    this.#rebuildBonds();
    this.thinking = true;
    this.thinkStart = this.time;
    this.onEvent('Bonds released. The swarm lifts off while the model thinks.');
  }

  /** Free atoms return to the cloud. */
  stopThinking() {
    this.thinking = false;
  }

  /** Broadcasts a new blueprint to the swarm. */
  build(label, voxels) {
    const { slots, byKey } = createSlots(voxels);
    let kept = 0;

    for (const atom of this.atoms) {
      if (atom.state === AtomState.DOCKED) {
        const target = byKey.get(gridKey(atom.slot.grid));
        if (target && !target.atom) {
          target.state = SlotState.FILLED;
          target.atom = atom;
          atom.slot = target;
          kept++;
          continue;
        }
      }
      atom.release();
    }

    this.label = label;
    this.slots = slots;
    this.filled = kept;
    this.openSlots = [];
    for (const slot of slots) if (slot.state === SlotState.FILLED) this.#advertise(slot);
    this.#rebuildBonds();
    const parts = this.#seedEveryPart();

    this.buildStart = this.time;
    this.complete = false;

    const spare = this.atoms.length - slots.length;
    this.onEvent(`Blueprint "${label}" broadcast: ${slots.length} slots in ${parts} part(s).`);
    if (kept) this.onEvent(`${kept} atoms are already in place and stay docked.`);
    if (spare < 0) this.onEvent(`Not enough matter: ${-spare} more atoms needed.`);
  }

  /** Releases every bond and sends all atoms back to the cloud. */
  scatter() {
    for (const atom of this.atoms) atom.release();
    this.label = null;
    this.slots = [];
    this.openSlots = [];
    this.filled = 0;
    this.complete = true;
    this.#rebuildBonds();
    this.onEvent('All bonds released. Atoms return to the cloud.');
  }

  /** Advances the simulation by `dt` seconds. */
  update(dt) {
    this.time += dt;
    this.#seedIfNeeded();
    this.#answerBeacons(dt);

    // The thinking pattern keeps rolling while the new object is built and
    // only breaks up once every slot has an atom on its way.
    if (this.thinking && this.slots.length) {
      const committed = this.atoms.filter((a) => a.state !== AtomState.IDLE).length;
      if (committed >= this.slots.length) this.thinking = false;
    }

    for (const atom of this.atoms) {
      if (atom.state === AtomState.DOCKED) {
        atom.tint(atom.slot.rgb, dt);
      } else if (atom.state === AtomState.SEEKING) {
        atom.tint(SEEKING_COLOR, dt);
        if (atom.steer(atom.slot.position, dt, this.maxSpeed, this.agility)) this.#dock(atom);
        else if (this.time - atom.claimedAt > RELAY_DELAY || atom.distanceTo(atom.slot.position) < RELAY_DISTANCE) {
          this.#advertise(atom.slot);
        }
      } else if (this.thinking) {
        const { position, color } = this.#thinkingPose(atom.id, this.atoms.length);
        atom.tint(color, dt);
        atom.steer(position, dt, this.maxSpeed * 1.4, 4);
      } else {
        atom.tint(IDLE_COLOR, dt);
        atom.steer(this.#homePosition(atom.home, this.time), dt, this.maxSpeed * 0.4, 1.5);
      }
    }

    if (!this.complete && this.slots.length && this.filled === this.slots.length) {
      this.complete = true;
      const seconds = (this.time - this.buildStart).toFixed(1);
      this.onEvent(`"${this.label}" assembled in ${seconds} s with ${this.bonds.length} bonds.`);
    }
  }

  get stats() {
    let seeking = 0;
    for (const atom of this.atoms) if (atom.state === AtomState.SEEKING) seeking++;
    return {
      atoms: this.atoms.length,
      slots: this.slots.length,
      docked: this.filled,
      seeking,
      bonds: this.bonds.length,
      spare: Math.max(0, this.atoms.length - this.slots.length),
      progress: this.slots.length ? this.filled / this.slots.length : 0,
    };
  }

  /* ---------------------------------------------------------------- */

  /** A docked slot turns its hidden neighbors into open beacons. */
  #advertise(slot) {
    if (slot.advertised) return;
    slot.advertised = true;
    for (const n of slot.neighbors) {
      if (n.state === SlotState.HIDDEN) {
        n.state = SlotState.OPEN;
        this.openSlots.push(n);
      }
    }
  }

  /**
   * Finds the separate parts of the blueprint (a table and each of its
   * chairs, for example) and plants a seed in every part that has no docked
   * atom yet, so all parts grow at the same time.
   *
   * @returns {number} The number of parts.
   */
  #seedEveryPart() {
    const seen = new Set();
    let parts = 0;
    for (const start of this.slots) {
      if (seen.has(start)) continue;
      parts++;
      const part = [start];
      seen.add(start);
      for (let i = 0; i < part.length; i++) {
        for (const n of part[i].neighbors) {
          if (!seen.has(n)) {
            seen.add(n);
            part.push(n);
          }
        }
      }
      if (part.some((s) => s.state !== SlotState.HIDDEN)) continue;
      this.#plantSeed(part);
    }
    return parts;
  }

  /** Opens the lowest, most central slot of a set of slots. */
  #plantSeed(candidates) {
    let seed = null;
    for (const slot of candidates) {
      if (slot.state !== SlotState.HIDDEN) continue;
      const g = slot.grid;
      const s = seed?.grid;
      if (!seed || g.y < s.y || (g.y === s.y && g.x ** 2 + g.z ** 2 < s.x ** 2 + s.z ** 2)) seed = slot;
    }
    if (!seed) return false;
    seed.state = SlotState.OPEN;
    this.openSlots.push(seed);
    return true;
  }

  /**
   * Safety net: if nothing is growing but slots are still empty, an idle
   * atom anchors the lowest remaining slot.
   */
  #seedIfNeeded() {
    if (this.complete || this.openSlots.length) return;
    if (this.slots.some((s) => s.state === SlotState.CLAIMED)) return;

    this.#plantSeed(this.slots);
  }

  /** Each open slot is answered by the nearest idle atom. */
  #answerBeacons(dt) {
    if (!this.openSlots.length) return;
    const idle = this.atoms.filter((a) => a.state === AtomState.IDLE);
    // Limits how many beacons are answered per second, so growth is visible.
    let budget = Math.max(1, Math.round(dt * 900));

    while (budget-- > 0 && this.openSlots.length && idle.length) {
      const slot = this.openSlots.shift();
      let best = 0;
      let bestDistance = Infinity;
      for (let i = 0; i < idle.length; i++) {
        const p = idle[i].position;
        const d = (p.x - slot.position.x) ** 2 + (p.y - slot.position.y) ** 2 + (p.z - slot.position.z) ** 2;
        if (d < bestDistance) {
          bestDistance = d;
          best = i;
        }
      }
      const atom = idle[best];
      idle[best] = idle[idle.length - 1];
      idle.pop();

      slot.state = SlotState.CLAIMED;
      slot.atom = atom;
      atom.claim(slot, this.time);
    }
  }

  #dock(atom) {
    atom.dock();
    const slot = atom.slot;
    slot.state = SlotState.FILLED;
    this.filled++;
    for (const n of slot.faces) {
      if (n.state === SlotState.FILLED) this.bonds.push([atom, n.atom]);
    }
    this.bondsChanged = true;
    this.#advertise(slot);
  }

  #rebuildBonds() {
    this.bonds = [];
    for (const slot of this.slots) {
      if (slot.state !== SlotState.FILLED) continue;
      for (const n of slot.faces) {
        if (n.state === SlotState.FILLED && n.index > slot.index) this.bonds.push([slot.atom, n.atom]);
      }
    }
    this.bondsChanged = true;
  }

  /**
   * Where free atom `i` of `n` belongs in the thinking pattern right now,
   * and what color it glows.
   */
  #thinkingPose(i, n) {
    const t = this.time - this.thinkStart;
    const c = this.thinkingCenter;
    const nucleus = Math.max(1, Math.round(n * THINKING.nucleusShare));

    if (i < nucleus) {
      // Fibonacci sphere that breathes and slowly turns.
      const y = 1 - (2 * (i + 0.5)) / nucleus;
      const ring = Math.sqrt(1 - y * y);
      const turn = i * 2.39996 + t * 0.8;
      const r = 2.6 * (1 + 0.18 * Math.sin(t * 5));
      const glow = 0.5 + 0.5 * Math.sin(t * 5);
      return {
        position: { x: c.x + Math.cos(turn) * ring * r, y: c.y + y * r, z: c.z + Math.sin(turn) * ring * r },
        color: mix(WAVE_COLORS[1], WAVE_COLORS[2], glow),
      };
    }

    // Three tilted rings; atoms stream around them like electrons.
    const j = i - nucleus;
    const perRing = Math.ceil((n - nucleus) / 3);
    const k = Math.min(2, Math.floor(j / perRing));
    const u = ((j % perRing) / perRing) * Math.PI * 2 + t * THINKING.spin * (k % 2 ? -1 : 1);
    const radius = THINKING.ringRadius * (1 + 0.06 * Math.sin(t * 3 + k));

    // A circle in the x-z plane, tilted 65 degrees, then turned about y.
    const tilt = 1.13;
    const x0 = Math.cos(u) * radius;
    const z0 = Math.sin(u) * radius;
    const y1 = z0 * Math.sin(tilt);
    const z1 = z0 * Math.cos(tilt);
    const yaw = RING_TILTS[k] + t * 0.25;

    const wave = 0.5 + 0.5 * Math.sin(u * 3 - t * 7);
    return {
      position: {
        x: c.x + x0 * Math.cos(yaw) - z1 * Math.sin(yaw),
        y: c.y + y1,
        z: c.z + x0 * Math.sin(yaw) + z1 * Math.cos(yaw),
      },
      color: mix(WAVE_COLORS[0], WAVE_COLORS[k === 1 ? 2 : 1], wave),
    };
  }

  #randomHome(radius) {
    // Uniform point inside an ellipsoid, stored in cylindrical form so the
    // cloud can slowly swirl around its vertical axis.
    const u = this.random();
    const theta = this.random() * Math.PI * 2;
    const phi = Math.acos(2 * this.random() - 1);
    const r = Math.cbrt(u);
    return {
      angle: theta,
      reach: r * Math.sin(phi),
      height: r * Math.cos(phi) * radius.y,
      radius,
      phase: this.random() * Math.PI * 2,
    };
  }

  #homePosition(home, time) {
    const angle = home.angle + time * 0.12;
    return {
      x: this.cloudCenter.x + Math.cos(angle) * home.reach * home.radius.x,
      y: this.cloudCenter.y + home.height + Math.sin(time * 1.3 + home.phase) * 0.4,
      z: this.cloudCenter.z + Math.sin(angle) * home.reach * home.radius.z,
    };
  }
}
