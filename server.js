/**
 * Local server for the programmable matter demo.
 *
 * It serves the page and forwards typed commands to the PeerLLM API, so the
 * API key stays on your machine and never reaches the browser.
 *
 *   PEERLLM_API_KEY=your-key node server.js
 *
 * Optional settings:
 *   PEERLLM_MODEL     Model id (default: Qwen3-14B-Q4_K_M)
 *   PEERLLM_BASE_URL  API root (default: https://api.peerllm.com/v1)
 *   PORT              Port to listen on (default: 8080)
 *
 * Needs Node.js 18 or newer. No packages to install.
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { BLUEPRINTS } from './js/blueprints.js';

const ROOT = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 8080;
const API_KEY = process.env.PEERLLM_API_KEY ?? '';
const MODEL = process.env.PEERLLM_MODEL || 'Qwen3-14B-Q4_K_M';
const BASE_URL = (process.env.PEERLLM_BASE_URL || 'https://api.peerllm.com/v1').replace(/\/$/, '');
const TIMEOUT_MS = 150_000;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
};

/* ------------------------------------------------------------------ */
/* Talking to the model                                                */
/* ------------------------------------------------------------------ */

const catalog = BLUEPRINTS.map(({ id, keywords, count }) => {
  const range = count ? ` (count = ${count.noun}, ${count.min} to ${count.max})` : '';
  return `- ${id}: ${keywords.slice(0, 3).join(', ')}${range}`;
}).join('\n');

const SYSTEM_PROMPT = `You are the controller of a swarm of 1,400 programmable atoms that can
assemble into physical objects. Turn the user's command into a build plan.

Reply with a single JSON object and nothing else.

If a catalog blueprint fits, reply:
{"blueprint": "<id>", "count": <integer or null>, "label": "<short name>", "reply": "<one short sentence to the user>"}

Catalog:
${catalog}

If nothing in the catalog fits, design the object yourself:
{"blueprint": "custom", "label": "<short name>", "reply": "<one short sentence>", "parts": [ ... ]}

Each part is one of:
{"type": "box", "min": [x, y, z], "max": [x, y, z], "color": "#rrggbb"}
{"type": "wheel", "center": [x, y], "radius": r, "span": [z1, z2], "color": "#rrggbb"}   (cylinder along z)
{"type": "ball", "center": [x, y, z], "radius": r, "color": "#rrggbb"}

Rules for custom designs:
- One grid unit is one atom. x is length (the front points to +x), y is up, z is width.
- The floor is y = 0. Keep x between -16 and 16, y between 0 and 22, z between -12 and 12.
- Coordinates are integers. Bounds are inclusive. Later parts paint over earlier ones.
- Only the surface of solids uses atoms, so stay under about 1,200 surface atoms.
- Use 4 to 30 parts, with realistic colors, and make the object recognizable.`;

/**
 * Pulls the first JSON object out of a model reply. Small slips that models
 * make in long JSON (a trailing comma, a missing comma between two objects)
 * are repaired before giving up.
 */
