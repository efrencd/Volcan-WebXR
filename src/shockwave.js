import * as T from 'three';
import { createThrust } from './thrust.js';

const axis=new T.Vector3(0,0,1);
const radiusAt=d=>.115+.225*d;
const terrain=/^(Front|Back)(Edge|Floor)?$|^Cut$/;

// Sweep the widening front through the dense terrain grid once per launch.
// Work in wave coordinates so rotation, scaling and the exposed cut all count.
// Smoke, ejecta, hidden terrain and the virtual walking surface don't count.
function firstContact(model,origin,orientation,hit,reach) {
  model.updateWorldMatrix(true,true);
  const inverse=new T.Matrix4().makeRotationFromQuaternion(orientation).setPosition(origin).invert();
  const transform=new T.Matrix4();
  const point=new T.Vector3();
  let nearest=Infinity;
  model.traverseVisible(mesh=>{
    if(!mesh.isMesh || !terrain.test(mesh.name)) return;
    transform.multiplyMatrices(inverse,mesh.matrixWorld);
    const positions=mesh.geometry.attributes.position;
    for(let i=0;i<positions.count;i++) {
      point.fromBufferAttribute(positions,i).applyMatrix4(transform);
      if(point.z<0 || point.z>=nearest || point.z>reach) continue;
      const radius=radiusAt(point.z);
      if(point.x*point.x+point.y*point.y>radius*radius) continue;
      nearest=point.z;
      hit.copy(point);
    }
  });
  if(Number.isFinite(nearest)) hit.applyQuaternion(orientation).add(origin);
  return nearest;
}

function waveMaterial() {
  return new T.ShaderMaterial({
    transparent:true,depthWrite:false,side:T.DoubleSide,forceSinglePass:true,toneMapped:false,
    uniforms:{age:{value:0},opacity:{value:0},impact:{value:0}},
    vertexShader:`
      varying vec2 p;
      void main(){
        p=position.xy;
        // A curved wavefront gives the expanding rings depth in stereo.
        vec3 q=vec3(p,-.29*dot(p,p));
        gl_Position=projectionMatrix*modelViewMatrix*vec4(q,1.);
      }`,
    fragmentShader:`
      varying vec2 p;
      uniform float age,opacity,impact;
      void main(){
        float r=length(p);
        float a=atan(p.y,p.x);
        float t=age*6.;
        float swirl=sin(7.*a+t*1.7)+.42*sin(16.*a-2.*t)+.24*sin(31.*a+t*2.7);
        float edge=r+.018*swirl;
        float crest=abs(edge-.94);
        float plasma=exp(-crest*24.)+.34*exp(-crest*6.);
        float core=1.-smoothstep(.004,.023,crest);
        float ripple=pow(.5+.5*cos(edge*38.-t*3.+.54*swirl),5.);
        float filaments=pow(.5+.5*sin(68.*a+sin(21.*a)*3.+t+r*6.),10.);
        float inside=(1.-smoothstep(.9,1.,r));
        float energy=plasma+.42*ripple*inside+.38*filaments*inside;
        float flash=exp(-r*3.8)*max(0.,1.-age*4.)*(.55+impact);
        vec3 cold=mix(vec3(.025,.16,1.),vec3(.06,1.,.94),clamp(energy,0.,1.));
        vec3 hot=mix(vec3(1.,.12,.01),vec3(1.,.85,.29),clamp(energy,0.,1.));
        vec3 color=mix(cold,hot,impact)+vec3(core+.6*flash);
        float alpha=(energy+.6*core+flash)*opacity*(1.-smoothstep(1.,1.18,r));
        gl_FragColor=vec4(color,clamp(alpha,0.,1.));
        #include <colorspace_fragment>
      }`
  });
}

