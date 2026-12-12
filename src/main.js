import './style.css';
import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { createXR } from './xr.js';
import { createEffects } from './effects.js';
import { createSound } from './sound.js';

const canvas=document.querySelector('#canvas');
const fallback=document.querySelector('#viewer-fallback');
const status=document.querySelector('#status');
const viewer=document.querySelector('.viewer');
const arButtons=document.querySelectorAll('[data-ar]');
const modeButtons=document.querySelectorAll('[data-mode]');
const sound=createSound(refresh);
let open=false;
let model, effects, xr;


function state() {
  return {open,active:effects?.active,audible:sound.audible};
}

function refresh() {
  const {active,audible}=state();
  for(const button of modeButtons) {
    button.setAttribute('aria-pressed',String((button.dataset.mode==='Interior')===open));
  }
  document.querySelector('[data-action=mode]').textContent=open?'Cerrar':'Abrir';
  for(const button of document.querySelectorAll('[data-action=eruption]')) {
    button.textContent=active?'Detener':'Erupción';
    button.classList.toggle('active',Boolean(active));
  }
  const label=audible?'Silenciar':'Activar sonido';
  const soundButton=document.querySelector('.tool[data-action=sound]');
  soundButton.title=label;
  soundButton.setAttribute('aria-label',label);
  soundButton.classList.toggle('audible',audible);
  document.querySelector('.xr-actions [data-action=sound]').textContent=audible?'Silenciar':'Sonido';
}

function unlock() {
  sound.start();
  refresh();
}

function showCut(value) {
  open=value;
  if(model) {
    for(const name of ['Front','FrontEdge','FrontFloor','FrontScree']) model.getObjectByName(name).visible=!open;
    model.getObjectByName('Cut').visible=open;
    effects.setOpen(open);
    if(open && xr?.active) xr.faceViewer();
  } else fallback.src=open?'/media/interior.webp':'/media/exterior.webp';
  refresh();
}

function action(name) {
  if(name==='sound' && (sound.audible || !sound.enabled)) sound.toggle();
  else unlock();
  switch(name) {
    case 'mode': if(!xr.lifeSize) showCut(!open); break;
    case 'life': xr.toggleLifeSize(); break;
    case 'eruption': effects.toggle(); break;
    case 'relocate': xr.relocate(); break;
    case 'smaller': xr.scaleBy(1/1.2); break;
    case 'larger': xr.scaleBy(1.2); break;
    case 'exit': xr.exit(); break;
  }
  refresh();
}

modeButtons.forEach(button=>button.addEventListener('click',()=>{
  unlock();
  showCut(button.dataset.mode==='Interior');
}));
document.querySelector('#fullscreen').addEventListener('click',async()=>{
  try {
    if(document.fullscreenElement) await document.exitFullscreen();
    else await viewer.requestFullscreen();
  } catch { status.textContent='La pantalla completa no está disponible en este navegador.'; }
});

