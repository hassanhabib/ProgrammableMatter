/**
 * Prompt interpreter.
 *
 * Turns free text such as "make a dining table for 10 people" into slots.
 * Two interpreters share the same output:
 *
 *   interpretWithModel  asks a language model (PeerLLM) through server.js;
 *                       the model either picks a catalog blueprint or
 *                       designs a new object from primitives
 *   interpret           an offline keyword matcher, used when no model is
 *                       available or the model call fails
 */
import { BLUEPRINTS } from './blueprints.js';
import { ball, box, voxelize, wheel } from './voxels.js';

const NUMBER_WORDS = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7,
  eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13,
  fourteen: 14, couple: 2, pair: 2, dozen: 12,
};

/** Finds the first number in the text, written as digits or as a word. */
function findNumber(text) {
  const digits = text.match(/\b(\d{1,3})\b/);
  if (digits) return Number(digits[1]);
  const word = text.split(/[^a-z]+/).find((w) => w in NUMBER_WORDS);
  return word ? NUMBER_WORDS[word] : null;
}

/** Picks the blueprint whose longest keyword appears in the text. */
function findBlueprint(text) {
  let best = null;
  let bestLength = 0;
  for (const blueprint of BLUEPRINTS) {
    for (const keyword of blueprint.keywords) {
      const pattern = new RegExp(`\\b${keyword.replace(/[-\s]/g, '[-\\s]?')}\\b`);
      if (pattern.test(text) && keyword.length > bestLength) {
        best = blueprint;
        bestLength = keyword.length;
      }
    }
  }
  return best;
}

/**
 * @param {string} prompt
 * @returns {{ok: true, label: string, slots: {x:number,y:number,z:number,color:string}[]}
 *         | {ok: false, message: string}}
 */
export function interpret(prompt) {
  const text = prompt.toLowerCase().trim();
  const blueprint = findBlueprint(text);

  if (!blueprint) {
    const known = BLUEPRINTS.map((b) => b.keywords[0]).join(', ');
    return { ok: false, message: `No blueprint matches "${prompt}". Try: ${known}.` };
  }

  return fromCatalog(blueprint, findNumber(text));
}

/** Builds a catalog blueprint, keeping the count inside its range. */
function fromCatalog(blueprint, asked) {
  let count;
  if (blueprint.count) {
    const { default: fallback, min, max } = blueprint.count;
    count = Math.min(max, Math.max(min, asked ?? fallback));
  }
  return { ok: true, label: blueprint.label(count), slots: voxelize(blueprint.build(count)) };
}

/** Turns the model's JSON parts into voxel primitives. */
function toPrimitive(part) {
  switch (part.type) {
    case 'box': return box(part.min, part.max, part.color);
    case 'wheel': return wheel(part.center, part.radius, part.span, part.color);
    case 'ball': return ball(part.center, part.radius, part.color);
    default: return null;
  }
}

/** Asks the local server whether a language model is configured. */
export async function modelStatus() {
  try {
    const response = await fetch('api/status', { cache: 'no-store' });
    return response.ok ? await response.json() : { llm: false };
  } catch {
    return { llm: false };
  }
}

/**
 * Sends the command to the language model through server.js.
 * Throws when the server or the model cannot produce a usable plan.
 *
 * @returns {Promise<{ok: true, label: string, reply: string, slots: object[]}>}
 */
export async function interpretWithModel(prompt) {
  const response = await fetch('api/interpret', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt }),
  });
  const plan = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(plan.error ?? `Server answered ${response.status}`);

  if (plan.blueprint === 'custom') {
    const slots = voxelize(plan.parts.map(toPrimitive).filter(Boolean));
    if (!slots.length) throw new Error('The design had no atoms in it.');
    return { ok: true, label: plan.label, reply: plan.reply, slots };
  }

  const blueprint = BLUEPRINTS.find((b) => b.id === plan.blueprint);
  if (!blueprint) throw new Error(`Unknown blueprint "${plan.blueprint}"`);
  return { ...fromCatalog(blueprint, plan.count), reply: plan.reply };
}
