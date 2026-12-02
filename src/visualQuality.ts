import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

/** Preserve original dimensions and pivots; bevel only substantial solid parts. */
export function solidGeometry(w: number, h: number, d: number): THREE.BoxGeometry {
  const smallest = Math.min(w,h,d);
  if (smallest < .17 || Math.max(w,h,d) > 25) return new THREE.BoxGeometry(w,h,d);
  return new RoundedBoxGeometry(w,h,d,1,Math.min(.15,smallest*.13));
}

let ripple: THREE.DataTexture | undefined;
/** Shared, tiny tileable normal map. No extra assets or render passes. */
export function waterSurface(material: THREE.MeshStandardMaterial): void {
  if (!ripple) {
    const size=64, data=new Uint8Array(size*size*4);
    const wave=(x:number,y:number)=>.6*Math.sin((x*3+y*2)*Math.PI*2/size)+.26*Math.sin((x*7-y*5)*Math.PI*2/size)+.18*Math.cos((x*2-y*9)*Math.PI*2/size);
    for(let y=0;y<size;y++) for(let x=0;x<size;x++){
      const n=new THREE.Vector3((wave(x-1,y)-wave(x+1,y))*.7,(wave(x,y-1)-wave(x,y+1))*.7,1).normalize();
      const i=(y*size+x)*4; data[i]=Math.round((n.x*.5+.5)*255);data[i+1]=Math.round((n.y*.5+.5)*255);data[i+2]=Math.round((n.z*.5+.5)*255);data[i+3]=255;
    }
    ripple=new THREE.DataTexture(data,size,size,THREE.RGBAFormat);
    ripple.wrapS=ripple.wrapT=THREE.RepeatWrapping;
    ripple.magFilter=THREE.LinearFilter; ripple.minFilter=THREE.LinearMipmapLinearFilter;
    ripple.generateMipmaps=true;ripple.repeat.set(9,15);ripple.needsUpdate=true;
  }
  material.normalMap=ripple;material.normalScale.set(.75,.75);
  material.roughness=.32;material.metalness=.08;material.needsUpdate=true;
}
export function animateWater(dt:number):void {
  if(ripple){ripple.offset.x=(ripple.offset.x+dt*.025)%1;ripple.offset.y=(ripple.offset.y+dt*.012)%1;}
}
