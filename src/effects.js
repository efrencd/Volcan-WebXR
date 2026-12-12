import * as T from 'three';
import { createFountain, sampleLake } from './fountain.js';
import { createLava } from './lava.js';
import { ImprovedNoise } from 'three/addons/math/ImprovedNoise.js';
import stoneURL from '../scripts/assets/basalto.jpg?url';

const duration = 13;
const smooth = T.MathUtils.smoothstep;

function turbulence() {
  const size=256;
  const pixels=new Uint8Array(size*size*4);
  const noise=new ImprovedNoise();
  for(let i=0;i<size*size;i++) {
    const x=(i%size)/size, y=Math.floor(i/size)/size;
    let value=0;
    for(let f=4;f<=128;f*=2) {
      // Wrap the noise across both boundaries for continuous convection.
      const sample=(u,v)=>noise.noise(u*f,v*f,6.45);
      value+=((1-y)*((1-x)*sample(x,y)+x*sample(x-1,y))+
              y*((1-x)*sample(x,y-1)+x*sample(x-1,y-1)))/Math.sqrt(f);
    }
    const density=T.MathUtils.clamp(.53+value*1.65,0,1);
    const falloff=1-smooth(Math.hypot(x-.5,y-.5),.03,.49);
    pixels.set([density*255,density*255,density*255,falloff*density*255],i*4);
  }
  const texture=new T.DataTexture(pixels,size,size);
  texture.wrapS=texture.wrapT=T.RepeatWrapping;
  texture.magFilter=T.LinearFilter;
  texture.minFilter=T.LinearMipmapLinearFilter;
  texture.generateMipmaps=true;
  texture.needsUpdate=true;
  return texture;
}