export function createShockwave(scene,model,onImpact,cue) {
  const gesture=createThrust();
  const group=new T.Group();
  group.name='Shockwave';
  group.visible=false;
  scene.add(group);
  const geometry=new T.PlaneGeometry(2.4,2.4,20,20);
  const material=waveMaterial();
  function ring(name) {
    const mesh=new T.Mesh(geometry,material.clone());
    mesh.renderOrder=45;
    mesh.name=name;
    group.add(mesh);
    return mesh;
  }
  const front=ring('Wavefront'),wake=ring('Wake'),burst=ring('Impact');
  burst.material.uniforms.impact.value=1;
  const origin=new T.Vector3(),direction=new T.Vector3(),contact=new T.Vector3();
  const target=new T.Vector3(),rotation=new T.Quaternion(),inverseHead=new T.Quaternion();
  const soundPoint=new T.Vector3();
  let launched,collision,hitTime,readyAt=0,range;

  function reset() {
    group.visible=false;
    gesture.reset();
    readyAt=0;
  }
  function play(impact,position,viewer,head) {
    soundPoint.subVectors(position,viewer).applyQuaternion(inverseHead.copy(head).invert());
    cue(impact,soundPoint);
  }
  function launch(time,viewer,head) {
    launched=time;
    readyAt=time+1.35;
    hitTime=undefined;
    origin.copy(gesture.palm);
    // Aim through the centre of the view at the depth of the exhibit.
    // The target follows the user's gaze, never the volcano's lateral position.
    target.copy(model.position);
    target.y+=.25*model.scale.x;
    const depth=Math.max(.85,target.distanceTo(viewer));
    direction.set(0,0,-1).applyQuaternion(head).multiplyScalar(depth).add(viewer).sub(origin).normalize();
    rotation.setFromUnitVectors(axis,direction);
    range=Math.min(Math.max(30,model.scale.x*2),Math.max(depth*1.55,3));
    collision=firstContact(model,origin,rotation,contact,range);
    for(const mesh of group.children) mesh.quaternion.copy(rotation);
    group.visible=true;
    play(false,origin,viewer,head);
  }
  function paint(mesh,age,size,opacity) {
    mesh.visible=opacity>.001;
    if(!mesh.visible) return;
    mesh.scale.setScalar(size);
    mesh.material.uniforms.age.value=age;
    mesh.material.uniforms.opacity.value=opacity;
  }
  function advance(time,viewer,head) {
    const age=time-launched;
    const flight=age*3;
    const travel=1.95*flight+3.9*flight*flight;
    const distance=Math.min(travel,collision);
    const radius=radiusAt(distance);
    const merge=T.MathUtils.smoothstep(flight,0,.19);
    front.position.copy(origin).addScaledVector(direction,distance);
    if(hitTime===undefined && travel>=collision && collision<=range) {
      hitTime=time;
      play(true,contact,viewer,head);
      onImpact();
    }
    const after=hitTime===undefined?0:time-hitTime;
    const fade=hitTime===undefined?1-T.MathUtils.smoothstep(distance,.74*range,range)
      :1-T.MathUtils.smoothstep(after,0,.19);
    paint(front,age,radius*(.55+.45*merge),fade);
    wake.position.copy(front.position).addScaledVector(direction,-.6*radius);
    paint(wake,age+.18,radius*.79,merge*fade*.53);
    burst.position.copy(contact).addScaledVector(direction,-.055);
    const expansion=1-(1-Math.min(1,after/.46))**3;
    paint(burst,after,.05+expansion*(radius+.18),hitTime===undefined?0:1-T.MathUtils.smoothstep(after,.025,.46));
    if(after>=.46 || (hitTime===undefined && travel>=range)) group.visible=false;
  }
  function update(time,right,viewer,head) {
    if(!group.visible && time>=readyAt && gesture.sample(time,right,viewer,head)) {
      launch(time,viewer,head);
    }
    if(group.visible) advance(time,viewer,head);
  }
  return {update,reset,get pushing(){return gesture.pushing;},get active(){return group.visible;}};
}
