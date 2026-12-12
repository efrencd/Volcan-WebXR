import * as T from 'three';

const size=512, span=2.24, pixels=size/span;
const random=Math.random;

// Rasterize the two actual (possibly quantized) flank meshes in model space.
// Physics and the incandescent trails use the same coordinates at any XR scale.
export function makeSurface(model) {
  const heights=new Float32Array(size*size);
  model.updateWorldMatrix(true,true);
  const inverse=model.matrixWorld.clone().invert();
  for(const name of ['Back','Front']) {
    const mesh=model.getObjectByName(name);
    const transform=new T.Matrix4().multiplyMatrices(inverse,mesh.matrixWorld);
    const geo=mesh.geometry, pos=geo.attributes.position;
    const points=[],uv=new Float32Array(pos.count*2);
    for(let i=0;i<pos.count;i++) {
      const v=new T.Vector3().fromBufferAttribute(pos,i).applyMatrix4(transform);
      uv[i*2]=v.x/span+.5;
      uv[i*2+1]=v.z/span+.5;
      v.x=uv[i*2]*size-.5;
      v.z=uv[i*2+1]*size-.5;
      points.push(v);
    }
    geo.setAttribute('flowUV',new T.BufferAttribute(uv,2));
    const indices=geo.index.array;
    for(let i=0;i<indices.length;i+=3) {
      const a=points[indices[i]],b=points[indices[i+1]],c=points[indices[i+2]];
      const x1=b.x-a.x,z1=b.z-a.z,x2=c.x-a.x,z2=c.z-a.z;
      const det=x1*z2-x2*z1;
      if(Math.abs(det)<1e-8) continue;
      const xmin=Math.ceil(Math.min(a.x,b.x,c.x)),xmax=Math.max(a.x,b.x,c.x);
      const zmin=Math.ceil(Math.min(a.z,b.z,c.z)),zmax=Math.max(a.z,b.z,c.z);
      for(let z=zmin;z<=zmax;z++) for(let x=xmin;x<=xmax;x++) {
        const u=((x-a.x)*z2-(z-a.z)*x2)/det;
        const v=((z-a.z)*x1-(x-a.x)*z1)/det;
        if(u>=-1e-5 && v>=-1e-5 && u+v<=1.00001)
          heights[z*size+x]=a.y+u*(b.y-a.y)+v*(c.y-a.y);
      }
    }
  }
  return (x,z)=>{
    const u=x*pixels+size/2-.5,v=z*pixels+size/2-.5;
    if(u<0 || v<0 || u>=size-1 || v>=size-1) return 0;
    const i=Math.floor(u),j=Math.floor(v),k=j*size+i;
    const dx=u-i,dz=v-j;
    return (1-dz)*(heights[k]*(1-dx)+heights[k+1]*dx)+
      dz*(heights[k+size]*(1-dx)+heights[k+size+1]*dx);
  };
}

