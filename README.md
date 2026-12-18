# Programmable matter

[![What If Every Atom Was an AI Agent?](https://img.youtube.com/vi/TQ5OE0tamUc/maxresdefault.jpg)](https://youtu.be/TQ5OE0tamUc)

Watch the video: [What If Every Atom Was an AI Agent?](https://youtu.be/TQ5OE0tamUc)

A browser simulation of programmable matter: 1,400 simulated atoms, each with
its own tiny program, self-assemble into whatever you type. Ask for
"a dining table for 10 people", then "turn into a pickup truck", then
"race car", and watch the same atoms let go, fly and re-bond into the new shape.

## Whitepaper

The ideas behind this simulation are written up in
[Prompt-Driven Programmable Matter](https://www.hassanhabib.com/whitepapers/prompt-driven-programmable-matter.pdf),
an architecture for matter that assembles itself from natural-language intent.
A copy is also kept in this repository at
[docs/Prompt-Driven-Programmable-Matter.pdf](docs/Prompt-Driven-Programmable-Matter.pdf).

## Run it

You need Node.js 18 or newer. There is nothing to install.

### With PeerLLM (commands understood by a language model)

Set your PeerLLM API key and start the server. The key stays on the server;
the browser never sees it.

PowerShell (Windows):

```powershell
$env:PEERLLM_API_KEY = "your-key"
npm start
```

macOS or Linux:

```sh
PEERLLM_API_KEY=your-key npm start
```

Open http://localhost:8080. The panel shows which model is understanding your
commands. The default model is `Qwen3-14B-Q4_K_M`; pick another with
`PEERLLM_MODEL` (the list is at https://api.peerllm.com/v1/models).
`Qwen4-35B-A3B-Q5_K_M` also works and gives richer custom designs, but it is
slower, often 40 seconds or more for a shape it designs itself.

| Setting | Default |
| --- | --- |
| `PEERLLM_API_KEY` | none (offline mode) |
| `PEERLLM_MODEL` | `Qwen3-14B-Q4_K_M` |
| `PEERLLM_BASE_URL` | `https://api.peerllm.com/v1` |
| `PORT` | `8080` |

The model either picks a blueprint from the catalog (with a count, such as
the number of guests) or, for anything else ("a rocket", "a lamp", "a
bench for the garden"), designs a new object from boxes, wheels and balls.
The server checks and clamps every design before the atoms build it.

### Offline

Run `npm start` without a key, or serve the folder with any static server
(`npx serve .` or `python3 -m http.server 8080`). Commands are then read by
keyword matching, which knows the catalog shapes below. If the model call
fails for any reason, the page falls back to keyword matching and says so
in the event log.

An internet connection is needed to load three.js from a CDN.

## What you can type

| Command | Builds |
| --- | --- |
| dining table for 10 (2 to 14 people) | Table with chairs around it |
| sofa, 3-seat sofa | Sofa with cushions |
| bed, bookshelf, chair, coffee table | Furniture |
| pickup truck, station wagon, race car | Vehicles |
| sphere, pyramid | Basic shapes |

Numbers can be digits or words ("ten", "a dozen").

## How the atoms build a shape

Every atom runs the same four rules and only knows about itself and the slot
it has committed to:

1. **Listen.** Float in the cloud and wait for a beacon from a docked atom.
2. **Claim.** If you are the nearest free atom, commit to that empty slot.
3. **Dock.** Fly in, lock into the lattice and bond with every docked neighbor.
4. **Relay.** Start beaconing for the empty slots around you.

Each separate part of a blueprint (the table and each chair, for example) gets
its own seed on the floor, so parts grow at the same time. When you reshape,
atoms that already sit where the new shape needs them stay docked; the rest
are released and either answer a new beacon or return to the cloud.

Colors: steel-blue atoms are free, green atoms are in flight, docked atoms
take the color of the part they belong to.

## Project layout

```
index.html        Page structure and controls
css/style.css     Styling
server.js         Serves the page and forwards commands to PeerLLM
js/main.js        Connects the prompt, the controls and the main loop
js/prompt.js      Turns a typed command into slots (language model or keyword matching)
js/blueprints.js  The catalog of shapes, built from simple primitives
js/voxels.js      Primitives (box, wheel, ball) and voxelization into a hollow shell
js/atom.js        One atom: its states, steering and docking
js/swarm.js       The population of atoms and the assembly protocol
js/scene.js       3D rendering with three.js (one instanced mesh for all atoms)
```

`swarm.js`, `atom.js`, `voxels.js`, `blueprints.js` and `prompt.js` contain no
browser or rendering code, so the simulation can be run and tested in Node.js:

```js
import { interpret } from './js/prompt.js';
import { Swarm } from './js/swarm.js';

const swarm = new Swarm({
  atomCount: 1400,
  cloudCenter: { x: 0, y: 24, z: 0 },
  cloudRadius: { x: 18, y: 3, z: 14 },
  onEvent: console.log,
});
const { label, slots } = interpret('pickup truck');
swarm.build(label, slots);
while (!swarm.complete) swarm.update(1 / 60);
```

## Extending it

- **A new shape:** add an entry to `BLUEPRINTS` in `js/blueprints.js` with its
  keywords and a `build` function that returns primitives. One grid unit is one
  atom; x is length, y is up, z is width.
- **Smarter prompts:** the instructions the model receives are `SYSTEM_PROMPT`
  in `server.js`. Any OpenAI-compatible API works by changing `PEERLLM_BASE_URL`.
- **More matter:** change `ATOM_COUNT` in `js/main.js`.

## License

MIT. See the [LICENSE](LICENSE) file.
