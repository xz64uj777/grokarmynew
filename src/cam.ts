import * as THREE from "three";

export type CamView = "behind" | "front" | "side" | "top" | "hook";

/** Yaw is added to the machine's heading. PI sits behind it, 0 sits in front. */
const PRESET: Record<CamView, { yaw: number; pitch: number; dist: number }> = {
  behind: { yaw: Math.PI, pitch: 0.56, dist: 14.2 },
  front: { yaw: 0, pitch: 0.5, dist: 14.2 },
  side: { yaw: Math.PI / 2, pitch: 0.4, dist: 13.5 },
  top: { yaw: Math.PI, pitch: 1.18, dist: 20 },
  hook: { yaw: Math.PI * 0.55, pitch: 0.7, dist: 12 },
};

const ORDER: CamView[] = ["behind", "front", "side", "top", "hook"];
const _desired = new THREE.Vector3();

/** Follow camera with named views, plus orbit and zoom offsets on the active view. */
export class CamRig {
  view: CamView = "behind";
  private yaw = PRESET.behind.yaw;
  private pitch = PRESET.behind.pitch;
  private dist = PRESET.behind.dist;

  reset(): void {
    this.apply("behind");
  }

  cycle(allowHook: boolean): void {
    const views = allowHook ? ORDER : ORDER.filter((view) => view !== "hook");
    if (!views.includes(this.view)) {
      this.apply("behind");
      return;
    }
    const index = views.indexOf(this.view);
    this.apply(views[(index + 1) % views.length]);
  }

  /** Hook view only exists while a crane, helicopter, or dredger is the driven rig. */
  clampHook(allowHook: boolean): void {
    if (!allowHook && this.view === "hook") this.apply("behind");
  }

  orbit(dx: number, dy: number): void {
    this.yaw -= dx * 0.0055;
    this.pitch = THREE.MathUtils.clamp(this.pitch + dy * 0.0045, 0.12, 1.4);
  }

  zoom(scale: number): void {
    if (!Number.isFinite(scale) || scale <= 0) return;
    this.dist = THREE.MathUtils.clamp(this.dist / scale, 5, 36);
  }

  place(opts: {
    camera: THREE.PerspectiveCamera;
    pos: THREE.Vector3;
    look: THREE.Vector3;
    machineYaw: number;
    dt: number;
    span?: number;
    yawBias?: number;
    pitchBias?: number;
  }): void {
    const span = this.view === "hook" ? 1 : opts.span ?? 1;
    const dist = this.dist * span;
    const pitch = THREE.MathUtils.clamp(this.pitch + (opts.pitchBias ?? 0), 0.12, 1.42);
    const heading = opts.machineYaw + this.yaw + (opts.yawBias ?? 0);
    const flat = Math.cos(pitch);
    _desired.set(
      opts.look.x + Math.sin(heading) * dist * flat,
      opts.look.y + Math.sin(pitch) * dist,
      opts.look.z + Math.cos(heading) * dist * flat,
    );
    if (_desired.y < 0.75) _desired.y = 0.75;
    const blend = 1 - Math.exp(-8 * opts.dt);
    opts.pos.lerp(_desired, blend);
    opts.camera.position.copy(opts.pos);
    opts.camera.lookAt(opts.look);
  }

  private apply(view: CamView): void {
    this.view = view;
    const preset = PRESET[view];
    this.yaw = preset.yaw;
    this.pitch = preset.pitch;
    this.dist = preset.dist;
  }
}

/**
 * One-finger drag orbits and two-finger pinch zooms.
 * Pointers that start on sticks or buttons never reach this element, so driving stays put.
 */
export function bindCameraGestures(
  el: HTMLElement,
  onOrbit: (dx: number, dy: number) => void,
  onZoom: (scale: number) => void,
): void {
  const points = new Map<number, { x: number; y: number }>();
  const span = (): number => {
    const all = [...points.values()];
    if (all.length < 2) return 0;
    return Math.hypot(all[0].x - all[1].x, all[0].y - all[1].y);
  };

  el.addEventListener("pointerdown", (event) => {
    if (event.target !== el) return;
    points.set(event.pointerId, { x: event.clientX, y: event.clientY });
    el.setPointerCapture(event.pointerId);
  });

  el.addEventListener("pointermove", (event) => {
    const prev = points.get(event.pointerId);
    if (!prev) return;
    const next = { x: event.clientX, y: event.clientY };
    if (points.size >= 2) {
      const before = span();
      points.set(event.pointerId, next);
      const after = span();
      if (before > 16 && after > 16) {
        const scale = Math.min(1.25, Math.max(0.8, after / before));
        onZoom(scale);
      }
      return;
    }
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    if (dx * dx + dy * dy > 0.25) onOrbit(dx, dy);
    points.set(event.pointerId, next);
  });

  const end = (event: PointerEvent) => {
    points.delete(event.pointerId);
  };
  el.addEventListener("pointerup", end);
  el.addEventListener("pointercancel", end);
}
