import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

/**
 * Small procedural canvas textures (no image files to download).
 * Each one is built once and shared, so the phone only pays for it one time.
 */

const cache = new Map<string, THREE.CanvasTexture>();

function hash(x: number, y: number, seed: number): number {
  let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Tileable value noise, 0..1. */
function noise(x: number, y: number, period: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const w = (v: number) => ((v % period) + period) % period;
  const a = hash(w(xi), w(yi), seed);
  const b = hash(w(xi + 1), w(yi), seed);
  const c = hash(w(xi), w(yi + 1), seed);
  const d = hash(w(xi + 1), w(yi + 1), seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

function fbm(u: number, v: number, base: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let period = base;
  for (let i = 0; i < octaves; i++) {
    sum += noise(u * period, v * period, period, seed + i * 17) * amp;
    norm += amp;
    amp *= 0.5;
    period *= 2;
  }
  return sum / norm;
}

type Rgb = [number, number, number];

function mix(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function paint(
  key: string,
  size: number,
  fn: (u: number, v: number) => Rgb,
  after?: (ctx: CanvasRenderingContext2D, size: number) => void,
  repeat = true,
): THREE.CanvasTexture {
  const hit = cache.get(key);
  if (hit) return hit;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("No 2d canvas");
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [r, g, b] = fn(x / size, y / size);
      const i = (y * size + x) * 4;
      img.data[i] = Math.max(0, Math.min(255, r));
      img.data[i + 1] = Math.max(0, Math.min(255, g));
      img.data[i + 2] = Math.max(0, Math.min(255, b));
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  after?.(ctx, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  if (repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  }
  tex.anisotropy = 4;
  tex.generateMipmaps = true;
  cache.set(key, tex);
  return tex;
}

/** Dry packed dirt with a few pebbles. */
export function dirtTexture(): THREE.CanvasTexture {
  return paint(
    "dirt",
    256,
    (u, v) => {
      const n = fbm(u, v, 4, 5, 3);
      const patch = fbm(u, v, 2, 3, 11);
      const dry: Rgb = [138, 118, 78];
      const dark: Rgb = [92, 78, 50];
      const grass: Rgb = [104, 112, 62];
      const base = mix(dark, dry, n);
      return mix(base, grass, Math.max(0, patch - 0.5) * 1.3);
    },
    (ctx, s) => {
      for (let i = 0; i < 160; i++) {
        const x = hash(i, 1, 5) * s;
        const y = hash(i, 2, 5) * s;
        const r = 0.8 + hash(i, 3, 5) * 1.8;
        ctx.fillStyle = hash(i, 4, 5) > 0.5 ? "rgba(190,170,125,0.55)" : "rgba(60,50,35,0.5)";
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    },
  );
}

/** Wet mud with tyre-track ruts running along V. */
export function mudTexture(): THREE.CanvasTexture {
  return paint(
    "mud",
    256,
    (u, v) => {
      const n = fbm(u, v, 4, 5, 21);
      const rut = Math.pow(Math.abs(Math.sin(u * Math.PI * 4 + fbm(u, v, 3, 2, 8) * 2)), 3);
      const wet: Rgb = [66, 52, 36];
      const dry: Rgb = [118, 94, 62];
      const c = mix(wet, dry, n * 0.85);
      return mix(c, [48, 38, 28], rut * 0.35);
    },
    (ctx, s) => {
      ctx.globalAlpha = 0.35;
      for (let i = 0; i < 14; i++) {
        const x = hash(i, 7, 9) * s;
        const y = hash(i, 8, 9) * s;
        const grad = ctx.createRadialGradient(x, y, 1, x, y, 14 + hash(i, 9, 9) * 16);
        grad.addColorStop(0, "rgba(120,140,150,0.8)");
        grad.addColorStop(1, "rgba(120,140,150,0)");
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, s, s);
      }
      ctx.globalAlpha = 1;
    },
  );
}

/** Grey speckled concrete for barriers. */
export function concreteTexture(): THREE.CanvasTexture {
  return paint("concrete", 128, (u, v) => {
    const n = fbm(u, v, 8, 4, 31);
    const speck = hash(Math.floor(u * 128), Math.floor(v * 128), 3) > 0.93 ? -26 : 0;
    const g = 156 + (n - 0.5) * 60 + speck;
    return [g, g - 2, g - 8];
  });
}

/** Gritty rock face for rip-rap. */
export function rockTexture(): THREE.CanvasTexture {
  return paint("rock", 128, (u, v) => {
    const n = fbm(u, v, 6, 4, 41);
    const c = mix([128, 108, 70], [214, 192, 128], n);
    const speck = hash(Math.floor(u * 128), Math.floor(v * 128), 6) > 0.9 ? 0.8 : 1;
    return [c[0] * speck, c[1] * speck, c[2] * speck];
  });
}

/** Worn machine paint: white-ish grain so the colour on the material still shows. */
export function paintTexture(): THREE.CanvasTexture {
  return paint(
    "machine-paint",
    128,
    (u, v) => {
      const n = fbm(u, v, 6, 4, 51);
      const dirt = fbm(u, v, 3, 3, 52);
      const g = 232 - dirt * 70 + (n - 0.5) * 34;
      return [g, g * 0.99, g * 0.95];
    },
    (ctx, s) => {
      ctx.strokeStyle = "rgba(255,255,255,0.18)";
      ctx.lineWidth = 1;
      for (let i = 0; i < 26; i++) {
        const x = hash(i, 11, 7) * s;
        const y = hash(i, 12, 7) * s;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + (hash(i, 13, 7) - 0.5) * 24, y + (hash(i, 14, 7) - 0.5) * 24);
        ctx.stroke();
      }
    },
  );
}

/** Radiator grille: dark slots on steel. */
export function grilleTexture(): THREE.CanvasTexture {
  return paint(
    "grille",
    64,
    () => [74, 78, 82],
    (ctx, s) => {
      ctx.fillStyle = "#101214";
      for (let i = 0; i < 9; i++) ctx.fillRect(4, 4 + i * 7, s - 8, 3.5);
    },
    false,
  );
}

/** Soft sky gradient for the background. */
export function skyTexture(top: string, mid: string, bottom: string): THREE.CanvasTexture {
  const key = `sky-${top}-${mid}-${bottom}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const canvas = document.createElement("canvas");
  canvas.width = 8;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("No 2d canvas");
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, top);
  grad.addColorStop(0.55, mid);
  grad.addColorStop(1, bottom);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 8, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  cache.set(key, tex);
  return tex;
}

let env: THREE.Texture | null = null;

/** Studio-style reflection map so the metal and paint have something to reflect. Built once. */
export function environmentFor(renderer: THREE.WebGLRenderer): THREE.Texture {
  if (env) return env;
  const pmrem = new THREE.PMREMGenerator(renderer);
  env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();
  return env;
}
