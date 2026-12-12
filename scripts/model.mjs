import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { meshopt } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BufferGeometry, BufferAttribute, IcosahedronGeometry, Color, MathUtils } from 'three';

const folder = mkdtempSync(join(tmpdir(), 'volcano-'));
const read = file => readFileSync(join(folder,file));
const doc = new Document();
const scene = doc.createScene('Volcán');
const buffer = doc.createBuffer();
const texture = file => doc.createTexture(file).setImage(read(file+'.jpg')).setMimeType('image/jpeg');
const attribute = (array,type) => doc.createAccessor().setBuffer(buffer).setType(type).setArray(array);

function buildGrid({name,material,rows,cols,reverse},materials) {
  const values = new Float32Array(Uint8Array.from(read(name+'.bin')).buffer);
  const positions = new Float32Array(rows*cols*3);
  const uv = new Float32Array(rows*cols*2);
  const triangles = [];
  for (let i=0;i<rows*cols;i++) {
    positions.set(values.subarray(5*i,5*i+3),3*i);
    uv.set(values.subarray(5*i+3,5*i+5),2*i);
    if (i<cols || i%cols===0) continue;
    const a=i-cols-1, b=i-cols, c=i-1;
    if (reverse) triangles.push(a,c,b,b,c,i);
    else triangles.push(a,b,c,b,i,c);
  }
  const geo=new BufferGeometry();
  geo.setAttribute('position',new BufferAttribute(positions,3));
  geo.setIndex(triangles);
  geo.computeVertexNormals();
  const normals=geo.attributes.normal.array;
  for (let i=0;i<normals.length;i+=3) {
    if (!normals[i] && !normals[i+1] && !normals[i+2]) normals[i+1]=1;
  }
  const primitive=doc.createPrimitive()
    .setAttribute('POSITION',attribute(positions,'VEC3'))
    .setAttribute('NORMAL',attribute(normals,'VEC3'))
    .setAttribute('TEXCOORD_0',attribute(uv,'VEC2'))
    .setIndices(attribute(new Uint16Array(triangles),'SCALAR'))
    .setMaterial(materials[material]);
  scene.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(primitive)));
}

function addScree(side) {
  const values = new Float32Array(Uint8Array.from(read(side+'-scree.bin')).buffer);
  const corners = new IcosahedronGeometry(1,0).getAttribute('position');
  const xyz=[], colors=[];
  const tone=new Color();
  for(let i=0;i<values.length;i+=7) {
    const [x,y,z,size,r,g,b]=values.subarray(i,i+7);
    const turn=MathUtils.seededRandom()*Math.PI;
    const c=Math.cos(turn),s=Math.sin(turn);
    const height=.46+.64*MathUtils.seededRandom();
    tone.setRGB(r/255,g/255,b/255,'srgb').multiplyScalar(.52+.65*MathUtils.seededRandom());
    for(let k=0;k<corners.count;k++) {
      const px=corners.getX(k),py=corners.getY(k),pz=corners.getZ(k)*.76;
      xyz.push(x+size*(c*px+s*pz),y+size*(py*height-.15),z+size*(c*pz-s*px));
      colors.push(tone.r,tone.g,tone.b);
    }
  }
  const geo=new BufferGeometry();
  geo.setAttribute('position',new BufferAttribute(new Float32Array(xyz),3));
  geo.computeVertexNormals();
  const primitive=doc.createPrimitive()
    .setAttribute('POSITION',attribute(geo.attributes.position.array,'VEC3'))
    .setAttribute('NORMAL',attribute(geo.attributes.normal.array,'VEC3'))
    .setAttribute('COLOR_0',attribute(new Float32Array(colors),'VEC3'))
    .setMaterial(doc.createMaterial('Scree').setMetallicFactor(0).setRoughnessFactor(1));
  scene.addChild(doc.createNode(side+'Scree').setMesh(doc.createMesh().addPrimitive(primitive)));
}

try {
  execFileSync('python',['scripts/terrain.py',folder],{stdio:'inherit'});
  const materials = {Edge:doc.createMaterial('Edge').setBaseColorFactor([.038,.031,.029,1]).setDoubleSided(true).setMetallicFactor(0)};
  for (const name of ['Flank','Section']) {
    materials[name]=doc.createMaterial(name).setDoubleSided(true).setMetallicFactor(0)
      .setBaseColorTexture(texture(name+'-rock')).setRoughnessFactor(.93)
      .setEmissiveTexture(texture(name+'-heat')).setEmissiveFactor([1,.8,.42]);
  }
  for(const grid of JSON.parse(read('meshes.json'))) buildGrid(grid,materials);
  MathUtils.seededRandom(384);
  addScree('Front');
  addScree('Back');
  await MeshoptEncoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({'meshopt.encoder':MeshoptEncoder});
  await doc.transform(meshopt({encoder:MeshoptEncoder,level:'high',quantizeTexcoord:15}));
  writeFileSync('public/media/volcan.glb',await io.writeBinary(doc));
} finally {
  rmSync(folder,{recursive:true,force:true});
}
