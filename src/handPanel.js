import * as T from 'three';

const up=new T.Vector3(0,1,0);
const width=.245;

export function createHandPanel(panel,button) {
  const index=new T.Vector3(),pinky=new T.Vector3(),normal=new T.Vector3();
  const towardEye=new T.Vector3(),right=new T.Vector3();
  const basis=new T.Matrix4();
  const point=new T.Vector3(),uv=new T.Vector2();
  const fingers=['index','middle','ring','pinky'].map(name=>({
    name:name+'-finger-tip',last:new T.Vector3(),tracked:false
  }));
  let latched=false,ignoreUntil=0,pressed;

  function anchor(hand,viewer) {
    const joints=hand.joints;
    const a=joints['index-finger-phalanx-proximal'];
    const b=joints['pinky-finger-phalanx-proximal'];
    if(!a?.visible || !b?.visible) return false;
    a.getWorldPosition(index);
    b.getWorldPosition(pinky);
    // Across the knuckles toward the thumb is stable even for a closed fist.
    normal.subVectors(index,pinky).normalize();
    panel.position.lerpVectors(index,pinky,.5);
    towardEye.subVectors(viewer,panel.position).normalize();
    right.crossVectors(up,towardEye).normalize();
    // Keep the left fist beside the buttons, leaving them within reach.
    panel.position.addScaledVector(right,.16).addScaledVector(up,.04);
    const alignment=normal.dot(towardEye);
    towardEye.subVectors(viewer,panel.position).normalize();
    // Snap to a square reading angle for thumb-in, limit extreme tilt elsewhere.
    const facing=.58+.42*T.MathUtils.smoothstep(alignment,.25,.78);
    normal.lerp(towardEye,facing).normalize();
    basis.lookAt(normal,zero,up);
    panel.quaternion.setFromRotationMatrix(basis);
    return true;
  }
  const zero=new T.Vector3();

  function reset() {
    for(const finger of fingers) finger.tracked=false;
    latched=false;
    pressed=undefined;
  }

  // Sweep fingertip spheres across the front plane. A full withdrawal is
  // required before another press, even if a different finger slides over it.
  function touch(hand) {
    let hover,trigger,close=false,near=false;
    for(const finger of fingers) {
      const joint=hand.joints[finger.name];
      if(!joint?.visible) {finger.tracked=false;continue;}
      panel.worldToLocal(joint.getWorldPosition(point));
      const radius=T.MathUtils.clamp(joint.jointRadius || .009,.006,.014);
      const inside=Math.abs(point.x)<width/2 && Math.abs(point.y)<width/2;
      if(inside && point.z>-.055 && point.z<.055) {
        near=true;
        const name=button(uv.set(.5+point.x/width,.5+point.y/width));
        hover??=name;
        if(!latched && finger.tracked && name && finger.last.z>radius &&
           point.z<=radius && point.distanceToSquared(finger.last)<.01) {
          trigger??=name;
        }
      }
      if(inside && point.z<.032 && point.z>-.09) close=true;
      finger.tracked=true;
      finger.last.copy(point);
    }
    const now=performance.now();
    if(trigger) {
      latched=true;
      pressed=trigger;
      ignoreUntil=now+320;
    }
    if(!close) latched=false;
    return {near,trigger,hover:latched?pressed:hover};
  }
  return {anchor,reset,touch,get suppressSelect(){return latched || performance.now()<ignoreUntil;}};
}
