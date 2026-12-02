import * as THREE from "three";
import "./objectives.css";

/** Where something goes. rect uses w x d on the ground; circle uses w as the diameter. */
export type DropZone = { x: number; z: number; w: number; d: number; y?: number; shape?: "rect" | "circle" };

export type MapRect = { x0: number; z0: number; x1: number; z1: number; color: string };

/** Everything the markers, pointer and minimap need, rebuilt each frame by the mission. */
export type ObjectiveView = {
  player: { x: number; z: number; heading: number };
  /** Every item the player could pick up or push right now. */
  pickups: THREE.Vector3[];
  /** The nearest pickup, which gets the ring and the arrow. Its y is the ground height for the ring. */
  focus: THREE.Vector3 | null;
  drop: DropZone | null;
  /** What the on-screen arrow points at. */
  target: { pos: THREE.Vector3; label: string; kind: "pickup" | "drop" } | null;
  features: MapRect[];
  background: string;
};

const PICK = 0xffd21a;
const DROP = 0x35e07a;

function beaconTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 4;
  c.height = 64;
  const g = c.getContext("2d");
  if (!g) throw new Error("No 2d canvas");
  const grad = g.createLinearGradient(0, 0, 0, 64);
  grad.addColorStop(0, "rgba(255,255,255,0)");
  grad.addColorStop(1, "rgba(255,255,255,1)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 4, 64);
  return new THREE.CanvasTexture(c);
}

function additive(color: number, opacity: number, side: THREE.Side = THREE.FrontSide): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side,
    fog: false,
  });
}

/**
 * 3D markers in the world: glowing outline on things to pick up, a pulsing ring and bobbing
 * arrow on the nearest one, and a bright zone plus light beam where it goes.
 */
export class ObjectiveMarks {
  private root = new THREE.Group();
  private ring: THREE.Mesh;
  private cone: THREE.Mesh;
  private zone: THREE.Group;
  private zoneFill: THREE.Mesh;
  private zoneEdge: THREE.Mesh[] = [];
  private beam: THREE.Mesh;
  private shape: "rect" | "circle" | "none" = "none";
  private glowing = new Set<THREE.Mesh>();
  private time = 0;

  constructor(scene: THREE.Scene) {
    this.root.name = "objectiveMarks";
    this.ring = new THREE.Mesh(new THREE.RingGeometry(1.5, 2.0, 40), additive(PICK, 0.9));
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.renderOrder = 5;
    this.cone = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.1, 4), additive(PICK, 0.95));
    this.cone.rotation.x = Math.PI;
    this.cone.renderOrder = 5;

    this.zone = new THREE.Group();
    this.zoneFill = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), additive(DROP, 0.3));
    this.zoneFill.rotation.x = -Math.PI / 2;
    this.zoneFill.renderOrder = 4;
    this.zone.add(this.zoneFill);
    const edgeMat = additive(DROP, 0.95);
    for (let i = 0; i < 4; i++) {
      const e = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), edgeMat);
      e.rotation.x = -Math.PI / 2;
      e.renderOrder = 5;
      this.zone.add(e);
      this.zoneEdge.push(e);
    }
    const tex = beaconTexture();
    this.beam = new THREE.Mesh(
      new THREE.CylinderGeometry(1, 1, 1, 20, 1, true),
      new THREE.MeshBasicMaterial({
        color: DROP,
        map: tex,
        transparent: true,
        opacity: 0.32,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        fog: false,
      }),
    );
    this.beam.renderOrder = 6;
    this.zone.add(this.beam);
    this.ring.visible = false;
    this.cone.visible = false;
    this.zone.visible = false;
    this.root.add(this.ring, this.cone, this.zone);
    scene.add(this.root);
  }

  /** Glowing hull behind each candidate so it reads as outlined. Others are switched off. */
  setCandidates(meshes: THREE.Mesh[]): void {
    const next = new Set(meshes);
    for (const m of this.glowing) {
      if (!next.has(m)) {
        const o = m.userData.outline as THREE.Mesh | undefined;
        if (o) o.visible = false;
      }
    }
    for (const m of meshes) {
      let o = m.userData.outline as THREE.Mesh | undefined;
      if (!o) {
        o = new THREE.Mesh(m.geometry, additive(PICK, 0.5, THREE.BackSide));
        o.scale.setScalar(1.12);
        o.renderOrder = 3;
        o.castShadow = false;
        o.receiveShadow = false;
        m.add(o);
        m.userData.outline = o;
      }
      o.visible = true;
    }
    this.glowing = next;
  }

  update(dt: number, focus: THREE.Vector3 | null, drop: DropZone | null): void {
    this.time += dt;
    const pulse = 0.5 + 0.5 * Math.sin(this.time * 4.2);
    for (const m of this.glowing) {
      const o = m.userData.outline as THREE.Mesh | undefined;
      if (o) (o.material as THREE.MeshBasicMaterial).opacity = 0.28 + pulse * 0.4;
    }
    if (focus) {
      const s = 1 + pulse * 0.35;
      this.ring.visible = true;
      this.ring.position.set(focus.x, focus.y + 0.08, focus.z);
      this.ring.scale.set(s, s, s);
      this.cone.visible = true;
      this.cone.position.set(focus.x, focus.y + 3.0 + Math.sin(this.time * 3.4) * 0.35, focus.z);
      this.cone.rotation.y = this.time * 1.6;
    } else {
      this.ring.visible = false;
      this.cone.visible = false;
    }
    if (drop) {
      this.zone.visible = true;
      const y = (drop.y ?? 0) + 0.07;
      this.zone.position.set(drop.x, y, drop.z);
      const circle = drop.shape === "circle";
      const w = drop.w;
      const d = circle ? drop.w : drop.d;
      if (circle !== (this.shape === "circle") || this.shape === "none") {
        this.zoneFill.geometry.dispose();
        this.zoneFill.geometry = circle ? new THREE.CircleGeometry(0.5, 32) : new THREE.PlaneGeometry(1, 1);
        this.shape = circle ? "circle" : "rect";
      }
      this.zoneFill.scale.set(w, d, 1);
      (this.zoneFill.material as THREE.MeshBasicMaterial).opacity = 0.2 + pulse * 0.2;
      const t = 0.35;
      const edges: [number, number, number, number][] = circle
        ? []
        : [
            [0, -d / 2, w, t],
            [0, d / 2, w, t],
            [-w / 2, 0, t, d],
            [w / 2, 0, t, d],
          ];
      this.zoneEdge.forEach((e, i) => {
        const spec = edges[i];
        e.visible = !!spec;
        if (spec) {
          e.position.set(spec[0], 0.01, spec[1]);
          e.scale.set(spec[2], spec[3], 1);
        }
      });
      const bw = circle ? w * 0.5 : Math.min(w, d) * 0.35;
      this.beam.scale.set(bw, 16, bw);
      this.beam.position.y = 8;
    } else {
      this.zone.visible = false;
    }
  }
}

