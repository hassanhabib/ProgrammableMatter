/**
 * Blueprint library.
 *
 * Every blueprint turns an optional count (people, seats) into a list of
 * primitives. The swarm never sees primitives: it only receives the final
 * list of slots that `voxelize` produces.
 */
import { ball, box, solid, wheel } from './voxels.js';

const PALETTE = {
  tire: '#1d1f21',
  hub: '#b9c0c6',
  chassis: '#3b3f44',
  glass: '#8fd3ff',
  chrome: '#d7dde2',
  light: '#ffe08a',
  brake: '#ff4d4d',
};

/** Paints a wheel: dark rubber with a light hub in the middle. */
function vehicleWheel(cx, cy, radius, span) {
  return wheel([cx, cy], radius, span, (x, y) =>
    (x - cx) ** 2 + (y - cy) ** 2 <= (radius * 0.45) ** 2 ? PALETTE.hub : PALETTE.tire,
  );
}

/** Four wheels at ±axle on both sides of a body that is `halfWidth` wide. */
function wheelSet(axles, radius, halfWidth, tread = 2) {
  return axles.flatMap((ax) => [
    vehicleWheel(ax, radius, radius, [halfWidth + 1, halfWidth + tread]),
    vehicleWheel(ax, radius, radius, [-halfWidth - tread, -halfWidth - 1]),
  ]);
}

/* ------------------------------------------------------------------ */
/* Furniture                                                           */
/* ------------------------------------------------------------------ */

const WOOD = { top: '#b07a45', frame: '#6e4a2e', cushion: '#d8c39e' };

/**
 * A chair with a 4 x 4 seat whose corner is at (x0, z0). `back` names the
 * side the backrest stands on: '+x', '-x', '+z' or '-z'.
 */
function chair(x0, z0, back) {
  const x1 = x0 + 3;
  const z1 = z0 + 3;
  const legs = [
    [x0, z0], [x1, z0], [x0, z1], [x1, z1],
  ].map(([x, z]) => box([x, 0, z], [x, 3, z], WOOD.frame));

  const backrest = {
    '+x': box([x1, 5, z0], [x1, 9, z1], WOOD.frame),
    '-x': box([x0, 5, z0], [x0, 9, z1], WOOD.frame),
    '+z': box([x0, 5, z1], [x1, 9, z1], WOOD.frame),
    '-z': box([x0, 5, z0], [x1, 9, z0], WOOD.frame),
  }[back];

  return [...legs, box([x0, 4, z0], [x1, 4, z1], WOOD.cushion), backrest];
}

/** A dining table with chairs around it, sized for `guests` people. */
function diningTable(guests) {
  const heads = guests >= 6 ? 2 : 0;
  const sides = guests - heads;
  const farSide = Math.ceil(sides / 2);
  const nearSide = sides - farSide;

  const pitch = 5; // one seat = 4 atoms of chair + 1 atom of elbow room
  const length = Math.max(farSide, 1) * pitch + 1;
  const xa = -Math.floor(length / 2);
  const xb = xa + length - 1;

  const table = [
    box([xa, 7, -4], [xb, 7, 4], WOOD.top),
    ...[[xa, -4], [xb - 1, -4], [xa, 3], [xb - 1, 3]].map(([x, z]) =>
      box([x, 0, z], [x + 1, 6, z + 1], WOOD.frame),
    ),
  ];

  const row = (count, z0, back) => {
    const offset = Math.round(((farSide - count) * pitch) / 2);
    return Array.from({ length: count }, (_, i) =>
      chair(xa + 1 + offset + i * pitch, z0, back),
    ).flat();
  };

  const chairs = [
    ...row(farSide, 6, '+z'),
    ...row(nearSide, -9, '-z'),
    ...(heads ? [...chair(xa - 5, -2, '-x'), ...chair(xb + 2, -2, '+x')] : []),
  ];

  return [...table, ...chairs];
}

function coffeeTable() {
  return [
    box([-6, 4, -3], [6, 4, 3], WOOD.top),
    ...[[-6, -3], [6, -3], [-6, 3], [6, 3]].map(([x, z]) =>
      box([x, 0, z], [x, 3, z], WOOD.frame),
    ),
  ];
}

