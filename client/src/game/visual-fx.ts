// Enhanced 3D visual effects, dynamic time-of-day atmosphere, volumetric
// mission beacon, character-select showcase stage, vehicle headlights,
// streetlight glow pools, and real-time riding particle/speed VFX.
import * as THREE from "three";

export type TimeMoodId = "morning" | "golden" | "sunset" | "night";
export type QualityTier = "high" | "med" | "low";

export interface TimeMoodPreset {
  id: TimeMoodId;
  label: string;
  shortLabel: string;
  emoji: string;
  sunDir: [number, number, number];
  sunColor: number;
  sunIntensity: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  rimColor: number;
  rimIntensity: number;
  fogColor: number;
  fogNearScale: number;
  fogFarScale: number;
  exposure: number;
  bloomHigh: number;
  bloomMed: number;
  bloomThreshold: number;
  envIntensityHigh: number;
  envIntensityMed: number;
  lampEmissive: number;
  lampHaloOpacity: number;
  windowGlow: number;
  headlightPower: number;
  sky: {
    zenith: [number, number, number];
    mid: [number, number, number];
    low: [number, number, number];
    horizon: [number, number, number];
    sunColor: [number, number, number];
    cloudDark: [number, number, number];
    cloudBright: [number, number, number];
    sunGlow: number;
    starVis: number;
  };
  grade: {
    shadowTint: [number, number, number];
    highlightTint: [number, number, number];
    saturation: number;
    contrast: number;
    vignette: number;
  };
  ambientMoteColor: [number, number, number];
}

export const TIME_MOOD_ORDER: readonly TimeMoodId[] = [
  "morning",
  "golden",
  "sunset",
  "night",
];

export const TIME_MOODS: Record<TimeMoodId, TimeMoodPreset> = {
  morning: {
    id: "morning",
    label: "בוקר מדברי",
    shortLabel: "בוקר",
    emoji: "☀️",
    sunDir: [0.68, 0.56, 0.47],
    sunColor: 0xfff5e2,
    sunIntensity: 3.1,
    hemiSky: 0xbde0ff,
    hemiGround: 0xb49f84,
    hemiIntensity: 0.86,
    rimColor: 0x9ecaff,
    rimIntensity: 0.34,
    fogColor: 0xcbe0f2,
    fogNearScale: 1.08,
    fogFarScale: 1.08,
    exposure: 1.05,
    bloomHigh: 0.16,
    bloomMed: 0.1,
    bloomThreshold: 0.96,
    envIntensityHigh: 0.96,
    envIntensityMed: 0.76,
    lampEmissive: 0.32,
    lampHaloOpacity: 0,
    windowGlow: 0,
    headlightPower: 0,
    sky: {
      zenith: [0.09, 0.34, 0.68],
      mid: [0.24, 0.54, 0.86],
      low: [0.54, 0.76, 0.95],
      horizon: [0.85, 0.91, 0.96],
      sunColor: [1.0, 0.96, 0.86],
      cloudDark: [0.6, 0.7, 0.82],
      cloudBright: [1.06, 1.06, 1.04],
      sunGlow: 0.88,
      starVis: 0,
    },
    grade: {
      shadowTint: [0.975, 0.995, 1.022],
      highlightTint: [1.02, 1.01, 0.985],
      saturation: 1.06,
      contrast: 1.04,
      vignette: 0.18,
    },
    ambientMoteColor: [1.0, 0.96, 0.82],
  },
  golden: {
    id: "golden",
    label: "אחה״צ זהוב",
    shortLabel: "אחה״צ",
    emoji: "🌤",
    sunDir: [-0.64, 0.62, 0.42],
    sunColor: 0xffe7be,
    sunIntensity: 3.25,
    hemiSky: 0xaad0f5,
    hemiGround: 0x9e8466,
    hemiIntensity: 0.78,
    rimColor: 0xa0c6f2,
    rimIntensity: 0.36,
    fogColor: 0xbcd2e6,
    fogNearScale: 1.0,
    fogFarScale: 1.0,
    exposure: 1.06,
    bloomHigh: 0.19,
    bloomMed: 0.12,
    bloomThreshold: 0.96,
    envIntensityHigh: 0.95,
    envIntensityMed: 0.75,
    lampEmissive: 0.55,
    lampHaloOpacity: 0,
    windowGlow: 0,
    headlightPower: 0,
    sky: {
      zenith: [0.08, 0.25, 0.58],
      mid: [0.18, 0.44, 0.78],
      low: [0.42, 0.66, 0.9],
      horizon: [0.76, 0.85, 0.93],
      sunColor: [1.0, 0.88, 0.62],
      cloudDark: [0.48, 0.59, 0.74],
      cloudBright: [1.06, 1.04, 1.0],
      sunGlow: 1.0,
      starVis: 0,
    },
    grade: {
      shadowTint: [0.985, 0.992, 1.015],
      highlightTint: [1.03, 1.008, 0.97],
      saturation: 1.08,
      contrast: 1.045,
      vignette: 0.22,
    },
    ambientMoteColor: [1.0, 0.89, 0.64],
  },
  sunset: {
    id: "sunset",
    label: "שקיעה בערד",
    shortLabel: "שקיעה",
    emoji: "🌅",
    sunDir: [-0.88, 0.22, 0.42],
    sunColor: 0xff9b54,
    sunIntensity: 2.95,
    hemiSky: 0xd98a7c,
    hemiGround: 0x6e4b3c,
    hemiIntensity: 0.68,
    rimColor: 0x7a8ec8,
    rimIntensity: 0.46,
    fogColor: 0xd99c79,
    fogNearScale: 0.82,
    fogFarScale: 0.88,
    exposure: 1.08,
    bloomHigh: 0.3,
    bloomMed: 0.2,
    bloomThreshold: 0.84,
    envIntensityHigh: 0.9,
    envIntensityMed: 0.7,
    lampEmissive: 1.9,
    lampHaloOpacity: 0.48,
    windowGlow: 0.36,
    headlightPower: 0.4,
    sky: {
      zenith: [0.09, 0.13, 0.34],
      mid: [0.34, 0.24, 0.44],
      low: [0.78, 0.42, 0.36],
      horizon: [0.98, 0.64, 0.38],
      sunColor: [1.0, 0.62, 0.3],
      cloudDark: [0.34, 0.24, 0.38],
      cloudBright: [1.14, 0.76, 0.5],
      sunGlow: 1.35,
      starVis: 0.22,
    },
    grade: {
      shadowTint: [0.96, 0.95, 1.04],
      highlightTint: [1.06, 0.99, 0.92],
      saturation: 1.14,
      contrast: 1.07,
      vignette: 0.28,
    },
    ambientMoteColor: [1.0, 0.74, 0.42],
  },
  night: {
    id: "night",
    label: "לילה בעיר",
    shortLabel: "לילה",
    emoji: "🌙",
    sunDir: [0.46, 0.72, -0.52],
    sunColor: 0x8bb6f2,
    sunIntensity: 0.88,
    hemiSky: 0x263c68,
    hemiGround: 0x241d18,
    hemiIntensity: 0.62,
    rimColor: 0x5c80b8,
    rimIntensity: 0.32,
    fogColor: 0x101c30,
    fogNearScale: 0.62,
    fogFarScale: 0.66,
    exposure: 1.16,
    bloomHigh: 0.42,
    bloomMed: 0.28,
    bloomThreshold: 0.72,
    envIntensityHigh: 0.58,
    envIntensityMed: 0.42,
    lampEmissive: 3.6,
    lampHaloOpacity: 0.88,
    windowGlow: 1.05,
    headlightPower: 1.0,
    sky: {
      zenith: [0.014, 0.025, 0.068],
      mid: [0.028, 0.052, 0.125],
      low: [0.06, 0.095, 0.185],
      horizon: [0.11, 0.145, 0.235],
      sunColor: [0.78, 0.88, 1.0],
      cloudDark: [0.04, 0.06, 0.11],
      cloudBright: [0.18, 0.24, 0.38],
      sunGlow: 0.42,
      starVis: 1.0,
    },
    grade: {
      shadowTint: [0.94, 0.97, 1.06],
      highlightTint: [1.04, 1.0, 0.94],
      saturation: 1.1,
      contrast: 1.08,
      vignette: 0.34,
    },
    ambientMoteColor: [0.96, 0.86, 0.62],
  },
};

