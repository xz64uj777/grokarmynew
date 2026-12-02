import type { MachineSound } from "../../audio";
import * as THREE from "three";
import { groundSurface, solidGeometry } from "../../visualQuality";
import {
  createHeavyDozer,
  createTrackedExcavator,
  type HeavyDozer,
  type TrackedExcavator,
} from "../../machines";
import { CamRig, type CamView } from "../../cam";
import { InterstateHud } from "./hud";

export type InterstateResult = {
  won: boolean;
  title: string;
  body: string;
  stars: number;
};

type Rig = "excavator" | "dozer";
type Phase = "slabs" | "rubble" | "cars" | "shore" | "done";

type Marker = {
  mesh: THREE.Object3D;
  mat: THREE.MeshStandardMaterial;
  active: () => boolean;
};

type SlabPiece = {
  mesh: THREE.Mesh;
  health: number;
  halfW: number;
  halfD: number;
  height: number;
  crack: THREE.Line;
  rubble: [Rubble, Rubble];
};

type Slab = {
  mesh: THREE.Group;
  health: number;
  pieces: SlabPiece[];
  beacon: Marker;
};

type ConcreteChip = { mesh: THREE.Mesh; vel: THREE.Vector3; life: number };

type Rubble = {
  mesh: THREE.Group;
  vel: THREE.Vector3;
  cleared: boolean;
  beacon: Marker;
};

type Car = {
  mesh: THREE.Group;
  state: "trapped" | "carried" | "safe";
  beacon: Marker;
};

type Block = {
  mesh: THREE.Mesh;
  state: "yard" | "carried" | "set";
  beacon: Marker;
};

const UP = new THREE.Vector3(0, 1, 0);
const SHOULDER = 11.5;
const _fwd = new THREE.Vector3();
const _tmp = new THREE.Vector3();
const _tmp2 = new THREE.Vector3();

function std(color: number, extras?: { emissive?: number; opacity?: number }): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: 0.82,
    metalness: 0.12,
    emissive: extras?.emissive ? new THREE.Color(extras.emissive) : undefined,
    emissiveIntensity: extras?.emissive ? 0.15 : 0,
    transparent: extras?.opacity !== undefined,
    opacity: extras?.opacity ?? 1,
  });
}