function animateRock(material,uniforms) {
  const cut=material.name==='Section';
  material.bumpMap=material.map;
  material.bumpScale=cut?.0013:.0023;
  material.emissiveIntensity=1.6;
  material.customProgramCacheKey=()=>material.name;
  material.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,uniforms);
    shader.fragmentShader='uniform sampler2D stoneDetail; uniform sampler2D currents; uniform float clockTime, surge;\n'+shader.fragmentShader;
    if(!cut) {
      // The flank uses polar UVs. Sample the pool in Cartesian coordinates
      // so the currents don't all converge on the point at the centre.
      shader.vertexShader='attribute vec2 flowUV; varying vec2 trailUV; varying vec2 lakeXZ;\n'+shader.vertexShader.replace(
        '#include <begin_vertex>', '#include <begin_vertex>\ntrailUV=flowUV; lakeXZ = (flowUV-.5)*2.24;');
      shader.fragmentShader='uniform sampler2D trails; varying vec2 trailUV; varying vec2 lakeXZ;\n'+shader.fragmentShader;
    }
    shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
      #include <map_fragment>
      vec2 uvDetail = vMapUv * ${cut?'vec2(4.0,1.67)':'vec2(6.0,2.4)'};
      float mineral = texture2D(stoneDetail,uvDetail).r;
      float fissure = texture2D(stoneDetail,uvDetail * 2.7 + .13).g;
      float grain = ${cut?'texture2D(stoneDetail,uvDetail*8.5).r':'.625'};
      diffuseColor.rgb *= clamp(.88 + 3.4*(mineral-.625) + 1.65*(fissure-.625) + 1.8*(grain-.625), .25, 1.55);
    `);
    shader.fragmentShader=shader.fragmentShader.replace('#include <emissivemap_fragment>',`
      #include <emissivemap_fragment>
      vec2 p = vEmissiveMapUv;
      float hot = totalEmissiveRadiance.r;
      ${cut?'':`
        float melt=texture2D(trails,trailUV).r;
        float crust=smoothstep(.03,.34,melt);
        diffuseColor.rgb *= 1.-.72*crust;
        hot=max(hot,1.55*melt*crust);
      `}
      if(hot > .001) {
        float speed = ${cut?'0.095':'0.16'};
        vec2 st = p * ${cut?'vec2(11.,4.5)':'vec2(16.,6.)'};
        ${cut?'':'if(p.y<.175) st=lakeXZ*5.7;'}
        st.y -= clockTime * speed;
        float folds = texture2D(currents, st * .55).r;
        float flow = texture2D(currents, st + vec2(folds*.24, -clockTime*.08)).r;
        float cell = abs(flow-.51);
        float cracks = 1.-smoothstep(.012,.085,cell);
        float plates = smoothstep(.16,.42,cell);
        float live = (.31 + .57*folds + .63*cracks) * (1.-.85*plates);
        totalEmissiveRadiance = vec3(1.,.049,.002)*hot*(.7+live) +
          vec3(1.,.36,.017)*live*live*hot*(.33 + surge*1.85);
        ${cut?'':'if(p.y<.175) {'}
          float scoria = texture2D(currents,st*3.8 + vec2(flow*.4,clockTime*.12)).r;
          float cooled = smoothstep(.12,.32,cell+.26*(scoria-.45)) * (1.-.7*surge);
          totalEmissiveRadiance *= (1.14-.34*scoria)*(1.-.95*cooled);
          diffuseColor.rgb *= 1.-.65*cooled*smoothstep(.005,.24,hot);
        ${cut?'':'}'}
        totalEmissiveRadiance *= 1.+surge*.65;
      }
    `);
  };
}

export function createEffects(model) {
  const stone=new T.TextureLoader().load(stoneURL);
  stone.wrapS=stone.wrapT=T.MirroredRepeatWrapping;
  stone.anisotropy=4;
  const uniforms={stoneDetail:{value:stone},currents:{value:turbulence()},clockTime:{value:0},surge:{value:0}};
  const materials=new Set();
  model.traverse(object=>{
    if(object.isMesh && object.material.emissiveMap) materials.add(object.material);
  });
  const lava=createLava(model);
  uniforms.trails={value:lava.texture};
  for (const material of materials) animateRock(material,uniforms);

  const plume=new T.Group();
  model.add(plume);
  const glow=new T.PointLight(0xff4908,.09,.63,2);
  glow.position.set(0,.63,0);
  model.add(glow);
  const smoke=Array.from({length:34},(_,i)=>{
    const material=new T.SpriteMaterial({
      map:uniforms.currents.value,transparent:true,opacity:0,depthWrite:false,
      rotation:Math.random()*6.28, color:0x9b9792
    });
    const sprite=new T.Sprite(material);
    plume.add(sprite);
    return {sprite,angle:i*2.4,drift:.5+Math.random()*.5};
  });
  const updateFountain=createFountain(plume,uniforms);
  const count=12;
  const fragments = new T.InstancedMesh(new T.IcosahedronGeometry(1,0),
    new T.MeshBasicMaterial({color:0xffffff,toneMapped:false}),count);
  fragments.frustumCulled=false;
  fragments.instanceMatrix.setUsage(T.DynamicDrawUsage);
  plume.add(fragments);
  const dummy=new T.Object3D();
  const embers=Array.from({length:count},(_,i)=>{
    const angle=Math.random()*Math.PI*2;
    const spread=i%3===0?.025+Math.random()*.115:.065+Math.random()**1.5*.54;
    fragments.setColorAt(i,new T.Color().setHSL(.015+.13*Math.random()**2,1,.48+.24*Math.random()));
    return {x:Math.cos(angle)*spread,z:Math.sin(angle)*spread,
      speed:1.04+Math.random()*1.34,offset:Math.random(),radius:.0022+.007*Math.random()**3};
  });
  let elapsed=duration,power=1,phase=0,rate=1;
  let time=0;
  let flightTime=0;
  let open=false;
  const hotAsh=new T.Color(0xff8024), coldAsh=new T.Color(0x6a6868);

  function update(dt,scale) {
    time+=dt;
    elapsed=Math.min(duration,elapsed+dt);
    const envelope=smooth(elapsed,0,.95)*(1-smooth(elapsed,8,12.5));
    const surge=envelope*power*(.92+.08*Math.sin(phase+elapsed*rate));
    lava.update(dt,surge,open);
    uniforms.clockTime.value+=dt*(1+surge*2.6);
    uniforms.surge.value=surge;
    updateFountain(time,surge,open,phase);
    glow.intensity=(.072+.009*Math.sin(time*5)+surge*.39)*scale**2;
    glow.distance=.63*scale;
    for(let i=0;i<smoke.length;i++) {
      const {sprite,angle,drift}=smoke[i];
      sprite.visible=i<9 || surge>0;
      if(!sprite.visible) continue;
      const life=(time*.29+i*.618)%1;
      const width=(.036+life*.10)*drift*(1+surge*1.5);
      const size=(.10+.23*life)*(1+surge*.85);
      sprite.position.set(width*Math.cos(angle+time*.32)+.095*life*life,
        .59+life*(.38+surge*.72),width*Math.sin(angle+time*.32)+(open?.038:0));
      sprite.scale.setScalar(size);
      sprite.material.rotation+=dt*.15;
      sprite.material.opacity=(.13+.59*surge)*Math.sin(life*Math.PI);
      sprite.material.color.copy(coldAsh).lerp(hotAsh,Math.max(0,1-3*life)*surge);
    }
    flightTime+=dt*.65;
    fragments.visible=surge<=.025;
    if(fragments.visible) {
      for(let i=0;i<count;i++) {
        const ember=embers[i];
        const velocity=ember.speed;
        const phase=flightTime/(velocity*.56)+ember.offset;
        const age=phase%1*velocity*.56;
        const cycle=Math.floor(phase);
        if(ember.cycle!==cycle) {
          sampleLake(ember);
          ember.cycle=cycle;
        }
        const drift=age*.046;
        const x=ember.originX+ember.x*drift;
        const z=ember.originZ+ember.z*drift;
        dummy.position.set(x,.558+age*(velocity-1.66*age)*.08,open?.005+Math.abs(z):z);
        dummy.scale.setScalar(ember.radius*.55);
        dummy.updateMatrix();
        fragments.setMatrixAt(i,dummy.matrix);
      }
      fragments.instanceMatrix.needsUpdate=true;
    }
    return surge;
  }
  return {
    update,
    setOpen(value){open=value;},
    toggle(){
      if(elapsed<duration) {elapsed=duration;return;}
      elapsed=0;
      power=.62+Math.random()*.61;
      phase=Math.random()*Math.PI*2;
      rate=2+Math.random()*3;
      lava.seed();
    },
    get active(){return elapsed<duration;}
  };
}
