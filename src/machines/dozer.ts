import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { grilleTexture, paintTexture } from "../textures";
import { C, blobShadow, clamp, glow, pivot } from "./shared";

export type HeavyDozer = THREE.Group & {
  chassis: THREE.Group;
  cab: THREE.Group;
  blade: THREE.Group;
  bladePitch: THREE.Group;
  bladeTilt: THREE.Group;
  leftTrack: THREE.Group;
  rightTrack: THREE.Group;
  setBladePitch: (radians: number) => void;
  setBladeTilt: (radians: number) => void;
};

function pbr(color: number, metalness: number, roughness: number, map?: THREE.Texture): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, metalness, roughness, map });
}

function shadowed<T extends THREE.Mesh>(m: T): T {
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

function rbox(w: number, h: number, d: number, material: THREE.Material, x = 0, y = 0, z = 0, r = 0.06): THREE.Mesh {
  const m = shadowed(new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.2, h / 2.2, d / 2.2)), material));
  m.position.set(x, y, z);
  return m;
}

function sbox(w: number, h: number, d: number, material: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const m = shadowed(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material));
  m.position.set(x, y, z);
  return m;
}

/** Cylinder lying along X (wheels) when axis is "x", along Z when "z", upright by default. */
function tube(
  r1: number,
  r2: number,
  len: number,
  segs: number,
  material: THREE.Material,
  axis: "x" | "y" | "z" = "y",
): THREE.Mesh {
  const g = new THREE.CylinderGeometry(r1, r2, len, segs);
  if (axis === "x") g.rotateZ(Math.PI / 2);
  if (axis === "z") g.rotateX(Math.PI / 2);
  return shadowed(new THREE.Mesh(g, material));
}

/** Side-profile polygon (z forward, y up) extruded across X. */
function profileSolid(points: [number, number][], width: number, material: THREE.Material): THREE.Mesh {
  const shape = new THREE.Shape();
  // Shape x becomes world -Z after rotateY(+90°), so flip it to keep +Z forward.
  shape.moveTo(-points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) shape.lineTo(-points[i][0], points[i][1]);
  const g = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: true, bevelSize: 0.04, bevelThickness: 0.04, bevelSegments: 1 });
  g.translate(0, 0, -width / 2);
  g.rotateY(Math.PI / 2);
  return shadowed(new THREE.Mesh(g, material));
}

/** One track: linked shoes on an oval path, drive sprocket, idler, road wheels, frame. */
function buildTrack(name: string, steel: THREE.Material, dark: THREE.Material, paint: THREE.Material): THREE.Group {
  const g = pivot(name);
  const R = 0.52;
  const cy = 0.6;
  const zr = -1.85;
  const zf = 1.95;
  const straight = zf - zr;
  const perimeter = 2 * straight + 2 * Math.PI * R;
  const count = 62;

  const shoe = mergeGeometries([
    new THREE.BoxGeometry(0.72, 0.05, 0.15),
    new THREE.BoxGeometry(0.72, 0.06, 0.035).translate(0, -0.05, 0.03),
  ]);
  const links = new THREE.InstancedMesh(shoe, dark, count);
  links.castShadow = true;
  links.receiveShadow = true;
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const p = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);
  for (let i = 0; i < count; i++) {
    let s = (i / count) * perimeter;
    let z: number;
    let y: number;
    let ang: number; // rotation about X
    if (s < straight) {
      z = zr + s;
      y = cy - R;
      ang = 0;
    } else if ((s -= straight) < Math.PI * R) {
      const a = s / R;
      z = zf + Math.sin(a) * R;
      y = cy - Math.cos(a) * R;
      ang = -a;
    } else if ((s -= Math.PI * R) < straight) {
      z = zf - s;
      y = cy + R;
      ang = -Math.PI;
    } else {
      s -= straight;
      const a = s / R;
      z = zr - Math.sin(a) * R;
      y = cy + Math.cos(a) * R;
      ang = -Math.PI - a;
    }
    p.set(0, y, z);
    q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), ang);
    m.compose(p, q, one);
    links.setMatrixAt(i, m);
  }
  g.add(links);

  // Track frame beam hidden inside the loop, plus outer guard plate.
  g.add(sbox(0.3, 0.3, 3.7, paint, 0, cy, 0.05));
  g.add(sbox(0.06, 0.22, 3.9, steel, 0.36, cy + 0.2, 0.05));
  g.add(sbox(0.06, 0.22, 3.9, steel, -0.36, cy + 0.2, 0.05));

  // Sprocket (rear, with teeth) and idler (front).
  const sprocket = tube(R * 0.82, R * 0.82, 0.5, 14, steel, "x");
  sprocket.position.set(0, cy, zr);
  const idler = tube(R * 0.86, R * 0.86, 0.5, 18, steel, "x");
  idler.position.set(0, cy, zf);
  g.add(sprocket, idler);
  for (const z of [zr, zf]) {
    const hub = tube(0.2, 0.2, 0.8, 10, paint, "x");
    hub.position.set(0, cy, z);
    g.add(hub);
  }
  for (let i = 0; i < 5; i++) {
    const w = tube(0.27, 0.27, 0.46, 12, steel, "x");
    w.position.set(0, 0.36, -1.1 + i * 0.55);
    g.add(w);
    const hub = tube(0.1, 0.1, 0.64, 8, paint, "x");
    hub.position.copy(w.position);
    g.add(hub);
  }
  for (let i = 0; i < 2; i++) {
    const r = tube(0.12, 0.12, 0.4, 8, steel, "x");
    r.position.set(0, cy + R - 0.12, -0.5 + i * 1.0);
    g.add(r);
  }
  return g;
}

