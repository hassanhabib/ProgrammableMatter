/**
 * Voxel toolkit.
 *
 * A blueprint is described as a list of solid primitives on an integer grid
 * (1 grid unit = 1 atom). Primitives are painted in order, so a later
 * primitive overrides the color of an earlier one where they overlap.
 * The result is hollowed out to a one-atom shell, because a real
 * programmable-matter object only needs atoms where there is surface.
 *
 * Axes: x = length, y = up, z = width. The floor is y = 0.
 */

/**
 * A generic solid: every integer point inside `bounds` for which `contains`
 * returns true becomes a voxel.
 *
 * @param {{min: number[], max: number[]}} bounds Inclusive integer bounds.
 * @param {(x: number, y: number, z: number) => boolean} contains
 * @param {string | ((x: number, y: number, z: number) => string)} color
 */
export function solid(bounds, contains, color) {
  return { bounds, contains, color };
}

/** An axis-aligned box with inclusive integer corners. */
export function box(min, max, color) {
  return solid({ min, max }, () => true, color);
}

/**
 * A cylinder lying along the z axis, such as a wheel.
 *
 * @param {number[]} center [x, y] of the axle.
 * @param {number} radius
 * @param {number[]} span [zFrom, zTo], inclusive.
 */
export function wheel(center, radius, span, color) {
  const [cx, cy] = center;
  const r = Math.ceil(radius);
  return solid(
    { min: [cx - r, cy - r, span[0]], max: [cx + r, cy + r, span[1]] },
    (x, y) => (x - cx) ** 2 + (y - cy) ** 2 <= radius ** 2,
    color,
  );
}

/** A ball. */
export function ball(center, radius, color) {
  const [cx, cy, cz] = center;
  const r = Math.ceil(radius);
  return solid(
    { min: [cx - r, cy - r, cz - r], max: [cx + r, cy + r, cz + r] },
    (x, y, z) => (x - cx) ** 2 + (y - cy) ** 2 + (z - cz) ** 2 <= radius ** 2,
    color,
  );
}

const key = (x, y, z) => `${x},${y},${z}`;

const FACE_OFFSETS = [
  [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1],
];

/**
 * Turns primitives into a list of surface voxels.
 *
 * @param {ReturnType<typeof solid>[]} primitives
 * @returns {{x: number, y: number, z: number, color: string}[]}
 */
export function voxelize(primitives) {
  const cells = new Map();

  for (const { bounds, contains, color } of primitives) {
    const { min, max } = bounds;
    for (let x = min[0]; x <= max[0]; x++) {
      for (let y = Math.max(0, min[1]); y <= max[1]; y++) {
        for (let z = min[2]; z <= max[2]; z++) {
          if (!contains(x, y, z)) continue;
          const paint = typeof color === 'function' ? color(x, y, z) : color;
          cells.set(key(x, y, z), { x, y, z, color: paint });
        }
      }
    }
  }

  // Keep only voxels that touch empty space: a hollow shell.
  const isSurface = ({ x, y, z }) =>
    FACE_OFFSETS.some(([dx, dy, dz]) => !cells.has(key(x + dx, y + dy, z + dz)));

  return [...cells.values()].filter(isSurface);
}
