// Local synthesis keeps the low rumble, intermittent bubbles and eruption in sync.
export function createSound(onStateChange=()=>{}) {
  let context, output, rumble, filter, core, lake, air;
  let enabled=true;
  let retryAfter=0;
  // All positions arrive in headset coordinates, in metres.
  function createEmitter(rolloff) {
    const spatial=context.createPanner();
    spatial.panningModel='HRTF';
    spatial.distanceModel='inverse';
    spatial.refDistance=.38;
    spatial.rolloffFactor=rolloff;
    spatial.maxDistance=30;
    const balance=context.createStereoPanner();
    spatial.connect(balance).connect(output);
    return {spatial,balance};
  }

  function positionEmitter(emitter,position,width,now) {
    const {spatial,balance}=emitter;
    const distance=Math.max(.08,Math.hypot(position.x,position.y,position.z));
    // Reinforce the lateral level difference on small headset speakers.
    balance.pan.setTargetAtTime(width*position.x/distance,now,.018);
    spatial.positionX.setTargetAtTime(position.x,now,.015);
    spatial.positionY.setTargetAtTime(position.y,now,.015);
    spatial.positionZ.setTargetAtTime(position.z,now,.015);
    return distance;
  }

  function smoothStep(t) {
    t=Math.min(1,Math.max(0,t));
    return t*t*(3-2*t);
  }

  function updateBubbles(position,aboveLake,scale,surge,now) {
    // Extend the previous listening radius fivefold at every scale.
    // The height check keeps the chamber silent even at miniature scales.
    const radius=5*(.12*scale+Math.min(.25,.6*scale));
    const distance=position ? Math.hypot(position.x,position.y,position.z) : Infinity;
    const gain=lake.amp.gain;
    if(!position || !(distance<radius && aboveLake>=0)) {
      if(lake.active) gain.setValueAtTime(0,now);
      lake.active=false;
      return;
    }
    lake.active=true;
    positionEmitter(lake,position,.73,now);
    const proximity=smoothStep((radius-distance)/(.65*radius));
    const heightFade=smoothStep(aboveLake/Math.min(.025,.05*scale));
    gain.setTargetAtTime((.25+.12*surge)*proximity*heightFade,now,.018);
  }

  function start() {
    if (!enabled || !window.AudioContext) return;
    if (context && context.state!=='closed') {
      if(context.state!=='running') context.resume().catch(()=>{});
      return;
    }
    context=new AudioContext();
    context.onstatechange=onStateChange;
    context.resume().catch(()=>{});
    output=context.createGain();
    output.gain.value=0;
    core=createEmitter(1.65);
    const compressor=context.createDynamicsCompressor();
    compressor.threshold.value=-10;
    compressor.knee.value=6;
    compressor.ratio.value=12;
    compressor.attack.value=.003;
    compressor.release.value=.16;
    output.connect(compressor).connect(context.destination);
    const buffer=context.createBuffer(1,context.sampleRate*9,context.sampleRate);
    air=buffer;
    const samples=buffer.getChannelData(0);
    for(let i=0;i<samples.length;i++) samples[i]=Math.random()*2-1;
    function noise(type,frequency,q,gain,sourceBuffer=buffer,emitter=core) {
      const source=context.createBufferSource();
      source.buffer=sourceBuffer;
      source.loop=true;
      const eq=context.createBiquadFilter();
      eq.type=type;
      eq.frequency.value=frequency;
      eq.Q.value=q;
      const amp=context.createGain();
      amp.gain.value=gain;
      source.connect(eq).connect(amp).connect(emitter.spatial);
      source.start();
      return {eq,amp};
    }
    const low=noise('lowpass',136,3,1);
    rumble=low.amp;
    filter=low.eq;
    noise('bandpass',380,.85,.18);
    noise('bandpass',2400,.76,.045);
    function createBubbles(seconds,pitchScale) {
      const bubbles=context.createBuffer(1,Math.floor(context.sampleRate*seconds),context.sampleRate);
      const water=bubbles.getChannelData(0);
      for(let j=0;j<seconds*6;j++) {
        const index=Math.floor(Math.random()*(water.length-context.sampleRate*.2));
        const pitch=(70+Math.random()**2*630)*pitchScale;
        for(let k=0;k<context.sampleRate*.19;k++) {
          const t=k/context.sampleRate;
          water[index+k]+=.39*Math.sin(6.283*pitch*t*(1+2.6*t))*Math.exp(-t*40)*Math.min(1,t*800);
        }
      }
      const emitter=createEmitter(0);
      emitter.amp=noise('bandpass',630*pitchScale,.48,0,bubbles,emitter).amp;
      return emitter;
    }
    lake=createBubbles(7.3,1.18);
  }
  function update(position,surge,open,visible,immersive,lifeSize=false,lakePosition,aboveLake,scale) {
    if(!context) return;
    if(immersive && enabled && context.state!=='running' && performance.now()>retryAfter) {
      // Some runtimes interrupt audio after the session transition completes.
      retryAfter=performance.now()+1500;
      start();
    }
    const now=context.currentTime;
    const level=immersive ? 3.35 : 1.1;
    const radius=lifeSize?1.65:immersive?.48:.38;
    if(core.spatial.refDistance!==radius) core.spatial.refDistance=radius;
    positionEmitter(core,position,immersive?.54:0,now);
    output.gain.setTargetAtTime(enabled && visible ? level*(open?1.12:1) : 0,now,.055);
    updateBubbles(enabled && visible ? lakePosition : null,aboveLake,scale,surge,now);
    rumble.gain.setTargetAtTime(1.37+.2*Math.sin(now*1.67)+surge*1.35,now,.09);
    filter.frequency.setTargetAtTime(117+17*Math.sin(now*3.1)+surge*255,now,.085);
  }
  // Short filtered wind on launch, then a lower thump only on contact.
  function waveCue(impact,position) {
    if(!enabled || context?.state!=='running') return;
    const now=context.currentTime;
    const end=now+(impact?.45:.31);
    const source=context.createBufferSource();
    source.buffer=air;
    const sweep=context.createBiquadFilter();
    sweep.type=impact?'lowpass':'bandpass';
    sweep.frequency.setValueAtTime(impact?520:2400,now);
    sweep.frequency.exponentialRampToValueAtTime(impact?65:180,end);
    const gain=context.createGain();
    const pan=context.createStereoPanner();
    const distance=Math.max(.1,Math.hypot(position.x,position.y,position.z));
    pan.pan.value=position.x/distance;
    gain.gain.setValueAtTime(0,now);
    gain.gain.linearRampToValueAtTime((impact?.54:.22)/(1+.16*distance),now+.016);
    gain.gain.exponentialRampToValueAtTime(.0001,end);
    source.connect(sweep).connect(gain).connect(pan).connect(output);
    source.start(now,Math.random()*5);
    source.stop(end);
  }
  return {
    start,update,waveCue,
    toggle(){
      enabled=!enabled;
      if(enabled) start();
      else if(context) output.gain.setTargetAtTime(0,context.currentTime,.03);
    },
    get enabled(){return enabled;},
    get audible(){return enabled && context?.state==='running';},
    silence(){if(context) output.gain.setTargetAtTime(0,context.currentTime,.035);}
  };
}