/** Heavy dozer with a pitch-and-tilt blade. Local +Z is forward. */
export function createHeavyDozer(): HeavyDozer {
  const group = new THREE.Group() as HeavyDozer;
  group.name = "heavyDozer";

  const grain = paintTexture();
  const olive = pbr(C.olive, 0.3, 0.5, grain);
  const oliveDark = pbr(C.oliveDark, 0.3, 0.55, grain);
  const safety = pbr(C.safety, 0.25, 0.42, grain);
  const steel = pbr(C.steelLight, 0.85, 0.36);
  const steelDark = pbr(C.steelDark, 0.75, 0.45);
  const chrome = pbr(0xdfe3e6, 1, 0.14);
  const rubber = pbr(0x1b1c1d, 0.15, 0.85);
  const shoes = pbr(0x2b2a27, 0.7, 0.55);
  const grille = pbr(0xffffff, 0.6, 0.45, grilleTexture());
  const glass = new THREE.MeshStandardMaterial({
    color: 0xa6cdd8,
    metalness: 0.1,
    roughness: 0.06,
    transparent: true,
    opacity: 0.38,
    depthWrite: false,
  });
  const blademat = pbr(0x585d62, 0.8, 0.4);
  const edge = pbr(0x25282b, 0.85, 0.35);

  // ---- Chassis and engine hood
  const chassis = pivot("chassis", 0, 1.05, -0.15);
  chassis.add(rbox(2.3, 0.7, 4.5, oliveDark, 0, -0.05, 0));
  const hood = profileSolid(
    [[-0.1, 0.3], [1.9, 0.3], [2.0, 0.55], [1.95, 0.9], [1.35, 1.05], [-0.1, 1.1]],
    1.5,
    olive,
  );
  hood.position.set(0, 0.0, 0.05);
  chassis.add(hood);
  const gr = sbox(1.3, 0.62, 0.05, grille, 0, 0.62, 2.07);
  chassis.add(gr);
  // Rear housing and counterweight
  chassis.add(rbox(2.0, 1.15, 0.7, olive, 0, 0.55, -2.0));
  chassis.add(rbox(1.7, 0.4, 0.5, steelDark, 0, 0.2, -2.45));
  // Fenders over each track
  chassis.add(rbox(0.85, 0.12, 4.0, safety, 1.5, 0.52, -0.1, 0.04));
  chassis.add(rbox(0.85, 0.12, 4.0, safety, -1.5, 0.52, -0.1, 0.04));
  // Side access panels with vents
  for (const sx of [-1, 1]) {
    chassis.add(sbox(0.04, 0.5, 1.5, steelDark, sx * 0.77, 0.6, 1.0));
  }
  // Fuel cap + steps
  const cap = tube(0.12, 0.12, 0.08, 10, chrome);
  cap.position.set(-0.55, 1.12, -0.05);
  chassis.add(cap);
  chassis.add(sbox(0.5, 0.06, 0.34, steel, 1.25, -0.2, -0.65));
  group.add(chassis);
  group.chassis = chassis;

  // ---- Cab (ROPS frame + glass)
  const cab = pivot("cab", 0, 2.15, -0.85);
  cab.add(sbox(1.7, 0.1, 1.7, steelDark, 0, -0.78, 0));
  for (const sx of [-0.82, 0.82]) {
    for (const sz of [-0.8, 0.8]) {
      const post = tube(0.06, 0.06, 1.7, 8, olive);
      post.position.set(sx, 0.07, sz);
      cab.add(post);
    }
  }
  cab.add(rbox(1.98, 0.12, 1.98, oliveDark, 0, 0.94, 0, 0.05));
  // Beams between posts
  cab.add(sbox(1.64, 0.08, 0.08, olive, 0, 0.8, 0.8));
  cab.add(sbox(1.64, 0.08, 0.08, olive, 0, 0.8, -0.8));
  cab.add(sbox(1.6, 0.6, 0.04, glass, 0, 0.3, 0.8));
  cab.add(sbox(1.6, 0.6, 0.04, glass, 0, 0.3, -0.8));
  cab.add(sbox(0.04, 0.6, 1.56, glass, 0.82, 0.3, 0));
  cab.add(sbox(0.04, 0.6, 1.56, glass, -0.82, 0.3, 0));
  // Interior
  cab.add(rbox(0.7, 0.2, 0.7, rubber, 0, -0.5, -0.2, 0.05));
  cab.add(rbox(0.7, 0.7, 0.14, rubber, 0, -0.1, -0.58, 0.05));
  cab.add(sbox(0.5, 0.35, 0.2, steelDark, 0, -0.55, 0.5));
  for (const sx of [-0.28, 0.28]) {
    const lever = tube(0.025, 0.025, 0.5, 6, steel);
    lever.position.set(sx, -0.25, 0.35);
    lever.rotation.x = -0.35;
    cab.add(lever);
  }
  // Roof work lights
  for (const sx of [-0.65, 0.65]) {
    cab.add(sbox(0.3, 0.12, 0.14, glow(C.light, 0.9), sx, 1.06, 0.88));
  }
  group.add(cab);
  group.cab = cab;

  // ---- Exhaust stack with heat-shield ring and rain flap
  const stack = tube(0.09, 0.11, 1.3, 10, steelDark);
  stack.position.set(0.55, 2.45, 1.05);
  group.add(stack);
  const band = tube(0.15, 0.15, 0.22, 10, steel);
  band.position.set(0.55, 2.0, 1.05);
  group.add(band);
  const flap = tube(0.13, 0.13, 0.03, 10, steelDark);
  flap.position.set(0.55, 3.14, 1.05);
  flap.rotation.x = -0.5;
  group.add(flap);

  // ---- Headlights
  for (const sx of [-0.62, 0.62]) {
    group.add(sbox(0.3, 0.2, 0.12, glow(C.light, 1.0), sx, 1.45, 2.15));
    group.add(sbox(0.34, 0.24, 0.05, steelDark, sx, 1.45, 2.1));
  }

  // ---- Tracks
  const leftTrack = buildTrack("leftTrack", steel, shoes, olive);
  leftTrack.position.set(-1.55, 0, -0.2);
  const rightTrack = buildTrack("rightTrack", steel, shoes, olive);
  rightTrack.position.set(1.55, 0, -0.2);
  group.add(leftTrack, rightTrack);
  group.leftTrack = leftTrack;
  group.rightTrack = rightTrack;

  // ---- Blade assembly (pivots unchanged so push logic still lines up)
  const bladePitch = pivot("bladePitch", 0, 1.15, 2.15);
  for (const sx of [-1.15, 1.15]) {
    bladePitch.add(rbox(0.2, 0.26, 2.3, olive, sx, 0, 0.75, 0.05));
    const barrel = tube(0.1, 0.1, 0.9, 10, olive);
    barrel.position.set(sx * 0.6, 0.55, 0.15);
    barrel.rotation.x = 0.7;
    bladePitch.add(barrel);
    const rod = tube(0.05, 0.05, 0.9, 8, chrome);
    rod.position.set(sx * 0.6, 0.85, 0.65);
    rod.rotation.x = 0.7;
    bladePitch.add(rod);
  }

  const bladeTilt = pivot("bladeTilt", 0, 0, 1.85);
  const blade = pivot("blade");
  // Curved moldboard: bottom edge forward, top lip curled forward.
  const front: [number, number][] = [
    [0.22, -0.7], [0.12, -0.38], [0.03, 0.0], [0.0, 0.4], [0.06, 0.72], [0.2, 0.98],
  ];
  const back = front.map(([z, y]): [number, number] => [z - 0.13, y]).reverse();
  const board = profileSolid([...front, ...back], 3.3, blademat);
  blade.add(board);
  const cutting = sbox(3.4, 0.14, 0.2, edge, 0, -0.66, 0.16);
  blade.add(cutting);
  for (const sx of [-1.68, 1.68]) {
    blade.add(sbox(0.1, 1.5, 0.5, blademat, sx, 0.15, -0.02));
    blade.add(sbox(0.12, 0.16, 0.26, edge, sx, -0.68, 0.14));
  }
  blade.add(sbox(3.0, 0.1, 0.12, safety, 0, 0.9, 0.05));
  // Back reinforcing ribs
  for (const sx of [-1.0, 0, 1.0]) {
    blade.add(sbox(0.1, 1.3, 0.2, steelDark, sx, 0.15, -0.22));
  }
  // Tilt ram (one side)
  const tiltBarrel = tube(0.07, 0.07, 0.9, 8, olive);
  tiltBarrel.position.set(-0.95, 0.75, -0.3);
  tiltBarrel.rotation.set(0.1, 0, 0.6);
  blade.add(tiltBarrel);
  bladeTilt.add(blade);
  bladePitch.add(bladeTilt);
  group.add(bladePitch);

  group.bladePitch = bladePitch;
  group.bladeTilt = bladeTilt;
  group.blade = blade;

  const shadow = blobShadow(4.4, 6.2);
  (shadow.material as THREE.MeshBasicMaterial).opacity = 0.2;
  group.add(shadow);

  group.setBladePitch = (radians: number) => {
    bladePitch.rotation.x = clamp(radians, -0.45, 0.55);
  };
  group.setBladeTilt = (radians: number) => {
    bladeTilt.rotation.z = clamp(radians, -0.35, 0.35);
  };

  return group;
}