export function nextTimeMood(current: TimeMoodId): TimeMoodId {
  const idx = TIME_MOOD_ORDER.indexOf(current);
  return TIME_MOOD_ORDER[(idx + 1) % TIME_MOOD_ORDER.length] ?? "golden";
}

export interface VehicleStatSpec {
  max: number;
  boost: number;
  accel: number;
  turn: number;
  offroad: number;
}

export interface VehicleStatBar {
  label: string;
  value: number;
  text: string;
}

export function getVehicleStats(v: VehicleStatSpec): VehicleStatBar[] {
  const clampPct = (n: number) => Math.max(12, Math.min(100, Math.round(n)));
  const topKmh = Math.min(75, Math.round(Math.max(v.max, v.boost) * 3.6));
  return [
    {
      label: "מהירות",
      value: clampPct((topKmh / 75) * 100),
      text: `${topKmh} קמ״ש`,
    },
    {
      label: "תאוצה",
      value: clampPct((v.accel / 11) * 100),
      text: v.accel >= 9.5 ? "חשמלית" : v.accel >= 6 ? "גבוהה" : "רגועה",
    },
    {
      label: "זריזות",
      value: clampPct(((v.turn - 1.0) / 1.25) * 100),
      text: v.turn >= 1.9 ? "מעולה" : v.turn >= 1.65 ? "טובה" : "יציבה",
    },
    {
      label: "שטח",
      value: clampPct((v.offroad / 8.8) * 100),
      text: v.offroad >= 7.5 ? "חזק" : v.offroad >= 5.5 ? "טוב" : "עירוני",
    },
  ];
}

/* Enhanced sky fragment shader supporting smooth time-of-day mood
   transitions, volumetric FBM clouds, solar/lunar halo, and a crisp
   procedural twinkling desert night starfield. */
