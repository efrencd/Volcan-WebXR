import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const base = '/media/touch-plus/';
const models = new Map();
let profile;

// Meshes, grip origin and button travel are from the WebXR Input Profiles assets.
export async function loadTouchPlus(side) {
  if (!models.has(side)) {
    profile ??= fetch(base+'profile.json').then(response=>response.json());
    const asset = new GLTFLoader().loadAsync(base+side+'.glb');
    models.set(side,Promise.all([asset,profile]));
  }
  const [gltf,description] = await models.get(side);
  const object = gltf.scene.clone();
  const motion = [];
  for (const component of Object.values(description.layouts[side].components)) {
    for (const response of Object.values(component.visualResponses)) {
      if (response.valueNodeProperty !== 'transform') continue;
      const property = response.componentProperty;
      const index = component.gamepadIndices[property];
      const target = object.getObjectByName(response.valueNodeName);
      const min = object.getObjectByName(response.minNodeName);
      const max = object.getObjectByName(response.maxNodeName);
      if (target && min && max && index !== undefined) motion.push({target,min,max,property,index});
    }
  }
  function update(gamepad) {
    if (!gamepad) return;
    for (const {target,min,max,property,index} of motion) {
      const t = property === 'button' ? gamepad.buttons[index]?.value ?? 0 : ((gamepad.axes[index] ?? 0)+1)/2;
      target.position.lerpVectors(min.position,max.position,t);
      target.quaternion.slerpQuaternions(min.quaternion,max.quaternion,t);
    }
  }
  return {object,update};
}

// The WebXR generic-hand rig has 25 sibling bones in reference-space coordinates.
// Reuse each side's mesh when the runtime switches between hands and Touch Plus.
const handModels = new Map();
export async function loadHand(side) {
  if (!handModels.has(side)) {
    const asset = new GLTFLoader().loadAsync('/media/hands/'+side+'.glb').then(({scene})=>{
      const mesh=scene.getObjectByProperty('isSkinnedMesh',true);
      mesh.frustumCulled=false;
      mesh.material.color.setHex(0xcacdd3);
      mesh.material.roughness=.68;
      scene.visible=false;
      function update(joints,tracked) {
        scene.visible=tracked;
        if(!scene.visible) return;
        for(const bone of mesh.skeleton.bones) {
          const joint=joints[bone.name];
          bone.position.copy(joint.position);
          bone.quaternion.copy(joint.quaternion);
        }
      }
      return {object:scene,update};
    });
    handModels.set(side,asset);
    asset.catch(()=>handModels.delete(side));
  }
  return handModels.get(side);
}
