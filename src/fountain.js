import * as T from 'three';
import { MarchingCubes } from 'three/addons/objects/MarchingCubes.js';

// Uniform area sampling over the elliptical lava lake, folded onto the
// remaining half of the lake while the cross section is exposed.
export function sampleLake(drop) {
  const angle=Math.random()*2*Math.PI;
  const radius=.106*Math.sqrt(Math.random());
  drop.originX=radius*Math.cos(angle);
  drop.originZ=radius*Math.sin(angle)*.94;
}

function simmer(fluid,drops,time,open) {
  fluid.scale.set(.165,.125,.165);
  fluid.position.y=.615;
  for(const drop of drops) {
    if(time>=drop.next) {
      sampleLake(drop);
      drop.duration=.62+Math.random()*.55;
      drop.start=time-(drop.next===0?Math.random()*drop.duration:0);
      drop.next=drop.start+drop.duration+Math.random()*.42;
      drop.lift=.044+.094*Math.random()**2;
      drop.drift=.032*(Math.random()-.5);
      drop.density=.105+Math.random()*.14;
    }
    const age=(time-drop.start)/drop.duration;
    if(age>=1) continue;
    const z=open?.016+.8*Math.abs(drop.originZ):drop.originZ;
    const x=drop.originX;
    // Stretch a neck from the lake, pinch it off, then let the droplet fall.
    const pulse=Math.sin(Math.PI*age);
    const strength=drop.density*Math.min(1,pulse*3);
    const rise=4*age*(1-age)*drop.lift;
    const ball=(dx,dy,mass)=>fluid.addBall(.5+(x+dx)/.33,.2+dy/.25,.5+z/.33,mass,20);
    ball(0,.01*pulse,1.35*strength);
    ball(age*drop.drift,rise,strength);
    ball(age*.8*drop.drift,rise*(.45+.32*pulse),strength*(1-.44*pulse));
    ball(age*.42*drop.drift,rise*.36,strength*.52*(1-pulse*.72));
  }
}

// Merge the hot core into a single moving isosurface. Keep the sparse,
// fast-moving ejecta outside the grid as separate ballistic particles.
export function createFountain(parent, uniforms) {
  const material=new T.ShaderMaterial({
    uniforms,
    vertexShader:`
      varying vec3 localPoint;
      varying vec3 viewNormal;
      varying vec3 viewDir;
      void main() {
        localPoint = position;
        viewNormal = normalMatrix * normal;
        vec4 mv = modelViewMatrix * vec4(position,1.);
        viewDir = -mv.xyz;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader:`
      uniform sampler2D currents;
      uniform float clockTime;
      varying vec3 localPoint;
      varying vec3 viewNormal;
      varying vec3 viewDir;
      void main() {
        vec2 uv = vec2(localPoint.x + localPoint.z*.62, localPoint.y - clockTime*.35);
        float turbulent = texture2D(currents, uv*.68).r;
        float folds = texture2D(currents, uv*1.35 + turbulent*.23).r;
        float edge = 1.-abs(dot(normalize(viewNormal), normalize(viewDir)));
        float heat = clamp(.44 + .55*folds - .31*localPoint.y - .46*edge,0.,1.);
        vec3 lava = mix(vec3(.23,.008,.001), vec3(2.8,.15,.003), smoothstep(.1,.77,heat));
        lava += vec3(2.5,1.05,.08)*smoothstep(.72,1.,heat);
        gl_FragColor = vec4(lava,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  const fluid=new MarchingCubes(34,material,false,false,12500);
  fluid.frustumCulled=false;
  fluid.visible=false;
  parent.add(fluid);
  const drops=Array.from({length:11},()=>({next:0}));
  let nextUpdate=0,previousOpen,previousBurst;

  return (time,surge,open,rotation)=>{
    const burst=surge>.025;
    fluid.visible=true;
    if(burst) {
      const height=.36*surge;
      fluid.position.y=.555+height*.76;
      fluid.scale.set(.32,height,.32);
    }
    if(time<nextUpdate && previousOpen===open && previousBurst===burst) return;
    previousOpen=open;
    previousBurst=burst;
    nextUpdate=time+1/36;
    fluid.reset();
    if(burst) erupt(time,open,rotation);
    else simmer(fluid,drops,time,open);
    fluid.update();
    // Only upload the active part of the shared grid on each refresh.
    for(const attribute of [fluid.geometry.attributes.position,fluid.geometry.attributes.normal]) {
      attribute.clearUpdateRanges();
      if(fluid.count) attribute.addUpdateRange(0,fluid.count*3);
    }
  };

  function erupt(time,open,rotation) {
    // Neighbouring parcels stick together on ascent, then separate as
    // gravity bends each jet away from the vent.
    for(let jet=0;jet<6;jet++) {
      const azimuth=rotation+jet*2.4+.22*Math.sin(time*1.1+jet);
      const spread=jet===0?.025:.135+.05*Math.sin(3.1*jet);
      const phase=time*(.79+.045*jet)+jet*.28;
      for(let i=0;i<17;i++) {
        const age=(phase+i/17)%1;
        const birth=time-age/(.79+.045*jet);
        const speed=.45+.21*Math.sin(5.2*birth+jet)+.09*Math.sin(11*birth+2*jet);
        const elevation=4*age*(1-age)*(jet===0?.72+.055*Math.sin(birth*5):speed);
        const radial=Math.min(.155,spread*(.1+age*1.8));
        const angle=azimuth+.13*Math.sin(12*age+jet);
        const density=(.28+.125*Math.sin(16*birth+jet))*(1-age*.79);
        const z=radial*Math.sin(angle);
        fluid.addBall(.5+radial*Math.cos(angle),.108+elevation,
          .5+(open?.028+.8*Math.abs(z):z),density,24);
      }
    }
  }
}
