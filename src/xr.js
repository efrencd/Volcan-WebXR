import * as T from 'three';

import { createShockwave } from './shockwave.js';
import { createTeleport } from './teleport.js';
import { createPlacementGuide } from './placementGuide.js';
import { createHandPanel } from './handPanel.js';
import { createFloor } from './floor.js';
import { loadHand, loadTouchPlus } from './controllers.js';

const tableSize=1.3;
const maxSize=tableSize*1.2**2;
const conduitScale=84;
const baseDistance=5.5;

function wristPanel(credits) {
  const controlsHeight=678;
  const canvas=document.createElement('canvas');
  canvas.width=768;
  canvas.height=768;
  const ctx=canvas.getContext('2d');
  const texture=new T.CanvasTexture(canvas);
  texture.colorSpace=T.SRGBColorSpace;
  const panel=new T.Mesh(new T.PlaneGeometry(.245,.245),
    new T.MeshBasicMaterial({map:texture,transparent:true,depthTest:false,depthWrite:false,toneMapped:false}));
  panel.renderOrder=100;
  const normalItems=[
    ['mode',28,100],['eruption',393,100],['smaller',28,269],
    ['larger',393,269],['sound',28,438],['relocate',393,438],
    ['life',28,607,712,133]
  ];
  const lifeItems=[
    ['sound',28,100],['eruption',393,100],['relocate',28,269,712],['life',28,438,712]
  ];
  let items=normalItems;
  let previous='';
  function draw(state,hover) {
    const {open,active,audible,placing,placed,ready,unavailable,lifeSize,byHand}=state;
    const key=[open,active,audible,placing,placed,ready,unavailable,lifeSize,byHand,hover].join('/');
    if(previous===key) return;
    previous=key;
    items=lifeSize?lifeItems:normalItems;
    ctx.clearRect(0,0,768,768);
    function box(x,y,w,h,r,fill) {
      ctx.fillStyle=fill;
      ctx.beginPath();
      ctx.roundRect(x,y,w,h,r);
      ctx.fill();
    }
    box(0,0,768,768,42,'#17181cf5');
    ctx.fillStyle='#dedee3';
    ctx.font='30px sans-serif';
    ctx.textAlign='center';
    credits.forEach((line,i)=>ctx.fillText(line,384,697+i*38));
    // Keep button rendering and both ray and fingertip hit tests in the same coordinates.
    ctx.save();
    ctx.scale(1,controlsHeight/768);
    if(lifeSize) {
      ctx.textAlign='center';
      ctx.fillStyle='#65ffe1';
      ctx.font='bold 35px sans-serif';
      ctx.fillText('Teletransporte',384,653);
      ctx.fillStyle='white';
      ctx.font='32px sans-serif';
      ctx.fillText(byHand?'Apunta al suelo con la derecha':'Apunta al suelo con el mando derecho',384,696);
      ctx.fillText(byHand?'y junta el índice y el pulgar.':'y pulsa el gatillo.',384,736);
    }
    ctx.fillStyle='#ff752a';
    ctx.font='bold 34px sans-serif';
    ctx.textAlign='left';
    const guidance=unavailable ? 'Sin detección de suelo' : 'Apunta al suelo o a una mesa';
    ctx.fillText(placing ? (ready ? 'Pulsa para colocar' : guidance) : lifeSize?'TAMAÑO REAL':'VOLCÁN XR',34,63);
    box(580,18,160,63,25,hover==='exit'?'#ff6020':'#3e4148');
    ctx.fillStyle='white';
    ctx.textAlign='center';
    ctx.fillText('Salir',660,61);
    const labels={mode:open?'Cerrar':'Abrir',eruption:active?'Detener':'Erupción',
      smaller:'Reducir',larger:'Ampliar',sound:audible?'Silenciar':'Sonido',relocate:lifeSize?'Centrar en la base':placing && placed?'Cancelar':'Reubicar',
      life:lifeSize?'Volver a realidad mixta':'Tamaño real'};
    for(const [name,x,y,w=347,h=148] of items) {
      box(x,y,w,h,25,hover===name?'#ea5718':name==='eruption'?'#89320d':name==='life'?'#ad4112':'#34373e');
      ctx.fillStyle='white';
      ctx.font='bold 43px sans-serif';
      ctx.fillText(labels[name],x+w/2,y+h/2+15);
    }
    ctx.restore();
    texture.needsUpdate=true;
  }
  function button(uv) {
    const x=uv.x*768, y=(1-uv.y)*768*768/controlsHeight;
    if(x>=580 && x<=740 && y>=18 && y<=81) return 'exit';
    return items.find(([,left,top,w=347,h=148])=>x>=left && x<left+w && y>=top && y<top+h)?.[0];
  }
  return {panel,draw,button};
}

