import * as T from 'three';
import stoneURL from '../scripts/assets/basalto.jpg?url';

export const walkRadius=84;

// Local +Z points into the cutaway. Ground the viewer on rough basalt with
// a warm reflection at the opening and fade the far edge into the dark.
export function createFloor() {
  const stone=new T.TextureLoader().load(stoneURL);
  stone.wrapS=stone.wrapT=T.MirroredRepeatWrapping;
  stone.anisotropy=4;
  const width=2*(walkRadius+26);
  const geometry=new T.PlaneGeometry(width,width);
  geometry.rotateX(-Math.PI/2);
  const material=new T.ShaderMaterial({
    uniforms:{stone:{value:stone},time:{value:0}},
    vertexShader:`
      varying vec2 ground;
      void main(){
        ground=position.xz;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec2 ground;
      uniform sampler2D stone;
      uniform float time;
      void main(){
        float grain=texture2D(stone,ground*.38).r;
        vec2 rotated=mat2(.8,.6,-.6,.8)*ground;
        float bed=texture2D(stone,rotated*.125).g;
        float rock=clamp(.5+(grain-.62)*2.5+(bed-.62)*1.5,.04,1.);
        float d=length(vec2(max(0.,abs(ground.x+1.95)-13.5),ground.y));
        float shimmer=.95+.04*sin(time*2.7+bed*8.)+.03*cos(time*4.+grain*3.);
        vec3 light=vec3(.043,.047,.055)+vec3(1.05,.125,.012)*shimmer*exp(-d*.49);
        float fade=1.-smoothstep(${walkRadius}.,${walkRadius+22}.,length(ground));
        gl_FragColor=vec4(rock*rock*light*fade,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  const floor=new T.Mesh(geometry,material);
  floor.name='BasaltFloor';
  return floor;
}