function box(w: number, h: number, d: number, material: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const mesh = new THREE.Mesh(solidGeometry(w,h,d), material);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function drive(group: THREE.Group, left: { x: number; y: number }, dt: number, speed: number, turn: number, bounds: number): void {
  const steer = left.x;
  const throttle = left.y;
  const turnScale = Math.abs(throttle) > 0.12 ? Math.sign(throttle) : 1;
  group.rotation.y -= steer * turn * dt * turnScale;
  _fwd.set(0, 0, 1).applyAxisAngle(UP, group.rotation.y);
  group.position.addScaledVector(_fwd, throttle * speed * dt);
  group.position.y = 0;
  group.position.x = THREE.MathUtils.clamp(group.position.x, -bounds, bounds);
  group.position.z = THREE.MathUtils.clamp(group.position.z, -bounds, bounds);
}

/** Mission: clear a collapsed overpass and reopen the interstate. */
export class InterstateCollapseMission {
  onMenu: (() => void) | null = null;
  onEnd: ((result: InterstateResult) => void) | null = null;
  readonly lookPoint = new THREE.Vector3(0, 3, 0);

  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private hud: InterstateHud;
  private rig: Rig = "excavator";
  private ended = false;
  private time = 0;
  private hint = "Use the rockbreaker on the glowing slabs in lane 1. Hold Break when the tool is on a slab.";

  private excavator: TrackedExcavator;
  private dozer: HeavyDozer;
  private slew = 0;
  private boom = -0.55;
  private stick = 0.85;
  private pitch = 0.05;
  private tilt = 0;

  private slabs: Slab[] = [];
  private rubble: Rubble[] = [];
  private chips: ConcreteChip[] = [];
  private chipGeometry = new THREE.DodecahedronGeometry(1, 0);
  private chipMaterial = std(0x9a968c);
  private cars: Car[] = [];
  private blocks: Block[] = [];
  private markers: Marker[] = [];
  private held: Car | Block | null = null;
  private safeZone = new THREE.Vector3(16, 0.08, 22);
  private pierZone = new THREE.Vector3(11.4, 0.08, 0);
  private lastPhase: Phase = "slabs";
  private breakerStatus = "";
  private recoveryStatus = "";
  private toolPoint = new THREE.Vector3();

  private camRig = new CamRig();
  private camPos = new THREE.Vector3(18, 12, -28);
  private camLook = new THREE.Vector3();

  constructor(scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    this.scene = scene;
    this.camera = camera;
    this.hud = new InterstateHud(
      () => this.onMenu?.(),
      () => {
        this.hint = "";
        this.syncHud();
      },
      () => this.cycleCam(),
    );
    this.tuneLights();
    this.buildWorld();
    this.excavator = createTrackedExcavator();
    this.excavator.position.set(16, 0, -28);
    this.excavator.rotation.y = 0.15;
    this.excavator.setAttachment("rockbreaker");
    this.excavator.setBoom(this.boom);
    this.excavator.setStick(this.stick);
    this.scene.add(this.excavator);
    this.dozer = createHeavyDozer();
    this.dozer.position.set(16, 0, -20);
    this.dozer.rotation.y = 0.1;
    this.dozer.setBladePitch(this.pitch);
    this.scene.add(this.dozer);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(0, 2, 0);
    this.syncHud();
  }

  update(dt: number): void {
    if (this.ended) return;
    this.hud.poll();
    const phase = this.phase();
    if (this.hud.switchPressed) {
      this.rig = this.rig === "excavator" ? "dozer" : "excavator";
      if (this.rig === "excavator") this.fitAttachment(phase);
      this.hint =
        this.rig === "dozer"
          ? "Left thumb drives. Keep the blade down and push the glowing rubble off the lanes."
          : phase === "slabs"
            ? "Swing the boom onto a glowing slab and hold Break."
            : phase === "cars"
              ? "Hook a glowing car and set it in the green ring."
              : "Grab a glowing shoring block and set it in the ring at the cracked pier.";
    }
    if (this.rig === "excavator" && this.lastPhase !== phase && !this.held) this.fitAttachment(phase);
    this.lastPhase = phase;
    this.time += dt;
    this.updateExcavator(dt, phase);
    this.updateDozer(dt, phase);
    this.updateRubble(dt);
    this.updateChips(dt);
    this.updateBeacons(dt, phase);
    this.followCam(dt);
    this.checkEnd(phase);
    this.syncHud();
    this.hud.endFrame();
  }

  soundState(): MachineSound {
    return { kind: this.rig, drive: Math.hypot(this.hud.left.x, this.hud.left.y), work: Math.max(Math.hypot(this.hud.right.x, this.hud.right.y), this.hud.stickIn || this.hud.stickOut || this.hud.actionHeld ? 1 : 0) };
  }

  dispose(): void {
    this.hud.dispose();
  }

  cycleCam(): void {
    if (this.ended) return;
    this.camRig.cycle(this.rig === "excavator");
  }

  orbitCam(dx: number, dy: number): void {
    if (this.ended) return;
    this.camRig.orbit(dx, dy);
  }

  zoomCam(scale: number): void {
    if (this.ended) return;
    this.camRig.zoom(scale);
  }

  camLabel(): CamView {
    return this.camRig.view;
  }

  private phase(): Phase {
    if (this.slabs.some((s) => s.health > 0)) return "slabs";
    if (this.rubble.some((r) => !r.cleared)) return "rubble";
    if (this.cars.some((c) => c.state !== "safe")) return "cars";
    if (this.blocks.some((b) => b.state !== "set")) return "shore";
    return "done";
  }

  private fitAttachment(phase: Phase): void {
    if (this.held) return;
    const want = phase === "slabs" ? "rockbreaker" : phase === "rubble" ? "bucket" : "hook";
    if (this.excavator.attachment !== want) this.excavator.setAttachment(want);
  }

  private tuneLights(): void {
    this.scene.traverse((obj) => {
      if (obj instanceof THREE.DirectionalLight) {
        obj.intensity = 1.25;
        obj.color.set(0xfff3d0);
        obj.position.set(28, 48, 22);
      }
      if (obj instanceof THREE.HemisphereLight) {
        obj.intensity = 1.05;
        obj.color.set(0xc8d8ee);
        obj.groundColor.set(0x6a7048);
      }
    });
    if (this.scene.fog instanceof THREE.Fog) {
      this.scene.fog.color.set(0xb7c6d4);
      this.scene.fog.near = 50;
      this.scene.fog.far = 200;
    }
    this.scene.background = new THREE.Color(0x8eb4d8);
    const fill = new THREE.PointLight(0xfff0c8, 1.4, 55, 1.6);
    fill.position.set(0, 16, 2);
    this.scene.add(fill);
    const work = new THREE.SpotLight(0xfff4dc, 1.6, 40, 0.7, 0.4, 1);
    work.position.set(14, 18, -8);
    work.target.position.set(0, 0, 0);
    this.scene.add(work, work.target);
  }

  private buildWorld(): void {
    const dirt = std(0x6a7048);
    const asphalt = std(0x3a3c40);
    const concrete = std(0x9a968c);
    const cracked = std(0x7a746c);
    const steel = std(0x5a5e64);
    const rust = std(0x6a4330);
    const paint = std(0xd8c45a);
    const white = std(0xdedad0);

    groundSurface(dirt);
    const land = new THREE.Mesh(new THREE.PlaneGeometry(240, 240), dirt);
    land.rotation.x = -Math.PI / 2;
    land.position.y = -0.06;
    land.receiveShadow = true;
    this.scene.add(land);

    const road = box(16, 0.16, 160, asphalt, 0, 0.02, 0);
    road.receiveShadow = true;
    this.scene.add(road);
    for (let z = -70; z <= 70; z += 8) {
      this.scene.add(box(0.18, 0.04, 4, white, 0, 0.12, z));
      this.scene.add(box(0.18, 0.04, 4, paint, -3.7, 0.12, z));
      this.scene.add(box(0.18, 0.04, 4, paint, 3.7, 0.12, z));
    }
    this.scene.add(box(0.4, 0.9, 160, white, -8.2, 0.4, 0));
    this.scene.add(box(0.4, 0.9, 160, white, 8.2, 0.4, 0));

    // Standing approaches and remaining deck
    this.scene.add(box(18, 8, 8, concrete, -28, 4.1, 0));
    this.scene.add(box(18, 8, 8, concrete, 28, 4.1, 0));
    this.scene.add(box(16, 1.2, 10, concrete, -26, 8.7, 0));
    this.scene.add(box(16, 1.2, 10, concrete, 26, 8.7, 0));
    this.scene.add(box(2.6, 9, 2.6, concrete, -16, 4.5, 0));
    const pier = box(2.8, 8.4, 2.8, cracked, 12.2, 4.1, 0);
    pier.rotation.z = 0.08;
    this.scene.add(pier);
    this.scene.add(box(0.18, 6.2, 0.18, rust, 11.5, 4.2, 0.2));
    this.scene.add(box(0.18, 5.4, 0.18, rust, 12.8, 3.6, -0.3));

    // Collapsed mid-span
    const span = box(22, 1.3, 9, concrete, -1, 1.4, 1.2);
    span.rotation.set(0.18, 0.12, -0.22);
    this.scene.add(span);
    const hanging = box(8, 1.1, 8, concrete, 16, 6.2, 0.4);
    hanging.rotation.z = -0.45;
    this.scene.add(hanging);
    for (const spec of [
      { x: -6, y: 1.6, z: -2, rx: 0.4, rz: 0.5, w: 4, h: 0.18, d: 0.18 },
      { x: 2, y: 1.1, z: 3, rx: -0.3, rz: 0.2, w: 5, h: 0.16, d: 0.16 },
      { x: 5, y: 0.9, z: -1, rx: 0.6, rz: -0.4, w: 3.6, h: 0.16, d: 0.16 },
    ]) {
      const bar = box(spec.w, spec.h, spec.d, rust, spec.x, spec.y, spec.z);
      bar.rotation.set(spec.rx, 0, spec.rz);
      this.scene.add(bar);
    }

    this.buildSlabsAndRubble(concrete, rust, steel);
    this.buildCars();
    this.buildBlocks(steel);
    this.buildRings();

    // Shoulder yard and trees as depth cues
    this.scene.add(box(8, 0.2, 16, std(0x7a7a70), 18, 0.08, -24));
    this.scene.add(box(6, 3.2, 4, std(0x8a8e86), 26, 1.7, 36));
    this.scene.add(box(5, 2.4, 8, std(0x6a5a48), -24, 1.3, 30));
  }

  private buildSlabsAndRubble(concrete: THREE.Material, rust: THREE.Material, steel: THREE.Material): void {
    const slabSpecs = [
      { x: -3.7, z: -15, rot: 0.25, w: 5.4, h: 1.15, d: 2.4 },
      { x: -3.5, z: -10, rot: -0.4, w: 4.8, h: 1.05, d: 2.2 },
      { x: -3.9, z: 13, rot: 0.55, w: 5.1, h: 1.2, d: 2.3 },
    ];
    for (const s of slabSpecs) {
      const mesh = new THREE.Group();
      mesh.position.set(s.x, 0.08 + s.h / 2, s.z);
      mesh.rotation.y = s.rot;
      this.scene.add(mesh);
      const pieces: SlabPiece[] = [];
      const width = s.w / 3;
      for (let i = 0; i < 3; i++) {
        const offset = (i - 1) * width;
        const part = box(width - 0.045, s.h, s.d, concrete.clone(), offset, 0, 0);
        part.add(box(width * 0.83, 0.1, 0.12, rust, 0, s.h * 0.43, 0.6));
        part.add(box(width * 0.76, 0.1, 0.12, steel, 0, s.h * 0.40, -0.55));
        const y = s.h / 2 + 0.025;
        const crack = new THREE.Line(
          new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(-width * 0.43, y, -s.d * 0.47),
            new THREE.Vector3(-width * 0.14, y, -s.d * 0.18),
            new THREE.Vector3(width * 0.18, y, -s.d * 0.04),
            new THREE.Vector3(-width * 0.08, y, s.d * 0.22),
            new THREE.Vector3(width * 0.34, y, s.d * 0.47),
          ]),
          new THREE.LineBasicMaterial({ color: 0x282521 }),
        );
        crack.visible = false;
        part.add(crack);
        mesh.add(part);
        // Each section fractures along its depth into two independently movable chunks.
        const cx = s.x + offset * Math.cos(s.rot);
        const cz = s.z - offset * Math.sin(s.rot);
        const rubble: [Rubble, Rubble] = [
          this.makeRubble(cx - Math.sin(s.rot) * s.d * 0.27, cz - Math.cos(s.rot) * s.d * 0.27, 1, false, new THREE.Vector3(width * 0.92, s.h * 0.83, s.d * 0.49), s.rot - 0.12),
          this.makeRubble(cx + Math.sin(s.rot) * s.d * 0.27, cz + Math.cos(s.rot) * s.d * 0.27, 1, false, new THREE.Vector3(width * 0.90, s.h * 0.78, s.d * 0.48), s.rot + 0.18),
        ];
        pieces.push({ mesh: part, health: 1, halfW: width / 2, halfD: s.d / 2, height: s.h, crack, rubble });
      }
      const slab: Slab = {
        mesh, health: 1, pieces,
        beacon: this.makeBeacon(mesh.position, 0xffc44a, 2.6, () => slab.health > 0 && this.phase() === "slabs"),
      };
      this.slabs.push(slab);
    }
    for (const p of [
      { x: 0.4, z: -19, s: 1.5 },
      { x: 3.2, z: 10.5, s: 1.7 },
      { x: 1.2, z: 16, s: 1.4 },
    ]) {
      this.makeRubble(p.x, p.z, p.s, true);
    }
  }

  private makeRubble(x: number, z: number, scale: number, visible: boolean, fragment?: THREE.Vector3, yaw = 0): Rubble {
    const mesh = new THREE.Group();
    const matR = std(0x8a8478);
    if (fragment) {
      // Angular, jagged concrete retaining most of the original slab volume.
      const shape = new THREE.Shape();
      const w = fragment.x / 2, d = fragment.z / 2;
      shape.moveTo(-w, -d * 0.75);
      shape.lineTo(-w * 0.66, -d);
      shape.lineTo(w * 0.84, -d * 0.80);
      shape.lineTo(w, d * 0.35);
      shape.lineTo(w * 0.54, d);
      shape.lineTo(-w * 0.88, d * 0.68);
      shape.closePath();
      const rock = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, {
        depth: fragment.y * 0.83, bevelEnabled: true, bevelThickness: fragment.y * 0.08,
        bevelSize: Math.min(w, d) * 0.12, bevelSegments: 1, steps: 1,
      }), matR);
      rock.rotation.x = -Math.PI / 2;
      rock.position.y = fragment.y * 0.08;
      rock.castShadow = true;
      rock.receiveShadow = true;
      mesh.rotation.y = yaw;
      mesh.add(rock);
    } else {
    const geometry = new THREE.DodecahedronGeometry(1, 0);
    for (const [i, spec] of [
      [-0.46, -0.36, 0.46], [0.39, -0.22, 0.39],
      [-0.17, 0.43, 0.34], [0.53, 0.46, 0.25],
    ].entries()) {
      const [dx, dz, size] = spec;
      const chunk = new THREE.Mesh(geometry, matR);
      chunk.scale.set(size * scale * 1.2, size * scale * 0.72, size * scale);
      chunk.position.set(dx * scale, size * scale * 0.65, dz * scale);
      chunk.rotation.set(i * 0.21, i * 1.7, i * -0.13);
      chunk.castShadow = true;
      chunk.receiveShadow = true;
      mesh.add(chunk);
    }
    }
    mesh.position.set(x, 0.12, z);
    mesh.visible = visible;
    this.scene.add(mesh);
    const rubble: Rubble = {
      mesh,
      vel: new THREE.Vector3(),
      cleared: false,
      beacon: this.makeBeacon(mesh.position, 0xffc44a, 2.2, () => mesh.visible && !rubble.cleared && this.phase() === "rubble"),
    };
    this.rubble.push(rubble);
    return rubble;
  }

  private scatterChips(point: THREE.Vector3): void {
    for (let i = 0; i < 7 && this.chips.length < 28; i++) {
      const mesh = new THREE.Mesh(this.chipGeometry, this.chipMaterial);
      mesh.scale.setScalar(0.07 + Math.random() * 0.14);
      mesh.position.copy(point);
      const angle = Math.random() * Math.PI * 2;
      const speed = 0.8 + Math.random() * 1.5;
      const vel = new THREE.Vector3(Math.cos(angle) * speed, 1.4 + Math.random() * 1.7, Math.sin(angle) * speed);
      this.scene.add(mesh);
      this.chips.push({ mesh, vel, life: 0.9 });
    }
  }

  private updateChips(dt: number): void {
    for (let i = this.chips.length - 1; i >= 0; i--) {
      const chip = this.chips[i];
      chip.life -= dt;
      chip.vel.y -= 9.8 * dt;
      chip.mesh.position.addScaledVector(chip.vel, dt);
      chip.mesh.rotation.x += dt * 5;
      chip.mesh.rotation.z += dt * 3;
      if (chip.mesh.position.y < 0.19) {
        chip.mesh.position.y = 0.19;
        chip.vel.set(0, 0, 0);
      }
      if (chip.life <= 0) {
        this.scene.remove(chip.mesh);
        this.chips.splice(i, 1);
      }
    }
  }

  private buildCars(): void {
    const spots = [
      { x: -3.2, z: -23, rot: 0.2, color: 0x4a6ea8 },
      { x: 1.6, z: 21, rot: -0.7, color: 0x8a3030 },
      { x: -1.4, z: 27, rot: 2.4, color: 0xc4b070 },
    ];
    for (const s of spots) {
      const mesh = this.makeCar(s.color);
      mesh.position.set(s.x, 0.55, s.z);
      mesh.rotation.y = s.rot;
      this.scene.add(mesh);
      const car: Car = {
        mesh,
        state: "trapped",
        beacon: this.makeBeacon(mesh.position, 0x5ad0ff, 2.4, () => car.state === "trapped" && this.phase() === "cars"),
      };
      this.cars.push(car);
    }
  }

  private makeCar(color: number): THREE.Group {
    const g = new THREE.Group();
    const body = box(1.8, 0.7, 4.1, std(color), 0, 0.15, 0);
    const cabin = box(1.6, 0.62, 1.8, std(0x1a2a33), 0, 0.72, -0.15);
    g.add(body, cabin);
    const rubber = std(0x1a1a18);
    for (const [x, z] of [[0.8, 1.2], [-0.8, 1.2], [0.8, -1.3], [-0.8, -1.3]] as const) {
      const w = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.28, 8), rubber);
      w.rotation.z = Math.PI / 2;
      w.position.set(x, -0.15, z);
      g.add(w);
    }
    return g;
  }

  private buildBlocks(steel: THREE.Material): void {
    const wood = std(0xc4a018, { emissive: 0xc4a018 });
    wood.emissiveIntensity = 0.08;
    for (const [x, z] of [[18.5, -8], [18.5, -5.2]] as const) {
      const mesh = box(1.3, 1.15, 1.3, wood, x, 0.65, z);
      mesh.add(box(1.35, 0.08, 1.35, steel, 0, 0.58, 0));
      this.scene.add(mesh);
      const block: Block = {
        mesh,
        state: "yard",
        beacon: this.makeBeacon(mesh.position, 0xffc44a, 2.2, () => block.state === "yard" && this.phase() === "shore"),
      };
      this.blocks.push(block);
    }
  }

  private buildRings(): void {
    this.makeRing(this.safeZone, 4.4, 0x3dcc6a, () => this.phase() === "cars");
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(4.4, 4.4, 0.1, 24), std(0x2e8a48, { emissive: 0x3dcc6a }));
    (pad.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.35;
    pad.position.copy(this.safeZone);
    pad.receiveShadow = true;
    this.scene.add(pad);
    this.makeRing(this.pierZone, 3.4, 0xffc44a, () => this.phase() === "shore");
  }

  private makeBeacon(pos: THREE.Vector3, color: number, height: number, active: () => boolean): Marker {
    const group = new THREE.Group();
    const m = std(color, { emissive: color });
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.42, 10, 8), m);
    ball.position.y = height;
    const shaft = box(0.08, height - 0.3, 0.08, m, 0, (height - 0.3) * 0.5, 0);
    group.add(ball, shaft);
    group.position.copy(pos);
    this.scene.add(group);
    const marker: Marker = { mesh: group, mat: m, active };
    this.markers.push(marker);
    return marker;
  }

  private makeRing(pos: THREE.Vector3, radius: number, color: number, active: () => boolean): Marker {
    const m = std(color, { emissive: color });
    const mesh = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.12, 8, 32), m);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(pos.x, 0.16, pos.z);
    this.scene.add(mesh);
    const marker: Marker = { mesh, mat: m, active };
    this.markers.push(marker);
    return marker;
  }

  private updateExcavator(dt: number, phase: Phase): void {
    const active = this.rig === "excavator";
    if (active) {
      drive(this.excavator, this.hud.left, dt, 7.2, 1.35, 70);
      this.slew -= this.hud.right.x * dt * 1.35;
      this.boom += -this.hud.right.y * dt * 1.0;
      if (this.hud.stickOut) this.stick += dt * 1.2;
      if (this.hud.stickIn) this.stick -= dt * 1.2;
      this.boom = THREE.MathUtils.clamp(this.boom, -1.15, 0.35);
      this.stick = THREE.MathUtils.clamp(this.stick, -0.15, 2.2);
      this.excavator.setSlew(this.slew);
      this.excavator.setBoom(this.boom);
      this.excavator.setStick(this.stick);
    }
    this.excavator.attachmentMount.getWorldPosition(_tmp);
    if (this.held) {
      this.held.mesh.position.copy(_tmp);
      this.held.mesh.position.y -= 1.15;
      this.held.mesh.rotation.y = this.excavator.rotation.y + this.slew;
    }
    if (!active) return;
    if (phase === "slabs" && this.excavator.attachment === "rockbreaker") {
      // Match the physical chisel tip, not the attachment pivot.
      const tip = this.excavator.attachmentMount.localToWorld(this.toolPoint.set(0, -1.31, 0.33));
      let target: Slab | null = null;
      let piece: SlabPiece | null = null;
      let nearest = Infinity;
      let contact = false;
      for (const slab of this.slabs) {
        if (slab.health <= 0) continue;
        for (const part of slab.pieces) {
          if (part.health <= 0) continue;
          part.mesh.getWorldPosition(_tmp2);
          const dx = tip.x - _tmp2.x, dz = tip.z - _tmp2.z;
          const yaw = slab.mesh.rotation.y, c = Math.cos(yaw), sn = Math.sin(yaw);
          const lx = c * dx - sn * dz, lz = sn * dx + c * dz;
          const edge = Math.hypot(Math.max(0, Math.abs(lx) - part.halfW),
            Math.max(0, Math.abs(lz) - part.halfD));
          const vertical = Math.abs(tip.y - (0.08 + part.height));
          const distance = Math.hypot(edge, vertical);
          const touching = edge < 0.65 && vertical < 1.25;
          if (distance < nearest) {
            target = slab; piece = part; nearest = distance; contact = touching;
          }
        }
      }
      this.breakerStatus = target ? (contact ? "Contact" : "Align chisel") + " · slab " +
        (this.slabs.indexOf(target) + 1) + " · " + Math.floor((1 - target.health) * 100) + "% broken" : "";
      if (target && piece && contact && this.hud.actionHeld) {
        const previous = piece.health;
        piece.health = Math.max(0, piece.health - dt * 0.95);
        piece.crack.visible = piece.health < 0.80;
        const material = piece.mesh.material as THREE.MeshStandardMaterial;
        material.emissive.setHex(0xd18a32);
        material.emissiveIntensity = 0.12 + Math.sin(this.time * 28) * 0.06;
        if ((previous >= 0.80 && piece.health < 0.80) || (previous >= 0.45 && piece.health < 0.45)) this.scatterChips(tip);
        if (piece.health <= 0) {
          this.scatterChips(tip);
          piece.mesh.visible = false;
          const yaw = target.mesh.rotation.y;
          for (const [i, chunk] of piece.rubble.entries()) {
            const sign = i === 0 ? -1 : 1;
            chunk.mesh.visible = true;
            chunk.vel.set(Math.sin(yaw) * sign * 4.0, 0, Math.cos(yaw) * sign * 4.0);
          }
        }
        target.health = target.pieces.reduce((sum, part) => sum + part.health, 0) / target.pieces.length;
        if (target.health <= 0) target.beacon.mesh.visible = false;
      }
      for (const slab of this.slabs) {
        for (const part of slab.pieces) {
          if (part !== piece || !contact || !this.hud.actionHeld) {
            (part.mesh.material as THREE.MeshStandardMaterial).emissiveIntensity = 0;
          }
        }
      }
    }
    if (this.hud.actionPressed) this.useHook(phase);
  }

  private useHook(phase: Phase): void {
    if (this.held) {
      this.dropHeld(phase);
      return;
    }
    if (this.excavator.attachment !== "hook") return;
    this.excavator.attachmentMount.localToWorld(_tmp.set(0, -0.68, 0.14));
    this.recoveryStatus = "";
    if (phase === "cars") {
      let best: Car | null = null;
      let bestD = 2.0;
      for (const car of this.cars) {
        if (car.state !== "trapped") continue;
        const d = Math.hypot(car.mesh.position.x - _tmp.x, car.mesh.position.z - _tmp.z);
        if (d < bestD && Math.abs(_tmp.y - (car.mesh.position.y + 0.65)) < 1.5) {
          best = car;
          bestD = d;
        }
      }
      if (best) {
        best.state = "carried";
        this.held = best;
        best.beacon.mesh.visible = false;
      } else this.recoveryStatus = "Move hook over the car and lower it.";
      return;
    }
    if (phase === "shore") {
      let best: Block | null = null;
      let bestD = 1.7;
      for (const block of this.blocks) {
        if (block.state !== "yard") continue;
        const d = Math.hypot(block.mesh.position.x - _tmp.x, block.mesh.position.z - _tmp.z);
        if (d < bestD && Math.abs(_tmp.y - (block.mesh.position.y + 0.55)) < 1.5) {
          best = block;
          bestD = d;
        }
      }
      if (best) {
        best.state = "carried";
        this.held = best;
        best.beacon.mesh.visible = false;
      } else this.recoveryStatus = "Lower the hook over the shoring block.";
    }
  }

  private dropHeld(phase: Phase): void {
    if (!this.held) return;
    const item = this.held;
    item.mesh.getWorldPosition(_tmp2);
    this.recoveryStatus = "";
    if ("state" in item && this.cars.includes(item as Car)) {
      const car = item as Car;
      const d = Math.hypot(_tmp2.x - this.safeZone.x, _tmp2.z - this.safeZone.z);
      if (Math.abs(_tmp2.y - 0.55) > 1.25) {
        this.recoveryStatus = "Lower the car near the ground before releasing.";
        return;
      }
      const occupied = this.cars.some(c => c !== car && c.state === "safe" &&
        Math.hypot(c.mesh.position.x - _tmp2.x, c.mesh.position.z - _tmp2.z) < 2.15);
      if (d <= 3.3 && !occupied) {
        car.state = "safe";
        car.mesh.position.set(_tmp2.x, 0.55, _tmp2.z);
        this.held = null;
      } else if (d <= 4.4) {
        this.recoveryStatus = occupied ? "Leave space beside the parked car." : "Move farther inside the green zone.";
      } else {
        car.state = "trapped";
        car.mesh.position.set(_tmp2.x, 0.55, _tmp2.z);
        car.beacon.mesh.visible = true;
        this.held = null;
        this.recoveryStatus = "Car set down outside the safe zone.";
      }
      return;
    }
    const block = item as Block;
    const d = Math.hypot(_tmp2.x - this.pierZone.x, _tmp2.z - this.pierZone.z);
    if (Math.abs(_tmp2.y - 0.65) > 1.5) {
      this.recoveryStatus = "Lower the block before releasing.";
      return;
    }
    this.held = null;
    if (phase === "shore" && d < 2.4) {
      block.state = "set";
      const n = this.blocks.filter((b) => b.state === "set").length;
      block.mesh.position.set(11.2, 0.7 + (n - 1) * 1.2, n === 1 ? -1.1 : 1.1);
      block.mesh.rotation.set(0, 0, 0);
    } else {
      block.state = "yard";
      block.mesh.position.set(_tmp2.x, 0.65, _tmp2.z);
      block.beacon.mesh.visible = true;
    }
  }

  private updateDozer(dt: number, phase: Phase): void {
    const active = this.rig === "dozer";
    if (active) {
      drive(this.dozer, this.hud.left, dt, 9.2, 1.55, 70);
      this.pitch += -this.hud.right.y * dt * 1.2;
      this.tilt += this.hud.right.x * dt * 1.1;
      this.pitch = THREE.MathUtils.clamp(this.pitch, -0.4, 0.5);
      this.tilt = THREE.MathUtils.clamp(this.tilt, -0.35, 0.35);
      this.dozer.setBladePitch(this.pitch);
      this.dozer.setBladeTilt(this.tilt);
    }
    if (phase !== "rubble") return;
    this.dozer.blade.getWorldPosition(_tmp);
    _fwd.set(0, 0, 1).applyAxisAngle(UP, this.dozer.rotation.y);
    const moving = active && this.hud.left.y > 0.08;
    const bladeDown = this.pitch < 0.28;
    if (!moving || !bladeDown) return;
    for (const pile of this.rubble) {
      if (!pile.mesh.visible || pile.cleared) continue;
      const dx = pile.mesh.position.x - _tmp.x, dz = pile.mesh.position.z - _tmp.z;
      const forward = dx * _fwd.x + dz * _fwd.z;
      const lateral = Math.abs(dx * _fwd.z - dz * _fwd.x);
      if (forward > -0.5 && forward < 2.4 && lateral < 2.8 && Math.abs(_tmp.y - pile.mesh.position.y) < 2.4) {
        // Rubble follows blade speed while in contact; no unlimited acceleration.
        const speed = this.hud.left.y * 9.2;
        pile.vel.set(_fwd.x * speed, 0, _fwd.z * speed);
      }
    }
  }

  private updateRubble(dt: number): void {
    for (const pile of this.rubble) {
      if (!pile.mesh.visible || pile.cleared) continue;
      const oldZ = pile.mesh.position.z;
      pile.mesh.position.addScaledVector(pile.vel, dt);
      // The low collapsed span is a solid obstruction: keep loose rubble on the accessible side.
      if (Math.abs(pile.mesh.position.x) < 14 && pile.mesh.position.z > -7.5 && pile.mesh.position.z < 9.5) {
        pile.mesh.position.z = oldZ <= -7.5 ? -7.5 : oldZ >= 9.5 ? 9.5 : oldZ < 1 ? -7.5 : 9.5;
        pile.vel.z = 0;
      }
      const speed = pile.vel.length();
      // Strong dry friction: loose concrete settles quickly after contact ends.
      if (speed > 0) pile.vel.multiplyScalar(Math.max(0, speed - 24 * dt) / speed);
      pile.mesh.position.x = THREE.MathUtils.clamp(pile.mesh.position.x, -30, 30);
      pile.mesh.position.z = THREE.MathUtils.clamp(pile.mesh.position.z, -70, 70);
      if (Math.abs(pile.mesh.position.x) >= SHOULDER) {
        pile.cleared = true;
        pile.vel.set(0, 0, 0);
        pile.mesh.position.x = Math.sign(pile.mesh.position.x) * (SHOULDER + 0.8);
        pile.beacon.mesh.visible = false;
      }
    }
  }

  private updateBeacons(dt: number, phase: Phase): void {
    const pulse = 0.55 + 0.45 * Math.sin(this.time * 4.2);
    for (const marker of this.markers) {
      const on = marker.active();
      marker.mesh.visible = on || marker.mat.emissiveIntensity > 0.05;
      const target = on ? 0.55 + pulse * 0.9 : 0;
      marker.mat.emissiveIntensity = THREE.MathUtils.damp(marker.mat.emissiveIntensity, target, 8, dt);
      if (marker.mesh instanceof THREE.Group) {
        const follow = this.followTarget(marker);
        if (follow) marker.mesh.position.set(follow.x, 0, follow.z);
        const ball = marker.mesh.children[0];
        if (ball) ball.scale.setScalar(on ? 0.9 + pulse * 0.25 : 1);
      }
      if (!on && marker.mat.emissiveIntensity < 0.04) marker.mesh.visible = false;
    }
    void phase;
  }

  private followTarget(marker: Marker): THREE.Vector3 | null {
    for (const slab of this.slabs) if (slab.beacon === marker && slab.health > 0) return slab.mesh.position;
    for (const pile of this.rubble) if (pile.beacon === marker && pile.mesh.visible) return pile.mesh.position;
    for (const car of this.cars) if (car.beacon === marker) return car.mesh.position;
    for (const block of this.blocks) if (block.beacon === marker) return block.mesh.position;
    return null;
  }

  private followCam(dt: number): void {
    const machine = this.rig === "excavator" ? this.excavator : this.dozer;
    if (this.camRig.view === "hook" && this.rig === "excavator") {
      this.excavator.attachmentMount.getWorldPosition(this.camLook);
      this.camLook.y += 0.3;
    } else {
      machine.getWorldPosition(this.camLook);
      this.camLook.y += this.rig === "dozer" ? 1.5 : 1.7;
    }
    this.camRig.clampHook(this.rig === "excavator");
    this.camRig.place({
      camera: this.camera,
      pos: this.camPos,
      look: this.camLook,
      machineYaw: machine.rotation.y,
      dt,
      span: 1.12,
    });
    this.lookPoint.copy(this.camLook);
  }

  private checkEnd(phase: Phase): void {
    if (phase !== "done") return;
    const stars = this.time < 180 ? 3 : this.time < 300 ? 2 : 1;
    this.finish({
      won: true,
      title: "The interstate is open",
      body: `Slabs broken, rubble pushed off the lanes, cars in the safe zone, and the cracked pier shored. Done in ${Math.ceil(this.time)} seconds.`,
      stars,
    });
  }

  private finish(result: InterstateResult): void {
    if (this.ended) return;
    this.ended = true;
    this.hud.dispose();
    this.onEnd?.(result);
  }

  private syncHud(): void {
    if (this.ended) return;
    const phase = this.phase();
    const slabsLeft = this.slabs.filter((s) => s.health > 0).length;
    const rubbleLeft = this.rubble.filter((r) => !r.cleared).length;
    const carsSafe = this.cars.filter((c) => c.state === "safe").length;
    const shores = this.blocks.filter((b) => b.state === "set").length;
    let objective: string;
    if (phase === "slabs") objective = `Break slabs — ${slabsLeft} left${this.rig === "excavator" && this.breakerStatus ? " · " + this.breakerStatus : ""}`;
    else if (phase === "rubble") objective = `Push the rubble clear of the lanes — ${rubbleLeft} piece${rubbleLeft === 1 ? "" : "s"} left`;
    else if (phase === "cars") {
      objective = this.held && this.cars.includes(this.held as Car)
        ? "Set the car in the green safe zone"
        : `Lift each trapped car to the green safe zone — ${carsSafe} of ${this.cars.length} moved`;
    } else if (phase === "shore") {
      objective = this.held && this.blocks.includes(this.held as Block)
        ? "Set the shoring block in the ring at the cracked pier"
        : `Place shoring blocks at the cracked pier — ${shores} of ${this.blocks.length} set`;
    } else objective = "The interstate is open";
    if ((phase === "cars" || phase === "shore") && this.recoveryStatus) objective += " · " + this.recoveryStatus;
    const carrying = !!this.held;
    this.hud.updateView({
      objective,
      hint: this.hint,
      action: carrying ? (phase === "shore" ? "Set" : "Drop") : phase === "slabs" ? "Break" : phase === "cars" ? "Hook" : "Grab",
      swap: this.rig === "excavator" ? "Dozer" : "Excavator",
      cam: this.camRig.view,
      leftLabel: "Drive",
      rightMode: this.rig === "excavator" ? "arm" : "blade",
      showAction: phase !== "rubble" || carrying,
      showStick: this.rig === "excavator",
      meters: [
        { label: "Slabs", value: this.slabs.reduce((sum, s) => sum + 1 - s.health, 0) / Math.max(1, this.slabs.length), tone: slabsLeft === 0 ? "good" : undefined },
        { label: "Rubble", value: 1 - rubbleLeft / Math.max(1, this.rubble.length), tone: rubbleLeft === 0 ? "good" : undefined },
        { label: "Cars", value: carsSafe / this.cars.length, tone: carsSafe === this.cars.length ? "good" : undefined },
        { label: "Shore", value: shores / this.blocks.length, tone: shores === this.blocks.length ? "good" : undefined },
      ],
    });
  }
}
