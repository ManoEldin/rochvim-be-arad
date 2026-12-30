import * as THREE from "three";

// Fit the live model in the space left by the controls. Use the same
// projection in portrait and landscape, including short phone screens.
export function previewFrame(w: number, h: number, sidebar: number, top: number, bottom: number) {
  const width = Math.max(1, w - sidebar);
  const height = Math.max(1, h - top - bottom);
  const size = Math.min(width * (sidebar ? .63 : .60), height * (sidebar ? .63 : .87));
  return { x: width / 2, y: top + height / 2, size };
}

// The preview reuses the actual animated rider, with its own light rig.
// No city geometry, passing traffic or landmark labels can occlude it.
export function createShowroom(art: HTMLImageElement) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, 1, .05, 60);
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d")!;
  const backdrop = new THREE.CanvasTexture(canvas);
  backdrop.colorSpace = THREE.SRGBColorSpace;
  backdrop.generateMipmaps = false;
  backdrop.minFilter = THREE.LinearFilter;
  scene.background = backdrop;
  scene.add(new THREE.HemisphereLight(0xe7f6ff, 0xffdfcd, 1.55));
  const key = new THREE.DirectionalLight(0xffe2ba, 2.6);
  const edge = new THREE.DirectionalLight(0xffab67, 4.2);
  const fill = new THREE.DirectionalLight(0x86cbff, 1.2);
  key.position.set(3, 4, 3);
  edge.position.set(-2, 2, -4);
  fill.position.set(-3, 1, 2);
  scene.add(key, edge, fill);

  const deck = new THREE.Group();
  scene.add(deck);
  function layer(radius: number, y: number, height: number, color: number, glow = false) {
    const surface = glow ? new THREE.MeshBasicMaterial({color}) :
      new THREE.MeshStandardMaterial({color, roughness: .54, metalness: .18});
    const disk = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, height, 96), surface);
    disk.position.y = y;
    deck.add(disk);
  }
  layer(1.63, -.066, .17, 0x142331);
  layer(1.635, .028, .018, 0xffb351, true);
  layer(1.65, .087, .10, 0x314557);
  const shade = new THREE.Mesh(new THREE.PlaneGeometry(2.9, 1.46),
    new THREE.ShaderMaterial({
      transparent:true, depthWrite:false,
      vertexShader: "varying vec2 v; void main(){v=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
      fragmentShader: "varying vec2 v; void main(){gl_FragColor=vec4(.01,.02,.045,.86*(1.-smoothstep(.06,1.,length(v))));}"
    }));
  shade.rotation.x = -Math.PI/2;
  shade.position.y = .148;
  shade.renderOrder = 4;
  deck.add(shade);

  let last = "";
  function paint(w: number, h: number, x: number, y: number, size: number) {
    const id = [w,h,x,y,size,art.naturalWidth].join("/");
    if (id === last) return;
    last = id;
    const ratio = Math.min(1.5, 2048 / Math.max(w,h));
    // Reallocate immutable WebGL texture storage after orientation changes.
    if(canvas.width!==Math.ceil(w*ratio)||canvas.height!==Math.ceil(h*ratio))backdrop.dispose();
    canvas.width = Math.ceil(w * ratio);
    canvas.height = Math.ceil(h * ratio);
    ctx.setTransform(ratio,0,0,ratio,0,0);
    const floor = Math.min(h, y + size * .28);
    ctx.fillStyle = "#bd8566";
    ctx.fillRect(0,0,w,h);
    if (art.naturalWidth) {
      const sw = Math.max(2*x, floor * art.naturalWidth / art.naturalHeight);
      const sh = sw * art.naturalHeight / art.naturalWidth;
      ctx.filter = "blur(2px)";
      ctx.drawImage(art, x - sw*.5 - 6, (floor-sh)*.46 - 6, sw+12, sh+12);
      ctx.filter = "none";
    }
    const mist = ctx.createLinearGradient(0,0,0,floor);
    mist.addColorStop(0,"#12244177");
    mist.addColorStop(.55,"#ffe7c012");
    mist.addColorStop(1,"#162330b0");
    ctx.fillStyle = mist;
    ctx.fillRect(0,0,w,floor);
    const ground = ctx.createLinearGradient(0,floor,0,h);
    ground.addColorStop(0,"#806353");
    ground.addColorStop(.04,"#373843");
    ground.addColorStop(.42,"#162635");
    ground.addColorStop(1,"#091725");
    ctx.fillStyle = ground;
    ctx.fillRect(0,floor,w,h-floor);
    ctx.fillStyle = "#ffdf9d";
    ctx.fillRect(0,floor,w,1.6);
    const sun = ctx.createRadialGradient(x*1.67,floor*.4,0,x*1.67,floor*.4,size*.78);
    sun.addColorStop(0,"#fff1ad88");
    sun.addColorStop(.35,"#ffbb5b32");
    sun.addColorStop(1,"#ffaf5600");
    ctx.fillStyle = sun;
    ctx.fillRect(0,0,w,h);
    ctx.save();
    ctx.translate(x,y+size*.50);
    ctx.scale(size*.94,size*.22);
    const contact = ctx.createRadialGradient(0,0,.25,0,0,1);
    contact.addColorStop(0,"#030914f5");
    contact.addColorStop(1,"#03091400");
    ctx.fillStyle = contact;
    ctx.fillRect(-1,-1,2,2);
    ctx.restore();
    backdrop.needsUpdate = true;
  }

  return {
    scene, camera,
    frame(w:number, h:number, sidebar:number, top:number, bottom:number,
          rider:THREE.Group, scale:number, angle:number) {
      const {x,y,size} = previewFrame(w,h,sidebar,top,bottom);
      paint(w,h,x,y,size);
      deck.position.copy(rider.position);
      deck.position.y -= .14;
      deck.rotation.y = angle;
      deck.scale.set(scale,1,scale);
      const distance = 6.2 * scale;
      camera.position.copy(rider.position);
      camera.position.y += 2.16 * scale;
      camera.position.z += distance;
      camera.lookAt(rider.position.x,rider.position.y+1.02*scale,rider.position.z);
      camera.fov = THREE.MathUtils.radToDeg(2*Math.atan(h/Math.max(size,1)*.171));
      camera.setViewOffset(w,h,w/2-x,h/2-y,w,h);
    },
    dispose(){
      backdrop.dispose();
      deck.traverse(o=>{
        if (o instanceof THREE.Mesh) {o.geometry.dispose();o.material.dispose();}
      });
    }
  };
}