export const ENHANCED_SKY_FRAG = [
  "varying vec3 vP;",
  "uniform vec3 sunDir;",
  "uniform float uTime;",
  "uniform vec3 uZenith,uMid,uLow,uHorizon,uSunColor,uCloudDark,uCloudBright;",
  "uniform float uSunGlow,uStarVis;",
  "float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}",
  "float vnoise(vec2 p){",
  " vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);",
  " return mix(mix(h21(i),h21(i+vec2(1.0,0.0)),f.x),",
  "            mix(h21(i+vec2(0.0,1.0)),h21(i+vec2(1.0,1.0)),f.x),f.y);}",
  "float fbm(vec2 p){",
  " float v=0.0,a=0.52;mat2 m=mat2(0.8,-0.6,0.6,0.8);",
  " for(int i=0;i<5;i++){v+=a*vnoise(p);p=m*p*2.04+vec2(17.1,31.7);a*=0.5;}",
  " return v;}",
  "float cloudField(vec2 p){",
  " vec2 drift=vec2(uTime*0.004,uTime*0.0015);",
  " float w=fbm(p*0.36+drift*0.5);",
  " float c1=fbm(p*0.58+drift+vec2(w*0.52,-w*0.34));",
  " float c2=fbm(p*1.55-drift*0.65);",
  " float d=c1*0.76+c2*0.24;",
  " return smoothstep(0.41,0.67,d);}",
  "float starLayer(vec2 azEl,float rows,float thresh){",
  " float yc=azEl.y*rows;",
  " float row=floor(yc);",
  " float lat=((row+0.5)/rows)*1.5707963;",
  " float cols=max(6.0,floor(rows*4.0*cos(lat)+0.5));",
  " float xc=azEl.x*cols;",
  " vec2 id=vec2(mod(floor(xc),cols),row);",
  " vec2 gv=vec2(fract(xc)-0.5,fract(yc)-0.5);",
  " float r=h21(id+vec2(rows*0.13,0.0));",
  " if(r<thresh)return 0.0;",
  " vec2 off=vec2(h21(id+19.3)-0.5,h21(id+47.1)-0.5)*0.55;",
  " float dist=length(gv-off);",
  " float tw=0.68+0.32*sin(uTime*(1.6+r*3.4)+r*41.0);",
  " return smoothstep(0.14,0.014,dist)*tw*(0.45+0.55*fract(r*91.7));}",
  "void main(){",
  " vec3 d=normalize(vP);float h=max(d.y,-0.15);",
  " vec3 c=mix(uHorizon,uLow,smoothstep(-0.01,0.085,h));",
  " c=mix(c,uMid,smoothstep(0.06,0.24,h));",
  " c=mix(c,uZenith,smoothstep(0.22,0.62,h));",
  " float s=max(dot(d,sunDir),0.0);",
  " c+=uSunColor*pow(s,7.0)*0.18*uSunGlow*(1.0-smoothstep(0.0,0.55,h)*0.4);",
  " c+=uSunColor*pow(s,48.0)*0.36*uSunGlow;",
  " c+=mix(uSunColor,vec3(1.0,0.97,0.9),0.45)*pow(s,380.0)*0.92*uSunGlow;",
  " c+=mix(uSunColor,vec3(1.0),0.55)*(1.55+0.9*uSunGlow)*smoothstep(0.99935,0.99975,s);",
  " float cloudAlpha=0.0;",
  " if(d.y>0.01){",
  "  vec2 cp=d.xz/(d.y+0.20)*1.18;",
  "  float den=cloudField(cp);",
  "  if(den>0.004){",
  "   float denSun=cloudField(cp+sunDir.xz*0.14);",
  "   float denUp=cloudField(cp+vec2(0.05,0.05));",
  "   float lit=clamp(0.82-(denSun-den)*1.75+(den-denUp)*0.45,0.16,1.0);",
  "   float silver=pow(s,10.0)*(1.0-den*0.55)*0.55*uSunGlow;",
  "   vec3 cloudCol=mix(uCloudDark,uCloudBright,smoothstep(0.15,0.88,lit))+uSunColor*silver;",
  "   float fade=smoothstep(0.012,0.075,d.y)*smoothstep(0.96,0.58,d.y);",
  "   cloudAlpha=clamp(pow(den,0.85)*0.94*fade,0.0,0.96);",
  "   c=mix(c,cloudCol,cloudAlpha);",
  "  }",
  " }",
  " if(uStarVis>0.01&&d.y>0.03){",
  "  vec2 suv=vec2(atan(d.z,d.x)/6.2831853+0.5,asin(clamp(d.y,0.0,1.0))/1.5707963);",
  "  float st=starLayer(suv,42.0,0.942)+starLayer(suv+vec2(0.31,0.17),78.0,0.968)*0.78;",
  "  float elev=smoothstep(0.04,0.28,d.y)*(1.0-cloudAlpha*0.85);",
  "  c+=vec3(0.92,0.96,1.0)*st*elev*uStarVis*1.4;",
  " }",
  " gl_FragColor=vec4(c,1.0);}",
].join("\n");

/* Build a matching night-window emissive texture aligned directly with
   the 4x4 window layout of facadePBR() (wx=31+i*128, wy=24+f*128, 66x82). */