export function createLava(model) {
  const height=makeSurface(model);
  const heat=new Uint8Array(size*size);
  const texture=new T.DataTexture(heat,size,size,T.RedFormat);
  texture.minFilter=texture.magFilter=T.LinearFilter;
  texture.needsUpdate=true;
  const particles=Array.from({length:540},()=>({live:false}));
  const drops=new T.InstancedMesh(new T.IcosahedronGeometry(1,0),
    new T.MeshBasicMaterial({toneMapped:false}),particles.length);
  drops.name='Ejecta';
  drops.frustumCulled=false;
  drops.count=0;
  drops.instanceMatrix.setUsage(T.DynamicDrawUsage);
  model.add(drops);
  const dummy=new T.Object3D(),color=new T.Color();
  let jets=[],budget=0,cooling=0,dirty=false,hot=false;
  function seed() {
    const angle=random()*Math.PI*2;
    jets=Array.from({length:4+Math.floor(random()*4)},(_,i)=>({
      angle:angle+i*2.4,spread:.29+.19*random(),speed:1.55+.58*random()
    }));
    budget=0;
  }
  function launch(p,surge,open) {
    const jet=jets[Math.floor(random()*jets.length)];
    const angle=jet.angle+(random()-.5)*(random()<.76?.19:2.6);
    const spread=(random()<.32?.03+random()*.2:jet.spread*(.72+random()*.56));
    const speed=jet.speed*(.72+.42*random())*Math.sqrt(.32+.68*surge);
    const lateral=Math.min(spread,1.43/speed);
    p.vx=Math.cos(angle)*lateral;
    p.vz=Math.sin(angle)*lateral;
    if(open)p.vz=Math.abs(p.vz);
    p.x=p.vx*.04;p.z=p.vz*.04;
    p.y=.574;p.vy=speed;
    p.radius=.0025+.007*random()**2;
    p.live=true;p.flow=false;p.age=0;
    p.hue=.012+.115*random()**2;
  }
  function stamp(p,strength) {
    const u=p.x*pixels+size/2-.5,v=p.z*pixels+size/2-.5;
    const r=(.005+p.radius*1.35)*pixels;
    for(let y=Math.ceil(v-r);y<=v+r;y++) for(let x=Math.ceil(u-r);x<=u+r;x++) {
      const f=1-((x-u)**2+(y-v)**2)/(r*r);
      if(f>0)heat[y*size+x]=Math.max(heat[y*size+x],255*strength*Math.sqrt(f));
    }
    dirty=hot=true;
  }
  function step(p,dt,open) {
    if(open && p.z<0) {p.live=false;return;}
    p.age+=dt;
    if(!p.flow) {
      p.vy-=3.32*dt;
      p.x+=p.vx*dt;p.z+=p.vz*dt;p.y+=p.vy*dt;
      const h=height(p.x,p.z);
      if(p.y>h+p.radius) return;
      if(h<.03 || Math.hypot(p.x,p.z)<.13) {p.live=false;return;}
      p.y=h+.001;
      p.flow=true;p.age=0;
      p.life=p.radius>.007 && random()<.62?1.7+random()*2.2:.11+random()*.18;
      p.vx*=.19;p.vz*=.19;
      if(p.life>1) stamp(p,1);
      return;
    }
    if(p.age>=p.life){p.live=false;return;}
    // Project gravity onto the local slope. Viscous drag lets adjacent
    // parcels collect in the same gullies and slow on flatter rock.
    const e=.009;
    const gx=(height(p.x-e,p.z)-height(p.x+e,p.z))/(2*e);
    const gz=(height(p.x,p.z-e)-height(p.x,p.z+e))/(2*e);
    const g=3.1*dt/(1+gx*gx+gz*gz);
    p.vx=(p.vx+g*gx)/(1+7*dt);
    p.vz=(p.vz+g*gz)/(1+7*dt);
    const x=p.x+p.vx*dt,z=p.z+p.vz*dt,h=height(x,z);
    if(h<.035 || (open && z<0)) {p.live=false;return;}
    if(h>p.y+.0003) {p.vx*=.4;p.vz*=.4;return;}
    p.x=x;p.z=z;p.y=h+.001;
    if(p.life>1) stamp(p,1-p.age/p.life*.8);
  }
  function update(dt,surge,open) {
    cooling+=dt;
    if(cooling>=1/25) {
      if(hot) {
        let peak=0;
        const loss=Math.ceil(cooling*83);
        for(let i=0;i<heat.length;i++) if(heat[i]) {
          heat[i]=Math.max(0,heat[i]-loss);
          peak=Math.max(peak,heat[i]);
        }
        hot=peak>0;dirty=true;
      }
      if(dirty) texture.needsUpdate=true;
      dirty=false;cooling=0;
    }
    if(!surge && !drops.count) return;
    // Keep each horizontal travel step smaller than one terrain texel.
    const steps=Math.max(1,Math.ceil(dt*160)),delta=dt/steps;
    for(let i=0;i<steps;i++) {
      budget=Math.min(12,budget+delta*260*surge);
      for(const p of particles) {
        if(p.live) step(p,delta,open);
        else if(budget>=1 && surge>0) {launch(p,surge,open);budget--;}
      }
    }
    drops.count=0;
    for(const p of particles) {
      if(!p.live)continue;
      const f=p.flow?1-p.age/p.life:1;
      const r=p.radius*f;
      dummy.position.set(p.x,p.y,p.z);
      dummy.scale.set(r,p.flow?r*.58:r*(1+3*Math.max(0,1-p.age*6)),r);
      dummy.updateMatrix();
      drops.setMatrixAt(drops.count,dummy.matrix);
      color.setHSL(p.flow?.047*f:p.hue,1,p.flow?.6*f:.61);
      drops.setColorAt(drops.count++,color);
    }
    drops.instanceMatrix.needsUpdate=true;
    if(drops.instanceColor)drops.instanceColor.needsUpdate=true;
  }
  return {texture,seed,update};
}
