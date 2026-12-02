import * as THREE from "three";
import {
  C,
  blobShadow,
  box,
  clamp,
  cyl,
  glow,
  mat,
  pivot,
} from "./shared";

export type HeavyLiftHelicopter = THREE.Group & {
  fuselage: THREE.Group;
  mainRotor: THREE.Group;
  tailRotor: THREE.Group;
  slingHook: THREE.Group;
  slingCable: THREE.Mesh;
  spinRotors: (delta: number) => void;
  setHookLength: (length: number) => void;
  aimSling: (worldPoint: THREE.Vector3) => void;
};

function blade(length: number, width: number, material: THREE.Material): THREE.Mesh {
  const mesh = box(width, 0.06, length, material, 0, 0, length * 0.5);
  const tip = box(width * 1.05, 0.07, 0.35, mat(C.safety, 0.1, 0.45), 0, 0.01, length*.5-.16);
  mesh.add(tip);
  return mesh;
}

function ovalBody(w:number,h:number,d:number,material:THREE.Material,x:number,y:number,z:number):THREE.Mesh{
  const mesh=new THREE.Mesh(new THREE.SphereGeometry(1,16,10),material);
  mesh.scale.set(w/2,h/2,d/2);mesh.position.set(x,y,z);mesh.castShadow=true;mesh.receiveShadow=true;return mesh;
}
/** Heavy-lift utility helicopter with spinning rotors and a sling hook. */
export function createHeavyLiftHelicopter(): HeavyLiftHelicopter {
  const group = new THREE.Group() as HeavyLiftHelicopter;
  group.name = "heavyLiftHelicopter";

  const olive = mat(C.olive);
  const oliveDark = mat(C.oliveDark);
  const tan = mat(C.tan);
  const steel = mat(C.steel, 0.5, 0.45);
  const dark = mat(C.steelDark, 0.55, 0.4);
  const glass = mat(C.glass, 0.15, 0.15);
  glass.transparent = true;
  glass.opacity = 0.5;

  const fuselage = pivot("fuselage", 0, 2.2, 0);
  fuselage.add(ovalBody(2.3,1.85,7.6,olive,0,0,-.2));
  fuselage.add(box(2.03,1.22,4.2,olive,0,-.05,-.45));
  fuselage.add(box(2.0, 0.25, 6.6, tan, 0, -0.85, -0.2));
  fuselage.add(ovalBody(1.88,1.22,2.05,oliveDark,0,.12,3.15));
  fuselage.add(box(1.5, 0.7, 0.08, glass, 0, 0.2, 4.02));
  fuselage.add(box(0.08, 0.7, 1.2, glass, 0.82, 0.2, 3.3));
  fuselage.add(box(0.08, 0.7, 1.2, glass, -0.82, 0.2, 3.3));
  fuselage.add(box(0.18, 0.12, 0.14, glow(C.light, 0.8), 0.6, -0.3, 4.05));
  fuselage.add(box(0.18, 0.12, 0.14, glow(C.light, 0.8), -0.6, -0.3, 4.05));
  // Tail boom
  const tailBoom=cyl(.17,.43,5.2,12,olive,0,.2,-6);
  tailBoom.rotation.x=-Math.PI/2;fuselage.add(tailBoom);
  fuselage.add(box(2.25,.12,.65,oliveDark,0,.28,-7.1));
  for(const side of [-1,1]){
    fuselage.add(ovalBody(.67,.58,2.25,oliveDark,side*.65,.84,-.55));
    const exhaust=cyl(.15,.15,.32,12,dark,side*.65,.84,-1.65);exhaust.rotation.x=Math.PI/2;fuselage.add(exhaust);
    for(let i=0;i<2;i++)fuselage.add(box(.07,.43,.67,glass,side*1.06,.22,.8-i*.9));
    fuselage.add(box(.06,.065,.5,dark,side*1.04,-.3,.8));
    fuselage.add(ovalBody(.19,.17,.19,glow(side<0?0xff302a:0x28ff6b,1),side*1.15,.1,-.2));
  }
  fuselage.add(box(0.2, 0.08, 4.6, mat(C.safety), 0, 0.5, -6.0));
  fuselage.add(box(0.12, 1.4, 0.7, oliveDark, 0, 0.7, -8.4));
  group.add(fuselage);
  group.fuselage = fuselage;

  const hub = cyl(0.28, 0.28, 0.35, 8, dark, 0, 1.05, 0);
  fuselage.add(cyl(.44,.28,.15,14,steel,0,1.17,0));
  fuselage.add(hub);

  const mainRotor = pivot("mainRotor", 0, 1.28, 0);
  const bladeMat = mat(C.steelDark, 0.3, 0.6);
  for (let i = 0; i < 4; i++) {
    const arm = new THREE.Group();
    arm.rotation.y = (i / 4) * Math.PI * 2;
    arm.add(blade(7.2, 0.38, bladeMat));
    mainRotor.add(arm);
  }
  fuselage.add(mainRotor);
  group.mainRotor = mainRotor;

  const tailRotor = pivot("tailRotor", 0.45, 1.15, -8.45);
  for (let i = 0; i < 4; i++) {
    const arm = new THREE.Group();
    arm.rotation.x = (i / 4) * Math.PI * 2;
    const b = box(0.08, 0.18, 1.3, bladeMat, 0, 0, 0.65);
    b.add(box(0.09, 0.2, 0.16, mat(C.safety), 0, 0, .57));
    arm.add(b);
    tailRotor.add(arm);
  }
  fuselage.add(tailRotor);
  group.tailRotor = tailRotor;

  const cableMat = mat(C.steelLight, 0.7, 0.3);
  const slingCable = cyl(0.035, 0.035, 1, 6, cableMat, 0, 0, 0, "slingCable");
  slingCable.position.set(0, 0.9, 0);
  group.add(slingCable);
  group.slingCable = slingCable;

  const slingHook = pivot("slingHook", 0, 0.4, 0);
  slingHook.add(cyl(0.12, 0.12, 0.1, 8, mat(C.safety), 0, 0.2, 0));
  slingHook.add(cyl(0.08, 0.08, 0.25, 6, dark, 0, 0, 0));
  const hook = cyl(0.14, 0.14, 0.07, 10, steel, 0, -0.18, 0.04);
  hook.rotation.x = Math.PI / 2;
  slingHook.add(hook);
  group.add(slingHook);
  group.slingHook = slingHook;

  const landing = (x: number) => {
    const ski = box(0.18, 0.1, 5.5, dark, x, 0.2, 0);
    group.add(ski);
    group.add(cyl(0.05, 0.05, 1.1, 6, steel, x, 1.1, 1.4));
    group.add(cyl(0.05, 0.05, 1.1, 6, steel, x, 1.1, -1.6));
  };
  landing(1.1);
  landing(-1.1);

  group.spinRotors = (delta: number) => {
    mainRotor.rotation.y += delta * 14;
    tailRotor.rotation.x += delta * 22;
  };

  const slingUp = new THREE.Vector3(0, 1, 0);
  const slingFrom = new THREE.Vector3(0, 1.35, 0);
  const slingLocal = new THREE.Vector3();
  const slingDir = new THREE.Vector3();
  const slingOpp = new THREE.Vector3();

  group.setHookLength = (length: number) => {
    const len = clamp(length, 0.4, 9);
    slingCable.quaternion.identity();
    slingCable.scale.set(1, len, 1);
    slingCable.position.set(0, 1.35 - len * 0.5, 0);
    slingHook.quaternion.identity();
    slingHook.position.set(0, 1.35 - len - 0.15, 0);
  };

  /** Point the cable and hook at the swinging load so the generator stays on the hook. */
  group.aimSling = (worldPoint: THREE.Vector3) => {
    slingLocal.copy(worldPoint);
    group.worldToLocal(slingLocal);
    slingDir.copy(slingLocal).sub(slingFrom);
    const len = clamp(slingDir.length(), 0.4, 9);
    if (slingDir.lengthSq() < 1e-6) return;
    slingDir.multiplyScalar(1 / slingDir.length());
    slingCable.quaternion.setFromUnitVectors(slingUp, slingDir);
    slingCable.scale.set(1, len, 1);
    slingCable.position.copy(slingFrom).addScaledVector(slingDir, len * 0.5);
    slingHook.quaternion.setFromUnitVectors(slingUp, slingOpp.copy(slingDir).negate());
    slingHook.position.copy(slingFrom).addScaledVector(slingDir, len + 0.15);
  };
  group.setHookLength(1.6);

  const shadow = blobShadow(4.2, 14);
  shadow.position.y = 0.02;
  group.add(shadow);
  return group;
}
