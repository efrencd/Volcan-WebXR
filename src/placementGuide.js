import * as T from 'three';

// Render in the headset even when neither wrist is in view. The DOM overlay
// provides the equivalent instructions for handheld AR.
export function createPlacementGuide(scene) {
  const canvas=document.createElement('canvas');
  canvas.width=1280;
  canvas.height=208;
  const ctx=canvas.getContext('2d');
  const texture=new T.CanvasTexture(canvas);
  texture.colorSpace=T.SRGBColorSpace;
  const sign=new T.Mesh(new T.PlaneGeometry(.96,.156),
    new T.MeshBasicMaterial({map:texture,transparent:true,depthTest:false,depthWrite:false,toneMapped:false}));
  sign.name='PlacementGuide';
  sign.renderOrder=99;
  sign.visible=false;
  scene.add(sign);
  let previous;
  function show(viewer,rotation,source,ready,unavailable) {
    sign.visible=true;
    sign.position.set(0,.325,-1.25).applyQuaternion(rotation).add(viewer);
    sign.quaternion.copy(rotation);
    const hand=source?.hand;
    let title='Coloca el volcán con la mano derecha';
    let instruction='Apunta al suelo o a una mesa hasta ver el círculo.';
    if(ready) {
      instruction=hand?'Junta el pulgar y el índice para colocarlo en el círculo.'
        :'Pulsa el gatillo derecho para colocarlo en el círculo.';
    }
    if(!source) instruction='Levanta la mano derecha o el mando y apunta al suelo.';
    else if(unavailable) {
      title='No se detecta el suelo';
      instruction='Comprueba los permisos de espacio físico del visor.';
    }
    const key=title+instruction;
    if(previous===key) return;
    previous=key;
    ctx.clearRect(0,0,canvas.width,canvas.height);
    ctx.beginPath();
    ctx.roundRect(4,4,1272,200,45);
    ctx.fillStyle='#111318f5';
    ctx.fill();
    ctx.lineWidth=3;
    ctx.strokeStyle='#515359';
    ctx.stroke();
    ctx.textAlign='center';
    ctx.fillStyle=ready?'#65ffe1':'#ff914e';
    ctx.font='bold 54px sans-serif';
    ctx.fillText(title,640,86,1200);
    ctx.font='43px sans-serif';
    ctx.fillStyle='#ffffff';
    ctx.fillText(instruction,640,151,1200);
    texture.needsUpdate=true;
  }
  return {show,hide(){sign.visible=false;}};
}