export function createNightWindowTexture(
  lowQuality: boolean,
  registerTex?: (t: THREE.Texture) => THREE.Texture,
): THREE.CanvasTexture {
  const S = lowQuality ? 256 : 512;
  const sc = S / 512;
  const c = document.createElement("canvas");
  c.width = S;
  c.height = S;
  const g = c.getContext("2d");
  if (g) {
    g.scale(sc, sc);
    g.fillStyle = "#000000";
    g.fillRect(0, 0, 512, 512);
    let a = 7331 >>> 0;
    const rng = () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const tones: ReadonlyArray<readonly [string, string]> = [
      ["#ffdf9e", "#e89c3c"],
      ["#ffeac0", "#d49a52"],
      ["#ffd37a", "#c97a2c"],
      ["#d4ecff", "#7fa8d4"],
    ];
    for (let f = 0; f < 4; f++) {
      for (let wI = 0; wI < 4; wI++) {
        const roll = rng();
        if (roll > 0.56) continue;
        const wx = 31 + wI * 128;
        const wy = 24 + f * 128;
        const ww = 66;
        const wh = 82;
        const pair = tones[Math.floor(rng() * tones.length)] ?? tones[0]!;
        const intensity = 0.58 + rng() * 0.42;
        const gr = g.createLinearGradient(wx, wy, wx, wy + wh);
        gr.addColorStop(0, pair[0]);
        gr.addColorStop(1, pair[1]);
        g.globalAlpha = intensity;
        g.fillStyle = gr;
        g.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);
        /* dark mullions keep architectural crispness */
        g.globalAlpha = 1;
        g.fillStyle = "#000000";
        g.fillRect(wx + ww / 2 - 2, wy, 4, wh);
        g.fillRect(wx, wy + 22, ww, 3);
      }
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return (registerTex ? registerTex(tex) : tex) as THREE.CanvasTexture;
}

/* Upgraded volumetric shader mission beacon + hovering emerald crystal */
export interface UpgradedBeacon {
  group: THREE.Group;
  update: (nowMs: number, dt: number) => void;
  dispose: () => void;
}

export function createUpgradedBeacon(): UpgradedBeacon {
  const group = new THREE.Group();
  const beamUniforms = {
    uTime: { value: 0 },
    uColor: { value: new THREE.Color(0x35d07f) },
    uAccent: { value: new THREE.Color(0xffd166) },
  };
  const beamGeo = new THREE.CylinderGeometry(5.6, 6.8, 92, 32, 1, true);
  const beamMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: beamUniforms,
    vertexShader:
      "varying vec2 vUv;varying vec3 vNorm;varying vec3 vView;void main(){vUv=uv;vec4 mv=modelViewMatrix*vec4(position,1.0);vNorm=normalize(normalMatrix*normal);vView=normalize(-mv.xyz);gl_Position=projectionMatrix*mv;}",
    fragmentShader: [
      "varying vec2 vUv;varying vec3 vNorm;varying vec3 vView;",
      "uniform float uTime;uniform vec3 uColor;uniform vec3 uAccent;",
      "void main(){",
      " float vFade=pow(1.0-vUv.y,1.65)*smoothstep(0.0,0.06,vUv.y);",
      " float fres=pow(1.0-abs(dot(normalize(vNorm),normalize(vView))),1.35);",
      " float wave=0.5+0.5*sin(vUv.y*28.0-uTime*4.2);",
      " float streak=smoothstep(0.55,0.98,wave)*0.55;",
      " vec3 col=mix(uColor,uAccent,streak*0.65+0.12*vUv.y);",
      " float alpha=vFade*(0.16+0.34*fres+0.16*streak);",
      " gl_FragColor=vec4(col*1.45,alpha);}",
    ].join("\n"),
  });
  const beam = new THREE.Mesh(beamGeo, beamMat);
  beam.position.y = 46;
  group.add(beam);

  const ringGeo = new THREE.TorusGeometry(6.8, 0.36, 12, 48);
  const ringMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.35, 1.35, 0.72),
    transparent: true,
    opacity: 0.92,
  });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.55;
  group.add(ring);

  const pulseGeo = new THREE.RingGeometry(5.8, 7.6, 48);
  const pulseMat = new THREE.MeshBasicMaterial({
    color: 0xffd166,
    transparent: true,
    opacity: 0.5,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const pulse = new THREE.Mesh(pulseGeo, pulseMat);
  pulse.rotation.x = -Math.PI / 2;
  pulse.position.y = 0.22;
  group.add(pulse);

  const gemGeo = new THREE.OctahedronGeometry(1.55, 0);
  const gemMat = new THREE.MeshStandardMaterial({
    color: 0x35d07f,
    emissive: 0x35d07f,
    emissiveIntensity: 1.35,
    roughness: 0.16,
    metalness: 0.45,
  });
  const gem = new THREE.Mesh(gemGeo, gemMat);
  gem.position.y = 8.5;
  gem.scale.set(0.85, 1.35, 0.85);
  group.add(gem);

  group.userData.ring = ring;
  group.visible = false;

  return {
    group,
    update(nowMs: number, dt: number) {
      const t = nowMs * 0.001;
      beamUniforms.uTime.value = t;
      const sc = 1 + Math.sin(t * 4.5) * 0.11;
      ring.scale.set(sc, sc, 1);
      ring.position.y = 0.55 + Math.sin(t * 3.6) * 0.3;
      const pPhase = (t * 0.65) % 1;
      const pScale = 0.72 + pPhase * 1.15;
      pulse.scale.set(pScale, pScale, 1);
      pulseMat.opacity = (1 - pPhase) * 0.52;
      gem.rotation.y += dt * 1.8;
      gem.position.y = 8.2 + Math.sin(t * 2.8) * 0.75;
    },
    dispose() {
      beamGeo.dispose();
      beamMat.dispose();
      ringGeo.dispose();
      ringMat.dispose();
      pulseGeo.dispose();
      pulseMat.dispose();
      gemGeo.dispose();
      gemMat.dispose();
    },
  };
}

/* 3D Character & Vehicle Showcase Pedestal Stage (shown only in select mode) */
export interface SelectStage {
  group: THREE.Group;
  update: (x: number, z: number, y: number, nowMs: number, visible: boolean) => void;
  dispose: () => void;
}

export function createSelectStage(): SelectStage {
  const group = new THREE.Group();
  const uniforms = {
    uTime: { value: 0 },
  };
  const discGeo = new THREE.CircleGeometry(2.2, 56);
  const discMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms,
    vertexShader:
      "varying vec2 vUv;void main(){vUv=uv*2.0-1.0;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}",
    fragmentShader: [
      "varying vec2 vUv;uniform float uTime;",
      "void main(){",
      " float r=length(vUv);",
      " if(r>1.0)discard;",
      " float ang=atan(vUv.y,vUv.x);",
      " float outerRing=smoothstep(0.068,0.008,abs(r-0.90));",
      " float innerRing=smoothstep(0.036,0.006,abs(r-0.66));",
      " float sweep=0.5+0.5*sin(ang*2.0-uTime*2.4);",
      " float fill=smoothstep(1.0,0.15,r)*0.36;",
      " vec3 base=vec3(0.06,0.14,0.21);",
      " vec3 amber=vec3(1.18,0.68,0.26);",
      " vec3 teal=vec3(0.34,0.92,0.84);",
      " vec3 col=mix(base,amber,outerRing*(0.58+0.42*sweep));",
      " col=mix(col,teal,innerRing*0.82);",
      " float alpha=clamp(fill+outerRing*0.92+innerRing*0.58,0.0,0.95);",
      " gl_FragColor=vec4(col,alpha);}",
    ].join("\n"),
  });
  const disc = new THREE.Mesh(discGeo, discMat);
  disc.rotation.x = -Math.PI / 2;
  /* sit cleanly above asphalt (y=0.11) and lane markings (y=0.135) */
  disc.position.y = 0.142;
  disc.renderOrder = 3;
  group.add(disc);

  const keyLight = new THREE.PointLight(0xffcf8a, 2.4, 9.5, 1.5);
  keyLight.position.set(1.8, 2.5, 1.6);
  group.add(keyLight);

  const rimLight = new THREE.PointLight(0x5ed1c4, 1.8, 8.5, 1.5);
  rimLight.position.set(-2.1, 1.9, -1.8);
  group.add(rimLight);

  group.visible = false;

  return {
    group,
    update(x: number, z: number, y: number, nowMs: number, visible: boolean) {
      group.visible = visible;
      if (!visible) return;
      group.position.set(x, y, z);
      uniforms.uTime.value = nowMs * 0.001;
    },
    dispose() {
      discGeo.dispose();
      discMat.dispose();
    },
  };
}

/* Vehicle Headlight Rig attached directly to `bike` (local +X is forward) */
export interface HeadlightMount {
  x: number;
  y: number;
  z?: number;
  flareScale?: number;
  showCone?: boolean;
}

export interface HeadlightRig {
  group: THREE.Group;
  setMount: (mount: HeadlightMount) => void;
  setPower: (power: number, quality: QualityTier, showcase?: boolean) => void;
  dispose: () => void;
}

