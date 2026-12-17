/**
 * Wires the prompt, the controls and the panels to the swarm and the view.
 */
import { interpret, interpretWithModel, modelStatus } from './prompt.js';
import { MatterScene } from './scene.js';
import { Swarm } from './swarm.js';

const ATOM_COUNT = 1400;
const FIRST_PROMPT = 'Dining table for 10 people';
const MAX_STEP = 1 / 60;

const $ = (id) => document.getElementById(id);
const ui = {
  stage: $('stage'),
  form: $('prompt-form'),
  prompt: $('prompt'),
  presets: $('presets'),
  status: $('status'),
  submit: document.querySelector('.bar button'),
  mode: $('mode'),
  speed: $('speed'),
  rotate: $('rotate'),
  bonds: $('bonds'),
  scatter: $('scatter'),
  log: $('log'),
  progress: $('progress'),
  stats: {
    atoms: $('stat-atoms'),
    docked: $('stat-docked'),
    seeking: $('stat-seeking'),
    bonds: $('stat-bonds'),
    spare: $('stat-spare'),
  },
};

const formatter = new Intl.NumberFormat('en-US');

const swarm = new Swarm({
  atomCount: ATOM_COUNT,
  cloudCenter: { x: 0, y: 27, z: 0 },
  cloudRadius: { x: 18, y: 3, z: 14 },
  onEvent: addLogEntry,
});
const view = new MatterScene(ui.stage, ATOM_COUNT);

function addLogEntry(message) {
  const item = document.createElement('li');
  const time = document.createElement('span');
  time.textContent = `${swarm.time.toFixed(1)} s`;
  item.append(time, ` ${message}`);
  ui.log.prepend(item);
  while (ui.log.children.length > 8) ui.log.lastElementChild.remove();
}

let model = null;

function setStatus(text, tone = 'ok') {
  ui.status.textContent = text;
  ui.status.dataset.tone = tone;
}

/** Interprets a command with the language model if there is one, else offline. */
async function understand(text) {
  if (!model) return interpret(text);
  ui.submit.disabled = true;
  swarm.startThinking();
  view.frame([{ position: swarm.thinkingCenter }]);
  const started = performance.now();
  const showWait = () => {
    const seconds = ((performance.now() - started) / 1000).toFixed(1);
    setStatus(`${model} is thinking… ${seconds} s`, 'busy');
  };
  showWait();
  const timer = setInterval(showWait, 100);
  try {
    const result = await interpretWithModel(text);
    addLogEntry(`${model}: ${result.reply || result.label}`);
    return result;
  } catch (error) {
    addLogEntry(`Model unavailable (${error.message}). Using keyword matching.`);
    return interpret(text);
  } finally {
    clearInterval(timer);
    ui.submit.disabled = false;
  }
}

async function command(text) {
  const result = await understand(text);
  if (!result.ok) {
    swarm.stopThinking();
    setStatus(result.message, 'error');
    return;
  }
  setStatus(result.reply ? `Building: ${result.label}. ${result.reply}` : `Building: ${result.label}`);
  swarm.build(result.label, result.slots);
  view.frame(swarm.slots);
}

function renderStats() {
  const s = swarm.stats;
  ui.stats.atoms.textContent = formatter.format(s.atoms);
  ui.stats.docked.textContent = `${formatter.format(s.docked)} / ${formatter.format(s.slots)}`;
  ui.stats.seeking.textContent = formatter.format(s.seeking);
  ui.stats.bonds.textContent = formatter.format(s.bonds);
  ui.stats.spare.textContent = formatter.format(s.spare);
  ui.progress.style.width = `${(s.progress * 100).toFixed(1)}%`;
  ui.progress.parentElement.setAttribute('aria-valuenow', Math.round(s.progress * 100));
}

/* Events ------------------------------------------------------------ */

ui.form.addEventListener('submit', (event) => {
  event.preventDefault();
  if (ui.prompt.value.trim()) command(ui.prompt.value);
});

ui.presets.addEventListener('click', (event) => {
  const button = event.target.closest('button');
  if (!button) return;
  ui.prompt.value = button.textContent;
  command(button.textContent);
});

ui.scatter.addEventListener('click', () => {
  swarm.scatter();
  view.frame([]);
  setStatus('Atoms released');
});

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
ui.rotate.checked = !reducedMotion;
view.autoRotate = ui.rotate.checked;
ui.rotate.addEventListener('change', () => (view.autoRotate = ui.rotate.checked));
ui.bonds.addEventListener('change', () => (view.showBonds = ui.bonds.checked));

/* Main loop ---------------------------------------------------------- */

let last = performance.now();
let statsTimer = 0;

function tick(now) {
  const elapsed = Math.min((now - last) / 1000, 0.1) * Number(ui.speed.value);
  last = now;

  const steps = Math.ceil(elapsed / MAX_STEP);
  for (let i = 0; i < steps; i++) swarm.update(elapsed / steps);

  view.render(swarm);

  statsTimer += elapsed;
  if (statsTimer > 0.1) {
    statsTimer = 0;
    renderStats();
  }
  requestAnimationFrame(tick);
}

async function start(saved = {}) {
  const first = saved.prompt ?? FIRST_PROMPT;
  ui.prompt.value = first;
  requestAnimationFrame(tick);

  const status = await modelStatus();
  model = status.llm ? status.model : null;
  ui.mode.textContent = model ? `PeerLLM, ${model}` : 'Offline keyword matching';

  // Let the cloud hover for a moment before the first command.
  setTimeout(() => command(first), 900);
}

start();