const _v = new THREE.Vector3();

/** On-screen arrow and distance. On-screen targets get a label above them; off-screen ones an edge arrow. */
export class ObjectivePointer {
  private el: HTMLElement;
  private chev: HTMLElement;
  private txt: HTMLElement;

  constructor() {
    this.el = document.createElement("div");
    this.el.id = "obj-pointer";
    this.el.innerHTML = `<div class="chev"><svg viewBox="0 0 40 40"><path d="M20 36 L5 10 Q20 16 35 10 Z"/></svg></div><div class="txt"></div>`;
    document.body.append(this.el);
    this.chev = this.el.querySelector(".chev") as HTMLElement;
    this.txt = this.el.querySelector(".txt") as HTMLElement;
  }

  update(view: ObjectiveView | null, camera: THREE.PerspectiveCamera): void {
    if (!view || !view.target) {
      this.el.classList.remove("on");
      return;
    }
    const w = window.innerWidth;
    const h = window.innerHeight;
    const dist = Math.hypot(view.target.pos.x - view.player.x, view.target.pos.z - view.player.z);
    const pos = _v.copy(view.target.pos);
    pos.y += 2.6;
    pos.project(camera);
    let sx = (pos.x * 0.5 + 0.5) * w;
    let sy = (-pos.y * 0.5 + 0.5) * h;
    const behind = pos.z > 1;
    const padX = 96;
    const top = 130;
    const bottom = h - 210;
    let off = behind || sx < padX || sx > w - padX || sy < top || sy > bottom;
    let rot = 0;
    if (off) {
      let dx = sx - w / 2;
      let dy = sy - h / 2;
      if (behind) {
        dx = -dx;
        dy = -dy;
      }
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) dy = 1;
      const cx = w / 2;
      const cy = (top + bottom) / 2;
      const k = Math.min(
        (w / 2 - padX) / Math.max(1e-3, Math.abs(dx)),
        ((bottom - top) / 2) / Math.max(1e-3, Math.abs(dy)),
      );
      sx = cx + dx * k;
      sy = cy + dy * k;
      rot = Math.atan2(dy, dx) - Math.PI / 2 + Math.PI; // chevron points "down" by default
    }
    // Keep the label clear of the button stack on the right.
    if (sy > h - 340) sx = Math.min(sx, w - 230);
    // Keep the label off the left info column.
    const col = [...document.querySelectorAll<HTMLElement>(".hud-left, #port-hud .col, #interstate-hud .col")].find(
      (el) => el.getClientRects().length > 0,
    );
    if (col) {
      const r = col.getBoundingClientRect();
      if (sx < r.right + 70 && sy > r.top - 20 && sy < r.bottom + 20) {
        sy = r.bottom + 44;
        if (sy > bottom) sy = bottom;
      }
    }
    // Keep the label off the corner map.
    const map = document.getElementById("minimap");
    if (map?.classList.contains("on")) {
      const r = map.getBoundingClientRect();
      if (sx > r.left - 90 && sy > r.top - 60 && sy < r.bottom + 30) {
        sy = r.bottom + 50;
        if (sx > r.left - 90 && sx < r.left) sx = r.left - 90;
      }
    }
    this.el.className = `on ${view.target.kind === "drop" ? "drop" : ""}`;
    this.el.style.left = `${sx}px`;
    this.el.style.top = `${sy}px`;
    this.chev.style.transform = off ? `rotate(${rot}rad)` : "";
    this.chev.style.animation = off ? "none" : "";
    this.txt.textContent = dist < 3 ? view.target.label : `${view.target.label} · ${Math.round(dist)} m`;
  }

  hide(): void {
    this.el.classList.remove("on");
  }
}

