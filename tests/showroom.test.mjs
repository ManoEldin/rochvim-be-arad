import { test } from "node:test";
import assert from "node:assert/strict";
import { Color } from "three";
import { previewFrame } from "../client/src/game/showroom.ts";
import { desertHorizon } from "../client/src/game/desert.ts";
import { icon, vehicleMark } from "../client/src/game/controls.ts";

test("preview centers the rider between controls on phones and beside the desktop menu", () => {
  for (const box of [[390,844,0,92,330],[844,390,0,54,139],[1152,760,484,0,0]]) {
    const [w,h,sidebar,top,bottom]=box;
    const {x,y,size}=previewFrame(...box);
    assert.equal(x,(w-sidebar)/2);
    assert.ok(size>100 && x+size/2 < w-sidebar && x-size/2>0);
    assert.ok(y-size/2>top && y+size/2<h-bottom);
  }
});

test("desert bands close without a seam and reuse geometry for each lighting preset",()=>{
  const horizon=desertHorizon();
  const {geometry,material}=horizon.mesh;
  const pos=geometry.attributes.position;
  assert.ok(pos.array.every(Number.isFinite));
  const count=pos.count/3;
  for(let i=0;i<3;i++){
    const start=i*count;
    for(let j=0;j<5;j++){
      const a=start+j,b=a+count-5;
      assert.ok(Math.hypot(pos.getX(a)-pos.getX(b),pos.getY(a)-pos.getY(b),pos.getZ(a)-pos.getZ(b))<.001);
    }
  }
  const palettes=new Set();
  for(const id of ["morning","golden","sunset","night"]){
    horizon.mood(id,new Color(0xabcdef));
    assert.equal(horizon.mesh.geometry,geometry);
    assert.equal(material.uniforms.uHaze.value.getHex(),0xabcdef);
    palettes.add(material.uniforms.uColors.value[0].getHex());
  }
  assert.equal(palettes.size,4);
  geometry.dispose();material.dispose();
});

test("all vehicle and time choices have distinct marks",()=>{
  assert.equal(new Set(["bike","ebike","scooter","escooter","skateboard","roller"].map(vehicleMark)).size,6);
  assert.equal(new Set(["morning","golden","sunset","night"].map(icon)).size,4);
  assert.notEqual(icon("sound"),icon("muted"));
});