function extractJson(text) {
  const cleaned = text.replace(/<think>[\s\S]*?<\/think>/g, '').replace(/```(json)?/g, '');
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('The model did not return JSON.');
  const json = cleaned.slice(start, end + 1);
  try {
    return JSON.parse(json);
  } catch {
    const repaired = json
      .replace(/,\s*([}\]])/g, '$1') // trailing commas
      .replace(/([}\]"\d])\s*\n\s*(["{[])/g, '$1,\n$2') // missing comma at a line break
      .replace(/}\s*{/g, '},{'); // missing comma between objects
    return JSON.parse(repaired);
  }
}

const clamp = (value, min, max) => Math.min(max, Math.max(min, Math.round(Number(value) || 0)));
const isColor = (c) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);
const point = (p, n) => Array.isArray(p) && p.length === n && p.every(Number.isFinite);

/** Keeps only well-formed parts and clamps them to the build volume. */
function sanitizeParts(parts) {
  if (!Array.isArray(parts)) return [];
  const limits = [[-16, 16], [0, 22], [-12, 12]];
  const fix = (p) => p.map((v, i) => clamp(v, ...limits[i]));

  return parts.slice(0, 60).flatMap((part) => {
    const color = isColor(part?.color) ? part.color : '#9fdbe9';
    if (part?.type === 'box' && point(part.min, 3) && point(part.max, 3)) {
      return [{ type: 'box', min: fix(part.min), max: fix(part.max), color }];
    }
    if (part?.type === 'wheel' && point(part.center, 2) && point(part.span, 2)) {
      return [{
        type: 'wheel',
        center: [clamp(part.center[0], -16, 16), clamp(part.center[1], 0, 22)],
        radius: Math.min(8, Math.max(1, Number(part.radius) || 2)),
        span: part.span.map((z) => clamp(z, -12, 12)),
        color,
      }];
    }
    if (part?.type === 'ball' && point(part.center, 3)) {
      return [{ type: 'ball', center: fix(part.center), radius: Math.min(10, Math.max(1, Number(part.radius) || 2)), color }];
    }
    return [];
  });
}

/** Sends one chat request to PeerLLM and returns the text of the answer. */
async function chat(messages) {
  const response = await fetch(`${BASE_URL}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${API_KEY}` },
    body: JSON.stringify({
      model: MODEL,
      stream: false,
      max_tokens: 4096,
      temperature: 0.2,
      messages,
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(`PeerLLM answered ${response.status}: ${body.error?.message ?? body.error ?? 'request failed'}`);
  }
  return body.choices?.[0]?.message?.content ?? '';
}

/** Asks the model for a plan and checks it before it reaches the page. */
async function planFor(prompt) {
  const messages = [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: prompt },
  ];
  const answer = await chat(messages);

  let plan;
  try {
    plan = extractJson(answer);
  } catch {
    // Ask once more, showing the model its own broken reply.
    console.warn('interpret: the reply was not valid JSON, asking again');
    plan = extractJson(await chat([
      ...messages,
      { role: 'assistant', content: answer },
      { role: 'user', content: 'That reply was not valid JSON. Send the same plan again as one valid JSON object and nothing else.' },
    ]));
  }

  const reply = typeof plan.reply === 'string' ? plan.reply.slice(0, 200) : '';
  const label = typeof plan.label === 'string' ? plan.label.slice(0, 60) : 'Custom shape';

  if (plan.blueprint === 'custom') {
    const parts = sanitizeParts(plan.parts);
    if (!parts.length) throw new Error('The model designed a shape with no usable parts.');
    return { blueprint: 'custom', label, reply, parts };
  }

  const known = BLUEPRINTS.find((b) => b.id === plan.blueprint);
  if (!known) throw new Error(`The model chose an unknown blueprint: ${plan.blueprint}`);
  const count = Number.isInteger(plan.count) ? plan.count : null;
  return { blueprint: known.id, count, label, reply };
}

/* ------------------------------------------------------------------ */
/* HTTP                                                                */
/* ------------------------------------------------------------------ */

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': MIME_TYPES['.json'], 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

async function readBody(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 10_000) throw new Error('Request too large.');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

async function serveFile(req, res) {
  const path = new URL(req.url, 'http://localhost').pathname;
  const file = normalize(join(ROOT, path === '/' ? 'index.html' : decodeURIComponent(path)));
  if (!file.startsWith(ROOT) || file.includes('node_modules') || file.endsWith('server.js')) {
    res.writeHead(404).end();
    return;
  }
  try {
    const data = await readFile(file);
    res.writeHead(200, { 'Content-Type': MIME_TYPES[extname(file)] ?? 'application/octet-stream' });
    res.end(data);
  } catch {
    res.writeHead(404).end('Not found');
  }
}

const server = createServer(async (req, res) => {
  if (req.url === '/api/status' && req.method === 'GET') {
    sendJson(res, 200, { llm: Boolean(API_KEY), model: MODEL });
    return;
  }

  if (req.url === '/api/interpret' && req.method === 'POST') {
    if (!API_KEY) {
      sendJson(res, 503, { error: 'PEERLLM_API_KEY is not set on the server.' });
      return;
    }
    try {
      const { prompt } = await readBody(req);
      if (typeof prompt !== 'string' || !prompt.trim()) throw new Error('Empty command.');
      sendJson(res, 200, await planFor(prompt.slice(0, 500)));
    } catch (error) {
      console.error('interpret:', error.message);
      sendJson(res, 502, { error: error.message });
    }
    return;
  }

  if (req.method === 'GET') {
    await serveFile(req, res);
    return;
  }
  res.writeHead(405).end();
});

server.listen(PORT, () => {
  console.log(`Programmable matter running at http://localhost:${PORT}`);
  console.log(API_KEY ? `Commands go to PeerLLM (${MODEL}).` : 'PEERLLM_API_KEY not set: using offline keyword matching.');
});