async function init() {
  const renderer=new T.WebGLRenderer({alpha:true,antialias:true});
  renderer.setPixelRatio(Math.min(window.devicePixelRatio,1.65));
  renderer.toneMapping=T.ACESFilmicToneMapping;
  renderer.toneMappingExposure=1.13;
  renderer.xr.enabled=true;
  renderer.xr.setReferenceSpaceType('local');
  canvas.append(renderer.domElement);
  const scene=new T.Scene();
  const camera=new T.PerspectiveCamera(36,1,.015,45);
  const controls=new OrbitControls(camera,renderer.domElement);
  const pan=document.querySelector('#pan');
  controls.enablePan=true;
  controls.mouseButtons.MIDDLE=T.MOUSE.PAN;
  function setPan(enabled) {
    controls.mouseButtons.LEFT=enabled?T.MOUSE.PAN:T.MOUSE.ROTATE;
    pan.setAttribute('aria-pressed',String(enabled));
    canvas.classList.toggle('panning',enabled);
  }
  pan.addEventListener('click',()=>setPan(controls.mouseButtons.LEFT!==T.MOUSE.PAN));
  renderer.domElement.addEventListener('auxclick',event=>{
    if(event.button===1) event.preventDefault();
  });
  controls.enableDamping=true;
  controls.minDistance=.53;
  controls.maxDistance=6;
  controls.maxPolarAngle=Math.PI*.49;
  let eruptionLift=0;
  function resetView() {
    setPan(false);
    eruptionLift=0;
    // Flush inertia from the preceding drag before applying the default pose.
    controls.enableDamping=false;
    controls.update();
    controls.enableDamping=true;
    controls.target.set(0,.16,0);
    camera.position.set(.68,1.41,-2.74);
    controls.update();
  }
  resetView();
  document.querySelector('#reset').addEventListener('click',resetView);
  scene.add(new T.HemisphereLight(0xfff6ee,0x9393a0,1.36));
  const sun=new T.DirectionalLight(0xffebd8,2.52);
  sun.position.set(-2.9,3,-1.7);
  const rim=new T.DirectionalLight(0xbcd4ff,1.95);
  rim.position.set(1,1.4,3);
  scene.add(sun,rim);

  function baseFov() {
    return Math.max(32,2*Math.atan(.465/camera.aspect)*180/Math.PI);
  }
  function resize() {
    if(renderer.xr.isPresenting) return;
    const {clientWidth:w,clientHeight:h}=canvas;
    if(!w || !h) return;
    camera.aspect=w/h;
    camera.fov=baseFov();
    camera.updateProjectionMatrix();
    renderer.setSize(w,h,false);
  }
  new ResizeObserver(resize).observe(canvas);
  resize();

  const arCheck=navigator.xr?.isSessionSupported('immersive-ar').catch(()=>false) ?? false;
  const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const gltf=await loader.loadAsync('/media/volcan.glb?v=6');
  model=gltf.scene;
  effects=createEffects(model);
  scene.add(model);
  showCut(open);
  xr=createXR({renderer,scene,camera,model,controls,resetView,resize,action,state,status,showCut,resumeAudio:sound.start,waveCue:sound.waveCue});
  fallback.hidden=true;
  for(const button of document.querySelectorAll('[data-action]')) {
    button.disabled=false;
    button.addEventListener('click',()=>action(button.dataset.action));
  }
  canvas.addEventListener('pointerdown',unlock);
  canvas.addEventListener('wheel',unlock,{passive:true});
  arButtons.forEach(button=>button.addEventListener('click',()=>{unlock();xr.enter();}));
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden && !xr.active) sound.silence();
    else if(!document.hidden && xr.active) sound.start();
  });
  const emitter=new T.Vector3(),listener=new T.Vector3();
  const lake=new T.Vector3();
  const headRotation=new T.Quaternion();
  function listenerSpace(point) {
    return model.localToWorld(point).sub(listener).applyQuaternion(headRotation);
  }
  let last=0;
  let previousActive=false;
  let inView=true;
  const sectionDirection=new T.Vector3();
  modeButtons.forEach(button=>button.addEventListener('click',()=>{
    if(!open || xr.active) return;
    sectionDirection.subVectors(camera.position,controls.target);
    if(sectionDirection.z>-.2) {
      camera.position.set(.23,.44,-.92).normalize().multiplyScalar(sectionDirection.length()).add(controls.target);
      controls.update();
    }
  }));
  new IntersectionObserver(([entry])=>{inView=entry.isIntersecting;}).observe(canvas);
  renderer.setAnimationLoop((now,frame)=>{
    if(!frame && (!inView || document.hidden)) {sound.silence();last=0;return;}
    if(!frame && now-last<1000/40) return;
    const dt=last?Math.min(.25,(now-last)/1000):0;
    last=now;
    if(frame) xr.update(frame,now);
    else controls.update();
    const surge=effects.update(dt,model.scale.x);
    if(previousActive!==effects.active) {
      previousActive=effects.active;
      refresh();
    }
    // Ease the framing upward during a burst, preserving the user's orbit and zoom.
    if(!frame) {
      const shift=(surge*.39-eruptionLift)*(1-Math.exp(-dt*5));
      eruptionLift+=shift;
      controls.target.y+=shift;
      camera.position.y+=shift;
      const base=baseFov();
      const fov=base+surge*13;
      if(camera.fov!==fov) {camera.fov=fov;camera.updateProjectionMatrix();}
    }
    renderer.render(scene,camera);
    if(frame) {
      listener.copy(xr.viewer);
      headRotation.copy(xr.headRotation);
    } else {
      camera.getWorldPosition(listener);
      camera.getWorldQuaternion(headRotation);
    }
    const height=xr.lifeSize ? T.MathUtils.clamp((listener.y-model.position.y)/model.scale.x,.02,.56)
      : open ? .16+.4*surge : .56;
    headRotation.invert();
    listenerSpace(emitter.set(0,height,0));
    // Measure height before rotating into head space: looking up from
    // inside the volcano must never open the crater audio gate.
    const lakeHeight=.558;
    const aboveLake=listener.y-model.position.y-lakeHeight*model.scale.x;
    listenerSpace(lake.set(0,lakeHeight,open?.042:0));
    sound.update(emitter,surge,open,model.visible,Boolean(frame),xr.lifeSize,lake,aboveLake,model.scale.x);
  });
  const available=await arCheck;
  arButtons.forEach(button=>button.disabled=!available);
  if(!available) status.textContent='La realidad mixta requiere un dispositivo y navegador compatibles con WebXR.';
}

init().catch(error=>{
  console.error(error);
  canvas.hidden=true;
  fallback.hidden=false;
  document.querySelector('#reset').hidden=true;
  document.querySelector('#pan').hidden=true;
  status.textContent='No se pudo cargar el visor 3D. Puedes explorar las imágenes del volcán.';
});