function sofa(seats) {
  const fabric = '#2f6f73';
  const cushion = '#4a9497';
  const half = Math.ceil((seats * 5) / 2);
  const cushions = Array.from({ length: seats }, (_, i) => {
    const x0 = -half + 2 + i * 5;
    return box([x0, 4, -2], [x0 + 3, 4, 3], cushion);
  });
  return [
    box([-half, 1, -4], [half, 3, 3], fabric),
    box([-half, 4, -4], [half, 9, -3], fabric),
    box([-half - 2, 1, -4], [-half - 1, 6, 3], fabric),
    box([half + 1, 1, -4], [half + 2, 6, 3], fabric),
    ...[[-half, -4], [half, -4], [-half, 3], [half, 3]].map(([x, z]) =>
      box([x, 0, z], [x, 0, z], WOOD.frame),
    ),
    ...cushions,
  ];
}

function bed() {
  return [
    box([-10, 0, -6], [9, 2, 6], WOOD.frame),
    box([-10, 3, -6], [9, 4, 6], '#f2f0ea'),
    box([-10, 5, -6], [4, 5, 6], '#3d6fb6'),
    box([6, 5, -5], [8, 5, -1], '#ffffff'),
    box([6, 5, 1], [8, 5, 5], '#ffffff'),
    box([10, 0, -6], [10, 10, 6], WOOD.frame),
  ];
}

function bookshelf() {
  const books = ['#c8371e', '#2f6f73', '#e0b341', '#3d6fb6', '#7a4e9c', '#e7e4df'];
  const shelves = [0, 5, 10, 15];
  const rows = shelves.slice(0, -1).flatMap((y, row) =>
    Array.from({ length: 7 }, (_, i) => {
      const x = -6 + i * 2;
      const height = 2 + ((i + row) % 3 === 0 ? 1 : (i * 7 + row) % 2);
      return box([x, y + 1, -2], [x, y + height, 1], books[(i + row * 2) % books.length]);
    }),
  );
  return [
    box([-8, 0, -3], [8, 15, -3], WOOD.frame),
    box([-8, 0, -3], [-8, 15, 2], WOOD.frame),
    box([8, 0, -3], [8, 15, 2], WOOD.frame),
    ...shelves.map((y) => box([-8, y, -3], [8, y, 2], WOOD.top)),
    ...rows,
  ];
}

/* ------------------------------------------------------------------ */
/* Vehicles (front of the vehicle points towards +x)                   */
/* ------------------------------------------------------------------ */

function pickupTruck() {
  const paint = '#c8371e';
  const cabGlass = (x, y, z) =>
    y >= 7 && y <= 9 && ((Math.abs(z) === 4 && x > -1 && x < 5) || (x === 5 && Math.abs(z) < 4))
      ? PALETTE.glass
      : paint;
  return [
    box([-13, 2, -4], [13, 4, 4], PALETTE.chassis),
    box([6, 5, -4], [13, 6, 4], paint), // hood
    box([-1, 5, -4], [5, 10, 4], cabGlass), // cab
    box([-13, 5, -4], [-2, 5, 4], paint), // bed floor
    box([-13, 6, 4], [-2, 7, 4], paint), // bed walls
    box([-13, 6, -4], [-2, 7, -4], paint),
    box([-13, 6, -4], [-13, 7, 4], paint), // tailgate
    box([14, 2, -4], [14, 3, 4], PALETTE.chrome), // bumper
    box([14, 5, 2], [14, 5, 3], PALETTE.light),
    box([14, 5, -3], [14, 5, -2], PALETTE.light),
    box([-14, 5, 3], [-14, 6, 3], PALETTE.brake),
    box([-14, 5, -3], [-14, 6, -3], PALETTE.brake),
    ...wheelSet([-8, 8], 3, 4),
  ];
}

function stationWagon() {
  const paint = '#1f7a8c';
  const cabin = (x, y, z) =>
    y >= 7 && y <= 8 && (Math.abs(z) === 4 || x === 6 || x === -11) ? PALETTE.glass : paint;
  return [
    box([-12, 2, -4], [12, 5, 4], paint),
    box([-11, 6, -4], [6, 9, 4], cabin),
    box([-10, 10, 3], [4, 10, 3], PALETTE.chrome), // roof rails
    box([-10, 10, -3], [4, 10, -3], PALETTE.chrome),
    box([13, 2, -4], [13, 3, 4], PALETTE.chrome),
    box([13, 4, 2], [13, 4, 3], PALETTE.light),
    box([13, 4, -3], [13, 4, -2], PALETTE.light),
    box([-13, 4, 3], [-13, 5, 3], PALETTE.brake),
    box([-13, 4, -3], [-13, 5, -3], PALETTE.brake),
    ...wheelSet([-8, 8], 2.6, 4),
  ];
}

