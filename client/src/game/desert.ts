import * as THREE from "three";
import type { TimeMoodId } from "./visual-fx";

// Distant scenery only. Three overlapping ridgelines in one draw call.
// Sample a periodic height field so the skyline closes at north.
const palettes: Record<TimeMoodId, number[]> = {
  morning: [0xadb4c6, 0x958fa5, 0xac7969, 0xf1c893],
  golden: [0xc7acaf, 0xb08380, 0x865e64, 0xffca86],
  sunset: [0xcf8082, 0x99556a, 0x583d5a, 0xff9953],
  night: [0x26344c, 0x1c263d, 0x131b30, 0x42547c],
};

export function desertHorizon() {
  const xyz:number[] = [], weights:number[] = [], indices:number[] = [];
  const steps = 768;
  for (let layer=0; layer<3; layer++) {
    const radius = 2200 - 320*layer;
    const start = xyz.length/3;
    for (let i=0; i<=steps; i++) {
      const a = i * Math.PI*2 / steps;
      const t = a + layer*2.43;
      const wave = (k:number) => Math.sin(k*t+Math.cos(3*t)*1.3);
      const strata = Math.min(.029, .047*wave(9)+.019*wave(17));
      const high = .174-layer*.044 + strata*.66 + .019*wave(5)
        + .006*wave(51)+.003*wave(123)+.0018*wave(264);
      const fold = .5+.24*wave(49)+.20*wave(31)+.06*wave(147);
      // Caprock, shadow line and the eroded slopes below it
      for (let j=0; j<5; j++) {
        const drop = [0,.005,.009,.037+fold*.02,high+.018][j]!;
        const shift = [0,0,.001,.021,.038][j]!*fold;
        const light = [.64,.46,.06,.26,.1][j]!;
        xyz.push(radius*Math.cos(a+shift),radius*(high-drop),radius*Math.sin(a+shift));
        weights.push(layer, light*fold, high-drop);
        if (i && j) {
          const k = start+i*5+j;
          indices.push(k-6,k-1,k,k-6,k,k-5);
        }
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position",new THREE.Float32BufferAttribute(xyz,3));
  geometry.setAttribute("aRidge",new THREE.Float32BufferAttribute(weights,3));
  geometry.setIndex(indices);
  const colors = palettes.golden.map(c=>new THREE.Color(c));
  const haze = new THREE.Color();
  const material = new THREE.ShaderMaterial({
    uniforms:{uColors:{value:colors},uHaze:{value:haze}},
    side:THREE.DoubleSide, toneMapped:false,
    vertexShader:`
      attribute vec3 aRidge;
      uniform vec3 uColors[4],uHaze;
      varying vec3 vColor;
      void main(){
        vec3 stone=aRidge.x<0.5?uColors[0]:(aRidge.x<1.5?uColors[1]:uColors[2]);
        vec3 sunlit=mix(stone,uColors[3],aRidge.y);
        float visibility=smoothstep(0.,.105,aRidge.z)*(.56+.18*aRidge.x);
        vColor=mix(uHaze,sunlit,visibility);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec3 vColor;
      void main(){
        gl_FragColor=vec4(vColor,1.);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(geometry,material);
  return {
    mesh,
    mood(id: TimeMoodId, fog:THREE.Color) {
      colors.forEach((c,i)=>c.setHex(palettes[id][i]!));
      haze.copy(fog);
    }
  };
}
