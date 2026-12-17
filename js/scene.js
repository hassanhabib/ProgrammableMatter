/**
 * 3D view of the swarm, drawn with three.js.
 *
 * All atoms are drawn with one instanced mesh, and all bonds with one set of
 * line segments, so a few thousand atoms stay smooth on a laptop.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const ATOM_RADIUS = 0.46;

export class MatterScene {
  /**
   * @param {HTMLElement} container Element the canvas is placed in.
   * @param {number} atomCount
   */
  constructor(container, atomCount) {
    this.container = container;

    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.setAttribute('aria-label', '3D view of the atoms');
    container.prepend(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#0c0e12');
    this.scene.fog = new THREE.Fog('#0c0e12', 70, 140);

    this.camera = new THREE.PerspectiveCamera(40, 1, 0.1, 400);
    this.camera.position.set(40, 30, 48);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.autoRotateSpeed = 0.6;
    this.controls.maxPolarAngle = Math.PI * 0.49;
    this.controls.target.set(0, 8, 0);
    this.focus = new THREE.Vector3(0, 8, 0);

    this.#addLights();
    this.#addFloor();
    this.#addAtoms(atomCount);
    this.#addBonds(atomCount * 3);

    this.resizeObserver = new ResizeObserver(() => this.#resize());
    this.resizeObserver.observe(container);
    this.#resize();
  }

  set autoRotate(on) {
    this.controls.autoRotate = on;
  }

  set showBonds(on) {
    this.bonds.visible = on;
  }

  /** Smoothly turns the camera towards the middle of a set of slots. */
  frame(slots) {
    if (!slots.length) {
      this.focus.set(0, 10, 0);
      return;
    }
    const box = new THREE.Box3();
    for (const { position: p } of slots) box.expandByPoint(new THREE.Vector3(p.x, p.y, p.z));
    box.getCenter(this.focus);
  }

  /** Copies the swarm's state into the GPU buffers and draws a frame. */
  render(swarm) {
    const matrix = new THREE.Matrix4();
    const color = new THREE.Color();

    swarm.atoms.forEach((atom, i) => {
      const { x, y, z } = atom.position;
      matrix.makeTranslation(x, y, z);
      this.atoms.setMatrixAt(i, matrix);
      this.atoms.setColorAt(i, color.setRGB(...atom.color));
    });
    this.atoms.instanceMatrix.needsUpdate = true;
    this.atoms.instanceColor.needsUpdate = true;

    if (swarm.bondsChanged) {
      this.#writeBonds(swarm.bonds);
      swarm.bondsChanged = false;
    }

    this.controls.target.lerp(this.focus, 0.04);
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  /* ---------------------------------------------------------------- */

  #addLights() {
    this.scene.add(new THREE.HemisphereLight('#e8edea', '#171b22', 1.1));

    const sun = new THREE.DirectionalLight('#ffffff', 2.2);
    sun.position.set(25, 45, 18);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -32, right: 32, top: 32, bottom: -32, near: 1, far: 120 });
    this.scene.add(sun);
  }

  #addFloor() {
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(60, 64),
      new THREE.MeshStandardMaterial({ color: '#12151b', roughness: 0.95 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);

    // One grid cell is one lattice slot.
    const grid = new THREE.GridHelper(60, 60, '#2f3747', '#1e232d');
    grid.position.set(0.5, 0.01, 0.5);
    this.scene.add(grid);
  }

  #addAtoms(count) {
    const geometry = new THREE.SphereGeometry(ATOM_RADIUS, 14, 10);
    const material = new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.2 });
    this.atoms = new THREE.InstancedMesh(geometry, material, count);
    this.atoms.castShadow = true;
    this.atoms.receiveShadow = true;
    this.atoms.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.atoms.setColorAt(0, new THREE.Color());
    this.scene.add(this.atoms);
  }

  #addBonds(maxBonds) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(maxBonds * 6), 3));
    geometry.setDrawRange(0, 0);
    const material = new THREE.LineBasicMaterial({ color: '#c9f2dc', transparent: true, opacity: 0.45 });
    this.bonds = new THREE.LineSegments(geometry, material);
    this.bonds.frustumCulled = false;
    this.scene.add(this.bonds);
  }

  #writeBonds(bonds) {
    const attribute = this.bonds.geometry.attributes.position;
    const count = Math.min(bonds.length, attribute.count / 2);
    for (let i = 0; i < count; i++) {
      const [a, b] = bonds[i];
      attribute.setXYZ(i * 2, a.position.x, a.position.y, a.position.z);
      attribute.setXYZ(i * 2 + 1, b.position.x, b.position.y, b.position.z);
    }
    attribute.needsUpdate = true;
    this.bonds.geometry.setDrawRange(0, count * 2);
  }

  #resize() {
    const { clientWidth: w, clientHeight: h } = this.container;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // Pull the camera back on narrow screens so the whole shape stays in view.
    this.camera.zoom = Math.min(1, (w / h) * 0.9);
    this.camera.updateProjectionMatrix();
  }
}