/** Round heading-up map in the corner. Tap to fold it down to a small button. */
export class Minimap {
  private root: HTMLElement;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private acc = 0;
  private range = 46;

  constructor() {
    this.root = document.createElement("div");
    this.root.id = "minimap";
    this.root.innerHTML = `<button type="button" aria-label="Toggle map"><canvas width="168" height="168"></canvas><span class="fold-label">MAP</span><span class="tag">MAP</span></button>`;
    document.body.append(this.root);
    this.canvas = this.root.querySelector("canvas") as HTMLCanvasElement;
    const ctx = this.canvas.getContext("2d");
    if (!ctx) throw new Error("No 2d canvas");
    this.ctx = ctx;
    if (localStorage.getItem("cc-map-folded") === "1") this.root.classList.add("folded");
    this.root.querySelector("button")?.addEventListener("click", () => {
      this.root.classList.toggle("folded");
      localStorage.setItem("cc-map-folded", this.root.classList.contains("folded") ? "1" : "0");
    });
  }

  get folded(): boolean {
    return this.root.classList.contains("folded");
  }

  show(on: boolean): void {
    this.root.classList.toggle("on", on);
  }

  update(view: ObjectiveView | null, dt: number, time: number): void {
    if (!view) {
      this.show(false);
      return;
    }
    this.show(true);
    if (this.folded) return;
    this.acc += dt;
    if (this.acc < 0.066) return;
    this.acc = 0;
    this.draw(view, time);
  }

  private draw(view: ObjectiveView, time: number): void {
    const ctx = this.ctx;
    const size = this.canvas.width;
    const half = size / 2;
    const s = half / this.range;
    const { x: px, z: pz, heading } = view.player;
    const cos = Math.cos(heading);
    const sin = Math.sin(heading);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, size, size);
    ctx.save();
    ctx.beginPath();
    ctx.arc(half, half, half - 1, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = view.background;
    ctx.fillRect(0, 0, size, size);
    ctx.setTransform(-s * cos, -s * sin, s * sin, -s * cos, half, half);
    ctx.translate(-px, -pz);
    for (const r of view.features) {
      ctx.fillStyle = r.color;
      ctx.fillRect(r.x0, r.z0, r.x1 - r.x0, r.z1 - r.z0);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);

    const toMap = (x: number, z: number): { x: number; y: number; edge: boolean } => {
      const dx = x - px;
      const dz = z - pz;
      let mx = (-cos * dx + sin * dz) * s;
      let my = -(sin * dx + cos * dz) * s;
      const len = Math.hypot(mx, my);
      const lim = half - 9;
      let edge = false;
      if (len > lim) {
        mx *= lim / len;
        my *= lim / len;
        edge = true;
      }
      return { x: half + mx, y: half + my, edge };
    };

    const pulse = 0.5 + 0.5 * Math.sin(time * 5);
    if (view.drop) {
      const p = toMap(view.drop.x, view.drop.z);
      const rw = Math.max(8, view.drop.w * s);
      const rh = Math.max(8, (view.drop.shape === "circle" ? view.drop.w : view.drop.d) * s);
      ctx.fillStyle = `rgba(53,224,122,${0.35 + pulse * 0.3})`;
      ctx.strokeStyle = "#35e07a";
      ctx.lineWidth = 2;
      if (p.edge) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else {
        // Axis-aligned in world; the map rotates, so draw it as a rotated rect.
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(heading);
        ctx.fillRect(-rw / 2, -rh / 2, rw, rh);
        ctx.strokeRect(-rw / 2, -rh / 2, rw, rh);
        ctx.restore();
      }
    }
    for (const v of view.pickups) {
      const p = toMap(v.x, v.z);
      ctx.fillStyle = "#ffd21a";
      ctx.strokeStyle = "#1a1600";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.edge ? 2.5 : 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    if (view.focus) {
      const p = toMap(view.focus.x, view.focus.z);
      ctx.strokeStyle = "#ffd21a";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 6 + pulse * 3, 0, Math.PI * 2);
      ctx.stroke();
    }
    // Player: white arrow pointing up (the machine's heading).
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#111";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(half, half - 9);
    ctx.lineTo(half + 6.5, half + 7);
    ctx.lineTo(half, half + 3);
    ctx.lineTo(half - 6.5, half + 7);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = "rgba(243,234,212,0.5)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(half, half, half - 1, 0, Math.PI * 2);
    ctx.stroke();
  }
}