function raceCar() {
  const paint = '#e2231a';
  const stripe = '#ffffff';
  // The body narrows into a pointed nose towards the front.
  const halfWidth = (x) => (x > 4 ? Math.max(1, 3.5 - (x - 4) * 0.35) : 3.5);
  const livery = (x, y, z) => (z === 0 && y === 3 ? stripe : paint);
  return [
    solid({ min: [-12, 1, -4], max: [14, 3, 4] }, (x, y, z) => Math.abs(z) <= halfWidth(x), livery),
    box([-4, 1, -5], [2, 2, 5], paint), // side pods
    box([-4, 4, -2], [1, 4, 2], '#222222'), // cockpit rim
    ball([-2, 5, 0], 1.2, '#ffd23f'), // driver helmet
    box([-9, 4, -1], [-5, 6, 1], paint), // air intake
    box([-12, 4, -1], [-12, 6, 1], PALETTE.chassis), // wing post
    box([-14, 7, -6], [-11, 7, 6], '#111111'), // rear wing
    box([12, 0, -6], [15, 0, 6], '#111111'), // front wing
    vehicleWheel(9, 2, 2, [5, 6]),
    vehicleWheel(9, 2, 2, [-6, -5]),
    vehicleWheel(-8, 2.6, 2.6, [5, 7]),
    vehicleWheel(-8, 2.6, 2.6, [-7, -5]),
  ];
}

/* ------------------------------------------------------------------ */
/* Basic shapes                                                        */
/* ------------------------------------------------------------------ */

function sphere() {
  return [ball([0, 7, 0], 7, (x, y) => (y > 7 ? '#5fb3d4' : '#2f7fa3'))];
}

function pyramid() {
  return [
    solid({ min: [-9, 0, -9], max: [9, 9, 9] }, (x, y, z) => Math.max(Math.abs(x), Math.abs(z)) <= 9 - y, '#e0b341'),
  ];
}

/* ------------------------------------------------------------------ */
/* Catalog                                                           */
/* ------------------------------------------------------------------ */

/**
 * `keywords` are matched against the prompt; the longest match wins.
 * `count` describes the number a prompt may carry ("for 10", "3 seats").
 */
export const BLUEPRINTS = [
  {
    id: 'dining-table',
    keywords: ['dining table', 'dinner table', 'table for', 'dining set', 'table'],
    count: { default: 6, min: 2, max: 14, noun: 'guests' },
    label: (n) => `Dining table for ${n}`,
    build: diningTable,
  },
  {
    id: 'coffee-table',
    keywords: ['coffee table', 'side table', 'low table'],
    label: () => 'Coffee table',
    build: coffeeTable,
  },
  {
    id: 'sofa',
    keywords: ['sofa', 'couch', 'settee', 'loveseat'],
    count: { default: 3, min: 1, max: 6, noun: 'seats' },
    label: (n) => `${n}-seat sofa`,
    build: sofa,
  },
  {
    id: 'bed',
    keywords: ['bed', 'bunk'],
    label: () => 'Bed',
    build: bed,
  },
  {
    id: 'bookshelf',
    keywords: ['bookshelf', 'bookcase', 'shelf', 'shelves', 'library'],
    label: () => 'Bookshelf',
    build: bookshelf,
  },
  {
    id: 'chair',
    keywords: ['chair', 'stool'],
    label: () => 'Chair',
    build: () => chair(-2, -2, '-z'),
  },
  {
    id: 'pickup',
    keywords: ['pickup truck', 'pick up truck', 'pick-up', 'pickup', 'truck', 'ute'],
    label: () => 'Pickup truck',
    build: pickupTruck,
  },
  {
    id: 'wagon',
    keywords: ['station wagon', 'estate car', 'wagon', 'estate', 'family car', 'suv', 'car'],
    label: () => 'Station wagon',
    build: stationWagon,
  },
  {
    id: 'race-car',
    keywords: ['race car', 'racing car', 'racecar', 'racer', 'formula', 'sports car', 'f1'],
    label: () => 'Race car',
    build: raceCar,
  },
  {
    id: 'sphere',
    keywords: ['sphere', 'ball', 'globe', 'orb'],
    label: () => 'Sphere',
    build: sphere,
  },
  {
    id: 'pyramid',
    keywords: ['pyramid'],
    label: () => 'Pyramid',
    build: pyramid,
  },
];
