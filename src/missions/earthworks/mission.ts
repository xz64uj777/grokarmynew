import type { MachineSound, MachineKind } from "../../audio";
import * as THREE from "three";
import { solidGeometry, waterSurface, groundSurface } from "../../visualQuality";
import { CamRig, type CamView } from "../../cam";
import type { Input } from "../../input";
import type { HudState, EndReport } from "../../game";
import { createHeavyDozer, createTrackedExcavator, createDewateringPump } from "../../machines";

export type EarthJob = "dam" | "mountain";
const clamp = (n: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi,n));
const v = (x:number,z:number) => new THREE.Vector3(x,0,z);
const near = (a:THREE.Vector3,b:THREE.Vector3,r=6) => Math.hypot(a.x-b.x,a.z-b.z)<r;
function block(w:number,h:number,d:number,color:number,x=0,y=0,z=0) {
  const m=new THREE.Mesh(solidGeometry(w,h,d),new THREE.MeshStandardMaterial({color,roughness:.88}));
  m.position.set(x,y,z); m.castShadow=true; m.receiveShadow=true; return m;
}
function rock(w:number,h:number,d:number,color:number,x:number,y:number,z:number,seed:number) {
  const geo=new THREE.IcosahedronGeometry(1,1);
  const p=geo.getAttribute("position");
  for(let i=0;i<p.count;i++){
    const a=p.getX(i),b=p.getY(i),c=p.getZ(i);
    const k=1+.13*Math.sin(a*12+b*9+c*7+seed);
    p.setXYZ(i,a*k*w/2,b*k*h/2,c*k*d/2);
  }
  geo.computeVertexNormals();
  const mesh=new THREE.Mesh(geo,new THREE.MeshStandardMaterial({color,roughness:1,flatShading:true}));
  mesh.position.set(x,y,z);mesh.rotation.y=seed*.73;mesh.castShadow=true;mesh.receiveShadow=true;return mesh;
}
function truckModel() {
  const g=new THREE.Group();
  g.add(block(2.5,.65,5.8,0x343a2a,0,.85),block(2.45,1.8,1.8,0x78844d,0,2,1.8),
    block(2.2,.65,.08,0x65828c,0,2.45,2.74));
  g.add(block(2.45,.5,.9,0x687446,0,1.55,3.02),block(1.65,.37,.075,0x343a39,0,1.63,3.49),
    block(2.62,.19,.25,0x454947,0,1.05,3.42));
  for(const side of [-1,1]){
    g.add(block(.07,.75,1.22,0x43565b,side*1.235,2.43,1.78),
      block(.38,.12,.35,0x333b35,side*1.35,1.15,1.6),
      block(.28,.22,.08,0xffedbd,side*.98,1.56,3.5),
      block(.28,.16,.07,0xaf3020,side*.97,1.13,-2.94));
  }
  const bed=new THREE.Group(); bed.position.set(0,1.25,-2.6);
  bed.add(block(2.65,.18,3.5,0x9b916c,0,0,1.75),
    block(.16,.9,3.5,0x7a775c,-1.25,.5,1.75),block(.16,.9,3.5,0x7a775c,1.25,.5,1.75),
    block(2.5,.9,.15,0x7a775c,0,.5,3.4),block(2.5,.65,.15,0x7a775c,0,.35,.08));
  for(const side of [-1,1])for(let i=0;i<4;i++)bed.add(block(.13,.72,.13,0x6c6d57,side*1.36,.51,.4+i*.82));
  const load=rock(2.45,.85,3.3,0x967551,0,.46,1.75,3); bed.add(load); load.visible=false;
  g.add(bed);
  for(const z of [1.8,-.9,-2]) for(const x of [-1.28,1.28]) {
    const wheel=new THREE.Mesh(new THREE.CylinderGeometry(.62,.62,.42,14),new THREE.MeshStandardMaterial({color:0x25282a}));
    wheel.rotation.z=Math.PI/2; wheel.position.set(x,.62,z); g.add(wheel);
    const hub=new THREE.Mesh(new THREE.CylinderGeometry(.29,.29,.45,16),new THREE.MeshStandardMaterial({color:0x85857d,metalness:.5,roughness:.55}));
    hub.rotation.z=Math.PI/2;hub.position.copy(wheel.position);g.add(hub);
  }
  return {g,bed,load};
}
function zone(scene:THREE.Scene,p:THREE.Vector3,color:number,label:string) {
  const ring=new THREE.Mesh(new THREE.RingGeometry(4.6,4.9,48),new THREE.MeshBasicMaterial({color,side:THREE.DoubleSide}));
  ring.rotation.x=-Math.PI/2; ring.position.set(p.x,.06,p.z); scene.add(ring);
  const canvas=document.createElement("canvas"); canvas.width=512;canvas.height=100;
  const ctx=canvas.getContext("2d")!;
  ctx.fillStyle="#182014";ctx.fillRect(0,0,512,100);ctx.fillStyle="#ffffff";ctx.font="bold 46px sans-serif";ctx.textAlign="center";ctx.textBaseline="middle";ctx.fillText(label,256,50);
  const texture=new THREE.CanvasTexture(canvas);
  const sprite=new THREE.Sprite(new THREE.SpriteMaterial({map:texture,depthTest:false}));
  sprite.position.set(p.x,3.5,p.z);sprite.scale.set(7,1.35,1);scene.add(sprite);return {ring,sprite,texture};
}
export class EarthworksMission {
  readonly hud:HudState;
  readonly lookPoint=new THREE.Vector3();
  onEnd:((r:Omit<EndReport,"mission">)=>void)|null=null;
  private cam=new CamRig();
  private camPos=new THREE.Vector3(0,13,-20);
  private dozer=createHeavyDozer();
  private excavator=createTrackedExcavator();
  private truck=truckModel();
  private pump=createDewateringPump();
  private machines:THREE.Group[];
  private active=0;
  private speed=0;
  private blade=.15;
  private boom=-.55;
  private slew=0;
  private stick=.85;
  private bedTilt=0;
  private dumpPhase: "idle" | "raise" | "hold" | "lower" = "idle";
  private dumpHold=0;
  private loaded=false;
  private dumped=0;
  private dug=0;
  private graded=0;
  private elapsed=0;
  private waterLevel=.18;
  private pumping=false;
  private finished=false;
  private water:THREE.Mesh;
  private digBlocks:THREE.Mesh[]=[];
  private fillBlocks:THREE.Mesh[]=[];
  private textures:THREE.Texture[]=[];
  private digZone=v(-15,12);
  private fillZone=v(15,12);
  private stockZone=v(-16,-13);
  private pumpZone=v(16,-13);
  constructor(scene:THREE.Scene,private camera:THREE.PerspectiveCamera,private job:EarthJob) {
    const dam=job==="dam";
    this.machines=[this.excavator,this.dozer,this.truck.g,...(dam?[this.pump]:[])];
    this.hud={title:dam?"Mission 5 · Dam Failure":"Mission 6 · Mountain Pass Rescue",
      objective:"",hint:"Switch equipment at any time. Follow the named work zones.",action:"Work",swap:"",showAction:true,rightStick:"crane",
      meters:[{label:dam?"Diversion channel":"Landslide cleared",value:0},{label:dam?"Rock delivered":"Debris hauled",value:0},{label:dam?"Embankment":"Slope graded",value:0},{label:dam?"Flood risk":"Time remaining",value:0}]};
    const ground=block(100,.5,100,dam?0x8b865d:0x777d59,0,-.28,0);groundSurface(ground.material);scene.add(ground);
    scene.add(block(8,.035,90,0x777773,0,.015,0));
    for(let i=-42;i<45;i+=8) {
      scene.add(block(.15,.04,3,0xd5cc9c,0,.055,i));
      for(const side of [-1,1]) {
        const hill=rock(13,dam?4:12,15,dam?0x80775a:0x6a7054,side*46,dam?1.3:3.2,i,i+side);
        hill.rotation.y=.12*Math.sin(i);scene.add(hill);
      }
    }
    if(dam) {
      scene.add(block(34,4,4,0x92958c,-20,2,31),block(18,4,4,0x92958c,25,2,31));
      scene.add(block(80,.15,12,0x407b91,0,.02,39));
    } else {
      for(let i=0;i<12;i++) scene.add(rock(8,8+i%4,10,0x827b66,-35+i*5,3,35,i));
    }
    this.water=new THREE.Mesh(new THREE.PlaneGeometry(32,28),new THREE.MeshStandardMaterial({color:0x427f9b,transparent:true,opacity:.57,roughness:.4,depthWrite:false}));
    waterSurface(this.water.material as THREE.MeshStandardMaterial);
    this.water.rotation.x=-Math.PI/2;this.water.position.set(0,.12,21);this.water.visible=dam;scene.add(this.water);
    const specs:[THREE.Vector3,number,string][]=[
      [this.digZone,0xf2a33c,dam?"DIG CHANNEL":"CLEAR SLIDE"],
      [this.fillZone,0x8ce55c,dam?"BUILD BERM":"GRADE SLOPE"],
      [this.stockZone,0x70c7ff,dam?"LOAD ROCK":"LOAD DEBRIS"],
      [this.pumpZone,0x70c7ff,dam?"START PUMP":"DEBRIS DUMP"]];
    for(const [p,c,label] of specs) this.textures.push(zone(scene,p,c,label).texture);
    for(let i=0;i<12;i++){
      const b=rock(1.9,.9+(i%3)*.3,1.8,0x9b7c52,this.digZone.x+(i%4-1.5)*2,.45,this.digZone.z+(Math.floor(i/4)-1)*2,i);
      b.rotation.y=i*.3;this.digBlocks.push(b);scene.add(b);
    }
    const depositZone=dam?this.fillZone:this.pumpZone;
    for(let i=0;i<6;i++){
      const b=rock(2.1,1,2.7,0x96876b,depositZone.x+(i%3-1)*2,.36,depositZone.z+(Math.floor(i/3)-.5)*2.5,i+20);
      b.visible=false;this.fillBlocks.push(b);scene.add(b);
    }
    this.excavator.position.set(-8,0,1);this.dozer.position.set(8,0,1);this.truck.g.position.set(-8,0,-11);
    this.pump.position.copy(this.pumpZone); this.pump.setRunning(false);
    this.excavator.setAttachment("bucket");this.excavator.setBoom(this.boom);this.excavator.setStick(this.stick);
    scene.add(...this.machines);
    this.refresh();
    this.lookPoint.copy(this.excavator.position);this.lookPoint.y=1.5;
    this.camera.position.copy(this.camPos);this.camera.lookAt(this.lookPoint);
  }
  cycleCam(){this.cam.cycle(this.active===0);}
  orbitCam(dx:number,dy:number){this.cam.orbit(dx,dy);}
  zoomCam(scale:number){this.cam.zoom(scale);}
  camLabel():CamView{return this.cam.view;}
  soundState(input:Input):MachineSound {
    const kinds:MachineKind[]=["excavator","dozer","truck","pump"];
    const work=Math.max(Math.hypot(input.right.x,input.right.y),input.stickIn||input.stickOut||input.actionHeld?1:0,this.active===2&&this.dumpPhase!=="idle"?1:0);
    return {kind:kinds[this.active],drive:this.active===3?0:Math.max(Math.abs(this.speed)/9,Math.hypot(input.left.x,input.left.y)),work,running:this.active!==3||this.pumping};
  }
  dispose(){for(const t of this.textures)t.dispose();}
  update(input:Input,dt:number){
    if(this.finished)return;
    this.elapsed+=dt;
    if(input.switchPressed){this.active=(this.active+1)%this.machines.length;this.speed=0;this.cam.clampHook(this.active===0);}
    const rig=this.machines[this.active];
    if(this.active!==3){
      const target=this.active===2&&this.dumpPhase!=="idle"?0:input.left.y*(this.active===2?(this.loaded?6.6:9):5.2);
      this.speed+=(target-this.speed)*Math.min(1,dt*(Math.abs(target)>0?3:7));
      if(this.active!==2||this.dumpPhase==="idle")rig.rotation.y+=input.left.x*dt*(this.active===2?1.5:1.9)*(this.active===2 && this.loaded ? .78 : 1);
      rig.position.x=clamp(rig.position.x+Math.sin(rig.rotation.y)*this.speed*dt,-38,38);
      rig.position.z=clamp(rig.position.z+Math.cos(rig.rotation.y)*this.speed*dt,-36,36);
    }
    if(this.active===0){
      this.boom=clamp(this.boom+input.right.y*dt*.7,-1.15,.35);
      this.slew+=input.right.x*dt;
      this.stick=clamp(this.stick+((input.stickOut?1:0)-(input.stickIn?1:0))*dt,.1,1.8);
      this.excavator.setBoom(this.boom);this.excavator.setSlew(this.slew);this.excavator.setStick(this.stick);
      if(input.actionHeld&&near(rig.position,this.digZone)&&this.dug<1){this.dug=clamp(this.dug+dt/12);this.digBlocks.forEach((b,i)=>b.visible=i>=Math.floor(this.dug*12));}
    } else if(this.active===1){
      this.blade=clamp(this.blade+input.right.y*dt*.65,-.35,.4);
      this.dozer.setBladePitch(this.blade);this.dozer.setBladeTilt(input.right.x*.2);
      if(near(rig.position,this.fillZone)&&this.dumped>0&&this.blade<.08&&Math.abs(this.speed)>.35)
        this.graded=clamp(this.graded+dt/12,0,this.dumped/3);
    } else if(this.active===2&&input.actionPressed&&this.dumpPhase==="idle"){
      if(!this.loaded&&this.dumped<3&&near(rig.position,this.stockZone)&&(this.job==="dam"||this.dug>=1)){
        this.loaded=true;this.truck.load.visible=true;
      }else if(this.loaded&&near(rig.position,this.job==="dam"?this.fillZone:this.pumpZone)&&Math.abs(this.speed)<1){
        this.dumpPhase="raise";this.speed=0;
      }
    }else if(this.active===3&&input.actionPressed){this.pumping=!this.pumping;this.pump.setRunning(this.pumping);}
    if(this.dumpPhase==="raise"){
      this.bedTilt=Math.min(.85,this.bedTilt+dt*.55);
      if(this.bedTilt>=.85){
        this.loaded=false;this.truck.load.visible=false;this.dumped++;
        this.fillBlocks.forEach((b,i)=>b.visible=i<this.dumped*2);
        this.dumpPhase="hold";this.dumpHold=.45;
      }
    }else if(this.dumpPhase==="hold"){
      this.dumpHold-=dt;if(this.dumpHold<=0)this.dumpPhase="lower";
    }else if(this.dumpPhase==="lower"){
      this.bedTilt=Math.max(0,this.bedTilt-dt*.55);if(this.bedTilt===0)this.dumpPhase="idle";
    }
    this.truck.bed.rotation.x=-this.bedTilt;
    if(this.job==="dam"){
      this.waterLevel=clamp(this.waterLevel+dt*(.0035-.004*this.dug-.003*this.graded-(this.pumping ? .009 : 0)));
      this.water.scale.set(1+this.waterLevel*.65,.35+this.waterLevel*.9,1);
      this.water.position.y=.12+this.waterLevel*.65;
      if(this.pumping)this.pump.spinImpeller(dt);
    }
    this.refresh();
    this.lookPoint.copy(rig.position);this.lookPoint.y=1.5;
    this.cam.place({camera:this.camera,pos:this.camPos,look:this.lookPoint,machineYaw:rig.rotation.y,dt,span:1.3});
    const won=this.dug>=1&&this.dumped>=3&&this.graded>=1&&this.dumpPhase==="idle"&&(this.job!=="dam"||this.waterLevel<=.12&&this.pumping);
    if(won||this.elapsed>=360||this.waterLevel>=1){
      this.finished=true;this.pump.setRunning(false);
      this.onEnd?.({won,title:won?(this.job==="dam"?"Dam stabilized":"Pass reopened"):"Operation incomplete",
        body:won?"All engineering objectives completed.":"Retry and complete each marked work zone before the deadline.",stars:won?(this.elapsed<210?3:2):0});
    }
  }
  private refresh(){
    const dam=this.job==="dam",rig=this.machines[this.active];
    this.hud.swap=["Switch: Excavator","Switch: Dozer","Switch: Truck","Switch: Pump"][(this.active+1)%this.machines.length];
    this.hud.rightStick=this.active===0?"crane":this.active===1?"blade":"none";
    this.hud.showAction=this.active!==1;
    if(this.active===0){this.hud.action="Hold Dig";this.hud.objective=this.dug>=1?"Excavation complete. Switch to truck.":near(rig.position,this.digZone)?"Hold Dig inside the orange zone.":"Drive excavator to orange excavation zone.";}
    if(this.active===1){this.hud.objective=this.dumped===0?"Deliver material with truck first.":this.graded>=1?"Grading complete.": "Lower blade with right stick and drive across green zone.";}
    if(this.active===2){this.hud.showAction=this.dumpPhase==="idle";this.hud.action=this.loaded?"Dump":"Load";this.hud.objective=this.dumped>=3?"All three loads delivered. Switch to dozer.":this.loaded?(dam?"Drive to green berm, stop and dump.":"Drive to blue debris dump, stop and dump."):(dam||this.dug>=1?"Drive to blue load zone and tap Load.":"Clear slide with excavator first.");}
    if(this.active===2&&this.dumpPhase!=="idle")this.hud.objective="Dump cycle in progress. Wait for the bed to lower.";
    if(this.active===3){this.hud.action=this.pumping?"Stop Pump":"Start Pump";this.hud.objective=this.pumping?"Pump running. Complete the channel and berm to reduce flood risk.":"Start emergency pump; switch back to other machines.";}
    this.hud.meters[0].value=this.dug;this.hud.meters[1].value=this.dumped/3;this.hud.meters[2].value=this.graded;
    this.hud.meters[3].value=dam?this.waterLevel:clamp(1-this.elapsed/360);
    this.hud.meters[3].tone=dam&&this.waterLevel>.7?"bad":"good";
  }
}