export function createHeadlightRig(): HeadlightRig {
  const group = new THREE.Group();
  let mountShowCone = true;
  let lastPower = 0;
  let lastQuality: QualityTier = "high";
  let lastShowcase = false;

  const spot = new THREE.SpotLight(0xfff1cc, 0, 54, 0.62, 0.78, 1.25);
  spot.position.set(0.595, 0.955, 0);
  const target = new THREE.Object3D();
  target.position.set(16.5, -0.35, 0);
  group.add(spot);
  group.add(target);
  spot.target = target;

  /* soft volumetric cone pointing along local +X */
  const coneGeo = new THREE.ConeGeometry(1.35, 8.2, 22, 1, true);
  coneGeo.translate(0, -4.1, 0);
  coneGeo.rotateZ(Math.PI / 2);
  const coneUniforms = {
    uOpacity: { value: 0 },
  };
  const coneMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: coneUniforms,
    vertexShader:
      "varying vec2 vUv;varying vec3 vN;varying vec3 vV;void main(){vUv=uv;vec4 mv=modelViewMatrix*vec4(position,1.0);vN=normalize(normalMatrix*normal);vV=normalize(-mv.xyz);gl_Position=projectionMatrix*mv;}",
    fragmentShader: [
      "varying vec2 vUv;varying vec3 vN;varying vec3 vV;uniform float uOpacity;",
      "void main(){",
      " float along=smoothstep(0.0,0.92,vUv.y)*smoothstep(1.0,0.68,vUv.y);",
      " float edge=pow(abs(dot(normalize(vN),normalize(vV))),2.1);",
      " float a=along*edge*uOpacity*0.095;",
      " gl_FragColor=vec4(1.0,0.93,0.76,a);}",
    ].join("\n"),
  });
  const cone = new THREE.Mesh(coneGeo, coneMat);
  cone.position.set(0.595, 0.955, 0);
  cone.rotation.z = -0.1;
  group.add(cone);

  /* glowing front lamp lens flare */
  const flareCanvas = document.createElement("canvas");
  flareCanvas.width = 128;
  flareCanvas.height = 128;
  const fg = flareCanvas.getContext("2d");
  if (fg) {
    const gr = fg.createRadialGradient(64, 64, 2, 64, 64, 62);
    gr.addColorStop(0, "rgba(255,252,232,0.96)");
    gr.addColorStop(0.28, "rgba(255,232,168,0.58)");
    gr.addColorStop(1, "rgba(255,205,120,0)");
    fg.fillStyle = gr;
    fg.fillRect(0, 0, 128, 128);
  }
  const flareTex = new THREE.CanvasTexture(flareCanvas);
  flareTex.colorSpace = THREE.SRGBColorSpace;
  const flareMat = new THREE.SpriteMaterial({
    map: flareTex,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const flare = new THREE.Sprite(flareMat);
  flare.position.set(0.605, 0.955, 0);
  flare.scale.set(0.4, 0.4, 1);
  group.add(flare);

  group.visible = false;

  function applyVisibility() {
    const p = Math.max(0, Math.min(1, lastPower));
    const active = p > 0.01;
    group.visible = active;
    if (!active) return;
    spot.intensity = (lastQuality === "low" ? 18 : 36) * p;
    cone.visible = lastQuality !== "low" && mountShowCone && !lastShowcase;
    coneUniforms.uOpacity.value = p;
    flare.visible = flare.scale.x > 0.01;
    flareMat.opacity = (lastShowcase ? 0.46 : 0.68) * p;
  }

  return {
    group,
    setMount(mount: HeadlightMount) {
      const mx = mount.x;
      const my = mount.y;
      const mz = mount.z ?? 0;
      const fScale = Math.max(0, mount.flareScale ?? 0.4);
      mountShowCone = mount.showCone ?? true;
      spot.position.set(mx, Math.max(0.28, my), mz);
      target.position.set(mx + 16, Math.min(-0.25, my - 1.2), mz);
      cone.position.set(mx, my, mz);
      cone.rotation.z = my < 0.45 ? -0.04 : -0.1;
      flare.position.set(mx + 0.015, my, mz);
      flare.scale.set(fScale, fScale, 1);
      applyVisibility();
    },
    setPower(power: number, quality: QualityTier, showcase = false) {
      lastPower = power;
      lastQuality = quality;
      lastShowcase = showcase;
      applyVisibility();
    },
    dispose() {
      coneGeo.dispose();
      coneMat.dispose();
      flareTex.dispose();
      flareMat.dispose();
    },
  };
}

/* Warm atmospheric glow halos + road light pools placed on the nearest street lamps at sunset/night */
export interface LampHaloPool {
  group: THREE.Group;
  update: (
    playerX: number,
    playerZ: number,
    opacity: number,
    quality: QualityTier,
    dt: number,
  ) => void;
  dispose: () => void;
}

export function createLampHalos(spots: ReadonlyArray<[number, number, number]>): LampHaloPool {
  const MAX_HALOS = 26;
  const group = new THREE.Group();
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const g = c.getContext("2d");
  if (g) {
    const gr = g.createRadialGradient(64, 64, 4, 64, 64, 62);
    gr.addColorStop(0, "rgba(255,238,186,0.95)");
    gr.addColorStop(0.28, "rgba(255,198,110,0.44)");
    gr.addColorStop(0.65, "rgba(255,162,72,0.12)");
    gr.addColorStop(1, "rgba(255,140,48,0)");
    g.fillStyle = gr;
    g.fillRect(0, 0, 128, 128);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const poolGeo = new THREE.CircleGeometry(5.6, 22);
  poolGeo.rotateX(-Math.PI / 2);
  const poolMat = new THREE.MeshBasicMaterial({
    map: tex,
    color: 0xffd08a,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const sprites: THREE.Sprite[] = [];
  const pools: THREE.Mesh[] = [];
  for (let i = 0; i < MAX_HALOS; i++) {
    const sp = new THREE.Sprite(mat);
    sp.scale.set(5.4, 5.4, 1);
    sp.visible = false;
    group.add(sp);
    sprites.push(sp);

    const pool = new THREE.Mesh(poolGeo, poolMat);
    pool.visible = false;
    pool.renderOrder = 2;
    group.add(pool);
    pools.push(pool);
  }
  group.visible = false;

  const nearestDist = new Float32Array(MAX_HALOS);
  const nearestIdx = new Int32Array(MAX_HALOS);
  let timer = 0;
  let wasActive = false;
  let lastQuality: QualityTier | "" = "";
  let lastX = NaN;
  let lastZ = NaN;

  return {
    group,
    update(playerX, playerZ, opacity, quality, dt) {
      const active = opacity > 0.02 && quality !== "low" && spots.length > 0;
      group.visible = active;
      if (!active) {
        wasActive = false;
        timer = 0;
        return;
      }
      mat.opacity = opacity * (quality === "high" ? 0.92 : 0.72);
      poolMat.opacity = opacity * (quality === "high" ? 0.24 : 0.16);

      const movedFar =
        !Number.isFinite(lastX) ||
        (playerX - lastX) * (playerX - lastX) + (playerZ - lastZ) * (playerZ - lastZ) > 25 * 25;
      const forceRefresh = !wasActive || quality !== lastQuality || movedFar;
      wasActive = true;
      lastQuality = quality;
      if (!forceRefresh) {
        timer -= Math.max(0, Number.isFinite(dt) ? dt : 0);
        if (timer > 0) return;
      }
      timer = 0.35;
      lastX = playerX;
      lastZ = playerZ;

      const cap = quality === "high" ? MAX_HALOS : 14;
      const maxD2 = 155 * 155;
      for (let i = 0; i < cap; i++) {
        nearestDist[i] = maxD2;
        nearestIdx[i] = -1;
      }
      for (let i = 0; i < spots.length; i++) {
        const sp = spots[i];
        if (!sp) continue;
        const dx = sp[0] - playerX;
        const dz = sp[1] - playerZ;
        const d2 = dx * dx + dz * dz;
        if (d2 >= (nearestDist[cap - 1] ?? maxD2)) continue;
        let slot = cap - 1;
        while (slot > 0 && d2 < (nearestDist[slot - 1] ?? maxD2)) {
          nearestDist[slot] = nearestDist[slot - 1] ?? maxD2;
          nearestIdx[slot] = nearestIdx[slot - 1] ?? -1;
          slot--;
        }
        nearestDist[slot] = d2;
        nearestIdx[slot] = i;
      }
      for (let i = 0; i < MAX_HALOS; i++) {
        const sprite = sprites[i];
        const pool = pools[i];
        const idx = i < cap ? (nearestIdx[i] ?? -1) : -1;
        const spot = idx >= 0 ? spots[idx] : undefined;
        if (spot) {
          if (sprite) {
            sprite.position.set(spot[0], 6.34, spot[1]);
            sprite.visible = true;
          }
          if (pool) {
            pool.position.set(spot[0], 0.142, spot[1]);
            pool.visible = true;
          }
        } else {
          if (sprite) sprite.visible = false;
          if (pool) pool.visible = false;
        }
      }
    },
    dispose() {
      tex.dispose();
      mat.dispose();
      poolGeo.dispose();
      poolMat.dispose();
    },
  };
}

/* Pre-allocated GPU Particle & 3D Speed-Streak Engine (zero per-frame GC) */
export interface RidingFXState {
  x: number;
  y: number;
  z: number;
  heading: number;
  speed: number;
  surface: string;
  boosting: boolean;
  braking: boolean;
  air: boolean;
  camX: number;
  camY: number;
  camZ: number;
  quality: QualityTier;
  moteColor: [number, number, number];
}

export interface ParticleFXSystem {
  group: THREE.Group;
  emitLanding: (x: number, y: number, z: number, surface: string) => void;
  emitCelebration: (x: number, y: number, z: number, count?: number) => void;
  update: (dt: number, state: RidingFXState) => void;
  dispose: () => void;
}

export function createParticleSystem(): ParticleFXSystem {
  const MAX_DYNAMIC = 320;
  const AMBIENT_COUNT = 36;
  const TOTAL = MAX_DYNAMIC + AMBIENT_COUNT;

  const positions = new Float32Array(TOTAL * 3);
  const colors = new Float32Array(TOTAL * 3);
  const sizes = new Float32Array(TOTAL);
  const alphas = new Float32Array(TOTAL);

  const velX = new Float32Array(MAX_DYNAMIC);
  const velY = new Float32Array(MAX_DYNAMIC);
  const velZ = new Float32Array(MAX_DYNAMIC);
  const age = new Float32Array(MAX_DYNAMIC);
  const life = new Float32Array(MAX_DYNAMIC);
  const baseSize = new Float32Array(MAX_DYNAMIC);
  const growRate = new Float32Array(MAX_DYNAMIC);
  const grav = new Float32Array(MAX_DYNAMIC);
  const baseAlpha = new Float32Array(MAX_DYNAMIC);
  const floorY = new Float32Array(MAX_DYNAMIC);
  let cursor = 0;

  /* ambient floating desert dust motes */
  const motePhase = new Float32Array(AMBIENT_COUNT);
  for (let i = 0; i < AMBIENT_COUNT; i++) {
    motePhase[i] = i * 1.6180339;
    sizes[MAX_DYNAMIC + i] = 0;
    alphas[MAX_DYNAMIC + i] = 0;
  }

  const pGeo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3);
  const colAttr = new THREE.BufferAttribute(colors, 3);
  const sizeAttr = new THREE.BufferAttribute(sizes, 1);
  const alphaAttr = new THREE.BufferAttribute(alphas, 1);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  colAttr.setUsage(THREE.DynamicDrawUsage);
  sizeAttr.setUsage(THREE.DynamicDrawUsage);
  alphaAttr.setUsage(THREE.DynamicDrawUsage);
  pGeo.setAttribute("position", posAttr);
  pGeo.setAttribute("aColor", colAttr);
  pGeo.setAttribute("aSize", sizeAttr);
  pGeo.setAttribute("aAlpha", alphaAttr);

  const pMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexShader: [
      "attribute vec3 aColor;attribute float aSize;attribute float aAlpha;",
      "varying vec3 vColor;varying float vAlpha;",
      "void main(){",
      " vColor=aColor;vAlpha=aAlpha;",
      " vec4 mv=modelViewMatrix*vec4(position,1.0);",
      " gl_Position=projectionMatrix*mv;",
      " gl_PointSize=clamp(aSize*(310.0/max(1.2,-mv.z)),0.0,64.0);}",
    ].join("\n"),
    fragmentShader: [
      "varying vec3 vColor;varying float vAlpha;",
      "void main(){",
      " if(vAlpha<=0.005)discard;",
      " vec2 p=gl_PointCoord-0.5;float d=dot(p,p)*4.0;",
      " if(d>1.0)discard;",
      " float soft=pow(1.0-d,1.7);",
      " gl_FragColor=vec4(vColor,soft*vAlpha);}",
    ].join("\n"),
  });
  const points = new THREE.Points(pGeo, pMat);
  points.frustumCulled = false;
  points.renderOrder = 4;

  /* 3D aerodynamic speed streak lines around camera during boost / high speed */
  const STREAK_COUNT = 22;
  const streakPos = new Float32Array(STREAK_COUNT * 6);
  const streakGeo = new THREE.BufferGeometry();
  const streakAttr = new THREE.BufferAttribute(streakPos, 3);
  streakAttr.setUsage(THREE.DynamicDrawUsage);
  streakGeo.setAttribute("position", streakAttr);
  const streakMat = new THREE.LineBasicMaterial({
    color: 0xffe6b3,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const streaks = new THREE.LineSegments(streakGeo, streakMat);
  streaks.frustumCulled = false;
  streaks.renderOrder = 5;

  const group = new THREE.Group();
  group.add(points);
  group.add(streaks);

  let dustAcc = 0;
  let boostAcc = 0;
  let isLowQuality = false;
  let rngState = 2463534242 >>> 0;
  const fastRand = () => {
    rngState ^= rngState << 13;
    rngState ^= rngState >>> 17;
    rngState ^= rngState << 5;
    return (rngState >>> 0) / 4294967296;
  };

  function spawn(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    r: number,
    g: number,
    b: number,
    size: number,
    grow: number,
    dur: number,
    gravity: number,
    alpha: number,
    groundFloor = 0.05,
  ) {
    const i = cursor;
    cursor = (cursor + 1) % MAX_DYNAMIC;
    const i3 = i * 3;
    positions[i3] = x;
    positions[i3 + 1] = y;
    positions[i3 + 2] = z;
    colors[i3] = r;
    colors[i3 + 1] = g;
    colors[i3 + 2] = b;
    velX[i] = vx;
    velY[i] = vy;
    velZ[i] = vz;
    age[i] = 0;
    life[i] = dur;
    baseSize[i] = size;
    growRate[i] = grow;
    grav[i] = gravity;
    baseAlpha[i] = alpha;
    floorY[i] = Math.min(0.05, groundFloor);
    sizes[i] = size;
    alphas[i] = alpha;
  }

  function surfaceDustColor(surface: string): [number, number, number] {
    if (surface === "grass") return [0.62, 0.72, 0.44];
    if (surface === "road") return [0.84, 0.84, 0.86];
    return [0.86, 0.75, 0.56];
  }

  return {
    group,
    emitLanding(x: number, y: number, z: number, surface: string) {
      if (isLowQuality) return;
      const col = surfaceDustColor(surface);
      const count = 16;
      for (let k = 0; k < count; k++) {
        const ang = (k / count) * Math.PI * 2 + fastRand() * 0.35;
        const spd = 1.4 + fastRand() * 2.1;
        spawn(
          x + Math.cos(ang) * 0.35,
          y + 0.14,
          z + Math.sin(ang) * 0.35,
          Math.cos(ang) * spd,
          0.65 + fastRand() * 0.9,
          Math.sin(ang) * spd,
          col[0],
          col[1],
          col[2],
          0.42 + fastRand() * 0.28,
          1.2,
          0.48 + fastRand() * 0.25,
          -1.8,
          0.58,
          y + 0.05,
        );
      }
    },
    emitCelebration(x: number, y: number, z: number, count = 42) {
      if (isLowQuality) return;
      const palette: Array<[number, number, number]> = [
        [1.0, 0.84, 0.34],
        [0.24, 0.92, 0.56],
        [1.0, 0.58, 0.24],
        [0.36, 0.86, 0.96],
        [1.0, 0.96, 0.82],
      ];
      for (let k = 0; k < count; k++) {
        const ang = fastRand() * Math.PI * 2;
        const spd = 1.6 + fastRand() * 4.4;
        const c = palette[k % palette.length] ?? [1.0, 0.84, 0.34];
        spawn(
          x + (fastRand() - 0.5) * 0.8,
          y + 0.9 + fastRand() * 0.9,
          z + (fastRand() - 0.5) * 0.8,
          Math.cos(ang) * spd,
          3.4 + fastRand() * 4.4,
          Math.sin(ang) * spd,
          c[0],
          c[1],
          c[2],
          0.3 + fastRand() * 0.26,
          -0.12,
          0.95 + fastRand() * 0.65,
          -6.2,
          0.95,
          y + 0.05,
        );
      }
    },
    update(dt: number, st: RidingFXState) {
      if (st.quality === "low") {
        if (!isLowQuality || group.visible) {
          for (let i = 0; i < MAX_DYNAMIC; i++) {
            life[i] = 0;
          }
          alphas.fill(0);
          sizes.fill(0);
          alphaAttr.needsUpdate = true;
          sizeAttr.needsUpdate = true;
          streaks.visible = false;
          dustAcc = 0;
          boostAcc = 0;
        }
        isLowQuality = true;
        group.visible = false;
        return;
      }
      isLowQuality = false;
      if (!Number.isFinite(dt) || dt <= 0) return;
      group.visible = true;
      const absSpd = Math.abs(st.speed);
      const fwdX = Math.cos(st.heading);
      const fwdZ = Math.sin(st.heading);
      const rightX = -fwdZ;
      const rightZ = fwdX;

      /* tire kick-up dust on off-road / path / hard braking */
      const offRoad =
        st.surface === "dirt" || st.surface === "grass" || st.surface === "path";
      const hardBrake = st.braking && absSpd > 5.2;
      if (!st.air && ((offRoad && absSpd > 2.4) || hardBrake)) {
        dustAcc += dt * (hardBrake ? 34 : Math.min(28, absSpd * 2.4));
        const col = hardBrake
          ? ([0.88, 0.87, 0.84] as [number, number, number])
          : surfaceDustColor(st.surface);
        while (dustAcc >= 1) {
          dustAcc -= 1;
          const side = (fastRand() - 0.5) * 0.42;
          spawn(
            st.x - fwdX * 0.68 + rightX * side,
            st.y + 0.14,
            st.z - fwdZ * 0.68 + rightZ * side,
            -fwdX * (0.8 + fastRand() * 1.4) + rightX * (fastRand() - 0.5) * 1.1,
            0.55 + fastRand() * 0.9,
            -fwdZ * (0.8 + fastRand() * 1.4) + rightZ * (fastRand() - 0.5) * 1.1,
            col[0],
            col[1],
            col[2],
            hardBrake ? 0.34 : 0.44 + fastRand() * 0.24,
            1.35,
            0.46 + fastRand() * 0.3,
            -0.6,
            hardBrake ? 0.42 : 0.52,
            st.y + 0.05,
          );
        }
      } else {
        dustAcc = 0;
      }

      /* golden-amber boost kinetic trail */
      if (!st.air && (st.boosting || absSpd > 14.5)) {
        boostAcc += dt * (st.boosting ? 36 : 16);
        while (boostAcc >= 1) {
          boostAcc -= 1;
          const side = (fastRand() - 0.5) * 0.36;
          spawn(
            st.x - fwdX * 0.72 + rightX * side,
            st.y + 0.26 + fastRand() * 0.22,
            st.z - fwdZ * 0.72 + rightZ * side,
            -fwdX * (1.2 + fastRand() * 2.2) + rightX * (fastRand() - 0.5) * 0.6,
            0.25 + fastRand() * 0.65,
            -fwdZ * (1.2 + fastRand() * 2.2) + rightZ * (fastRand() - 0.5) * 0.6,
            1.0,
            st.boosting ? 0.72 : 0.86,
            st.boosting ? 0.26 : 0.54,
            0.2 + fastRand() * 0.14,
            -0.2,
            0.28 + fastRand() * 0.18,
            -0.8,
            st.boosting ? 0.84 : 0.46,
            st.y + 0.05,
          );
        }
      } else {
        boostAcc = 0;
      }

      /* step active dynamic particles */
      for (let i = 0; i < MAX_DYNAMIC; i++) {
        const l = life[i] ?? 0;
        if (l <= 0) continue;
        const nextAge = (age[i] ?? 0) + dt;
        age[i] = nextAge;
        if (nextAge >= l) {
          life[i] = 0;
          alphas[i] = 0;
          sizes[i] = 0;
          continue;
        }
        const t = nextAge / l;
        const nextVy = (velY[i] ?? 0) + (grav[i] ?? 0) * dt;
        const drag = Math.max(0, 1 - dt * 1.4);
        const nextVx = (velX[i] ?? 0) * drag;
        const nextVz = (velZ[i] ?? 0) * drag;
        velX[i] = nextVx;
        velY[i] = nextVy;
        velZ[i] = nextVz;
        const i3 = i * 3;
        positions[i3] = (positions[i3] ?? 0) + nextVx * dt;
        positions[i3 + 1] = Math.max(
          floorY[i] ?? 0.05,
          (positions[i3 + 1] ?? 0) + nextVy * dt,
        );
        positions[i3 + 2] = (positions[i3 + 2] ?? 0) + nextVz * dt;
        sizes[i] = Math.max(0.04, (baseSize[i] ?? 0.2) + (growRate[i] ?? 0) * nextAge);
        const fadeIn = t < 0.12 ? t / 0.12 : 1;
        alphas[i] = (baseAlpha[i] ?? 0) * fadeIn * (1 - t) * (1 - t);
      }

      /* sunlit atmospheric desert dust motes drifting softly around camera */
      const nowSec = performance.now() * 0.001;
      const moteActive = st.quality === "high" ? AMBIENT_COUNT : 16;
      const moteFloor = Math.min(0.8, st.y + 0.8);
      for (let m = 0; m < AMBIENT_COUNT; m++) {
        const idx = MAX_DYNAMIC + m;
        const i3 = idx * 3;
        if (m >= moteActive) {
          alphas[idx] = 0;
          sizes[idx] = 0;
          continue;
        }
        const ph = motePhase[m] ?? 0;
        const rad = 4.5 + ((m * 7.3) % 14);
        const ang = ph * 2.1 + nowSec * 0.08 * (m % 2 ? 1 : -1);
        positions[i3] = st.camX + Math.cos(ang) * rad;
        positions[i3 + 1] =
          Math.max(moteFloor, st.camY - 0.8 + Math.sin(nowSec * 0.45 + ph) * 3.4);
        positions[i3 + 2] = st.camZ + Math.sin(ang) * rad;
        colors[i3] = st.moteColor[0];
        colors[i3 + 1] = st.moteColor[1];
        colors[i3 + 2] = st.moteColor[2];
        sizes[idx] = 0.085 + (m % 4) * 0.024;
        alphas[idx] = 0.16 + 0.14 * Math.sin(nowSec * 1.1 + ph * 3.0);
      }

      posAttr.needsUpdate = true;
      colAttr.needsUpdate = true;
      sizeAttr.needsUpdate = true;
      alphaAttr.needsUpdate = true;

      /* aerodynamic wind streak lines at boost / extreme speed */
      const speedIntensity = Math.max(
        0,
        Math.min(1, (absSpd - 12.2) / 7.5 + (st.boosting ? 0.35 : 0)),
      );
      if (speedIntensity <= 0.02) {
        streaks.visible = false;
      } else {
        streaks.visible = true;
        streakMat.opacity = speedIntensity * 0.26;
        const len = 1.6 + speedIntensity * 2.4;
        for (let k = 0; k < STREAK_COUNT; k++) {
          const cycle = (nowSec * (2.6 + (k % 5) * 0.45) + k * 0.37) % 1;
          const ringAng = (k / STREAK_COUNT) * Math.PI * 2 + 0.3;
          const rad = 3.5 + (k % 3) * 1.15;
          const ahead = 14 - cycle * 20;
          const sx =
            st.x + fwdX * ahead + rightX * Math.cos(ringAng) * rad;
          const sy =
            Math.max(0.45, st.y + 1.65 + Math.sin(ringAng) * (rad * 0.55));
          const sz =
            st.z + fwdZ * ahead + rightZ * Math.cos(ringAng) * rad;
          const k6 = k * 6;
          streakPos[k6] = sx;
          streakPos[k6 + 1] = sy;
          streakPos[k6 + 2] = sz;
          streakPos[k6 + 3] = sx - fwdX * len;
          streakPos[k6 + 4] = sy;
          streakPos[k6 + 5] = sz - fwdZ * len;
        }
        streakAttr.needsUpdate = true;
      }
    },
    dispose() {
      pGeo.dispose();
      pMat.dispose();
      streakGeo.dispose();
      streakMat.dispose();
    },
  };
}