export function createXR({renderer,scene,camera,model,controls,resetView,resize,action,state,status,showCut,resumeAudio=()=>{},waveCue=()=>{}}) {
  const overlay=document.querySelector('#xr-overlay');
  const hint=document.querySelector('#xr-status');
  const credits=Array.from(document.querySelectorAll('.intro .credit span'),line=>line.textContent);
  const caption=document.createElement('small');
  caption.className='credit';
  caption.textContent=credits.join(' ');
  overlay.querySelector('.xr-actions').append(caption);
  const {panel,draw,button}=wristPanel(credits);
  panel.visible=false;
  scene.add(panel);
  const reticle=new T.Mesh(new T.RingGeometry(.074,.082,48),
    new T.MeshBasicMaterial({color:0xff9f58,side:T.DoubleSide,depthTest:false,depthWrite:false,transparent:true}));
  reticle.geometry.rotateX(-Math.PI/2);
  reticle.renderOrder=90;
  reticle.visible=false;
  scene.add(reticle);
  // XR alpha-blend compositors may clear scene.background to transparent.
  // Draw black into both eyes before any geometry, leaving depth untouched.
  const blackout=new T.Mesh(new T.SphereGeometry(10,12,8),new T.MeshBasicMaterial({
    color:0,side:T.BackSide,depthTest:false,depthWrite:false,toneMapped:false
  }));
  blackout.renderOrder=-1000;
  blackout.frustumCulled=false;
  blackout.visible=false;
  scene.add(blackout);
  const raycaster=new T.Raycaster();
  const viewer=new T.Vector3(),offset=new T.Vector3();
  const headRotation=new T.Quaternion();
  let ground, floorY;
  const gripTilt=new T.Quaternion().setFromAxisAngle(new T.Vector3(1,0,0),-.4);
  const handPanel=createHandPanel(panel,button);
  const teleport=createTeleport(scene);
  const wave=createShockwave(scene,model,()=>{
    if(!state().active) action('eruption');
  },waveCue);
  const guide=createPlacementGuide(scene);
  const relocateButton=overlay.querySelector('[data-action=relocate]');
  let session,viewerSource,floorSpace,starting=false,placed=false,placing=false;
  let candidateOwner, candidateTime=0, scanStart=0;
  // Remember hand input across temporary input-source disconnects. Otherwise
  // a headset with DOM overlay support would show the mobile menu on loss.
  let handMode=false;
  let size=.47;
  let room;
  const lifeButton=overlay.querySelector('[data-action=life]');
  const roomButtons=overlay.querySelectorAll('[data-action=mode],[data-action=smaller],[data-action=larger]');

  function cancelSource(source) {
    // The runtime may already have invalidated all sources on session end.
    try { source?.cancel(); }
    catch(error) { if(error.name!=='InvalidStateError') throw error; }
  }

  function releaseSource(device) {
    cancelSource(device.hitSource);
    device.hitSource=null;
    device.request=null;
  }

  function trackPointer(device) {
    const source=device.source;
    if(!session?.requestHitTestSource || source?.targetRayMode!=='tracked-pointer' ||
       !source.targetRaySpace || device.request) return;
    const current=session;
    const request=Promise.resolve().then(()=>current.requestHitTestSource({space:source.targetRaySpace}));
    device.request=request;
    request.then(hit=>{
      if(device.request===request) device.hitSource=hit;
      else cancelSource(hit);
    }).catch(()=>{ /* The local-floor plane is available on headsets without ray hit tests. */ });
  }

  function handTracked(device,frame,ref) {
    const {hand,source,ray,joints}=device;
    // Three keeps the hand group alive while an input source is connected,
    // even if the current frame no longer provides any joint poses.
    if(!hand.visible || !ray.visible || !ref || joints.length!==25 ||
        (session.visibilityState && session.visibilityState!=='visible')) return false;
    const wrist=source.hand.get?.('wrist');
    if(wrist && frame.getJointPose) {
      const pose=frame.getJointPose(wrist,ref);
      if(!pose || pose.emulatedPosition) return false;
    }
    for(const joint of joints) {
      if(!joint.visible || !Number.isFinite(joint.position.lengthSq()) ||
          !Number.isFinite(joint.quaternion.lengthSq())) return false;
    }
    const a=hand.joints['index-finger-phalanx-proximal'];
    const b=hand.joints['pinky-finger-phalanx-proximal'];
    return a.position.distanceToSquared(b.position)>.0001;
  }

  const devices=[0,1].map(index=>{
    const ray=renderer.xr.getController(index);
    const grip=renderer.xr.getControllerGrip(index);
    const hand=renderer.xr.getHand(index);

    const line=new T.Line(new T.BufferGeometry().setFromPoints([new T.Vector3(),new T.Vector3(0,0,-1)]),
      new T.LineBasicMaterial({color:0xff984d,transparent:true,opacity:.8}));
    line.visible=false;
    ray.add(line);
    scene.add(ray,grip,hand);
    const device={ray,grip,hand,line};
    function disconnect() {
      if(device.source?.handedness==='right') teleport.hide();
      if(device.source?.hand && device.source.handedness==='left') panel.visible=false;
      device.handTracked=false;
      device.joints=null;
      device.startedOnPanel=false;
      releaseSource(device);
      handPanel.reset();
      device.source=null;
      line.visible=false;
      if(device.controller) grip.remove(device.controller.object);
      device.controller=null;
      if(device.handModel) hand.remove(device.handModel.object);
      device.handModel=null;
      if(device===candidateOwner) clearCandidate();
    }
    device.disconnect=disconnect;
    ray.addEventListener('connected',event=>{
      disconnect();
      const source=event.data;
      device.source=source;
      trackPointer(device);
      const side=source.handedness==='left'?'left':'right';
      if(source.hand) {
        handMode=true;
        device.joints=Object.values(hand.joints);
        loadHand(side).then(handModel=>{
          if(device.source!==source) return;
          device.handModel=handModel;
          handModel.object.visible=false;
          hand.add(handModel.object);
        }).catch(error=>console.warn('WebXR hand',error));
      } else if(source.gripSpace && source.targetRayMode==='tracked-pointer') {
        loadTouchPlus(side).then(controller=>{
          if(device.source!==source) return;
          device.controller=controller;
          grip.add(controller.object);
        }).catch(error=>console.warn('Touch Plus',error));
      }
    });
    ray.addEventListener('disconnected',disconnect);
    ray.addEventListener('selectstart',()=>{
      device.startedOnPanel=Boolean(hitPanel(device) || (device.source?.hand && handPanel.suppressSelect));
    });
    ray.addEventListener('select',()=>{
      if(!session || wave.active || wave.pushing) return;
      if(!device.source || (device.source.hand && (!device.handTracked || handPanel.suppressSelect))) return;
      const hit=hitPanel(device);
      if(hit) {
        const name=button(hit.uv);
        if(name) action(name);
        return;
      }
      if(device.startedOnPanel) return;
      resumeAudio();
      if(room && device.source?.handedness==='right') {
        teleport.commit(device,viewer,model,ground);
        return;
      }
      if(placing) {
        if(!reticle.visible || (candidateOwner && device!==candidateOwner) ||
           performance.now()-candidateTime>250) return;
        model.position.copy(reticle.position);
        faceViewer();
        placed=true;
        model.visible=true;
        finishPlacement();
      } else if(!handMode && !panel.visible && !session.domOverlayState) action(room?'life':'mode');
    });
    return device;
  });

  function hitPanel(device) {
    if(!panel.visible || !device.ray.visible) return;
    device.ray.updateWorldMatrix(true,false);
    raycaster.setFromXRController(device.ray);
    return raycaster.intersectObject(panel,false)[0];
  }
  function faceViewer() {
    model.rotation.y=Math.atan2(model.position.x-viewer.x,model.position.z-viewer.z);
  }
  function clearCandidate() {
    reticle.visible=false;
    candidateOwner=null;
  }

  function finishPlacement() {
    guide.hide();
    placing=false;
    clearCandidate();
    relocateButton.textContent='Reubicar';
    hint.textContent='Explora el volcán desde cualquier ángulo.';
  }

  function centerBase() {
    wave.reset();
    teleport.hide();
    // Anchor once in the room so leaning and walking still produce parallax.
    offset.set(0,0,-1).applyQuaternion(headRotation);
    offset.y=0;
    if(offset.lengthSq()<.001) offset.set(0,0,-1);
    model.rotation.y=Math.atan2(offset.x,offset.z);
    model.scale.setScalar(conduitScale);
    model.position.copy(viewer).addScaledVector(offset.normalize(),baseDistance);
    model.position.y=floorY ?? viewer.y-1.6;
    if(!ground) {
      ground=createFloor();
      scene.add(ground);
    }
    ground.position.copy(model.position);
    ground.position.y-=.003;
    ground.quaternion.copy(model.quaternion);
    model.visible=true;
    blackout.position.copy(viewer);
  }

  function toggleLifeSize() {
    if(!session) return;
    wave.reset();
    if(!room) {
      guide.hide();
      room={position:model.position.clone(),rotation:model.rotation.clone(),open:state().open,placing,far:camera.far};
      camera.far=320;
      placing=false;
      clearCandidate();
      if(!room.open) showCut(true);
      centerBase();
      relocateButton.textContent='Centrar en la base';
      hint.textContent='Tamaño real · Base del volcán';
    } else {
      teleport.hide();
      const previous=room;
      room=undefined;
      camera.far=previous.far;
      if(!previous.open) showCut(false);
      model.position.copy(previous.position);
      model.rotation.copy(previous.rotation);
      model.scale.setScalar(size);
      model.visible=placed;
      if(previous.placing) relocate();
      else finishPlacement();
    }
    camera.updateProjectionMatrix();
    blackout.visible=ground.visible=Boolean(room);
    lifeButton.textContent=room?'Volver a realidad mixta':'Tamaño real';
    for(const button of roomButtons) button.hidden=Boolean(room);
  }

  function relocate() {
    wave.reset();
    if(room) return centerBase();
    if(placing && placed) {
      finishPlacement();
      return;
    }
    clearCandidate();
    placing=true;
    scanStart=performance.now();
    model.visible=placed;
    relocateButton.textContent=placed?'Cancelar':'Reubicar';
    hint.textContent='Busca una superficie horizontal y pulsa cuando veas el círculo.';
  }

  function aim(frame,device) {
    clearCandidate();
    const ref=renderer.xr.getReferenceSpace();
    if(!ref || (device && hitPanel(device))) return;
    const source=device ? device.hitSource : viewerSource;
    let found=false;
    if(source) {
      for(const hit of frame.getHitTestResults(source)) {
        const matrix=hit.getPose(ref)?.transform.matrix;
        if(!matrix || matrix[5]<.965) continue;
        reticle.position.fromArray(matrix,12);
        found=true;
        break;
      }
    }
    // A tracked floor is a geometric fallback for controllers. Never place
    // at an arbitrary distance from the head when tracking is unavailable.
    if(!found && floorSpace) {
      const floor=frame.getPose(floorSpace,ref);
      if(floor) {
        const ray=raycaster.ray;
        if(device) raycaster.setFromXRController(device.ray);
        else {
          ray.origin.copy(viewer);
          renderer.xr.getCamera().getWorldDirection(ray.direction);
        }
        const dy=floor.transform.position.y-ray.origin.y;
        const distance=dy/ray.direction.y;
        if(ray.direction.y<-.07 && distance>.05 && distance<8) {
          ray.at(distance,reticle.position);
          found=true;
        }
      }
    }
    if(!found) return;
    reticle.visible=true;
    candidateOwner=device;
    candidateTime=performance.now();
  }

  function scaleBy(factor) {
    if(room) return;
    wave.reset();
    // Keep the previous maximum as a detent, then allow two more full steps.
    const limit=size<tableSize && factor>1 ? tableSize : maxSize;
    size=T.MathUtils.clamp(size*factor,.15,limit);
    model.scale.setScalar(size);
  }
  function update(frame,now=performance.now()) {
    if(!frame || !session) return;
    const xrCamera=renderer.xr.getCamera();
    const ref=renderer.xr.getReferenceSpace();
    // Use the centre of the headset, not an individual eye or desktop camera.
    const pose=ref && frame.getViewerPose?.(ref)?.transform;
    if(pose) {
      viewer.copy(pose.position);
      headRotation.copy(pose.orientation);
    } else {
      xrCamera.getWorldPosition(viewer);
      xrCamera.getWorldQuaternion(headRotation);
    }
    const trackedFloor=floorSpace && ref && frame.getPose(floorSpace,ref)?.transform.position.y;
    if(Number.isFinite(trackedFloor)) {
      if(room && floorY===undefined) {
        model.position.y=trackedFloor;
        ground.position.y=trackedFloor-.003;
      }
      floorY=trackedFloor;
    }
    if(room) {
      blackout.position.copy(viewer);
      ground.material.uniforms.time.value=performance.now()*.001;
    }
    for(const device of devices) {
      if(!device.source?.hand) continue;
      device.handTracked=Boolean(pose || !frame.getViewerPose) && handTracked(device,frame,ref);
      device.handModel?.update(device.hand.joints,device.handTracked);
    }
    const tracked=devices.filter(item=>item.source?.targetRayMode==='tracked-pointer' &&
      item.ray.visible && (!item.source.hand || item.handTracked));
    if(tracked.some(item=>!item.source.hand) && !devices.some(item=>item.source?.hand)) handMode=false;
    const left=tracked.find(item=>item.source.handedness==='left');
    const right=tracked.find(item=>item.source.handedness==='right');
    const pointer=right ?? (handMode?undefined:tracked[0]);
    if(placing || !model.visible || (session.visibilityState && session.visibilityState!=='visible')) {
      wave.reset();
    } else {
      wave.update(now*.001,right?.handTracked?right.hand:null,viewer,headRotation);
    }
    const onHand=Boolean(left?.source.hand && handPanel.anchor(left.hand,viewer));
    panel.visible=!wave.active && (onHand || (!handMode && tracked.length>0));
    overlay.classList.toggle('active',Boolean(session.domOverlayState) && !handMode && !panel.visible && !wave.active);
    let hover,contact;
    if(panel.visible) {
      panel.material.depthTest=onHand;
      if(!onHand) {
        if(left?.grip.visible) {
          left.grip.getWorldQuaternion(panel.quaternion);
          left.grip.getWorldPosition(panel.position);
          offset.set(0,.162,-.06).applyQuaternion(panel.quaternion);
          panel.position.add(offset);
          panel.quaternion.multiply(gripTilt);
        } else {
          offset.set(-.31,-.15,-.72).applyQuaternion(headRotation);
          panel.position.copy(viewer).add(offset);
          panel.quaternion.copy(headRotation);
        }
      }
      panel.updateMatrixWorld();
      if(onHand && right?.source.hand && !wave.pushing) contact=handPanel.touch(right.hand);
    }
    if(!contact) handPanel.reset();
    if(contact?.trigger) action(contact.trigger);
    if(!session) return;
    const firstPlacement=placing && !placed;
    const placementPointer=firstPlacement?right:pointer;
    const unavailable=placing && performance.now()-scanStart>4000 &&
      !floorSpace && !(placementPointer ? placementPointer.hitSource : viewerSource);
    if(placing) {
      if(contact?.near || (handMode && !right) || (firstPlacement && panel.visible && !right)) clearCandidate();
      else aim(frame,placementPointer);
      if(firstPlacement && (handMode || panel.visible || !session.domOverlayState)) {
        guide.show(viewer,headRotation,right?.source,reticle.visible,unavailable);
      } else guide.hide();
      const message=unavailable ? 'Sin detección de superficies. Revisa los permisos de espacio físico.' :
        reticle.visible?'Toca la pantalla para colocar el volcán en el círculo.':'Apunta al suelo o a una mesa para colocar el volcán.';
      if(hint.textContent!==message) hint.textContent=message;
    }
    if(!wave.active && room && right && !contact?.near && !handPanel.suppressSelect && !hitPanel(right)) {
      teleport.aim(right,ground,viewer);
    } else teleport.hide();
    for(const device of devices) {
      device.controller?.update(device.source.gamepad);
      device.line.visible=!wave.active && device===(firstPlacement?right:pointer) && !contact?.near && !teleport.visible;
      if(!device.line.visible) continue;
      const hit=hitPanel(device);
      device.line.scale.z=hit?.distance ?? (reticle.visible ? reticle.position.distanceTo(raycaster.ray.origin) : .53);
      if(hit) hover=button(hit.uv);
    }
    if(panel.visible) draw({...state(),lifeSize:Boolean(room),byHand:Boolean(right?.source.hand),placed,placing,unavailable,ready:reticle.visible},contact?.near?contact.hover:hover);
  }
  function cleanup() {
    wave.reset();
    if(room) toggleLifeSize();
    guide.hide();
    teleport.hide();
    cancelSource(viewerSource);
    viewerSource=undefined;
    floorSpace=undefined;
    floorY=undefined;
    clearCandidate();
    placing=false;
    session=undefined;
    overlay.classList.remove('active');
    panel.visible=false;
    reticle.visible=false;
    placed=false;
    handMode=false;
    for(const device of devices) device.disconnect();
    model.position.set(0,0,0);
    model.scale.setScalar(1);
    model.rotation.set(0,0,0);
    model.visible=true;
    controls.enabled=true;
    resetView();
    requestAnimationFrame(resize);
  }
  async function enter() {
    if(starting || session) return;
    starting=true;
    try {
      const current=await navigator.xr.requestSession('immersive-ar',{
        optionalFeatures:['hit-test','dom-overlay','hand-tracking','local-floor'],
        domOverlay:{root:overlay}
      });
      session=current;
      current.addEventListener('visibilitychange',()=>{
        if(session===current && current.visibilityState==='visible') resumeAudio();
      });
      current.addEventListener('end',cleanup,{once:true});
      controls.enabled=false;
      model.scale.setScalar(size);
      relocate();
      await renderer.xr.setSession(current);
      if(current!==session) return;
      resumeAudio();
      current.requestReferenceSpace('local-floor').then(space=>{
        if(session===current) floorSpace=space;
      }).catch(()=>{});
      for(const device of devices) trackPointer(device);
      if(current.requestHitTestSource) {
        current.requestReferenceSpace('viewer')
          .then(space=>current.requestHitTestSource({space}))
          .then(source=>{
            if(session===current) viewerSource=source;
            else cancelSource(source);
          }).catch(()=>{});
      }
    } catch(error) {
      if(session) await session.end().catch(()=>{});
      status.textContent=error.name==='NotAllowedError'?'Se necesita permiso para iniciar la realidad mixta.':'No se pudo iniciar la realidad mixta.';
    } finally { starting=false; }
  }
  overlay.querySelector('.xr-actions').addEventListener('beforexrselect',event=>event.preventDefault());
  return {enter,update,viewer,headRotation,faceViewer,relocate,scaleBy,toggleLifeSize,get lifeSize(){return Boolean(room);},exit:()=>session?.end(),get active(){return Boolean(session);}};
}
