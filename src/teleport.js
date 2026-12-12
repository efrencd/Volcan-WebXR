import * as T from 'three';
import { walkRadius } from './floor.js';

const steps=36, sides=6;
const gravity=9.81;
const boundary=-.65;
const up=new T.Vector3(0,1,0);

// A thin tube stays visible in both eyes, including when viewed along the arc.
function arcGeometry() {
  const geometry=new T.BufferGeometry();
  const positions=new T.BufferAttribute(new Float32Array((steps+1)*sides*3),3);
  geometry.setAttribute('position',positions.setUsage(T.DynamicDrawUsage));
  const indices=[];
  for(let i=0;i<steps;i++) {
    for(let j=0;j<sides;j++) {
      const a=i*sides+j,b=i*sides+(j+1)%sides;
      indices.push(a,b,a+sides,b,b+sides,a+sides);
    }
  }
  geometry.setIndex(indices);
  return geometry;
}

export function createTeleport(scene) {
  const group=new T.Group();
  group.name='Teleport';
  group.visible=false;
  scene.add(group);
  const material=new T.MeshBasicMaterial({toneMapped:false,side:T.DoubleSide});
  const arc=new T.Mesh(arcGeometry(),material);
  arc.frustumCulled=false;
  const landing=new T.Group();
  landing.name='Landing';
  group.add(arc,landing);
  const disk=new T.Mesh(new T.CircleGeometry(.28,56),
    new T.MeshBasicMaterial({color:0x09131b,transparent:true,opacity:.65,depthWrite:false,toneMapped:false}));
  const ring=new T.Mesh(new T.RingGeometry(.235,.27,56),material);
  const inner=new T.Mesh(new T.RingGeometry(.18,.19,56),material);
  const dot=new T.Mesh(new T.CircleGeometry(.05,32),material);
  for(const part of [disk,ring,inner,dot]) {
    part.rotation.x=-Math.PI/2;
    landing.add(part);
  }
  disk.position.y=-.003;
  const cross=new T.Group();
  for(const angle of [-Math.PI/4,Math.PI/4]) {
    const bar=new T.Mesh(new T.BoxGeometry(.27,.005,.033),material);
    bar.rotation.y=angle;
    cross.add(bar);
  }
  landing.add(cross);
  const caster=new T.Raycaster();
  const velocity=new T.Vector3(),side=new T.Vector3(),normal=new T.Vector3();
  const center=new T.Vector3(),point=new T.Vector3(),local=new T.Vector3();
  const start=new T.Vector3(),facing=new T.Vector3();
  const positions=arc.geometry.attributes.position;
  const circle=Array.from({length:sides},(_,i)=>[Math.cos(i*2*Math.PI/sides),Math.sin(i*2*Math.PI/sides)]);
  let owner,lastAim=0;

  function hide() {
    group.visible=false;
    owner=null;
  }

  function aim(device,ground,viewer) {
    hide();
    if(!device?.ray.visible || device.source?.handedness!=='right') return;
    device.ray.updateWorldMatrix(true,false);
    caster.setFromXRController(device.ray);
    const {origin,direction}=caster.ray;
    const floor=ground.position.y+.014;
    const height=origin.y-floor;
    if(height<=0 || direction.y>.09) return;
    velocity.copy(direction).multiplyScalar(7);
    velocity.y+=2.65;
    // Keep fine control close to the feet and extend shallow throws.
    const stretch=1+1.8*T.MathUtils.smoothstep(direction.y,-.52,.04);
    velocity.x*=stretch;
    velocity.z*=stretch;
    let time=(velocity.y+Math.sqrt(velocity.y**2+2*gravity*height))/gravity;
    landing.position.copy(origin).addScaledVector(velocity,time);
    landing.position.y=floor;
    // The open face of the volcano is at local z=0. Keep the entire footprint
    // on the visible basalt, in front of the rock and away from the faded rim.
    ground.worldToLocal(local.copy(landing.position));
    const blocked=local.z>boundary;
    const valid=!blocked && local.lengthSq()<=walkRadius**2 &&
      Math.hypot(viewer.x-landing.position.x,viewer.z-landing.position.z)>.28;
    landing.quaternion.identity();
    if(blocked) {
      // Horizontal travel is linear in time. Stop at the cut plane margin
      // and present the invalid marker toward the user instead of behind lava.
      ground.worldToLocal(start.copy(origin));
      if(start.z>=boundary) return;
      time*=(boundary-start.z)/(local.z-start.z);
      landing.position.copy(origin).addScaledVector(velocity,time);
      landing.position.y-=gravity*time*time*.5;
      facing.subVectors(viewer,landing.position).normalize();
      landing.quaternion.setFromUnitVectors(up,facing);
    }
    const markerScale=T.MathUtils.clamp(viewer.distanceTo(landing.position)/6,1,2.1);
    landing.scale.setScalar(markerScale);
    material.color.setHex(valid?0x55ffe0:0xff4353);
    dot.visible=inner.visible=valid;
    cross.visible=!valid;
    side.crossVectors(velocity,up);
    if(side.lengthSq()<.0001) side.set(1,0,0);
    side.normalize();
    for(let i=0;i<=steps;i++) {
      const t=time*i/steps;
      center.copy(origin).addScaledVector(velocity,t);
      center.y-=gravity*t*t*.5;
      normal.copy(velocity).addScaledVector(up,-gravity*t).cross(side).normalize();
      const radius=.003+.008*markerScale*i/steps;
      for(let j=0;j<sides;j++) {
        const [c,s]=circle[j];
        point.copy(center).addScaledVector(side,c*radius).addScaledVector(normal,s*radius);
        positions.setXYZ(i*sides+j,point.x,point.y,point.z);
      }
    }
    positions.needsUpdate=true;
    group.visible=true;
    if(valid) {
      owner=device;
      lastAim=performance.now();
    }
  }

  function commit(device,viewer,model,ground) {
    if(device!==owner || !device.ray.visible || performance.now()-lastAim>200) return;
    // Translate the virtual environment only. The tracked head, hands, room
    // placement and floor height remain in their original reference space.
    const delta=local.subVectors(viewer,landing.position);
    delta.y=0;
    model.position.add(delta);
    ground.position.add(delta);
    hide();
  }
  return {aim,commit,hide,get visible(){return group.visible;}};
}
