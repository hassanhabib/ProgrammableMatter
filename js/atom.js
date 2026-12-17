/**
 * One programmable atom.
 *
 * Each atom carries the same tiny program. It knows only its own position,
 * its own velocity and the slot it has committed to; it never sees the whole
 * shape. Its life is a loop through three states:
 *
 *   idle     floating in the reservoir cloud, listening for beacons
 *   seeking  committed to a slot, steering towards it
 *   docked   locked into the lattice, bonded to its neighbors,
 *            and now broadcasting beacons for the slots around it
 */
export const AtomState = Object.freeze({
  IDLE: 'idle',
  SEEKING: 'seeking',
  DOCKED: 'docked',
});

const DOCKING_DISTANCE = 0.08;

export class Atom {
  /**
   * @param {number} id
   * @param {{x:number,y:number,z:number}} position
   * @param {{x:number,y:number,z:number}} home Resting point in the cloud.
   */
  constructor(id, position, home) {
    this.id = id;
    this.position = { ...position };
    this.velocity = { x: 0, y: 0, z: 0 };
    this.home = home;
    this.state = AtomState.IDLE;
    this.slot = null;
    this.claimedAt = 0;
    this.color = [0.65, 0.71, 0.78];
  }

  /** Commit to a slot that a docked neighbor advertised. */
  claim(slot, time) {
    this.state = AtomState.SEEKING;
    this.slot = slot;
    this.claimedAt = time;
  }

  /** Lock into place. */
  dock() {
    const { x, y, z } = this.slot.position;
    this.position = { x, y, z };
    this.velocity = { x: 0, y: 0, z: 0 };
    this.state = AtomState.DOCKED;
  }

  /** Let go of the lattice and return to the cloud. */
  release() {
    this.state = AtomState.IDLE;
    this.slot = null;
  }

  /**
   * Steering behavior: accelerate towards a target, slowing down on
   * arrival so the atom settles instead of overshooting.
   *
   * @returns {boolean} true when the atom is close enough to dock.
   */
  steer(target, dt, maxSpeed, agility) {
    const p = this.position;
    const v = this.velocity;
    const dx = target.x - p.x;
    const dy = target.y - p.y;
    const dz = target.z - p.z;
    const distance = Math.hypot(dx, dy, dz);
    if (distance < DOCKING_DISTANCE) return true;

    const speed = Math.min(maxSpeed, distance * 4);
    const blend = Math.min(1, agility * dt);
    v.x += ((dx / distance) * speed - v.x) * blend;
    v.y += ((dy / distance) * speed - v.y) * blend;
    v.z += ((dz / distance) * speed - v.z) * blend;

    p.x += v.x * dt;
    p.y += v.y * dt;
    p.z += v.z * dt;
    return false;
  }

  distanceTo({ x, y, z }) {
    const p = this.position;
    return Math.hypot(x - p.x, y - p.y, z - p.z);
  }

  /** Fade the atom's surface color towards a target color. */
  tint(rgb, dt) {
    const blend = Math.min(1, dt * 6);
    for (let i = 0; i < 3; i++) this.color[i] += (rgb[i] - this.color[i]) * blend;
  }
}
