import * as T from 'three';

const fingers=['index','middle','ring','pinky'].map(name=>[
  name+'-finger-phalanx-proximal',name+'-finger-phalanx-intermediate',
  name+'-finger-phalanx-distal',name+'-finger-tip'
]);

// Compare straight-line length with the articulated length. This works
// with either hand, including palms that are tilted toward the ground.
function openHand(joints) {
  const wrist=joints.wrist.position;
  for(const [base,middle,end,tip] of fingers) {
    const a=joints[base].position,b=joints[middle].position;
    const c=joints[end].position,d=joints[tip].position;
    const length=a.distanceTo(b)+b.distanceTo(c)+c.distanceTo(d);
    if(length<.025 || a.distanceTo(d)<.9*length ||
       wrist.distanceTo(d)<wrist.distanceTo(a)+.34*length) return false;
  }
  const thumb=joints['thumb-tip'].position;
  const palm=wrist.distanceTo(joints['middle-finger-phalanx-proximal'].position);
  return thumb.distanceTo(joints['index-finger-phalanx-proximal'].position)>.48*palm &&
    thumb.distanceTo(joints['index-finger-tip'].position)>.6*palm &&
    thumb.distanceTo(joints['thumb-metacarpal'].position)>.52*palm;
}

export function createThrust() {
  const wrist=new T.Vector3(),palm=new T.Vector3(),shoulder=new T.Vector3();
  const knuckle=new T.Vector3();
  const right=new T.Vector3();
  const history=Array.from({length:64},()=>({point:new T.Vector3()}));
  let next=0,count=0,last=-Infinity,guardUntil=0;
  function reset() {count=0;guardUntil=0;}
  function sample(time,hand,viewer,rotation) {
    if(!hand || time-last>.12 || time<=last) reset();
    last=time;
    if(!hand) return false;
    right.set(1,0,0).applyQuaternion(rotation);
    right.y=0;
    right.normalize();
    const joints=hand.joints;
    joints.wrist.getWorldPosition(wrist);
    joints['middle-finger-phalanx-proximal'].getWorldPosition(knuckle);
    palm.lerpVectors(wrist,knuckle,.63);
    const length=wrist.distanceTo(knuckle);
    shoulder.copy(viewer).addScaledVector(right,.17);
    // The eyes sit forward of the shoulder line, particularly when
    // looking down at a model placed on the floor.
    shoulder.x-=right.z*.085;
    shoulder.z+=right.x*.085;
    shoulder.y-=.2;
    const reach=wrist.distanceTo(shoulder);
    // WebXR reports wrists and fingers but not elbows or arm span.
    const extended=reach>=T.MathUtils.clamp(length*4.9,.415,.52);
    for(let i=1;i<=count;i++) {
      const past=history[(next-i+history.length)%history.length];
      const elapsed=time-past.time;
      if(elapsed>.42) break;
      const delta=reach-past.reach;
      // Guard the menu before the fingers reach the panel plane.
      if(delta>Math.max(.055,.68*elapsed)) guardUntil=time+.14;
      if(!extended || elapsed<.075 || delta<Math.max(.15,.64*elapsed)) continue;
      if(wrist.distanceTo(past.point)>.135 && openHand(joints)) {
        reset();
        return true;
      }
    }
    const slot=history[next];
    slot.time=time;
    slot.reach=reach;
    slot.point.copy(wrist);
    next=(next+1)%history.length;
    count=Math.min(count+1,history.length);
    return false;
  }
  return {sample,reset,palm,get pushing(){return guardUntil>0 && last<guardUntil;}};
}
