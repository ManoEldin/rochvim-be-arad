// @ts-nocheck
// "רוכבים בערד" game engine: the whole city of Arad from real OpenStreetMap
// data (see arad-data.ts), ported from the original static game and extended
// with character + vehicle selection, a shared daily leaderboard (via hooks
// into the server actions), a 180° flip, and wall-sliding collision.
// Map data: © OpenStreetMap contributors, ODbL. Game by Emanuel Eldin.
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { ARAD } from "./arad-data";
import { icon, vehicleMark } from "./controls";
import { desertHorizon } from "./desert";
import { createShowroom } from "./showroom";
import aradHeroUrl from "../assets/arad-hero.jpg";
import {
  ENHANCED_SKY_FRAG,
  TIME_MOODS,
  createHeadlightRig,
  createLampHalos,
  createNightWindowTexture,
  createParticleSystem,
  createSelectStage,
  createUpgradedBeacon,
  getVehicleStats,
  nextTimeMood,
} from "./visual-fx";

export type CharacterId = "boy" | "girl" | "kippah" | "teen" | "grandma" | "yoni" | "shay" | "trex";
export type VehicleId = "bike" | "ebike" | "scooter" | "escooter" | "skateboard" | "roller";
export interface LeaderboardEntry {
  rank: number;
  nickname: string;
  points: number;
  missions: number;
  character: CharacterId;
  vehicle: VehicleId;
}
export interface LeaderboardData {
  day: string;
  entries: LeaderboardEntry[];
}
export interface SubmitScoreArgs {
  nickname: string;
  points: number;
  kind: "mission" | "discovery";
  missionId?: number;
  character: CharacterId;
  vehicle: VehicleId;
}
export interface SubmitScoreResult extends LeaderboardData {
  nickname: string;
  total: number;
  rank: number;
  added: number;
  capped: boolean;
}
export interface PresencePlayer {
  sessionId: string; nickname: string;
  character: CharacterId; vehicle: VehicleId;
  x: number; z: number; y: number; heading: number;
  speed: number; pedal: number; lean: number; ageMs: number;
}
export interface SyncPresenceArgs {
  sessionId: string; publicId: string; mode: "play" | "watch" | "leave";
  nickname: string; character: CharacterId; vehicle: VehicleId;
  x: number; z: number; y: number; heading: number;
  speed: number; pedal: number; lean: number;
}
export interface PresenceData { online: number; players: PresencePlayer[] }
export interface PlayerPrefs {
  found: boolean;
  character: CharacterId | null;
  vehicle: VehicleId | null;
}
export interface GameHooks {
  loadLeaderboard: () => Promise<LeaderboardData>;
  submitScore: (args: SubmitScoreArgs) => Promise<SubmitScoreResult>;
  syncPresence: (args: SyncPresenceArgs) => Promise<PresenceData>;
  // Remembered character/vehicle per nickname (player_prefs).
  loadPrefs: (args: { nickname: string }) => Promise<PlayerPrefs>;
  savePrefs: (args: {
    nickname: string;
    character: CharacterId;
    vehicle: VehicleId;
  }) => Promise<{ ok: boolean }>;
}

export function initGame(root: HTMLElement, hooks: GameHooks): () => void {
root.innerHTML = `<div id="scene"></div>

<div id="hud" class="hidden">
  <div id="boostVignette" aria-hidden="true"></div>
  <div id="topbar">
    <div id="speedBox" class="plate">
      <div class="speedGauge">
        <progress id="speedRing" class="speedRing" value="0" max="100" aria-label="מהירות רכיבה"></progress>
        <div class="speedCore" aria-hidden="true">
          <div id="speed">0</div>
          <small>קמ״ש</small>
        </div>
      </div>
      <div id="surfaceTag">כביש</div>
    </div>
    <div id="missionBox" class="plate hidden">
      <div id="missionTitle"></div>
      <div id="missionMeta"></div>
      <div id="missionProg" aria-hidden="true"><div id="missionProgFill"></div></div>
    </div>
    <div id="scoreBox" class="plate">
      <div id="score">0</div>
      <small>נקודות</small>
      <div id="discoverHud" class="hidden" aria-label="מקומות שהתגלו">📍 0/100</div>
      <div id="onlineHud" aria-label="שחקנים מחוברים עכשיו">👥 …</div>
    </div>
  </div>
  <div id="minimapWrap" class="plate"><canvas id="minimap" width="528" height="528"></canvas><button type="button" id="mapZoomBtn" aria-label="הגדלת המפה">${icon("expand")}</button></div>
  <div id="navArrow" class="plate hidden" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none"><path d="M12 2 L19 20 L12 15.5 L5 20 Z" fill="#ff9a3d"/></svg></div>
  <div id="sideBtns">
    <button type="button" class="iconBtn" id="menuBtn" aria-label="תפריט">${icon("menu")}</button>
    <button type="button" class="iconBtn" id="camBtn" aria-label="מרחק מצלמה — רדיפה, מבט רחב, רחוקה, מלמעלה">${icon("camera")}</button>
    <button type="button" class="iconBtn" id="moodBtn" aria-label="שעת היום — בוקר, אחה״צ, שקיעה, לילה">${icon("golden")}</button>
    <button type="button" class="iconBtn" id="bellBtn" aria-label="פעמון">${icon("bell")}</button>
    <button type="button" class="iconBtn" id="mapBtn" aria-label="מפה">${icon("map")}</button>
    <button type="button" class="iconBtn" id="muteBtn" aria-label="השתקת שמע" aria-pressed="false">${icon("sound")}</button>
    <button type="button" class="iconBtn" id="helpBtn" aria-label="מקשים ועזרה">${icon("help")}</button>
  </div>
  <div id="streetNow" class="plate hidden"></div>
  <div id="toast" class="plate" role="status" aria-live="polite" aria-atomic="true"></div>
  <div id="touch">
    <div class="tgroup">
      <button type="button" class="tbtn big" id="tPedal"><span class="ic">🚲</span>דוושו</button>
      <button type="button" class="tbtn" id="tBrake"><span class="ic">■</span>בלם</button>
      <button type="button" class="tbtn" id="tJump"><span class="ic">⤒</span>קפיצה</button>
    </div>
    <div class="tgroup">
      <button type="button" class="tbtn flip" id="tFlip" aria-label="סיבוב 180 מעלות"><span class="ic">↩</span>180°</button>
      <button type="button" class="tbtn" id="tRight"><span class="ic">▶</span>ימין</button>
      <button type="button" class="tbtn" id="tLeft"><span class="ic">◀</span>שמאל</button>
    </div>
  </div>
</div>

<div id="start">
  <div id="panel">
    <div class="heroCard">
      <img class="heroImg" src="${aradHeroUrl}" alt="נוף העיר ערד ומדבר יהודה בשעת שקיעה" decoding="async">
      <div class="heroScrim" aria-hidden="true"></div>
      <div class="heroCopy">
        <p class="kicker">משחק רכיבה תלת־ממדי · מפה אמיתית</p>
        <h1>רוכבים <span class="accent">בערד</span></h1>
      </div>
      <div class="heroBadges" aria-label="נתוני העיר ערד">
        <span>🏘 <b>${ARAD.meta.buildings.toLocaleString("he-IL")}</b> בניינים</span>
        <span>🛣 <b>${ARAD.meta.roads.toLocaleString("he-IL")}</b> רחובות</span>
        <span>📍 <b>${ARAD.meta.pois.toLocaleString("he-IL")}</b> אתרים</span>
      </div>
    </div>

    <h2 class="sec">מי רוכב היום?</h2>
    <div class="nickRow">
      <label for="nickInput" class="srOnly">הכינוי שלכם בטבלת הניקוד</label>
      <input id="nickInput" type="text" maxlength="20" autocomplete="off"
        placeholder="הכינוי שלכם בטבלת הניקוד" aria-describedby="nickHint">
    </div>
    <p class="hint" id="nickHint">הניקוד מהשליחות ומגילוי מקומות יצטבר היום תחת הכינוי הזה, בטבלה המשותפת לכל השחקנים. הכינוי גם יופיע מעל הראש שלכם כששחקנים אחרים יראו אתכם רוכבים בעיר.</p>
    <p class="onlineLine" id="onlineLine" aria-label="שחקנים מחוברים עכשיו">👥 בודק מי רוכב עכשיו בערד…</p>

    <h2 class="sec">רכיבה חופשית</h2>
    <button type="button" id="freeBtn">${icon("bike")} רכיבה חופשית בערד</button>

    <h2 class="sec">משימות שליחות</h2>
    <div class="missions" id="missionList"></div>

    <h2 class="sec">טבלת הניקוד</h2>
    <div class="boardBox">
      <div class="boardHead">
        <span class="bt">🏆 המובילים</span>
        <span class="bd" id="boardDate">היום</span>
        <button type="button" class="boardRefresh" id="boardRefresh">רענון</button>
      </div>
      <div id="boardList"><div class="boardEmpty">טוען את הטבלה…</div></div>
    </div>

    <h2 class="sec">מקשים ושליטה</h2>
    <ul class="how">
      <li><b>↑ ↓ ← →</b> או <b>WASD</b> — רכיבה, בלימה והיגוי · <b>Shift</b> — בוסט מהירות</li>
      <li><b>Space</b> — קפיצה מעל מכשולים ורמפות · <b>R</b> — סיבוב מהיר 180°</li>
      <li><b>C</b> — החלפת מצלמה · <b>T</b> — שעת היום · <b>M</b> — מפת העיר · <b>B</b> — פעמון · <b>N</b> — השתקה · <b>H</b> — עזרה</li>
      <li>גרירה על המסך — מבט לצדדים · בנייד — כפתורי מגע בתחתית המסך</li>
    </ul>

    <h2 class="sec">שעת היום ואווירה</h2>
    <div class="row moodRow" id="moodRow">
      <button type="button" class="qbtn mbtn" data-m="morning" aria-pressed="false">☀️ בוקר</button>
      <button type="button" class="qbtn mbtn on" data-m="golden" aria-pressed="true">🌤 אחה״צ</button>
      <button type="button" class="qbtn mbtn" data-m="sunset" aria-pressed="false">🌅 שקיעה</button>
      <button type="button" class="qbtn mbtn" data-m="night" aria-pressed="false">🌙 לילה</button>
    </div>

    <h2 class="sec">איכות גרפיקה</h2>
    <div class="row" id="qualityRow">
      <button type="button" class="qbtn" data-q="high" aria-pressed="false">גבוהה</button>
      <button type="button" class="qbtn" data-q="med" aria-pressed="false">בינונית</button>
      <button type="button" class="qbtn" data-q="low" aria-pressed="false">קלה (לטלפונים חלשים)</button>
      <button type="button" class="mapbtn" id="startMapBtn">🗺 מפת העיר המלאה</button>
    </div>
    <p class="hint">ברירת המחדל היא החדות המרבית שהמסך מאפשר. אם קצב הפריימים יורד, הרזולוציה מתאימה את עצמה לבד כדי לשמור על רכיבה חלקה — וחוזרת לחדות מלאה כשאפשר.</p>

    <p class="osm">נתוני המפה: © OpenStreetMap contributors, ברישיון ODbL — <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">openstreetmap.org/copyright</a>. גובה הבניינים לפי תגי גובה וקומות ב־OSM, והערכה היכן שאין תג. המשחק נבנה על ידי עמנואל אלדין · <a href="mailto:imanueleldin@gmail.com">imanueleldin@gmail.com</a></p>
    <p class="copyright">© כל הזכויות שמורות לעמנואל אלדין. אין להעתיק, לשכפל, להפיץ או לעשות שימוש מסחרי במשחק או בחלקיו ללא אישור מראש ובכתב.</p>
  </div>
</div>

<div id="selectScreen" class="hidden">
  <div id="selectTop">
    <button type="button" id="selectBack" aria-label="חזרה">→ חזרה</button>
    <div id="selectHead">
      <p id="selectKicker"></p>
      <h2 id="selectTitle"></h2>
      <p id="selectGame"></p>
    </div>
    <div id="selectStep" aria-hidden="true"></div>
  </div>
  <div id="selectSwipe" aria-label="החליקו לצדדים כדי לעבור בין האפשרויות"></div>
  <button type="button" id="selectPrev" class="selArrow" aria-label="הקודם">◀</button>
  <button type="button" id="selectNext" class="selArrow" aria-label="הבא">▶</button>
  <div id="selectBottom">
    <div id="selectName"></div>
    <div id="selectSub"></div>
    <div id="selectStats" class="selectStats hidden" aria-label="ביצועי כלי הרכיבה"></div>
    <div id="selectTrack" role="listbox"></div>
    <div id="selectDots" aria-hidden="true"></div>
    <button type="button" id="selectConfirm"></button>
    <p class="selHint">החליקו או גררו לצדדים, או השתמשו בחצים</p>
  </div>
</div>

<div id="mapOverlay" class="overlay hidden" role="dialog" aria-modal="true" aria-labelledby="mapDialogTitle">
  <div class="card mapCard">
    <div class="mapHead">
      <h2 id="mapDialogTitle">מפת ערד</h2>
      <div class="mapTools">
        <button type="button" class="mapTool" id="mapZoomIn" aria-label="הגדלת מפה">+</button>
        <button type="button" class="mapTool" id="mapZoomOut" aria-label="הקטנת מפה">−</button>
        <button type="button" class="mapTool wide" id="mapCenterBtn" aria-label="מרכוז המפה עליי">◎ עליי</button>
        <button type="button" class="mapTool wide" id="mapResetBtn" aria-label="איפוס תצוגת המפה">כל העיר</button>
      </div>
    </div>
    <canvas id="bigmap" width="2400" height="2200" aria-label="מפת ערד — גררו להזזה וצבטו להגדלה"></canvas>
    <p class="mapHint">גררו להזזת המפה · צבטו או גללו להגדלה · הקשה כפולה להגדלה מהירה · מקשי + / − / 0</p>
    <div class="legend">
      <span><i style="background:#8a7a5c"></i>בניינים</span>
      <span><i style="background:#55565c"></i>כבישים</span>
      <span><i style="background:#6f9e57"></i>פארקים וגנים</span>
      <span><i style="background:#b7a888"></i>חניות</span>
      <span><i style="background:#4e7a43"></i>יער ערד</span>
      <span><i style="background:#e8762c"></i>אתם כאן</span>
      <span><i style="background:#2e9be6"></i>שחקנים אחרים</span>
      <span><i style="background:#35d07f"></i>יעד שליחות</span>
    </div>
    <div class="row" style="justify-content:space-between">
      <span style="font-size:13px;color:#b9b09a">© OpenStreetMap contributors (ODbL) · נבנה על ידי עמנואל אלדין</span>
      <button type="button" class="closeBtn" id="mapClose">חזרה למשחק</button>
    </div>
  </div>
</div>

<div id="finishOverlay" class="overlay hidden" role="dialog" aria-modal="true" aria-labelledby="finishTitle">
  <div class="card" style="max-width:560px;text-align:center">
    <h2 id="finishTitle">השליחות הושלמה!</h2>
    <div id="finishStars">★★★</div>
    <div id="finishStats"></div>
    <div id="finishSave"></div>
    <div id="finishNickRow" class="hidden">
      <input id="finishNick" type="text" maxlength="20" autocomplete="off"
        placeholder="הכינוי שלכם" aria-label="הכינוי שלכם לטבלת הניקוד">
      <button type="button" id="finishSaveBtn">שמרו ניקוד</button>
    </div>
    <div id="finishBoard"></div>
    <div class="row" style="justify-content:center;margin-top:16px">
      <button type="button" class="closeBtn" id="againBtn">עוד פעם</button>
      <button type="button" class="ghostBtn" id="finishFreeBtn">רכיבה חופשית</button>
      <button type="button" class="ghostBtn" id="finishMenuBtn">תפריט</button>
    </div>
  </div>
</div>

<dialog id="helpDialog" class="helpDialog" closedby="any" aria-labelledby="helpDialogTitle">
  <div class="helpCard">
    <h1 id="helpDialogTitle">מקשים וטיפים לרכיבה</h1>
    <ul class="how helpList">
      <li><b>↑ ↓ ← →</b> או <b>WASD</b> — האצה, בלימה והיגוי</li>
      <li><b>Shift</b> — בוסט מהירות בכביש ובמדרכה</li>
      <li><b>Space</b> — קפיצה מעל קונוסים, מחסומים ורמפות (+10–15 נק׳)</li>
      <li><b>R</b> — סיבוב מהיר 180° כשנתקעים מול קיר</li>
      <li><b>C</b> או <b>V</b> — החלפת זווית מצלמה (רדיפה / רחב / רחוק / מלמעלה)</li>
      <li><b>T</b> — החלפת שעת היום (בוקר / אחה״צ זהוב / שקיעה / לילה עם פנסים)</li>
      <li><b>M</b> — פתיחה וסגירה של מפת ערד המלאה</li>
      <li><b>B</b> — צלצול פעמון · <b>N</b> — השתקת / הפעלת שמע</li>
      <li><b>H</b> — פתיחת חלון העזרה הזה · <b>Esc</b> — סגירה / חזרה לתפריט</li>
    </ul>
    <p class="hint">טיפ: כבישים הם הכי מהירים, מדרכות כמעט כמו כביש, ושבילי דשא/עפר מאטים את הרכיבה. באיצטדיון העירוני אפשר לרדת למגרש ולהבקיע גול!</p>
    <form method="dialog" class="helpFoot">
      <button type="submit" class="closeBtn" autofocus>חזרה למשחק</button>
    </form>
  </div>
</dialog>

<div id="errorBox" class="hidden" role="alert"></div>
`;
var destroyed=false,rafId=0,listeners=[],prefsTimer=null,selectScrollTimer=null;
function on(target,event,fn,opts){
  target.addEventListener(event,fn,opts);
  listeners.push([target,event,fn,opts]);
}
on(window,"error",function(e){
  var b=document.getElementById("errorBox");
  if(b){b.classList.remove("hidden");b.textContent="Error: "+(e.message||e.type)+" @"+(e.lineno||"")}
});
var D=ARAD;
var $=function(id){return root.querySelector("#"+id)};
function clamp(v,a,b){return v<a?a:v>b?b:v}
function lerp(a,b,t){return a+(b-a)*t}
function dist2(ax,az,bx,bz){var dx=ax-bx,dz=az-bz;return dx*dx+dz*dz}
var seed=1234567;
function rnd(){seed=(seed*1103515245+12345)&0x7fffffff;return seed/0x7fffffff}
function hash01(n){var x=Math.sin(n*127.1+311.7)*43758.5453;return x-Math.floor(x)}
function fmtTime(s){var m=Math.floor(s/60),ss=Math.floor(s%60);return m+":"+(ss<10?"0":"")+ss}

/* ================= renderer / scene =================
   Sharpness first: every real GPU (phones included) starts at the
   highest quality with the display's full pixel ratio — no low cap
   softening the picture. The dynamic render-scale guard in the main
   loop steps the resolution down only if the frame rate actually
   falls, and back up when there is headroom again. */
var quality="high";
var renderer=new THREE.WebGLRenderer({
  antialias:true,alpha:false,powerPreference:"high-performance",
  precision:"highp",stencil:false});
/* software rendering (or a very weak GPU) cannot hold the full scene:
   start on the light quality there; the menu toggle can raise it */
try{
  var dbg=renderer.getContext().getExtension("WEBGL_debug_renderer_info");
  var gpuName=dbg?String(renderer.getContext().getParameter(dbg.UNMASKED_RENDERER_WEBGL)):"";
  if(/swiftshader|llvmpipe|software|angle \(google/i.test(gpuName))quality="low";
}catch(e){}
renderer.outputColorSpace=THREE.SRGBColorSpace;
renderer.toneMapping=THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure=1.06;
renderer.shadowMap.enabled=true;
renderer.shadowMap.type=THREE.PCFSoftShadowMap;
/* maximum anisotropic filtering the GPU offers (usually 16x), so
   roads, pavements and facades stay crisp at grazing angles instead
   of smearing into the distance */
var maxAniso=renderer.capabilities.getMaxAnisotropy();
/* every painted texture goes through here: max anisotropy now, and
   registered so the quality selector can retune it later */
function sharpTexture(t){
  t.anisotropy=maxAniso;
  registerQualityTexture(t);
  return t;
}
/* painted textures are rasterised at up to twice their logical size
   (targeting a 1024px long edge) so edges, print and grain stay
   sharp when the camera is close; software rendering keeps 1x */
function texScale(w,h){
  if(quality==="low")return 1;
  return Math.max(1,Math.min(2,1024/Math.max(w,h)));
}
/* crisp display pixel ratio (capped at 2x so 4x MSAA + Bloom stay
   silky-smooth and never turn pixelated) */
function basePixelRatio(){
  var dpr=window.devicePixelRatio||1;
  return quality==="high"?Math.min(dpr,2):quality==="med"?Math.min(dpr,1.5):0.85;
}
/* dynamic render scale: stays sharp (>=0.86) on high so the image
   never blurs or pixelates during gameplay */
var renderScale=1,renderScaleIdx=0;
var RENDER_SCALE_STEPS=[1,0.94,0.88];
renderer.setPixelRatio(basePixelRatio());
$("scene").appendChild(renderer.domElement);
var scene=new THREE.Scene();
scene.fog=new THREE.Fog(0xbcd2e6,900,4200); /* crisp Mediterranean distance haze */
var camera=new THREE.PerspectiveCamera(56,1,0.25,12000);
camera.position.set(-700,320,700);

/* Cinematic post-processing pipeline (WebGL2 4x MSAA HDR + subtle
   UnrealBloom for sunlit glints/headlights + Contrast-Adaptive
   Micro-Sharpening & Los-Santos filmic colour grading). Falls back
   transparently to direct rendering on "low" quality or WebGL1. */
var composer=null,bloomPass=null,gradePass=null,msaaRt=null;
var GTA_POLISH_SHADER={
  uniforms:{
    tDiffuse:{value:null},
    uTexel:{value:new THREE.Vector2(1/1280,1/720)},
    uSharp:{value:0.26},
    uShadowTint:{value:new THREE.Vector3(0.985,0.992,1.015)},
    uHighlightTint:{value:new THREE.Vector3(1.03,1.008,0.97)},
    uSaturation:{value:1.08},
    uContrast:{value:1.045},
    uVignette:{value:0.22},
    uSpeedFx:{value:0.0}
  },
  vertexShader:"varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}",
  fragmentShader:[
    "uniform sampler2D tDiffuse;uniform vec2 uTexel;uniform float uSharp;",
    "uniform vec3 uShadowTint;uniform vec3 uHighlightTint;",
    "uniform float uSaturation;uniform float uContrast;uniform float uVignette;uniform float uSpeedFx;",
    "varying vec2 vUv;",
    "void main(){",
    " vec2 d=vUv-0.5;float r2=dot(d,d);",
    " vec3 c=texture2D(tDiffuse,vUv).rgb;",
    " if(uSpeedFx>0.01){",
    "  float edge=smoothstep(0.06,0.42,r2)*uSpeedFx;",
    "  vec2 dir=d*0.009*edge;",
    "  float rCh=texture2D(tDiffuse,vUv+dir*1.35).r;",
    "  float gCh=texture2D(tDiffuse,vUv+dir*0.45).g;",
    "  float bCh=texture2D(tDiffuse,vUv-dir*1.15).b;",
    "  c=mix(c,vec3(rCh,gCh,bCh),edge*0.62);",
    " }",
    " vec3 n=texture2D(tDiffuse,vUv+vec2(0.0,uTexel.y)).rgb;",
    " vec3 s=texture2D(tDiffuse,vUv-vec2(0.0,uTexel.y)).rgb;",
    " vec3 e=texture2D(tDiffuse,vUv+vec2(uTexel.x,0.0)).rgb;",
    " vec3 w=texture2D(tDiffuse,vUv-vec2(uTexel.x,0.0)).rgb;",
    " vec3 mn=min(c,min(min(n,s),min(e,w)));",
    " vec3 mx=max(c,max(max(n,s),max(e,w)));",
    " vec3 avg=(n+s+e+w)*0.25;",
    " vec3 sharp=clamp(c+(c-avg)*uSharp,mn*0.92,mx*1.04);",
    " /* Filmic time-of-day colour grade: warm sunlit highlights,",
    "    cool rich shadows, subtle micro-contrast and clean vibrance */",
    " float lum=dot(sharp,vec3(0.2126,0.7152,0.0722));",
    " sharp*=mix(uShadowTint,uHighlightTint,smoothstep(0.15,0.85,lum));",
    " sharp=mix(vec3(lum),sharp,uSaturation);",
    " sharp=clamp((sharp-0.5)*uContrast+0.5,0.0,1.0);",
    " float vig=1.0-r2*(uVignette+uSpeedFx*0.14);",
    " gl_FragColor=vec4(sharp*vig,1.0);}"].join("")
};
try{
  if(renderer.capabilities.isWebGL2){
    msaaRt=new THREE.WebGLRenderTarget(1,1,{
      type:THREE.HalfFloatType,samples:4});
    composer=new EffectComposer(renderer,msaaRt);
    composer.addPass(new RenderPass(scene,camera));
    bloomPass=new UnrealBloomPass(new THREE.Vector2(1,1),0.19,0.42,0.96);
    composer.addPass(bloomPass);
    composer.addPass(new OutputPass());
    gradePass=new ShaderPass(GTA_POLISH_SHADER);
    composer.addPass(gradePass);
  }
}catch(e){composer=null}

/* Detail layers register here and follow the quality selector:
   "med" layers show on medium+high, "high" layers only on high. */
var qualityDetailGroups=[];
function registerQualityGroup(group,minQuality){
  group.userData.minQuality=minQuality||"med";
  qualityDetailGroups.push(group);
  return group;
}
var qualityVariantGroups=[];
function registerQualityVariants(detailed,simple){
  qualityVariantGroups.push({detailed:detailed,simple:simple});
}
var qualityTextures=[];
var envRt=null,envTex=null;
function registerQualityTexture(tex){
  if(tex&&qualityTextures.indexOf(tex)<0)qualityTextures.push(tex);
  return tex;
}

var SUN_DIR=new THREE.Vector3(-0.64,0.62,0.42).normalize();
var hemi=new THREE.HemisphereLight(0xaad0f5,0x9e8466,0.78);scene.add(hemi);
/* cool sky bounce from the opposite side, so faces, spokes and
   clothing folds stay readable when riding away from the sun */
var rim=new THREE.DirectionalLight(0xa0c6f2,0.36);
rim.position.set(520,380,-620);scene.add(rim);
var sun=new THREE.DirectionalLight(0xffe7be,3.25); /* warm golden-afternoon sunlight */
sun.position.set(-640,620,420);
sun.castShadow=true;
sun.shadow.mapSize.set(4096,4096);
sun.shadow.camera.left=-165;sun.shadow.camera.right=165;
sun.shadow.camera.top=165;sun.shadow.camera.bottom=-165;
sun.shadow.camera.near=80;sun.shadow.camera.far=2400;
sun.shadow.bias=-0.00022;
sun.shadow.normalBias=0.022;
scene.add(sun);scene.add(sun.target);

/* Atmospheric Rayleigh+Mie Sky Dome + Per-Pixel Procedural FBM
   Volumetric-Style Moving Clouds + Night Desert Starfield */
var timeMood="golden",envBakedMood="golden";
var activeSunDir=SUN_DIR.clone();
var wallMaterial=null,lampLensMat=null,lampHaloPool=null,headlightRig=null,selectStage=null,particleFX=null;
var GOLDEN_SKY=TIME_MOODS.golden.sky;
var skyUniforms={
  sunDir:{value:SUN_DIR.clone()},
  uTime:{value:0},
  uZenith:{value:new THREE.Vector3(GOLDEN_SKY.zenith[0],GOLDEN_SKY.zenith[1],GOLDEN_SKY.zenith[2])},
  uMid:{value:new THREE.Vector3(GOLDEN_SKY.mid[0],GOLDEN_SKY.mid[1],GOLDEN_SKY.mid[2])},
  uLow:{value:new THREE.Vector3(GOLDEN_SKY.low[0],GOLDEN_SKY.low[1],GOLDEN_SKY.low[2])},
  uHorizon:{value:new THREE.Vector3(GOLDEN_SKY.horizon[0],GOLDEN_SKY.horizon[1],GOLDEN_SKY.horizon[2])},
  uSunColor:{value:new THREE.Vector3(GOLDEN_SKY.sunColor[0],GOLDEN_SKY.sunColor[1],GOLDEN_SKY.sunColor[2])},
  uCloudDark:{value:new THREE.Vector3(GOLDEN_SKY.cloudDark[0],GOLDEN_SKY.cloudDark[1],GOLDEN_SKY.cloudDark[2])},
  uCloudBright:{value:new THREE.Vector3(GOLDEN_SKY.cloudBright[0],GOLDEN_SKY.cloudBright[1],GOLDEN_SKY.cloudBright[2])},
  uSunGlow:{value:GOLDEN_SKY.sunGlow},
  uStarVis:{value:GOLDEN_SKY.starVis}
};
var skyDome,horizon=desertHorizon();
scene.add(horizon.mesh);
var windUniforms={uWindTime:{value:0}};
function bakeSkyEnvironment(moodId){
  try{
    var preset=TIME_MOODS[moodId]||TIME_MOODS.golden;
    var sk=preset.sky;
    var sDir=new THREE.Vector3(preset.sunDir[0],preset.sunDir[1],preset.sunDir[2]).normalize();
    var envScene=new THREE.Scene();
    var envSky=new THREE.Mesh(new THREE.SphereGeometry(30,32,18),
      new THREE.ShaderMaterial({side:THREE.BackSide,
        uniforms:{
          sunDir:{value:sDir},uTime:{value:0},
          uZenith:{value:new THREE.Vector3(sk.zenith[0],sk.zenith[1],sk.zenith[2])},
          uMid:{value:new THREE.Vector3(sk.mid[0],sk.mid[1],sk.mid[2])},
          uLow:{value:new THREE.Vector3(sk.low[0],sk.low[1],sk.low[2])},
          uHorizon:{value:new THREE.Vector3(sk.horizon[0],sk.horizon[1],sk.horizon[2])},
          uSunColor:{value:new THREE.Vector3(sk.sunColor[0],sk.sunColor[1],sk.sunColor[2])},
          uCloudDark:{value:new THREE.Vector3(sk.cloudDark[0],sk.cloudDark[1],sk.cloudDark[2])},
          uCloudBright:{value:new THREE.Vector3(sk.cloudBright[0],sk.cloudBright[1],sk.cloudBright[2])},
          uSunGlow:{value:sk.sunGlow},uStarVis:{value:sk.starVis}
        },
        vertexShader:"varying vec3 vP;void main(){vP=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}",
        fragmentShader:ENHANCED_SKY_FRAG}));
    envScene.add(envSky);
    var groundTint=moodId==="night"?0x242834:moodId==="sunset"?0x7d5846:0x8c8478;
    var envGround=new THREE.Mesh(new THREE.CircleGeometry(28,24),
      new THREE.MeshBasicMaterial({color:groundTint}));
    envGround.rotation.x=-Math.PI/2;envGround.position.y=-3.5;
    envScene.add(envGround);
    var sunBoost=moodId==="night"?1.8:4.2;
    var envSun=new THREE.Mesh(new THREE.SphereGeometry(2.6,16,12),
      new THREE.MeshBasicMaterial({color:new THREE.Color(
        sk.sunColor[0]*sunBoost,sk.sunColor[1]*sunBoost,sk.sunColor[2]*sunBoost)}));
    envSun.position.copy(sDir).multiplyScalar(25);envScene.add(envSun);
    var cardCols=moodId==="night"
      ?[0x2c3448,0x242c3e,0x382f28,0x263246]
      :moodId==="sunset"
      ?[0xd99e78,0xc28a6c,0xd19470,0x9ea2bc]
      :[0xdcd5c8,0xc8c4bc,0xd4cec2,0xd6dde4];
    [[cardCols[0],-16,3,-10,12,7],[cardCols[1],16,3,10,12,7],
     [cardCols[2],-10,3,16,12,7],[cardCols[3],6,8,-18,14,7]].forEach(function(card){
      var m=new THREE.Mesh(new THREE.PlaneGeometry(card[4],card[5]),
        new THREE.MeshBasicMaterial({color:card[0],side:THREE.DoubleSide}));
      m.position.set(card[1],card[2],card[3]);m.lookAt(0,2,0);
      envScene.add(m);
    });
    var pmrem=new THREE.PMREMGenerator(renderer);
    var nextRt=pmrem.fromScene(envScene,0.04);
    var prevRt=envRt;
    envRt=nextRt;
    envTex=nextRt.texture;
    envBakedMood=moodId||"golden";
    if(quality!=="low")scene.environment=envTex;
    if(prevRt)prevRt.dispose();
    envScene.traverse(function(o){
      if(o.geometry)o.geometry.dispose();
      if(o.material&&o.material.dispose)o.material.dispose();
    });
    pmrem.dispose();
    renderer.setRenderTarget(null);
    renderer.setScissorTest(false);
  }catch(e){}
}
(function(){
  var geo=new THREE.SphereGeometry(9000,48,28);
  var mat=new THREE.ShaderMaterial({side:THREE.BackSide,depthWrite:false,fog:false,
    uniforms:skyUniforms,
    vertexShader:"varying vec3 vP;void main(){vP=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}",
    fragmentShader:ENHANCED_SKY_FRAG});
  skyDome=new THREE.Mesh(geo,mat);scene.add(skyDome);
  /* keep the global rnd() stream identical to before for world determinism */
  for(var rkeep=0;rkeep<228;rkeep++)rnd();
  if(quality!=="low")bakeSkyEnvironment("golden");
  else envBakedMood="";
})();
/* wispy cirrus streaks, painted procedurally in code */
function cloudTexture(){
  var c=document.createElement("canvas");c.width=2048;c.height=512;
  var g=c.getContext("2d"),rng=mulberry(777);g.scale(2,2);
  for(var i=0;i<110;i++){
    var x=50+rng()*924,y=48+rng()*150,rx=55+rng()*210,ry=5+rng()*20;
    var gr=g.createRadialGradient(0,0,0,0,0,1);
    gr.addColorStop(0,"rgba(255,255,255,"+(0.10+rng()*0.24)+")");
    gr.addColorStop(0.62,"rgba(244,249,255,"+(0.05+rng()*0.10)+")");
    gr.addColorStop(1,"rgba(255,255,255,0)");
    g.save();g.translate(x,y);g.rotate((rng()-0.5)*0.08);g.scale(rx,ry);
    g.fillStyle=gr;g.beginPath();g.arc(0,0,1,0,Math.PI*2);g.fill();g.restore();
  }
  var t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;
  return sharpTexture(t);
}
/* fair-weather cumulus heap, painted procedurally in code: many
   overlapping round puffs on a flat base, bright sunlit tops and a
   soft blue-grey underside */
function cumulusTexture(seed){
  var W=1024,H=512,c=document.createElement("canvas");c.width=W;c.height=H;
  var g=c.getContext("2d"),rng=mulberry(seed);
  var base=H*0.76,puffs=[];
  /* multi-scale puffs: main cumulus body + smaller wispy edge billows */
  for(var i=0;i<36;i++){
    var t=rng(),x=W*(0.10+t*0.80);
    var dome=Math.sin(t*Math.PI);
    var small=i>=22;
    var r=small?H*(0.04+rng()*0.07):H*(0.07+dome*0.16+rng()*0.06);
    var y=base-r*0.58-dome*H*(small?0.28:0.18)*rng();
    puffs.push([x,y,r]);
  }
  puffs.sort(function(a,b){return a[1]-b[1]});
  /* pass 1: soft shadowed body */
  puffs.forEach(function(p){
    var gr=g.createRadialGradient(p[0],p[1],p[2]*0.12,p[0],p[1],p[2]);
    gr.addColorStop(0,"rgba(214,224,236,0.92)");
    gr.addColorStop(0.65,"rgba(198,210,226,0.72)");
    gr.addColorStop(1,"rgba(190,204,222,0)");
    g.fillStyle=gr;g.beginPath();g.arc(p[0],p[1],p[2],0,Math.PI*2);g.fill();
  });
  /* pass 2: sunlit caps, offset up-left toward the sun */
  puffs.forEach(function(p){
    var ox=p[0]-p[2]*0.18,oy=p[1]-p[2]*0.24;
    var gr=g.createRadialGradient(ox,oy,p[2]*0.04,ox,oy,p[2]*0.82);
    gr.addColorStop(0,"rgba(255,255,255,0.98)");
    gr.addColorStop(0.55,"rgba(250,252,255,0.78)");
    gr.addColorStop(1,"rgba(255,255,255,0)");
    g.fillStyle=gr;g.beginPath();g.arc(ox,oy,p[2]*0.82,0,Math.PI*2);g.fill();
  });
  /* flat, slightly darker base fading out */
  g.globalCompositeOperation="source-atop";
  var lg=g.createLinearGradient(0,base-H*0.22,0,base+H*0.05);
  lg.addColorStop(0,"rgba(150,166,190,0)");
  lg.addColorStop(1,"rgba(150,166,190,0.55)");
  g.fillStyle=lg;g.fillRect(0,0,W,H);
  g.globalCompositeOperation="destination-out";
  var cut=g.createLinearGradient(0,base-H*0.04,0,base+H*0.1);
  cut.addColorStop(0,"rgba(0,0,0,0)");cut.addColorStop(1,"rgba(0,0,0,1)");
  g.fillStyle=cut;g.fillRect(0,base-H*0.04,W,H);
  g.globalCompositeOperation="source-over";
  var t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;
  return sharpTexture(t);
}
function mulberry(seed0){
  var a=seed0>>>0;
  return function(){
    a=(a+0x6d2b79f5)>>>0;var t=a;
    t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);
    return ((t^(t>>>14))>>>0)/4294967296;
  };
}
function glowTexture(inner,outer){
  var c=document.createElement("canvas");c.width=c.height=256;
  var g=c.getContext("2d"),gr=g.createRadialGradient(128,128,8,128,128,128);
  gr.addColorStop(0,inner);gr.addColorStop(1,outer);
  g.fillStyle=gr;g.fillRect(0,0,256,256);
  var t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;
  return sharpTexture(t);
}

/* ================= geometry helpers ================= */
function GeoBuilder(){this.pos=[];this.col=[];this.uv=[];this.idx=[];this.n=0}
GeoBuilder.prototype.vert=function(x,y,z,c,u,v){
  this.pos.push(x,y,z);this.col.push(c.r,c.g,c.b);this.uv.push(u||0,v||0);return this.n++;
};
GeoBuilder.prototype.quad=function(a,b,c,d,col,uvs){
  var i0=this.vert(a[0],a[1],a[2],col,uvs?uvs[0][0]:0,uvs?uvs[0][1]:0);
  var i1=this.vert(b[0],b[1],b[2],col,uvs?uvs[1][0]:0,uvs?uvs[1][1]:0);
  var i2=this.vert(c[0],c[1],c[2],col,uvs?uvs[2][0]:0,uvs?uvs[2][1]:0);
  var i3=this.vert(d[0],d[1],d[2],col,uvs?uvs[3][0]:0,uvs?uvs[3][1]:0);
  this.idx.push(i0,i1,i2,i0,i2,i3);
};
GeoBuilder.prototype.quadCols=function(a,b,c,d,ca,cb,cc,cd,uvs){
  var i0=this.vert(a[0],a[1],a[2],ca,uvs?uvs[0][0]:0,uvs?uvs[0][1]:0);
  var i1=this.vert(b[0],b[1],b[2],cb,uvs?uvs[1][0]:0,uvs?uvs[1][1]:0);
  var i2=this.vert(c[0],c[1],c[2],cc,uvs?uvs[2][0]:0,uvs?uvs[2][1]:0);
  var i3=this.vert(d[0],d[1],d[2],cd,uvs?uvs[3][0]:0,uvs?uvs[3][1]:0);
  this.idx.push(i0,i1,i2,i0,i2,i3);
};
GeoBuilder.prototype.tri=function(a,b,c,col,uvs){
  var i0=this.vert(a[0],a[1],a[2],col,uvs?uvs[0][0]:0,uvs?uvs[0][1]:0);
  var i1=this.vert(b[0],b[1],b[2],col,uvs?uvs[1][0]:0,uvs?uvs[1][1]:0);
  var i2=this.vert(c[0],c[1],c[2],col,uvs?uvs[2][0]:0,uvs?uvs[2][1]:0);
  this.idx.push(i0,i1,i2);
};
GeoBuilder.prototype.build=function(mat,shadow){
  var g=new THREE.BufferGeometry();
  g.setAttribute("position",new THREE.Float32BufferAttribute(this.pos,3));
  g.setAttribute("color",new THREE.Float32BufferAttribute(this.col,3));
  g.setAttribute("uv",new THREE.Float32BufferAttribute(this.uv,2));
  g.setIndex(this.idx);g.computeVertexNormals();
  var m=new THREE.Mesh(g,mat);
  if(shadow){m.castShadow=true;m.receiveShadow=true}
  return m;
};
function ribbon(gb,pts,width,y,col,uvScale,vScale,edgeShade){
  var n=pts.length;if(n<2)return;
  var prevL=null,prevM=null,prevR=null,cum=0;
  var edgeCol=edgeShade?col.clone().multiplyScalar(edgeShade):col;
  for(var i=0;i<n;i++){
    var p=pts[i];
    var q=pts[Math.min(i+1,n-1)],o=pts[Math.max(i-1,0)];
    var dx=q[0]-o[0],dz=q[1]-o[1],L=Math.hypot(dx,dz)||1;
    var nx=-dz/L,nz=dx/L,hw=width/2;
    if(i>0)cum+=Math.hypot(p[0]-pts[i-1][0],p[1]-pts[i-1][1]);
    var Lft=[p[0]+nx*hw,y,p[1]+nz*hw],Mid=[p[0],y,p[1]],Rgt=[p[0]-nx*hw,y,p[1]-nz*hw];
    if(prevL){
      var u0=(cum-(Math.hypot(p[0]-pts[i-1][0],p[1]-pts[i-1][1])))/(uvScale||10),u1=cum/(uvScale||10);
      var vs=vScale||1;
      if(edgeShade){
        gb.quadCols(prevL,prevM,Mid,Lft,edgeCol,col,col,edgeCol,[[u0,0],[u0,vs*0.5],[u1,vs*0.5],[u1,0]]);
        gb.quadCols(prevM,prevR,Rgt,Mid,col,edgeCol,edgeCol,col,[[u0,vs*0.5],[u0,vs],[u1,vs],[u1,vs*0.5]]);
      }else{
        gb.quad(prevL,prevR,Rgt,Lft,col,[[u0,0],[u0,vs],[u1,vs],[u1,0]]);
      }
    }
    prevL=Lft;prevM=Mid;prevR=Rgt;
  }
}
function polyPts(flat,off){var p=[];for(var i=off;i<flat.length;i+=2)p.push([flat[i],flat[i+1]]);return p}
/* A clean, continuous painted curb ring around a roundabout island:
   one smooth annulus (top + both faces) split into alternating
   ~2.7m blocks, instead of separate boxes with gaps between them. */
function smoothCurbRing(cx,cz,rx,rz,cols,parent,yTop){
  var gb=new GeoBuilder();
  var circ=Math.PI*(rx+rz);
  var blocks=Math.max(10,Math.round(circ/2.7));
  if(blocks%2)blocks++;
  var segs=blocks*4,half=0.27,yt=yTop||0.32,yb=0.07;
  var colA=new THREE.Color(cols[0]),colB=new THREE.Color(cols[1]);
  for(var i=0;i<segs;i++){
    var a0=i/segs*Math.PI*2,a1=(i+1)/segs*Math.PI*2;
    var col=(Math.floor(i/4)%2===0)?colA:colB;
    function pt(a,rOff,y){
      return [cx+Math.cos(a)*(rx+rOff),y,cz+Math.sin(a)*(rz+rOff)];
    }
    gb.quad(pt(a0,-half,yt),pt(a1,-half,yt),pt(a1,half,yt),pt(a0,half,yt),col);
    gb.quad(pt(a0,half,yb),pt(a1,half,yb),pt(a1,half,yt),pt(a0,half,yt),col);
    gb.quad(pt(a1,-half,yb),pt(a0,-half,yb),pt(a0,-half,yt),pt(a1,-half,yt),col);
  }
  var m=gb.build(new THREE.MeshLambertMaterial(
    {vertexColors:true,side:THREE.DoubleSide}));
  m.castShadow=true;m.receiveShadow=true;
  parent.add(m);
  return m;
}
function pointInPoly(x,z,pts){
  var inside=false;
  for(var i=0,j=pts.length-1;i<pts.length;j=i++){
    var xi=pts[i][0],zi=pts[i][1],xj=pts[j][0],zj=pts[j][1];
    if(((zi>z)!==(zj>z))&&(x<(xj-xi)*(z-zi)/(zj-zi)+xi))inside=!inside;
  }
  return inside;
}

/* Clearings for the hand-modelled landmarks (mall, market, Moav
   lookout, Gan HaHamisha, Eagles Park, and batch 2: Kikar HaBanim +
   Inbar hotel, the Moav-st hotels, Avishur promenade, the Elazar
   Ben Yair and Yerushalayim roundabouts, the commercial-centre
   plaza): generic trees / bushes / shelters / obstacles keep out of
   the modelled plazas. */
function landmarkClearing(x,z){
  if(x>-632&&x<-492&&z>-46&&z<116&&
     pointInPoly(x,z,[[-562,103],[-505,69],[-564,-28],[-575,-31],[-625,0]]))
    return "mall";
  if(x>-628&&x<-492&&z>642&&z<712)return "market";
  if(dist2(x,z,2558,-65)<58*58)return "moav";
  if(dist2(x,z,-591,558)<24*24)return "hamisha";
  if(dist2(x,z,-1602,1082)<34*34)return "nesharim";
  if(dist2(x,z,-483,469)<18*18)return "habanim";
  if(dist2(x,z,34,-127)<17*17)return "benyair";
  if(dist2(x,z,-434,155)<20*20)return "yerushalayim";
  if(x>-560&&x<-350&&z>175&&z<465&&
     pointInPoly(x,z,[[-525,185],[-435,175],[-375,245],[-360,365],
       [-390,450],[-505,460],[-550,360],[-545,250]]))
    return "commercial";
  if(x>1725&&x<1945&&z>-165&&z<50)return "hotels";
  if(x>-1100&&x<-800&&z>560&&z<710&&
     pointInPoly(x,z,[[-815,618],[-900,598],[-1005,582],[-1082,562],
       [-1092,652],[-1005,700],[-875,705],[-812,682]]))
    return "yehuda";
  return null;
}

/* ================= roundabouts: ONE circulating lane =================
   Every roundabout in Arad is single-lane (user correction,
   2026-12-29). The baked OSM data has no junction=roundabout tag,
   so rings are detected from the street graph geometry (small
   near-circular cycles) once, here, and shared by road drawing,
   crosswalks and traffic: a ring segment is drawn as one 6m lane
   near the island (no centre dashes), cars circulate
   counter-clockwise in
   the middle of that lane, and nobody enters a ring clockwise. */
var ROUNDABOUT_LANE=6;
var ROUNDABOUTS=(function detectRoundaboutsEarly(){
  var edges=[];
  D.r.forEach(function(r){
    var cls=r[1];if(cls>2)return;
    var pts=polyPts(r,2);
    for(var i=0;i<pts.length-1;i++){
      var len=Math.hypot(pts[i+1][0]-pts[i][0],pts[i+1][1]-pts[i][1]);
      if(len<3)continue;
      edges.push({ax:pts[i][0],az:pts[i][1],bx:pts[i+1][0],
        bz:pts[i+1][1],len:len});
    }
  });
  var ends=[],endOf={};
  edges.forEach(function(e,idx){
    endOf[idx]=[ends.length,ends.length+1];
    ends.push({x:e.ax,z:e.az},{x:e.bx,z:e.bz});
  });
  var parent=ends.map(function(_,i){return i});
  function find(i){return parent[i]===i?i:(parent[i]=find(parent[i]))}
  var grid={};
  ends.forEach(function(p,i){
    var gx=Math.floor(p.x/5),gz=Math.floor(p.z/5);
    for(var a=-1;a<=1;a++)for(var b=-1;b<=1;b++){
      var cell=grid[(gx+a)+","+(gz+b)];if(!cell)continue;
      for(var k=0;k<cell.length;k++){
        var j=cell[k];
        if(Math.hypot(p.x-ends[j].x,p.z-ends[j].z)<4.5)
          parent[find(i)]=find(j);
      }
    }
    var key=gx+","+gz;(grid[key]=grid[key]||[]).push(i);
  });
  var pos=Object.groupBy(ends,function(_p,i){return find(i)});
  var snodes={};
  Object.keys(pos).forEach(function(r){
    var ps=pos[r],sx=0,sz=0;
    ps.forEach(function(p){sx+=p.x;sz+=p.z});
    snodes[r]={key:+r,x:sx/ps.length,z:sz/ps.length};
  });
  var adj={};
  edges.forEach(function(e,idx){
    var ka=find(endOf[idx][0]),kb=find(endOf[idx][1]);
    if(ka===kb)return;
    (adj[ka]=adj[ka]||[]).push({to:kb,edge:idx,len:e.len});
    (adj[kb]=adj[kb]||[]).push({to:ka,edge:idx,len:e.len});
  });
  var centers=[];
  Object.keys(snodes).forEach(function(sk){
    var start=snodes[sk];
    if(!adj[start.key]||adj[start.key].length<3)return;
    var stack=[{key:start.key,path:[start.key],epath:[],len:0}],guard=0;
    while(stack.length&&guard++<6000){
      var cur=stack.pop(),nbs=adj[cur.key]||[];
      for(var ni=0;ni<nbs.length;ni++){
        var nb=nbs[ni];
        if(cur.epath.indexOf(nb.edge)>=0)continue;
        var nl=cur.len+nb.len;
        if(nl>185)continue;
        if(nb.to===start.key){
          if(cur.path.length>=5&&nl>=42){
            var cx=0,cz=0;
            cur.path.forEach(function(k){cx+=snodes[k].x;cz+=snodes[k].z});
            cx/=cur.path.length;cz/=cur.path.length;
            var rs=cur.path.map(function(k){
              return Math.hypot(snodes[k].x-cx,snodes[k].z-cz)});
            var rMean=rs.reduce(function(s,r){return s+r},0)/rs.length;
            var rStd=Math.sqrt(rs.reduce(function(s,r){
              return s+(r-rMean)*(r-rMean)},0)/rs.length);
            var angs=cur.path.map(function(k){
              return Math.atan2(snodes[k].z-cz,snodes[k].x-cx)
            }).sort(function(a,b){return a-b});
            var maxGap=0;
            for(var ai=0;ai<angs.length;ai++)
              maxGap=Math.max(maxGap,
                (angs[(ai+1)%angs.length]-angs[ai]+Math.PI*2)%(Math.PI*2));
            if(rMean>=8.5&&rMean<=30&&rStd/rMean<0.34&&maxGap<2.7)
              centers.push({x:cx,z:cz,r:rMean});
          }
          continue;
        }
        if(cur.path.indexOf(nb.to)>=0||cur.path.length>=26)continue;
        var np=snodes[nb.to];
        if(Math.hypot(np.x-start.x,np.z-start.z)>62)continue;
        stack.push({key:nb.to,path:cur.path.concat(nb.to),
          epath:cur.epath.concat(nb.edge),len:nl});
      }
    }
  });
  var merged=[];
  centers.forEach(function(c){
    var m=null;
    for(var i=0;i<merged.length;i++)
      if(Math.hypot(merged[i].x-c.x,merged[i].z-c.z)<14){m=merged[i];break}
    if(m){
      m.x=(m.x*m.n+c.x)/(m.n+1);m.z=(m.z*m.n+c.z)/(m.n+1);
      m.r=(m.r*m.n+c.r)/(m.n+1);m.n++;
    }else merged.push({x:c.x,z:c.z,r:c.r,n:1});
  });
  return merged;
})();
/* Is this segment part of a roundabout's circulating ring? Both ends
   lie on the ring circle and the segment runs tangentially (an
   entering street runs radially). Returns the roundabout or null. */
function ringSegment(ax,az,bx,bz){
  for(var i=0;i<ROUNDABOUTS.length;i++){
    var c=ROUNDABOUTS[i];
    if(Math.abs(Math.hypot(ax-c.x,az-c.z)-c.r)>5.5)continue;
    if(Math.abs(Math.hypot(bx-c.x,bz-c.z)-c.r)>5.5)continue;
    var mx=(ax+bx)/2,mz=(az+bz)/2,dm=Math.hypot(mx-c.x,mz-c.z)||1;
    var ux=bx-ax,uz=bz-az,L=Math.hypot(ux,uz)||1;
    if(Math.abs((ux/L)*((mx-c.x)/dm)+(uz/L)*((mz-c.z)/dm))>0.62)
      continue;
    return c;
  }
  return null;
}
/* Counter-clockwise circulation tangent at a point on the ring
   (x east, z south, so CCW on the map heads north on the east
   side): t = ((z-cz)/r, -(x-cx)/r). */
function ringCcwDot(c,mx,mz,ux,uz){
  var r=Math.hypot(mx-c.x,mz-c.z)||1;
  return ux*((mz-c.z)/r)+uz*(-(mx-c.x)/r);
}
/* How far the single lane sits toward the island from the mapped
   centreline: mostly centred, nudged in on the widest (cls0)
   rings, leaving a paved apron between island curb and lane so
   modelled islands (slightly larger than the OSM inner edge)
   never eat into the lane. */
function ringLaneShift(w){
  return Math.max(0,(w-ROUNDABOUT_LANE)/2-1.5);
}

/* ================= Yehuda st parking bay =================
   In front of the six towers at the end of Yehuda st there is NO
   red-and-white curb on the building-side sidewalk: cars park in a
   parking bay (מפרץ חניה) at the side of the road, never on the
   sidewalk (user correction, 2026-12-29). The bay runs along the
   south edge of the eastbound carriageway (centreline below, west
   to east); the sidewalk sits behind it. Shared by curb drawing,
   lamps, pedestrians and the modelled bay itself. */
var YEHUDA_BAY_PTS=[[-1077,558],[-1065,576],[-1042,602],[-1033,609],
  [-1014,621],[-979,634],[-948,640],[-923,640],[-897,635],[-871,627],
  [-852,624]];
/* Signed offset from the bay centreline: positive toward the
   buildings (south side of the eastbound carriageway). */
function yehudaBayInfo(x,z){
  var best=null;
  for(var i=0;i<YEHUDA_BAY_PTS.length-1;i++){
    var a=YEHUDA_BAY_PTS[i],b=YEHUDA_BAY_PTS[i+1];
    var dx=b[0]-a[0],dz=b[1]-a[1],L2=dx*dx+dz*dz||1;
    var t=clamp(((x-a[0])*dx+(z-a[1])*dz)/L2,0,1);
    var cx=a[0]+dx*t,cz=a[1]+dz*t,L=Math.sqrt(L2);
    var off=(x-cx)*(-dz/L)+(z-cz)*(dx/L);
    var d=Math.hypot(x-cx,z-cz);
    if(!best||d<best.d)best={d:d,off:off};
  }
  return best;
}
/* A generic red-and-white curb piece that would land in the bay:
   building side, at the old asphalt edge, along the towers. */
function yehudaBayCurb(x,z){
  if(x<-1084||x>-846)return false;
  var info=yehudaBayInfo(x,z);
  return info.off>3.4&&info.off<6.6;
}
/* A street segment that is the bay carriageway itself. */
function yehudaBaySegment(ax,az,bx,bz){
  return yehudaBayInfo((ax+bx)/2,(az+bz)/2).d<3.5;
}

/* ================= the municipal stadium (האצטדיון העירוני) =================
   Modelled on the real ground (user photo, 2026-12-28): a modest sunken
   football pitch ~3m below street level at its real OSM location. The
   baked OSM pitch polygon is a rotated 95x70m rectangle centred near
   (-115,355); local axes: u along the pitch (goals at u=±42), s across
   it (s>0 = west long side with the bare concrete terraces and the
   street entrance, s<0 = east long side with the reddish-brick wall,
   blue doors, chain-link fence and trees behind). Dry earthy banks
   close the two ends. The player rides down the entrance stairs/ramps
   onto the pitch; ground height, fence/wall barriers and the ball all
   share this local frame. */
var ST={cx:-115,cz:355.5,ux:0.6117,uz:0.7911};
ST.vx=ST.uz;ST.vz=-ST.ux; /* +v = east-north; s=-v so s>0 is the west side */
function stadiumLocal(x,z){
  var dx=x-ST.cx,dz=z-ST.cz;
  return [dx*ST.ux+dz*ST.uz, -(dx*ST.vx+dz*ST.vz)];
}
function stadiumWorld(u,s){
  return [ST.cx+u*ST.ux-s*ST.vx, ST.cz+u*ST.uz-s*ST.vz];
}
function inStadiumRect(x,z,pad){
  var l=stadiumLocal(x,z);
  return l[0]>-59.4-pad&&l[0]<56.4+pad&&Math.abs(l[1])<47.4+pad;
}
/* entrance corridors (also the gaps in every fence/wall line) */
var ST_GAPS={west:[-20,-12],east:[-24,-16],south:[2,10],north:[-10,-2]};
function inGap(v,gap,pad){return v>gap[0]-pad&&v<gap[1]+pad}
/* rideable ground height: 0 everywhere except inside the sunken bowl */
function stadiumGroundY(x,z){
  var l=stadiumLocal(x,z),u=l[0],s=l[1];
  if(u<-59.4||u>56.4||s>47.4||s<-47.4)return 0;
  if(Math.abs(u)<=50.4&&Math.abs(s)<=38.4)return -3; /* pitch + walkway */
  if(s>38.4){ /* west concrete terraces (10 bare steps) / entrance stairs */
    if(inGap(u,ST_GAPS.west,0))return -3+3*(s-38.4)/9;
    var row=Math.min(9,Math.floor((s-38.4)/0.9));
    return -2.7+row*0.3;
  }
  if(s<-38.4){ /* east brick wall + earthy bank behind it / gate ramp */
    if(inGap(u,ST_GAPS.east,0))return -3+3*clamp((-s-38.4)/9,0,1);
    if(s>-39.5)return -3; /* strip in front of the wall */
    return -2.7+2.7*clamp((-s-39.5)/7.9,0,1);
  }
  if(u>50.4)return -3+3*(u-50.4)/6; /* south earthy bank / ramp */
  return -3+3*((-u)-50.4)/9; /* north earthy bank / stairs */
}
function stadiumSurface(x,z){
  var l=stadiumLocal(x,z),u=l[0],s=l[1];
  if(u<-61||u>58||Math.abs(s)>49)return null;
  if(Math.abs(u)<=50.4&&Math.abs(s)<=38.4)return "sidewalk"; /* pitch */
  if(s>38.4&&inGap(u,ST_GAPS.west,0))return "sidewalk";
  if(s<-38.4&&inGap(u,ST_GAPS.east,0))return "sidewalk";
  if(u>50.4&&inGap(s,ST_GAPS.south,0))return "sidewalk";
  if(u<-50.4&&inGap(s,ST_GAPS.north,0))return "sidewalk";
  if(u<-59.4||u>56.4||Math.abs(s)>47.4)return "sidewalk"; /* promenade */
  return "path"; /* terraces & banks are slower going */
}
/* The flat terrain/area layers sit at y≈0 and would lid over the sunken
   bowl, so their materials discard fragments inside the bowl rectangle. */
function stadiumClipMaterial(mat){
  mat.onBeforeCompile=function(shader){
    shader.vertexShader="varying vec3 vStWorld;\n"+shader.vertexShader.replace(
      "#include <worldpos_vertex>",
      "#include <worldpos_vertex>\n vStWorld=(modelMatrix*vec4(transformed,1.0)).xyz;");
    shader.fragmentShader="varying vec3 vStWorld;\n"+shader.fragmentShader.replace(
      "void main() {",
      "void main() {\n"+
      " vec2 stD=vStWorld.xz-vec2("+ST.cx.toFixed(1)+","+ST.cz.toFixed(1)+");\n"+
      " float stU=stD.x*"+ST.ux.toFixed(4)+"+stD.y*"+ST.uz.toFixed(4)+";\n"+
      " float stS=-(stD.x*"+ST.vx.toFixed(4)+"+stD.y*"+ST.vz.toFixed(4)+");\n"+
      " if(stU>-59.4&&stU<56.4&&stS>-47.4&&stS<47.4)discard;");
  };
  mat.customProgramCacheKey=function(){return "stadium-clip"};
  return mat;
}
/* fence/wall lines the rider cannot cross (except at the entrance gaps
   or by jumping clear over the low chain-link fences) */
var ST_BARRIERS=[
  {axis:"s",at:38.4,from:-50.4,to:50.4,gap:ST_GAPS.west,h:1.05},   /* pitch fence, west */
  {axis:"u",at:-50.4,from:-38.4,to:38.4,gap:ST_GAPS.north,h:1.05}, /* pitch fence, north */
  {axis:"u",at:50.4,from:-38.4,to:38.4,gap:ST_GAPS.south,h:1.05},  /* pitch fence, south */
  {axis:"s",at:-39.5,from:-50.4,to:50.4,gap:ST_GAPS.east,h:99},    /* east brick wall */
  {axis:"s",at:47.55,from:-59.55,to:56.55,gap:ST_GAPS.west,h:1.05},/* rim fence, west */
  {axis:"s",at:-47.55,from:-59.55,to:56.55,gap:ST_GAPS.east,h:0.95},/* rim fence, east */
  {axis:"u",at:-59.55,from:-47.55,to:47.55,gap:ST_GAPS.north,h:1.05},/* rim fence, north */
  {axis:"u",at:56.55,from:-47.55,to:47.55,gap:ST_GAPS.south,h:1.05} /* rim fence, south */
];
var ST_COLLIDERS=[]; /* [worldX,worldZ,radius] poles, booth, goal posts... */
var prevPlayerX=0,prevPlayerZ=0;
function collideStadium(){
  var l=stadiumLocal(player.x,player.z),u=l[0],s=l[1];
  if(u<-72||u>70||Math.abs(s)>62)return;
  var p=stadiumLocal(prevPlayerX,prevPlayerZ),pu=p[0],ps=p[1];
  var airH=player.y-(player.ground||0);
  for(var i=0;i<ST_BARRIERS.length;i++){
    var b=ST_BARRIERS[i];
    var cur=b.axis==="s"?s:u,prev=b.axis==="s"?ps:pu;
    var along=b.axis==="s"?u:s;
    if(along<b.from||along>b.to)continue;
    if((prev-b.at)*(cur-b.at)>=0)continue; /* did not cross the line */
    if(inGap(along,b.gap,0.2))continue; /* through an entrance */
    if(airH>b.h)continue; /* jumped clear over the fence */
    /* clamp back to the side we came from and slide along the fence */
    var side=prev<b.at?-1:1;
    if(b.axis==="s")s=b.at+side*0.42;else u=b.at+side*0.42;
    var w=stadiumWorld(u,s);
    player.x=w[0];player.z=w[1];
    /* world-space normal pointing back to the side we came from */
    var nx,nz;
    if(b.axis==="s"){nx=-ST.vx*side;nz=-ST.vz*side}
    else{nx=ST.ux*side;nz=ST.uz*side}
    slideVelocity(nx,nz);
  }
  for(var j=0;j<ST_COLLIDERS.length;j++){
    var c=ST_COLLIDERS[j];
    var dx=player.x-c[0],dz=player.z-c[1],d=Math.hypot(dx,dz),R=c[2]+0.55;
    if(d>=R||airH>2.6)continue;
    if(d<0.001){dx=-Math.cos(player.heading);dz=-Math.sin(player.heading);d=1}
    var nnx=dx/d,nnz=dz/d;
    player.x=c[0]+nnx*R;player.z=c[1]+nnz*R;
    slideVelocity(nnx,nnz);
  }
}

/* ================= procedural ground textures =================
   Painted on canvas at load: asphalt aggregate and repairs, stone
   sidewalk pavers, grass blades, dirt and sand. They multiply the
   vertex colours, so one texture serves every tint. A local seeded
   rng keeps the world generation stream untouched. */
var texMemo={},normMemo={};
function normalMapFromTex(tex,strength,res,ephemeral){
  var key=(tex.uuid||"")+"_"+strength+"_"+(res||512);
  if(!ephemeral&&normMemo[key])return normMemo[key];
  var img=tex.image;
  if(!img)return null;
  var S=quality==="low"?256:(res||512);
  var c=document.createElement("canvas");c.width=c.height=S;
  var g=c.getContext("2d");
  g.drawImage(img,0,0,S,S);
  var src=g.getImageData(0,0,S,S).data;
  var h=new Float32Array(S*S);
  for(var i=0,j=0;i<h.length;i++,j+=4)
    h[i]=(src[j]*0.299+src[j+1]*0.587+src[j+2]*0.114)/255;
  var out=new Uint8Array(S*S*4);
  var st=strength||2.0;
  for(var y=0;y<S;y++){
    var ym=(y-1+S)%S,yp=(y+1)%S;
    for(var x=0;x<S;x++){
      var xm=(x-1+S)%S,xp=(x+1)%S;
      var tl=h[ym*S+xm],t=h[ym*S+x],tr=h[ym*S+xp];
      var l=h[y*S+xm],r=h[y*S+xp];
      var bl=h[yp*S+xm],b=h[yp*S+x],br=h[yp*S+xp];
      var dx=(tr+2*r+br-tl-2*l-bl)*st;
      var dy=(bl+2*b+br-tl-2*t-tr)*st;
      var nz=1.0;
      var inv=1/Math.hypot(dx,dy,nz);
      var idx=(y*S+x)*4;
      out[idx]=Math.round((-dx*inv*0.5+0.5)*255);
      out[idx+1]=Math.round((dy*inv*0.5+0.5)*255);
      out[idx+2]=Math.round((nz*inv*0.5+0.5)*255);
      out[idx+3]=255;
    }
  }
  var nt=new THREE.DataTexture(out,S,S,THREE.RGBAFormat);
  nt.wrapS=nt.wrapT=THREE.RepeatWrapping;
  nt.colorSpace=THREE.NoColorSpace;
  nt.generateMipmaps=true;
  nt.minFilter=THREE.LinearMipmapLinearFilter;
  nt.magFilter=THREE.LinearFilter;
  nt.needsUpdate=true;
  sharpTexture(nt);
  if(!ephemeral)normMemo[key]=nt;
  return nt;
}
function groundTexture(key,size,paint){
  if(texMemo[key])return texMemo[key];
  var ss=texScale(size,size),px=Math.round(size*ss);
  var c=document.createElement("canvas");c.width=c.height=px;
  var g=c.getContext("2d");
  g.scale(ss,ss);
  paint(g,size,mulberry(key.length*131+size));
  if(ss>1){ /* fine mineral grain at native resolution */
    g.setTransform(1,0,0,1,0,0);
    var grng=mulberry(key.length*977+px);
    for(var i=0;i<px*14;i++){
      g.fillStyle=grng()<0.5?"rgba(255,252,240,0.08)":"rgba(24,20,14,0.08)";
      g.fillRect(grng()*px,grng()*px,1.2,1.2);
    }
  }
  var t=new THREE.CanvasTexture(c);
  t.wrapS=t.wrapT=THREE.RepeatWrapping;
  t.colorSpace=THREE.SRGBColorSpace;
  texMemo[key]=t;return sharpTexture(t);
}
function asphaltRoughnessTexture(){
  if(texMemo.asphRough)return texMemo.asphRough;
  var S=512,c=document.createElement("canvas");c.width=c.height=S;
  var g=c.getContext("2d"),rng=mulberry(4815);
  /* realistic dry desert tarmac (~0.91) with subtly polished tyre tracks (~0.68) */
  g.fillStyle="rgb(234,234,234)";g.fillRect(0,0,S,S);
  [0.24,0.36,0.64,0.76].forEach(function(f){
    var gr=g.createLinearGradient(0,S*(f-0.10),0,S*(f+0.10));
    gr.addColorStop(0,"rgba(174,174,174,0)");
    gr.addColorStop(0.5,"rgba(174,174,174,0.82)");
    gr.addColorStop(1,"rgba(174,174,174,0)");
    g.fillStyle=gr;g.fillRect(0,S*(f-0.10),S,S*0.20);
  });
  for(var i=0;i<36;i++){
    var x=rng()*S,y=rng()*S,r=28+rng()*95;
    var gr2=g.createRadialGradient(x,y,2,x,y,r);
    var v=rng()<0.5?192:244;
    gr2.addColorStop(0,"rgba("+v+","+v+","+v+",0.32)");
    gr2.addColorStop(1,"rgba("+v+","+v+","+v+",0)");
    g.fillStyle=gr2;g.fillRect(x-r,y-r,r*2,r*2);
  }
  for(var k=0;k<4500;k++){
    var gv=195+(rng()*58|0);
    g.fillStyle="rgba("+gv+","+gv+","+gv+",0.24)";
    g.fillRect(rng()*S,rng()*S,2,2);
  }
  var t=new THREE.CanvasTexture(c);
  t.wrapS=t.wrapT=THREE.RepeatWrapping;
  t.colorSpace=THREE.NoColorSpace;
  texMemo.asphRough=sharpTexture(t);
  return texMemo.asphRough;
}
function speckle(g,size,rng,count,cols,aMin,aMax,rMax){
  for(var i=0;i<count;i++){
    g.fillStyle=cols[Math.floor(rng()*cols.length)];
    g.globalAlpha=aMin+rng()*(aMax-aMin);
    var r=0.5+rng()*rMax;
    g.beginPath();g.arc(rng()*size,rng()*size,r,0,Math.PI*2);g.fill();
  }
  g.globalAlpha=1;
}
function asphaltTexture(){
  return groundTexture("asphalt",512,function(g,size,rng){
    g.fillStyle="#6c6b69";g.fillRect(0,0,size,size);
    for(var i=0;i<48;i++){ /* weathered patches and repairs */
      var x=rng()*size,y=rng()*size,r=42+rng()*140;
      var gr=g.createRadialGradient(x,y,4,x,y,r);
      var dark=rng()<0.55;
      gr.addColorStop(0,dark?"rgba(44,43,41,0.22)":"rgba(156,152,146,0.16)");
      gr.addColorStop(1,"rgba(0,0,0,0)");
      g.fillStyle=gr;g.fillRect(x-r,y-r,r*2,r*2);
    }
    /* subtle darkened wheel ruts along the lanes */
    [0.24,0.36,0.64,0.76].forEach(function(f){
      var gr2=g.createLinearGradient(0,size*(f-0.08),0,size*(f+0.08));
      gr2.addColorStop(0,"rgba(0,0,0,0)");
      gr2.addColorStop(0.5,"rgba(36,35,33,0.16)");
      gr2.addColorStop(1,"rgba(0,0,0,0)");
      g.fillStyle=gr2;g.fillRect(0,size*(f-0.08),size,size*0.16);
    });
    speckle(g,size,rng,18000,
      ["#383735","#84827d","#9c9993","#52514e","#666460"],0.05,0.15,0.95);
    speckle(g,size,rng,650,["#2e2d2b","#8e8c87"],0.06,0.14,1.5);
    /* crisp fine asphalt cracks */
    g.strokeStyle="rgba(34,33,31,0.26)";g.lineWidth=1.0;
    for(var k=0;k<7;k++){
      g.beginPath();var cx=rng()*size,cy=rng()*size;g.moveTo(cx,cy);
      for(var j=0;j<8;j++){
        cx+=(rng()-0.5)*58;cy+=(rng()-0.5)*58;g.lineTo(cx,cy);
      }
      g.stroke();
    }
    /* subtle transverse tar-sealed joint */
    g.strokeStyle="rgba(32,31,29,0.28)";g.lineWidth=2.0;
    for(var seam=0;seam<2;seam++){
      var sx=80+seam*256+(rng()-0.5)*40;
      g.beginPath();g.moveTo(sx,0);
      for(var sy=32;sy<=size;sy+=32){
        g.lineTo(sx+(rng()-0.5)*14,sy);
      }
      g.stroke();
    }
  });
}
function pavingTexture(){
  /* Israeli terracotta / salmon-brick interlocking sidewalk pavers
     (Ackerstein running-bond), with crisp bevels and dark sand joints */
  return groundTexture("paving",512,function(g,size,rng){
    g.fillStyle="#735344";g.fillRect(0,0,size,size);
    var tw=42.6667,th=21.3333;
    var rows=Math.round(size/th),cols=Math.round(size/tw);
    for(var row=0;row<rows;row++){
      var off=(row%2)*(tw*0.5);
      for(var colI=-1;colI<=cols+1;colI++){
        var x=colI*tw+off,y=row*th;
        var v=rng();
        var rC=186+(v*28|0)-(rng()<0.2?16:0);
        var gC=114+(v*24|0)-(rng()<0.2?10:0);
        var bC=92+(v*20|0)-(rng()<0.2?8:0);
        if(v>0.86){rC=196;gC=166;bC=140} /* occasional sand-blended brick */
        g.fillStyle="rgb("+rC+","+gC+","+bC+")";
        g.fillRect(x+1.4,y+1.4,tw-2.8,th-2.8);
        /* bevel highlight top/left, shadow bottom/right */
        g.fillStyle="rgba(255,234,216,0.34)";
        g.fillRect(x+1.8,y+1.8,tw-3.6,2);
        g.fillRect(x+1.8,y+1.8,2,th-3.6);
        g.fillStyle="rgba(78,46,34,0.32)";
        g.fillRect(x+1.8,y+th-3.6,tw-3.6,2);
        g.fillRect(x+tw-3.6,y+1.8,2,th-3.6);
      }
    }
    /* subtle sandy dust drift over the bricks */
    for(var d=0;d<24;d++){
      var dx=rng()*size,dy=rng()*size,dr=36+rng()*110;
      var gr=g.createRadialGradient(dx,dy,4,dx,dy,dr);
      gr.addColorStop(0,rng()<0.5?"rgba(220,198,166,0.14)":"rgba(84,56,42,0.12)");
      gr.addColorStop(1,"rgba(0,0,0,0)");
      g.fillStyle=gr;g.fillRect(dx-dr,dy-dr,dr*2,dr*2);
    }
    speckle(g,size,rng,6500,
      ["#7b5545","#e5c4ae","#624234","#cf9a82"],0.05,0.16,1.35);
  });
}
function sandstonePavingTexture(){
  return groundTexture("sandPaving",512,function(g,size,rng){
    g.fillStyle="#9b8a6c";g.fillRect(0,0,size,size);
    var tw=64,th=32;
    for(var row=0;row<size/th;row++){
      var off=(row%2)*tw/2;
      for(var colI=-1;colI<size/tw+1;colI++){
        var x=colI*tw+off,y=row*th;
        g.fillStyle="rgba("+(212+rng()*28|0)+","+(192+rng()*26|0)+","+
          (154+rng()*24|0)+",0.86)";
        g.fillRect(x+1.6,y+1.6,tw-3.2,th-3.2);
        g.fillStyle="rgba(255,250,232,0.34)";
        g.fillRect(x+2,y+2,tw-4,2);g.fillRect(x+2,y+2,2,th-4);
        g.fillStyle="rgba(96,80,56,0.28)";
        g.fillRect(x+2,y+th-4,tw-4,2);g.fillRect(x+tw-4,y+2,2,th-4);
      }
    }
    speckle(g,size,rng,5200,
      ["#a68f68","#efe2c4","#8f7a58","#c9b48c"],0.04,0.14,1.45);
  });
}
function gardenWallTexture(){
  /* Dressed Jerusalem / Arad stone masonry for neighborhood garden walls */
  return groundTexture("gardenWall",512,function(g,size,rng){
    g.fillStyle="#6c5d49";g.fillRect(0,0,size,size); /* recessed dark mortar */
    var rows=8,rh=size/rows;
    for(var r=0;r<rows;r++){
      var x=-(rng()*48);
      while(x<size+120){
        var bw=62+rng()*64;
        var base=178+(rng()*42|0);
        var warm=rng();
        var rc=base+(warm<0.3?10:0),gc=base-14+(warm<0.3?4:0),bc=base-38-(warm>0.7?8:0);
        g.fillStyle="rgb("+rc+","+gc+","+bc+")";
        g.fillRect(x+2.2,r*rh+2.2,bw-4.4,rh-4.4);
        /* chiseled stone top-left highlight & bottom-right bevel shadow */
        g.fillStyle="rgba(255,249,232,0.36)";
        g.fillRect(x+2.6,r*rh+2.6,bw-5.2,3.2);
        g.fillRect(x+2.6,r*rh+2.6,2.8,rh-5.2);
        g.fillStyle="rgba(68,54,38,0.34)";
        g.fillRect(x+2.6,r*rh+rh-5.6,bw-5.2,3.2);
        g.fillRect(x+bw-5.4,r*rh+2.6,2.8,rh-5.2);
        x+=bw;
      }
    }
    speckle(g,size,rng,7500,
      ["#7e6b52","#f2e6ce","#5c4d3a","#c8b28e"],0.05,0.16,1.4);
  });
}
function tileRoofTexture(){
  /* Sun-baked Mediterranean terracotta roof tiles */
  return groundTexture("tileRoof",512,function(g,size,rng){
    g.fillStyle="#9b442c";g.fillRect(0,0,size,size);
    var cols=16,rows=12,cw=size/cols,rh=size/rows;
    for(var r=0;r<rows;r++){
      for(var c=0;c<cols;c++){
        var x=c*cw,y=r*rh,v=rng();
        var rc=176+(v*36|0),gc=82+(v*24|0),bc=52+(v*18|0);
        var gr=g.createLinearGradient(x,y,x+cw,y);
        gr.addColorStop(0,"rgb("+(rc-26)+","+(gc-16)+","+(bc-12)+")");
        gr.addColorStop(0.42,"rgb("+(rc+18)+","+(gc+12)+","+(bc+8)+")");
        gr.addColorStop(0.82,"rgb("+rc+","+gc+","+bc+")");
        gr.addColorStop(1,"rgb("+(rc-34)+","+(gc-20)+","+(bc-14)+")");
        g.fillStyle=gr;
        g.fillRect(x,y+1,cw,rh-2);
        g.fillStyle="rgba(46,18,10,0.42)";
        g.fillRect(x,y+rh-4,cw,4);
        g.fillStyle="rgba(255,220,190,0.20)";
        g.fillRect(x+2,y+2,cw-4,2.5);
      }
    }
    speckle(g,size,rng,4200,["#6a2c1b","#e29874","#883b24"],0.05,0.15,1.4);
  });
}
function barkTexture(){
  /* Light neutral-warm bark so multiplying with trunk vertex colours
     produces natural sunlit Mediterranean olive/ficus bark, never black */
  return groundTexture("bark",512,function(g,size,rng){
    g.fillStyle="#c9bba6";g.fillRect(0,0,size,size);
    for(var i=0;i<240;i++){
      var x=rng()*size,w=3+rng()*9;
      g.fillStyle=rng()<0.5?"rgba(128,108,84,0.34)":"rgba(232,222,204,0.32)";
      g.fillRect(x,0,w,size);
    }
    g.strokeStyle="rgba(104,86,66,0.48)";g.lineWidth=1.8;
    for(var k=0;k<72;k++){
      g.beginPath();var bx=rng()*size;g.moveTo(bx,0);
      for(var by=24;by<=size;by+=24){bx+=(rng()-0.5)*9;g.lineTo(bx,by)}
      g.stroke();
    }
    speckle(g,size,rng,5200,["#9a8468","#e8dcc8","#b8a68e"],0.06,0.18,1.5);
  });
}
function speckleTexture(key,base,cols,count){
  return groundTexture(key,512,function(g,size,rng){
    g.fillStyle=base;g.fillRect(0,0,size,size);
    for(var i=0;i<36;i++){ /* broad tonal drift, not flat colour */
      var x=rng()*size,y=rng()*size,r=45+rng()*145;
      var gr=g.createRadialGradient(x,y,2,x,y,r);
      gr.addColorStop(0,cols[Math.floor(rng()*cols.length)]+"2e");
      gr.addColorStop(1,"rgba(0,0,0,0)");
      g.fillStyle=gr;g.fillRect(x-r,y-r,r*2,r*2);
    }
    speckle(g,size,rng,count,cols,0.05,0.17,1.9);
    speckle(g,size,rng,700,cols,0.10,0.24,3.6);
  });
}
function grassTexture(){
  return groundTexture("grass",512,function(g,size,rng){
    g.fillStyle="#dce8c8";g.fillRect(0,0,size,size);
    for(var i=0;i<42;i++){
      var x=rng()*size,y=rng()*size,r=42+rng()*150;
      var gr=g.createRadialGradient(x,y,2,x,y,r);
      gr.addColorStop(0,rng()<0.62?"rgba(112,154,82,0.20)":
        "rgba(214,220,154,0.20)");
      gr.addColorStop(1,"rgba(0,0,0,0)");
      g.fillStyle=gr;g.fillRect(x-r,y-r,r*2,r*2);
    }
    var cols=["#6f9c52","#8ab56a","#527f3e","#b5cc8e","#7da95e"];
    for(var b=0;b<15000;b++){ /* individual blades */
      var bx=rng()*size,by=rng()*size,len=4+rng()*8,lean=(rng()-0.5)*5;
      g.strokeStyle=cols[Math.floor(rng()*cols.length)];
      g.globalAlpha=0.24+rng()*0.5;g.lineWidth=1+rng()*1.1;
      g.beginPath();g.moveTo(bx,by);
      g.quadraticCurveTo(bx+lean*0.4,by-len*0.62,bx+lean,by-len);g.stroke();
    }
    g.globalAlpha=1;
    speckle(g,size,rng,260,["#f4e7a8","#ffffff","#e8a8c0"],0.25,0.6,1.5);
  });
}
function dirtTexture(){
  return speckleTexture("dirt","#e6d7b8",
    ["#c3a878","#a98a5c","#f2e6ca","#96754c"],9000);
}
function sandTexture(){
  return speckleTexture("sand","#f4ecd8",
    ["#ddc69c","#c8ab7c","#fff6e2","#b99a6e"],7600);
}
function stoneTexture(){
  return groundTexture("stone",512,function(g,size,rng){
    g.fillStyle="#e8ddc8";g.fillRect(0,0,size,size);
    var rows=8;
    for(var row=0;row<rows;row++){
      var y=row*size/rows,h=size/rows,off=(row%2)*54;
      for(var x=-110;x<size+110;x+=108){
        g.fillStyle="rgba("+(218+rng()*28|0)+","+(198+rng()*26|0)+","+
          (158+rng()*24|0)+",0.62)";
        g.fillRect(x+off+2,y+2,104,h-4);
        g.fillStyle="rgba(255,250,232,0.30)";
        g.fillRect(x+off+3,y+3,102,3);
        g.fillStyle="rgba(112,92,64,0.24)";
        g.fillRect(x+off+3,y+h-6,102,3);
      }
    }
    g.strokeStyle="rgba(126,106,76,0.48)";g.lineWidth=2;
    for(var yy=0;yy<=size;yy+=size/rows){
      g.beginPath();g.moveTo(0,yy);g.lineTo(size,yy);g.stroke();
    }
    speckle(g,size,rng,6500,
      ["#b49a70","#fff4dc","#967c56"],0.04,0.13,1.5);
  });
}
function wornPaintTexture(){
  return groundTexture("wornPaint",256,function(g,size,rng){
    g.fillStyle="#f8f2df";g.fillRect(0,0,size,size);
    speckle(g,size,rng,1800,["#d8d2c0","#ffffff","#b8b2a0"],0.08,0.24,2.2);
    for(var i=0;i<240;i++){
      g.fillStyle=rng()<0.5?"rgba(98,104,112,0.34)":"rgba(128,132,138,0.28)";
      g.beginPath();g.arc(rng()*size,rng()*size,1+rng()*4.5,0,Math.PI*2);
      g.fill();
    }
  });
}

/* ================= terrain / desert ================= */
var B=D.bounds; /* minx,minz,maxx,maxz */
var cityCX=(B[0]+B[2])/2,cityCZ=(B[1]+B[3])/2;
function noise2(x,z){return Math.sin(x*0.0016+Math.sin(z*0.0011)*2.1)*Math.cos(z*0.0013+Math.sin(x*0.0009)*1.7)}
function terrainHeight(x,z){
  var dx=Math.max(B[0]-350-x,0,x-(B[2]+350)),dz=Math.max(B[1]-350-z,0,z-(B[3]+350));
  var dOut=Math.hypot(dx,dz);
  if(dOut<=0)return 0;
  var t=Math.min(1,dOut/2600);
  var h=t*t*(120+190*Math.abs(noise2(x,z)))+Math.max(0,dOut-1800)*0.06;
  if(x>2800)h-=Math.min(160,(x-2800)*0.05);
  return h;
}
(function buildTerrain(){
  var size=15000,seg=110;
  var geo=new THREE.PlaneGeometry(size,size,seg,seg);
  geo.rotateX(-Math.PI/2);
  var pos=geo.attributes.position,colors=[];
  var cSand=new THREE.Color(0xdcc08f),cRock=new THREE.Color(0xb98d5f),cPale=new THREE.Color(0xe8d3a4),cCity=new THREE.Color(0xd6c39c),tmp=new THREE.Color();
  for(var i=0;i<pos.count;i++){
    var x=pos.getX(i),z=pos.getZ(i);
    var dx=Math.max(B[0]-350-x,0,x-(B[2]+350)),dz=Math.max(B[1]-350-z,0,z-(B[3]+350));
    var dOut=Math.hypot(dx,dz);
    var h=terrainHeight(x,z);
    pos.setY(i,h-0.4);
    var n=noise2(x*2.7,z*2.7)*0.5+0.5;
    tmp.copy(cSand).lerp(cRock,clamp(h/260,0,0.8)).lerp(cPale,n*0.35);
    if(dOut===0)tmp.lerp(cCity,0.75);
    colors.push(tmp.r,tmp.g,tmp.b);
  }
  geo.setAttribute("color",new THREE.Float32BufferAttribute(colors,3));
  geo.computeVertexNormals();
  var sandTex=registerQualityTexture(sandTexture().clone());
  sandTex.needsUpdate=true;sandTex.repeat.set(520,520);
  var sandNorm=registerQualityTexture(normalMapFromTex(sandTexture(),1.35,512).clone());
  sandNorm.needsUpdate=true;sandNorm.repeat.set(520,520);
  var m=new THREE.Mesh(geo,stadiumClipMaterial(
    new THREE.MeshStandardMaterial({vertexColors:true,map:sandTex,
    normalMap:sandNorm,normalScale:new THREE.Vector2(0.7,0.7),
    roughness:0.95,metalness:0,envMapIntensity:0.45})));
  m.receiveShadow=true;scene.add(m);
  /* distant mesas: stratified desert PBR sandstone anchored well below
     ground so they rise from the desert hills and catch sunset light */
  var mesaSand=sandTexture();
  var mesaNorm=normalMapFromTex(mesaSand,1.45,512);
  var mesaMat=new THREE.MeshStandardMaterial({color:0xc99f6d,map:mesaSand,
    normalMap:mesaNorm,normalScale:new THREE.Vector2(0.85,0.85),
    roughness:0.94,metalness:0,envMapIntensity:0.42});
  var mesaMat2=new THREE.MeshStandardMaterial({color:0xb58a5b,map:mesaSand,
    normalMap:mesaNorm,normalScale:new THREE.Vector2(0.85,0.85),
    roughness:0.95,metalness:0,envMapIntensity:0.40});
  for(var k=0;k<22;k++){
    var a=(k/22)*Math.PI*2+rnd()*0.2,r=5000+rnd()*2200;
    var w=900+rnd()*1400,h=110+rnd()*180;
    var mx=cityCX+Math.cos(a)*r,mz=cityCZ+Math.sin(a)*r;
    var topY=Math.min(340,terrainHeight(mx,mz)+h*0.45);
    var cylH=topY+120;
    var mesa=new THREE.Mesh(new THREE.CylinderGeometry(w*0.62,w,cylH,9),k%2?mesaMat:mesaMat2);
    mesa.position.set(mx,topY-cylH/2,mz);
    mesa.scale.z=0.55+rnd()*0.5;mesa.rotation.y=rnd()*3;
    scene.add(mesa);
  }
  /* scattered desert rocks & dry bushes outside the city */
  var rockGeo=new THREE.IcosahedronGeometry(1,0);
  var rocks=new THREE.InstancedMesh(rockGeo,new THREE.MeshStandardMaterial({
    color:0xb89062,roughness:0.92,metalness:0,envMapIntensity:0.4}),700);
  var dummy=new THREE.Object3D(),placed=0,guard=0;
  while(placed<700&&guard++<6000){
    var rx=cityCX+(rnd()-0.5)*9000,rz=cityCZ+(rnd()-0.5)*9000;
    if(rx>B[0]-250&&rx<B[2]+250&&rz>B[1]-250&&rz<B[3]+250)continue;
    var s=0.5+rnd()*2.4;
    dummy.position.set(rx,terrainHeight(rx,rz)-0.38+s*0.3,rz);dummy.scale.set(s,s*0.7,s);
    dummy.rotation.set(rnd()*3,rnd()*3,rnd()*3);dummy.updateMatrix();
    rocks.setMatrixAt(placed++,dummy.matrix);
  }
  rocks.count=placed;scene.add(rocks);
})();

/* ================= areas (parks, parking, forest...) ================= */
var AREA_COLORS=[0x678f4b,0x759c54,0x588642,0x8f8c86,0x49733c,0x8c9b58,0xe0c491,0x4d9db8,0x7d8f64,0xc7b299,0x5b8947,0xdcc9a3];
var parkPolys=[];
(function buildAreas(){
  var gbGrass=new GeoBuilder(),gbPaved=new GeoBuilder(),gbSand=new GeoBuilder(),gbMarks=new GeoBuilder();
  D.a.forEach(function(a){
    var cls=a[0],pts=polyPts(a,1);
    if(cls===0||cls===1||cls===10)parkPolys.push(pts);
    var col=new THREE.Color(AREA_COLORS[cls]);
    col.offsetHSL(0,0,(rnd()-0.5)*0.03);
    var y=0.016+(cls%5)*0.0025;
    var gb=(cls===3||cls===9)?gbPaved:(cls===6||cls===7||cls===11)?gbSand:gbGrass;
    var shape=pts.map(function(p){return new THREE.Vector2(p[0],p[1])});
    var tris;
    try{tris=THREE.ShapeUtils.triangulateShape(shape,[])}catch(e){return}
    tris.forEach(function(t){
      var A=pts[t[0]],Bp=pts[t[1]],C=pts[t[2]];
      /* ensure upward winding */
      var cross=(Bp[0]-A[0])*(C[1]-A[1])-(Bp[1]-A[1])*(C[0]-A[0]);
      var uvA=[A[0]/15,A[1]/15],uvB=[Bp[0]/15,Bp[1]/15],uvC=[C[0]/15,C[1]/15];
      if(cross>0)gb.tri([A[0],y,A[1]],[C[0],y,C[1]],[Bp[0],y,Bp[1]],col,[uvA,uvC,uvB]);
      else gb.tri([A[0],y,A[1]],[Bp[0],y,Bp[1]],[C[0],y,C[1]],col,[uvA,uvB,uvC]);
    });
    /* pitch markings */
    if(cls===2){
      var cx=0,cz=0;pts.forEach(function(p){cx+=p[0];cz+=p[1]});cx/=pts.length;cz/=pts.length;
      var ring=[];for(var i=0;i<=20;i++){var an=i/20*Math.PI*2;ring.push([cx+Math.cos(an)*6,cz+Math.sin(an)*6])}
      ribbon(gbMarks,ring,0.35,y+0.012,new THREE.Color(0xf5f2e6));
    }
  });
  [[gbGrass,grassTexture(),1.55,0.92,false],
   [gbPaved,asphaltTexture(),0.85,1.0,true],
   [gbSand,sandTexture(),1.25,0.95,false],
   [gbMarks,null,0,0.9,false]].forEach(function(p){
    if(!p[0].n)return;
    var mat=new THREE.MeshStandardMaterial({vertexColors:true,roughness:p[3],metalness:0,
      envMapIntensity:p[4]?0.36:0.46,side:THREE.DoubleSide});
    if(p[1]){
      mat.map=p[1];
      mat.normalMap=normalMapFromTex(p[1],p[2],512);
      var ns=p[4]?0.52:0.75;
      mat.normalScale=new THREE.Vector2(ns,ns);
      if(p[4])mat.roughnessMap=asphaltRoughnessTexture();
    }
    var m=p[0].build(stadiumClipMaterial(mat));
    m.receiveShadow=true;scene.add(m);
  });
})();

/* wadis (dry stream beds) */
(function(){
  var gb=new GeoBuilder(),col=new THREE.Color(0xc9a877);
  D.wadi.forEach(function(w){ribbon(gb,polyPts(w,0),7,0.036,col)});
  var m=gb.build(stadiumClipMaterial(new THREE.MeshStandardMaterial({
    vertexColors:true,roughness:0.94,metalness:0,envMapIntensity:0.38,side:THREE.DoubleSide})));
  m.receiveShadow=true;scene.add(m);
})();

/* ================= roads ================= */
var roadSegments=[]; /* [x1,z1,x2,z2,cls,width] */
var lampSpots=[],carSpots=[];
(function buildRoads(){
  var walk=new GeoBuilder(),asphalt=new GeoBuilder(),paths=new GeoBuilder(),
      ped=new GeoBuilder(),marks=new GeoBuilder(),curbs=new GeoBuilder();
  /* tints multiply the procedural textures (asphalt / terracotta pavers / dirt) */
  var cWalk=new THREE.Color(0xf6dfd4),cAsph=new THREE.Color(0xdad8d4),cAsph2=new THREE.Color(0xe2e0dc),
      cPed=new THREE.Color(0xf2e7d3),cPath=new THREE.Color(0xe8d8b4),cTrack=new THREE.Color(0xdcc49a),
      cDash=new THREE.Color(0xf8f2df),cEdge=new THREE.Color(0xf0ead8),
      cCurbRed=new THREE.Color(0xb8332a),cCurbWhite=new THREE.Color(0xefeae0),
      cCurbRedSide=new THREE.Color(0x942720),cCurbWhiteSide=new THREE.Color(0xcbc5ba);
  /* Pre-collect every segment (with its road index) so curb pieces can
     be cut where they would cross another street's asphalt — junction
     mouths and roundabout entries get a clean gap instead of a
     red-and-white strip painted across the entering road. */
  var segGrid={};
  D.r.forEach(function(r,roadIdx){
    var w=r[0],cls=r[1],pts=polyPts(r,2);
    for(var i=0;i<pts.length-1;i++){
      var seg=[pts[i][0],pts[i][1],pts[i+1][0],pts[i+1][1],cls,w,roadIdx];
      roadSegments.push(seg);
      if(cls>2)continue;
      var gx=Math.floor((seg[0]+seg[2])/2/60),gz=Math.floor((seg[1]+seg[3])/2/60);
      for(var a=-1;a<=1;a++)for(var b=-1;b<=1;b++){
        var key=(gx+a)+","+(gz+b);
        (segGrid[key]=segGrid[key]||[]).push(seg);
      }
    }
  });
  function curbCrossesAsphalt(x,z,roadIdx){
    var cell=segGrid[Math.floor(x/60)+","+Math.floor(z/60)];
    if(!cell)return false;
    for(var k=0;k<cell.length;k++){
      var s=cell[k];
      if(s[6]===roadIdx)continue;
      if(segDist(x,z,s).d<s[5]/2+0.1)return true;
    }
    return false;
  }
  /* One continuous red-and-white curb strip along a street edge:
     mitered offset points at every vertex (pieces share exact edges,
     so no gaps, overlaps or slivers around curves and roundabouts),
     3m alternating blocks aligned by arc length, a raised top and a
     road-side face. Closed rings get an even block count so the
     pattern meets itself cleanly at the seam. */
  function curbStrip(pts,w,side,roadIdx){
    var n=pts.length;if(n<2)return;
    var cum=[0],total=0;
    for(var i=1;i<n;i++){
      total+=Math.hypot(pts[i][0]-pts[i-1][0],pts[i][1]-pts[i-1][1]);
      cum.push(total);
    }
    if(total<4)return;
    var closed=Math.hypot(pts[0][0]-pts[n-1][0],pts[0][1]-pts[n-1][1])<0.6;
    var block=3;
    if(closed){
      var nb=Math.max(8,Math.round(total/3));
      if(nb%2)nb++;
      block=total/nb;
    }
    var inner=[],outer=[];
    for(var v=0;v<n;v++){
      var p0=pts[Math.max(v-1,0)],p1=pts[v],p2=pts[Math.min(v+1,n-1)];
      if(closed&&v===0)p0=pts[n-2];
      if(closed&&v===n-1)p2=pts[1];
      var d1x=p1[0]-p0[0],d1z=p1[1]-p0[1],l1=Math.hypot(d1x,d1z)||1;
      var d2x=p2[0]-p1[0],d2z=p2[1]-p1[1],l2=Math.hypot(d2x,d2z)||1;
      var n1x=-d1z/l1*side,n1z=d1x/l1*side;
      var n2x=-d2z/l2*side,n2z=d2x/l2*side;
      var mx=n1x+n2x,mz=n1z+n2z,ml=Math.hypot(mx,mz);
      if(ml<0.2){mx=n1x;mz=n1z;ml=1}
      mx/=ml;mz/=ml;
      var miter=1/Math.max(0.55,mx*n1x+mz*n1z);
      var di=(w/2+0.03)*miter,do2=(w/2+0.52)*miter;
      inner.push([p1[0]+mx*di,p1[1]+mz*di]);
      outer.push([p1[0]+mx*do2,p1[1]+mz*do2]);
    }
    function pointAt(arr,span,d){
      var spanLen=cum[span+1]-cum[span]||1;
      var t=clamp((d-cum[span])/spanLen,0,1);
      return [arr[span][0]+(arr[span+1][0]-arr[span][0])*t,
              arr[span][1]+(arr[span+1][1]-arr[span][1])*t];
    }
    for(var s2=0;s2<n-1;s2++){
      var dStart=cum[s2],dEnd=cum[s2+1];
      if(dEnd-dStart<0.05)continue;
      var cuts=[dStart];
      for(var bd=Math.ceil(dStart/block)*block;bd<dEnd-0.02;bd+=block)
        cuts.push(bd);
      cuts.push(dEnd);
      for(var c2=0;c2<cuts.length-1;c2++){
        var da=cuts[c2],db=cuts[c2+1];
        if(db-da<0.04)continue;
        var ia=pointAt(inner,s2,da),ib=pointAt(inner,s2,db);
        var oa=pointAt(outer,s2,da),ob=pointAt(outer,s2,db);
        var midx=(ia[0]+ib[0])/2,midz=(ia[1]+ib[1])/2;
        if(curbCrossesAsphalt(midx,midz,roadIdx))continue;
        /* modelled roundabouts draw their own smooth curb ring */
        var clearing=landmarkClearing(midx,midz);
        if(clearing==="habanim"||clearing==="benyair"||
           clearing==="yerushalayim")continue;
        if(dist2(midx,midz,-301,372)<19.5*19.5)continue;
        /* Yehuda towers: no red-and-white on the building side —
           the parking bay is flush with the road there, with a
           plain curb behind it (drawn with the bay) */
        if(yehudaBayCurb(midx,midz))continue;
        var isRed=(Math.floor(da/block+0.001)%2===0);
        var col=isRed?cCurbRed:cCurbWhite;
        var colSide=isRed?cCurbRedSide:cCurbWhiteSide;
        var uA=da/4,uB=db/4;
        curbs.quad([ia[0],0.21,ia[1]],[ib[0],0.21,ib[1]],
          [ob[0],0.21,ob[1]],[oa[0],0.21,oa[1]],col,
          [[uA,0],[uB,0],[uB,0.18],[uA,0.18]]);
        curbs.quad([ia[0],0.1,ia[1]],[ib[0],0.1,ib[1]],
          [ib[0],0.21,ib[1]],[ia[0],0.21,ia[1]],colSide,
          [[uA,0],[uB,0],[uB,0.14],[uA,0.14]]);
        curbs.quad([oa[0],0.21,oa[1]],[ob[0],0.21,ob[1]],
          [ob[0],0.075,ob[1]],[oa[0],0.075,oa[1]],colSide,
          [[uA,0],[uB,0],[uB,0.14],[uA,0.14]]);
      }
    }
  }
  function edgeLines(pts,width){
    for(var s=-1;s<=1;s+=2){
      var off=pts.map(function(p,idx){
        var q=pts[Math.min(idx+1,pts.length-1)],o=pts[Math.max(idx-1,0)];
        var dx=q[0]-o[0],dz=q[1]-o[1],L=Math.hypot(dx,dz)||1;
        return [p[0]+(-dz/L)*s*(width/2-0.35),
                p[1]+(dx/L)*s*(width/2-0.35)];
      });
      ribbon(marks,off,0.22,0.135,cEdge);
    }
  }
  D.r.forEach(function(r,roadIdx){
    var w=r[0],cls=r[1],pts=polyPts(r,2);
    if(cls<=2){
      /* split the way into street runs and roundabout-ring runs:
         a ring is ONE circulating lane (see ROUNDABOUTS above),
         drawn by the island with edge lines only — no centre
         dashes, no lamps or parked cars on the ring. The old
         wider sidewalk ribbon stays, so the ground the second
         lane used to cover reads as sidewalk/apron. */
      var runs=[],curRun=null;
      for(var si=0;si<pts.length-1;si++){
        var rc=ringSegment(pts[si][0],pts[si][1],
          pts[si+1][0],pts[si+1][1]);
        var key=rc?("r"+Math.round(rc.x)+","+Math.round(rc.z)):"s";
        if(!curRun||curRun.key!==key){
          curRun={key:key,ring:rc,pts:[pts[si]]};runs.push(curRun);
        }
        curRun.pts.push(pts[si+1]);
      }
      var distAcc=rnd()*40;
      runs.forEach(function(run){
        var rp=run.pts;
        ribbon(walk,rp,w+4.2,0.072,cWalk,4.6,(w+4.2)/4.6);
        if(run.ring){
          var shift=ringLaneShift(w);
          var lanePts=rp.map(function(p){
            var dx=run.ring.x-p[0],dz=run.ring.z-p[1];
            var L=Math.hypot(dx,dz)||1;
            return [p[0]+dx/L*shift,p[1]+dz/L*shift];
          });
          ribbon(asphalt,lanePts,ROUNDABOUT_LANE,0.11,
            cls===0?cAsph:cAsph2,9,ROUNDABOUT_LANE/9,0.82);
          edgeLines(lanePts,ROUNDABOUT_LANE);
          if(cls<=2){
            var mid=lanePts[Math.floor(lanePts.length/2)];
            var f0=lanePts[0],f1=lanePts[lanePts.length-1];
            var fdx=f1[0]-f0[0],fdz=f1[1]-f0[1];
            var outerSide=((-fdz)*(mid[0]-run.ring.x)+
              fdx*(mid[1]-run.ring.z))>0?1:-1;
            curbStrip(lanePts,ROUNDABOUT_LANE,outerSide,roadIdx);
            curbStrip(lanePts,ROUNDABOUT_LANE,-outerSide,roadIdx);
          }
          return;
        }
        ribbon(asphalt,rp,w,0.11,cls===0?cAsph:cAsph2,9,w/9,0.82);
        curbStrip(rp,w,1,roadIdx);
        curbStrip(rp,w,-1,roadIdx);
        if(cls<=1){
          /* edge lines + centre dashes on bigger roads */
          edgeLines(rp,w);
          var acc=0;
          for(var j=0;j<rp.length-1;j++){
            var ax=rp[j][0],az=rp[j][1],bx=rp[j+1][0],bz=rp[j+1][1];
            var L2=Math.hypot(bx-ax,bz-az);
            for(var d=acc;d<L2;d+=9){
              var t0=d/L2,t1=Math.min(1,(d+3.2)/L2);
              ribbon(marks,[[ax+(bx-ax)*t0,az+(bz-az)*t0],
                [ax+(bx-ax)*t1,az+(bz-az)*t1]],0.3,0.135,cDash);
            }
            acc=((acc-L2)%9+9)%9;
          }
        }
        /* lamps + parked cars along streets */
        for(var k=0;k<rp.length-1;k++){
          var px=rp[k][0],pz=rp[k][1],qx=rp[k+1][0],qz=rp[k+1][1];
          var segL=Math.hypot(qx-px,qz-pz);if(segL<1)continue;
          var ux=(qx-px)/segL,uz=(qz-pz)/segL,nx=-uz,nz=ux;
          for(var dd=distAcc;dd<segL;dd+=46){
            var side=(lampSpots.length%2)?1:-1;
            var lx=px+ux*dd+nx*side*(w/2+1.4);
            var lz=pz+uz*dd+nz*side*(w/2+1.4);
            /* no generic lamp standing in the Yehuda parking bay */
            var bayInfo=yehudaBayInfo(lx,lz);
            if(bayInfo.off>3.4&&bayInfo.off<8.2&&lx>-1084&&lx<-846)
              continue;
            lampSpots.push([lx,lz,Math.atan2(uz,ux)]);
          }
          distAcc=((distAcc-segL)%46+46)%46;
          if(cls===2&&segL>34&&rnd()<0.5){
            /* parked tight to the kerb, well clear of the junction
               at either end, so driving cars pass without touching
               them */
            var ct=clamp(0.3+rnd()*0.4,11/segL,1-11/segL);
            var cs=rnd()<0.5?1:-1;
            carSpots.push([px+(qx-px)*ct+nx*cs*(w/2-0.82),
              pz+(qz-pz)*ct+nz*cs*(w/2-0.82),
              Math.atan2(uz,ux)+(cs>0?0:Math.PI)]);
          }
        }
      });
    }else if(cls===3){
      ribbon(asphalt,pts,w,0.1,cAsph2,9,w/9);
    }else if(cls===4){
      ribbon(ped,pts,w,0.09,cPed,7,w/7);
    }else if(cls===5){
      ribbon(paths,pts,w,0.085,cPath,6,w/6);
    }else{
      ribbon(paths,pts,w,0.06,cTrack,6,w/6);
    }
  });
  [[walk,pavingTexture(),1.15,0,0.84,null],[asphalt,asphaltTexture(),0.85,-1,1.0,asphaltRoughnessTexture()],
   [ped,sandstonePavingTexture(),1.05,0,0.86,null],[paths,dirtTexture(),0.9,0,0.95,null],
   [marks,wornPaintTexture(),0.3,-2,0.88,null],[curbs,stoneTexture(),1.2,0,0.84,null]]
  .forEach(function(pair){
    var mat=new THREE.MeshStandardMaterial({vertexColors:true,
      roughness:pair[4],metalness:0,
      envMapIntensity:pair[0]===asphalt?0.36:0.46,side:THREE.DoubleSide});
    if(pair[1]){
      mat.map=pair[1];
      var nm=normalMapFromTex(pair[1],pair[2],512);
      var ns=pair[0]===asphalt?0.52:0.82;
      if(nm){mat.normalMap=nm;mat.normalScale=new THREE.Vector2(ns,ns)}
    }
    if(pair[5])mat.roughnessMap=pair[5];
    if(pair[3]){mat.polygonOffset=true;mat.polygonOffsetFactor=pair[3];mat.polygonOffsetUnits=pair[3]}
    var m=pair[0].build(mat);
    if(pair[0]===curbs)m.castShadow=true;
    m.receiveShadow=true;scene.add(m);
  });
})();

/* spatial grid of road segments */
var roadGrid={};
roadSegments.forEach(function(s,i){
  var minx=Math.min(s[0],s[2])-14,maxx=Math.max(s[0],s[2])+14;
  var minz=Math.min(s[1],s[3])-14,maxz=Math.max(s[1],s[3])+14;
  for(var gx=Math.floor(minx/80);gx<=Math.floor(maxx/80);gx++)
    for(var gz=Math.floor(minz/80);gz<=Math.floor(maxz/80);gz++){
      var k=gx+","+gz;(roadGrid[k]=roadGrid[k]||[]).push(i);
    }
});
function segDist(px,pz,s){
  var dx=s[2]-s[0],dz=s[3]-s[1],L2=dx*dx+dz*dz||1;
  var t=clamp(((px-s[0])*dx+(pz-s[1])*dz)/L2,0,1);
  var cx=s[0]+dx*t,cz=s[1]+dz*t;
  return {d:Math.hypot(px-cx,pz-cz),x:cx,z:cz,ang:Math.atan2(dz,dx),cls:s[4],w:s[5]};
}
function nearestRoad(x,z,maxCls){
  var best=null;
  var gx=Math.floor(x/80),gz=Math.floor(z/80);
  for(var ring=0;ring<6&&!best;ring++)
    for(var i=-ring;i<=ring;i++)for(var j=-ring;j<=ring;j++){
      var cell=roadGrid[(gx+i)+","+(gz+j)];if(!cell)continue;
      for(var k=0;k<cell.length;k++){
        var s=roadSegments[cell[k]];
        if(maxCls!==undefined&&s[4]>maxCls)continue;
        var r=segDist(x,z,s);
        if(!best||r.d<best.d)best=r;
      }
      if(best&&best.d<ring*80)break;
    }
  return best;
}
function onRoad(x,z){
  var r=nearestRoad(x,z,4);
  return r&&r.d<r.w/2+1.6;
}
/* Clearance from the nearest asphalt (streets + service roads,
   cls<=3): metres from the point to the edge of the carriageway,
   negative when the point is ON the asphalt. Vegetation placement
   uses this so trees and bushes never end up in the road — a bush
   offset from one carriageway of a dual carriageway, or from a
   street near a junction, otherwise lands on the neighbouring
   asphalt. The road grid inserts every segment expanded by 14m, so
   the point's own cell holds every segment that could be near. */
function roadClearance(x,z){
  var best=1e9,info=null;
  var cell=roadGrid[Math.floor(x/80)+","+Math.floor(z/80)];
  if(cell)for(var k=0;k<cell.length;k++){
    var s=roadSegments[cell[k]];
    if(s[4]>3)continue;
    var r=segDist(x,z,s),c=r.d-s[5]/2;
    if(c<best){best=c;info={cx:r.x,cz:r.z,w:s[5],ang:r.ang}}
  }
  return {c:best,info:info};
}
/* Nudge a vegetation spot off the asphalt: if its clearance is below
   minClear, push it perpendicular away from the offending road
   (either side, a few distances) until it clears every road and is
   not inside a building, a modelled landmark plaza or the stadium.
   Returns [x,z], or null when no nearby spot works (drop it). */
function offRoadSpot(x,z,minClear){
  var first=roadClearance(x,z);
  if(first.c>=minClear)return [x,z];
  var info=first.info;
  if(!info)return null;
  var nx=x-info.cx,nz=z-info.cz,d=Math.hypot(nx,nz);
  if(d<0.05){nx=-Math.sin(info.ang);nz=Math.cos(info.ang)}
  else{nx/=d;nz/=d}
  var sides=[1,-1],extras=[0.9,1.8,2.8];
  for(var si=0;si<sides.length;si++)for(var ei=0;ei<extras.length;ei++){
    var target=info.w/2+minClear+extras[ei];
    var px=info.cx+nx*sides[si]*target,pz=info.cz+nz*sides[si]*target;
    if(roadClearance(px,pz).c>=minClear&&
       !insideBuildingAt(px,pz,0.4)&&
       !landmarkClearing(px,pz)&&!inStadiumRect(px,pz,2))
      return [px,pz];
  }
  return null;
}
/* What surface is under the wheels? Roads are fastest, sidewalks and
   paved pedestrian ways almost as fast, dirt paths slower, grass and
   open ground slowest. The sidewalk is the paved strip drawn beside
   every street (road width + 1.7m each side), so it must NOT count
   as off-road. */
var parkBounds=parkPolys.map(function(pts){
  var b=[1e9,1e9,-1e9,-1e9];
  pts.forEach(function(pt){
    b[0]=Math.min(b[0],pt[0]);b[1]=Math.min(b[1],pt[1]);
    b[2]=Math.max(b[2],pt[0]);b[3]=Math.max(b[3],pt[1]);
  });
  return b;
});
function surfaceAt(x,z){
  var stSurf=stadiumSurface(x,z);
  if(stSurf)return stSurf;
  var termSurf=terminalSurface(x,z);
  if(termSurf)return termSurf;
  var landSurf=landmarkSurface(x,z);
  if(landSurf)return landSurf;
  var best=null,bestExcess=1e9;
  var gx=Math.floor(x/80),gz=Math.floor(z/80);
  for(var i=-1;i<=1;i++)for(var j=-1;j<=1;j++){
    var cell=roadGrid[(gx+i)+","+(gz+j)];if(!cell)continue;
    for(var k=0;k<cell.length;k++){
      var seg=roadSegments[cell[k]],r=segDist(x,z,seg),kind,half;
      if(seg[4]<=2){
        if(r.d<=seg[5]/2){kind="road";half=seg[5]/2}
        else{kind="sidewalk";half=seg[5]/2+2.1}
      }else if(seg[4]===3){kind="road";half=seg[5]/2}
      else if(seg[4]===4){kind="sidewalk";half=seg[5]/2+0.5}
      else if(seg[4]===5){kind="path";half=seg[5]/2+0.3}
      else{kind="path";half=seg[5]/2}
      var excess=r.d-half;
      if(excess<bestExcess){bestExcess=excess;best=kind}
    }
  }
  if(best&&bestExcess<=0.45)return best;
  for(var pi=0;pi<parkPolys.length;pi++){
    var b=parkBounds[pi];
    if(x<b[0]||x>b[2]||z<b[1]||z>b[3])continue;
    if(pointInPoly(x,z,parkPolys[pi]))return "grass";
  }
  return "offroad";
}

/* ================= buildings ================= */
var buildingGrid={};
var roofProps=[];
function facadePBR(){
  /* Native 1024x1024 architectural PBR facade set:
     - albedo map (dressed stone courses, deep window reveals, interior depth,
       slim dark aluminum frames, crisp sills & lintels)
     - roughness map (glossy 0.06 sky-reflecting glass vs 0.90 matte stone)
     - height-derived tangent-space normal map (carved stone joints + recessed
       windows + protruding sills) */
  var S=quality==="low"?512:1024,sc=S/512;
  var cA=document.createElement("canvas");cA.width=cA.height=S;
  var cR=document.createElement("canvas");cR.width=cR.height=S;
  var cH=document.createElement("canvas");cH.width=cH.height=S;
  var g=cA.getContext("2d"),gr=cR.getContext("2d"),gh=cH.getContext("2d");
  var rng=mulberry(4242);
  g.scale(sc,sc);gr.scale(sc,sc);gh.scale(sc,sc);
  /* base matte stone */
  g.fillStyle="#d7cbb7";g.fillRect(0,0,512,512);
  gr.fillStyle="rgb(232,232,232)";gr.fillRect(0,0,512,512);
  gh.fillStyle="rgb(138,138,138)";gh.fillRect(0,0,512,512);
  /* dressed Jerusalem / Arad stone ashlar courses */
  for(var by=0;by<512;by+=32){
    var off=((by/32)%2)*32;
    for(var bx=-64;bx<576;bx+=64){
      var v=rng();
      var rC=225+(v*22|0),gC=212+(v*20|0),bC=188+(v*18|0);
      g.fillStyle="rgb("+rC+","+gC+","+bC+")";
      g.fillRect(bx+off+1.6,by+1.6,60.8,28.8);
      var hv=162+(v*24|0);
      gh.fillStyle="rgb("+hv+","+hv+","+hv+")";
      gh.fillRect(bx+off+2.2,by+2.2,59.6,27.6);
      g.fillStyle="rgba(255,253,244,0.38)";
      g.fillRect(bx+off+2,by+2,60,2);
      g.fillStyle="rgba(116,98,74,0.30)";
      g.fillRect(bx+off+2,by+28.5,60,2);
    }
  }
  /* crisp mortar grooves in albedo + height */
  g.strokeStyle="rgba(128,110,86,0.44)";g.lineWidth=1.4;
  gh.strokeStyle="rgb(88,88,88)";gh.lineWidth=2.0;
  for(var y=0;y<=512;y+=32){
    g.beginPath();g.moveTo(0,y);g.lineTo(512,y);g.stroke();
    gh.beginPath();gh.moveTo(0,y);gh.lineTo(512,y);gh.stroke();
  }
  for(var row=0;row<16;row++){
    var off2=(row%2)*32;
    for(var x=off2-64;x<512;x+=64){
      g.beginPath();g.moveTo(x,row*32);g.lineTo(x,row*32+32);g.stroke();
      gh.beginPath();gh.moveTo(x,row*32);g.lineTo(x,row*32+32);gh.stroke();
    }
  }
  speckle(g,512,rng,5200,["#c2ac86","#fffaf0","#9c8462"],0.03,0.10,1.15);
  /* four floors, four architectural window bays */
  for(var f=0;f<4;f++)for(var wI=0;wI<4;wI++){
    var wx=31+wI*128,wy=24+f*128,ww=66,wh=82,roll=rng();
    /* deep stone reveal + shadow + protruding sill & lintel */
    g.fillStyle="rgba(76,62,46,0.68)";g.fillRect(wx-7,wy-7,ww+14,wh+14);
    gh.fillStyle="rgb(44,44,44)";gh.fillRect(wx-7,wy-7,ww+14,wh+14);
    /* dark charcoal architectural aluminum frame */
    g.fillStyle="#3a424a";g.fillRect(wx-4,wy-4,ww+8,wh+8);
    gr.fillStyle="rgb(88,88,88)";gr.fillRect(wx-4,wy-4,ww+8,wh+8);
    gh.fillStyle="rgb(95,95,95)";gh.fillRect(wx-4,wy-4,ww+8,wh+8);
    /* protruding limestone sill & top cornice lintel */
    g.fillStyle="#ede5d4";g.fillRect(wx-9,wy+wh+5,ww+18,6);
    g.fillStyle="rgba(82,66,46,0.52)";g.fillRect(wx-9,wy+wh+11,ww+18,4);
    gh.fillStyle="rgb(240,240,240)";gh.fillRect(wx-9,wy+wh+5,ww+18,6);
    g.fillStyle="rgba(255,252,242,0.62)";g.fillRect(wx-8,wy-11,ww+16,4);
    gh.fillStyle="rgb(228,228,228)";gh.fillRect(wx-8,wy-11,ww+16,4);
    /* realistic glass pane: deep room interior + glossy mirror roughness */
    var grad=g.createLinearGradient(wx,wy,wx+ww*0.45,wy+wh);
    var isBlinds=roll<0.16;
    if(isBlinds){
      grad.addColorStop(0,"#ece3ce");grad.addColorStop(1,"#c8b99c");
      gr.fillStyle="rgb(205,205,205)";gr.fillRect(wx,wy,ww,wh);
    }else if(roll<0.44){ /* deep dark modern interior */
      grad.addColorStop(0,"#648198");grad.addColorStop(0.55,"#385163");
      grad.addColorStop(1,"#213447");
      gr.fillStyle="rgb(16,16,16)";gr.fillRect(wx,wy,ww,wh); /* mirror glass! */
    }else if(roll<0.58){ /* warm sunlit interior curtain behind glass */
      grad.addColorStop(0,"#8d8678");grad.addColorStop(0.5,"#58544c");
      grad.addColorStop(1,"#303236");
      gr.fillStyle="rgb(22,22,22)";gr.fillRect(wx,wy,ww,wh);
    }else{ /* crisp sky-tinted reflective architectural glass */
      grad.addColorStop(0,"#6c97b8");grad.addColorStop(0.48,"#385772");
      grad.addColorStop(1,"#1e3244");
      gr.fillStyle="rgb(14,14,14)";gr.fillRect(wx,wy,ww,wh);
    }
    g.fillStyle=grad;g.fillRect(wx,wy,ww,wh);
    gh.fillStyle="rgb(28,28,28)";gh.fillRect(wx,wy,ww,wh);
    if(isBlinds){
      g.strokeStyle="rgba(125,110,86,0.72)";g.lineWidth=1.2;
      for(var bl=5;bl<wh;bl+=6){
        g.beginPath();g.moveTo(wx,wy+bl);g.lineTo(wx+ww,wy+bl);g.stroke();
      }
    }else{
      /* subtle diagonal glazing reflection sheen */
      g.fillStyle="rgba(225,242,255,0.22)";
      g.beginPath();
      g.moveTo(wx+6,wy+wh);g.lineTo(wx+26,wy);g.lineTo(wx+38,wy);
      g.lineTo(wx+18,wy+wh);g.closePath();g.fill();
      /* soft interior upper lintel shadow */
      var ishd=g.createLinearGradient(wx,wy,wx,wy+24);
      ishd.addColorStop(0,"rgba(8,14,22,0.55)");ishd.addColorStop(1,"rgba(8,14,22,0)");
      g.fillStyle=ishd;g.fillRect(wx,wy,ww,24);
    }
    /* slim dark aluminum mullions & transom */
    g.fillStyle="#2e353d";
    g.fillRect(wx+ww/2-1.8,wy,3.6,wh);
    g.fillRect(wx,wy+22,ww,2.8);
    gr.fillStyle="rgb(96,96,96)";
    gr.fillRect(wx+ww/2-1.8,wy,3.6,wh);gr.fillRect(wx,wy+22,ww,2.8);
    gh.fillStyle="rgb(92,92,92)";
    gh.fillRect(wx+ww/2-1.8,wy,3.6,wh);gh.fillRect(wx,wy+22,ww,2.8);
    /* slatted shutters on some residential windows */
    if(rng()<0.26){
      var shut=rng()<0.5?"#6b8578":"#8c7056";
      g.fillStyle=shut;
      g.fillRect(wx-17,wy-2,11,wh+4);g.fillRect(wx+ww+6,wy-2,11,wh+4);
      gh.fillStyle="rgb(206,206,206)";
      gh.fillRect(wx-17,wy-2,11,wh+4);gh.fillRect(wx+ww+6,wy-2,11,wh+4);
      g.strokeStyle="rgba(48,38,28,0.45)";g.lineWidth=1;
      for(var sl=6;sl<wh;sl+=7){
        g.beginPath();g.moveTo(wx-16,wy+sl);g.lineTo(wx-7,wy+sl);g.stroke();
        g.beginPath();g.moveTo(wx+ww+7,wy+sl);g.lineTo(wx+ww+16,wy+sl);g.stroke();
      }
    }
    /* AC unit under some windows */
    if(rng()<0.28){
      g.fillStyle="#e2ded2";g.fillRect(wx+ww-27,wy+wh+14,25,16);
      gh.fillStyle="rgb(225,225,225)";gh.fillRect(wx+ww-27,wy+wh+14,25,16);
      g.strokeStyle="rgba(96,90,80,0.85)";g.lineWidth=1.1;
      g.strokeRect(wx+ww-27,wy+wh+14,25,16);
      g.beginPath();g.arc(wx+ww-14.5,wy+wh+22,5.2,0,Math.PI*2);g.stroke();
    }
    /* sill planter on a few windows */
    if(rng()<0.14){
      g.fillStyle="#9e5a3b";g.fillRect(wx+5,wy+wh+7,ww-10,8);
      for(var lf=0;lf<16;lf++){
        g.fillStyle=lf%2?"#4f7836":"#6b9246";
        g.beginPath();
        g.arc(wx+9+rng()*(ww-18),wy+wh+4+rng()*5,2.8+rng()*3.5,0,Math.PI*2);
        g.fill();
      }
    }
  }
  /* architectural slab stringcourse lines per floor + gentle weathering */
  for(var st=0;st<18;st++){
    g.fillStyle="rgba(138,118,90,"+(0.025+rng()*0.04)+")";
    g.fillRect(rng()*512,0,2+rng()*7,512);
  }
  for(var pf=0;pf<4;pf++){
    g.fillStyle="rgba(104,88,64,0.22)";
    g.fillRect(0,pf*128+118,512,9);
    gh.fillStyle="rgb(200,200,200)";
    gh.fillRect(0,pf*128+119,512,5);
  }
  var map=new THREE.CanvasTexture(cA);
  map.wrapS=map.wrapT=THREE.RepeatWrapping;map.colorSpace=THREE.SRGBColorSpace;
  var rMap=new THREE.CanvasTexture(cR);
  rMap.wrapS=rMap.wrapT=THREE.RepeatWrapping;rMap.colorSpace=THREE.NoColorSpace;
  var hTmp=new THREE.CanvasTexture(cH);
  var nMap=normalMapFromTex(hTmp,2.6,quality==="low"?256:512);
  hTmp.dispose();
  return {map:sharpTexture(map),roughnessMap:sharpTexture(rMap),normalMap:nMap};
}
(function buildBuildings(){
  var walls=new GeoBuilder(),roofs=new GeoBuilder(),
      tileRoofs=new GeoBuilder(),eaves=new GeoBuilder(),yards=new GeoBuilder();
  var yardCol=new THREE.Color(0x6d8c4d);
  var palettes=[
    [0xf0e4cc,0xe8d9bc,0xe4d1b0,0xf5ecda,0xe9d8b8,0xecdfc6,0xf6efe0,
     0xeaddc8,0xe2cab0,0xf2e8d4],
    [0xf7f1e0,0xeee5d0,0xe5ebe0,0xf3eadc],
    [0xe2dacd,0xd5cab4,0xe8dfc8]
  ];
  var roofCols=[0xc09a72,0xb28a64,0xc9a87e,0xba7350,0xb06a48,0xa8947a];
  var tileRoofCols=[0xe8cfc2,0xf0d8c8,0xdcc2b2,0xe6c8b6];
  var eaveCol=new THREE.Color(0xf4efe4);
  /* Real 3D facade detail covers the centre and inner neighbourhoods;
     instanced meshes keep draw-call cost minimal. */
  var parapets=[],balconies=[],acUnits=[],doors=[],canopies=[],
      roofBoxes=[],solarPanels=[];
  D.b.forEach(function(b,bi){
    var h=b[0],typ=b[1],pts=polyPts(b,2);
    var col=new THREE.Color(palettes[typ][bi%palettes[typ].length]);
    col.offsetHSL(0,0,(rnd()-0.5)*0.025);
    var colBot=col.clone().multiplyScalar(0.84);
    var roofCol=new THREE.Color(roofCols[bi%roofCols.length]);
    if(h>16)roofCol.set(0x8f867a);
    /* winding: ensure CCW in xz for outward normals */
    var area2=0;
    for(var i=0;i<pts.length;i++){var p=pts[i],q=pts[(i+1)%pts.length];area2+=p[0]*q[1]-q[0]*p[1]}
    if(area2>0)pts=pts.toReversed();
    /* the central bus station terminal and the police station get custom
       facades modelled on the real buildings (buildTerminalRoundabout);
       here they only keep their collision footprint */
    var bcx=0,bcz=0,bMinX=1e9,bMaxX=-1e9,bMinZ=1e9,bMaxZ=-1e9;
    pts.forEach(function(p){
      bcx+=p[0];bcz+=p[1];
      if(p[0]<bMinX)bMinX=p[0];if(p[0]>bMaxX)bMaxX=p[0];
      if(p[1]<bMinZ)bMinZ=p[1];if(p[1]>bMaxZ)bMaxZ=p[1];
    });
    bcx/=pts.length;bcz/=pts.length;
    var centerDetail=dist2(bcx,bcz,-430,300)<1350*1350;
    var longestEdge=null;
    var spanMin=Math.min(bMaxX-bMinX,bMaxZ-bMinZ),spanMax=Math.max(bMaxX-bMinX,bMaxZ-bMinZ);
    var pitched=false;
    var customBuilding=
      (h<8&&dist2(bcx,bcz,-320,422)<12*12)||
      (h>12&&dist2(bcx,bcz,-248,391)<12*12)||
      /* Arad Mall + the two tall blocks mapped inside it, the
         municipal market tent, and the tiny mapped bits of the
         Moav lookout sculpture: all hand-modelled below */
      dist2(bcx,bcz,-567,7)<34*34||
      (h>16&&dist2(bcx,bcz,-558,42)<26*26)||
      dist2(bcx,bcz,-568,680)<32*32||
      dist2(bcx,bcz,-518,688)<22*22||
      dist2(bcx,bcz,2590,-60)<14*14||
      /* batch 2: Inbar hotel (main block, stepped annexes, tower)
         and the Moav-st hotel complexes (Margua / Yefe Nof-Roxon),
         hand-modelled below at their real footprints */
      dist2(bcx,bcz,-457,425)<34*34||
      /* end of Yehuda st: the six identical towers between Muza and
         Givim, hand-modelled below (dark glass balconies, roof
         pergolas); collision footprints kept */
      (h>30&&((dist2(bcx,bcz,-845,652)<10*10)||
        (dist2(bcx,bcz,-890,666)<10*10)||
        (dist2(bcx,bcz,-933,670)<10*10)||
        (dist2(bcx,bcz,-981,664)<10*10)||
        (dist2(bcx,bcz,-1022,649)<10*10)||
        (dist2(bcx,bcz,-1059,626)<10*10)))||
      (bcx>1765&&bcx<1935&&bcz>-155&&bcz<45);
    /* the market is open-sided (ride in under the tent) and the
       Moav bits are the sculpture, so neither keeps a footprint */
    var noFootprint=
      dist2(bcx,bcz,-568,680)<32*32||
      dist2(bcx,bcz,-518,688)<22*22||
      dist2(bcx,bcz,2590,-60)<14*14;
    var cum=0;
    if(!customBuilding){
    for(var j=0;j<pts.length;j++){
      var A=pts[j],Bp=pts[(j+1)%pts.length];
      var len=Math.hypot(Bp[0]-A[0],Bp[1]-A[1]);
      if(!longestEdge||len>longestEdge.len)
        longestEdge={a:A,b:Bp,len:len};
      var u0=cum/8,u1=(cum+len)/8;cum+=len;
      var v1=h/12;
      walls.quadCols([A[0],0,A[1]],[Bp[0],0,Bp[1]],[Bp[0],h,Bp[1]],[A[0],h,A[1]],
        colBot,colBot,col,col,[[u0,0],[u1,0],[u1,v1],[u0,v1]]);
    }
    /* low residential houses: pitched red-terracotta tile roofs with
       a crisp pale eaves fascia (convex / simple footprints only) */
    if(typ===0&&h>=3.2&&h<=8.5&&pts.length>=4&&pts.length<=10&&
       spanMin>=5&&spanMax<=24&&hash01(bi*19.37+5)<0.68&&
       pointInPoly(bcx,bcz,pts)){
      var convexOk=true;
      for(var ci2=0;ci2<pts.length;ci2++){
        var p0=pts[ci2],p1=pts[(ci2+1)%pts.length],p2=pts[(ci2+2)%pts.length];
        if((p1[0]-p0[0])*(p2[1]-p1[1])-(p1[1]-p0[1])*(p2[0]-p1[0])>0.2){
          convexOk=false;break;
        }
      }
      if(convexOk){
        pitched=true;
        var peakH=h+clamp(spanMin*0.18,1.15,2.25);
        var tCol=new THREE.Color(tileRoofCols[bi%tileRoofCols.length]);
        var tColEdge=tCol.clone().multiplyScalar(0.88);
        for(var rj=0;rj<pts.length;rj++){
          var RA=pts[rj],RB=pts[(rj+1)%pts.length];
          var rdx=RB[0]-RA[0],rdz=RB[1]-RA[1],rlen=Math.hypot(rdx,rdz)||1;
          var rnx=-rdz/rlen,rnz=rdx/rlen;
          /* slight roof overhang (0.36m) beyond the stone wall */
          var oA=[RA[0]+rnx*0.36,h-0.06,RA[1]+rnz*0.36];
          var oB=[RB[0]+rnx*0.36,h-0.06,RB[1]+rnz*0.36];
          var slopeL=Math.hypot((RA[0]+RB[0])/2-bcx,(RA[1]+RB[1])/2-bcz,peakH-h);
          tileRoofs.tri(oA,oB,[bcx,peakH,bcz],tCol,
            [[0,0],[rlen/3.2,0],[rlen/6.4,slopeL/3.2]]);
          /* cream fascia board under the eaves */
          eaves.quad([oA[0],h-0.22,oA[2]],[oB[0],h-0.22,oB[2]],
            [oB[0],h-0.04,oB[2]],[oA[0],h-0.04,oA[2]],eaveCol);
          /* soffit closing the overhang underside */
          eaves.quad([RA[0],h-0.22,RA[1]],[RB[0],h-0.22,RB[1]],
            [oB[0],h-0.22,oB[2]],[oA[0],h-0.22,oA[2]],tColEdge);
        }
      }
    }
    if(!pitched){
      var shape=pts.map(function(p){return new THREE.Vector2(p[0],p[1])});
      try{
        var tris=THREE.ShapeUtils.triangulateShape(shape,[]);
        tris.forEach(function(t){
          var A=pts[t[0]],Bp=pts[t[1]],C=pts[t[2]];
          roofs.tri([A[0],h,A[1]],[C[0],h,C[1]],[Bp[0],h,Bp[1]],roofCol,
            [[A[0]/11,A[1]/11],[C[0]/11,C[1]/11],[Bp[0]/11,Bp[1]/11]]);
        });
      }catch(e){}
    }
    if(centerDetail&&h>3.4){
      for(var ej=0;ej<pts.length;ej++){
        var EA=pts[ej],EB=pts[(ej+1)%pts.length];
        var edx=EB[0]-EA[0],edz=EB[1]-EA[1];
        var elen=Math.hypot(edx,edz);
        if(elen<1.2)continue;
        var eux=edx/elen,euz=edz/elen;
        var enx=-edz/elen,enz=edx/elen; /* outward for CCW xz winding */
        var eang=Math.atan2(edz,edx);
        if(!pitched)parapets.push({x:(EA[0]+EB[0])/2+enx*0.05,z:(EA[1]+EB[1])/2+enz*0.05,
          y:h+0.21,len:elen,ang:eang,col:col.getHex()});
        if(elen<7)continue;
        var floors=Math.max(1,Math.floor((h-0.8)/3));
        for(var bay=1.9;bay<elen-1.4;bay+=3.2){
          var bx2=EA[0]+eux*bay,bz2=EA[1]+euz*bay;
          for(var fl=0;fl<floors;fl++){
            var fy=1.75+fl*3;
            if(fy>h-0.75)continue;
            var roll=hash01(bi*97.3+ej*13.7+fl*7.1+bay*1.37);
            if(typ===0&&fl>0&&h>=6&&roll<0.34){
              balconies.push({x:bx2+enx*0.06,z:bz2+enz*0.06,
                y:fy-0.78,ang:eang});
            }else if(roll>0.58&&roll<0.82){
              acUnits.push({x:bx2+enx*0.18,z:bz2+enz*0.18,
                y:fy-0.92,ang:eang});
            }
          }
        }
      }
      if(longestEdge&&typ!==2&&longestEdge.len>7){
        var LA=longestEdge.a,LB=longestEdge.b;
        var ldx=LB[0]-LA[0],ldz=LB[1]-LA[1],llen=longestEdge.len;
        var lnx=-ldz/llen,lnz=ldx/llen,lang=Math.atan2(ldz,ldx);
        var mx=(LA[0]+LB[0])/2,mz=(LA[1]+LB[1])/2;
        doors.push({x:mx+lnx*0.09,z:mz+lnz*0.09,y:1.22,ang:lang});
        canopies.push({x:mx+lnx*0.64,z:mz+lnz*0.64,y:2.68,ang:lang});
      }
    }
    }
    /* soft green yard skirt around residential buildings (sits at y=0.011,
       cleanly below every road, sidewalk, driveway and area polygon) */
    if(typ===0&&h<=16&&!noFootprint){
      var yCol=yardCol.clone().offsetHSL(0,0,(hash01(bi*7.13)-0.5)*0.04);
      for(var yj=0;yj<pts.length;yj++){
        var YA=pts[yj],YB=pts[(yj+1)%pts.length];
        var ydx=YB[0]-YA[0],ydz=YB[1]-YA[1],ylen=Math.hypot(ydx,ydz)||1;
        var ynx=-ydz/ylen,ynz=ydx/ylen;
        var collar=3.2;
        var OA=[YA[0]+ynx*collar,0.011,YA[1]+ynz*collar];
        var OB=[YB[0]+ynx*collar,0.011,YB[1]+ynz*collar];
        yards.quad([YA[0],0.011,YA[1]],[YB[0],0.011,YB[1]],OB,OA,yCol,
          [[YA[0]/14,YA[1]/14],[YB[0]/14,YB[1]/14],[OB[0]/14,OB[2]/14],[OA[0]/14,OA[2]/14]]);
      }
    }
    /* collision grid + roof props */
    var minx=1e9,minz=1e9,maxx=-1e9,maxz=-1e9,cx=0,cz=0;
    pts.forEach(function(p){minx=Math.min(minx,p[0]);maxx=Math.max(maxx,p[0]);minz=Math.min(minz,p[1]);maxz=Math.max(maxz,p[1]);cx+=p[0];cz+=p[1]});
    cx/=pts.length;cz/=pts.length;
    var entry={pts:pts,minx:minx,minz:minz,maxx:maxx,maxz:maxz};
    if(!noFootprint)
    for(var gx=Math.floor(minx/60);gx<=Math.floor(maxx/60);gx++)
      for(var gz=Math.floor(minz/60);gz<=Math.floor(maxz/60);gz++){
        var k=gx+","+gz;(buildingGrid[k]=buildingGrid[k]||[]).push(entry);
      }
    if(!customBuilding&&!pitched&&(maxx-minx)>14&&(maxz-minz)>12&&rnd()<0.6)
      roofProps.push([cx+(rnd()-0.5)*6,h,cz+(rnd()-0.5)*6,rnd()*3]);
    if(!customBuilding&&!pitched&&centerDetail&&(maxx-minx)>12&&(maxz-minz)>10){
      var roofRoll=hash01(bi*3.91+17);
      if(roofRoll<0.62){
        var rx2=cx+(hash01(bi*5.3)-0.5)*Math.min(7,maxx-minx-5);
        var rz2=cz+(hash01(bi*7.7)-0.5)*Math.min(7,maxz-minz-5);
        if(pointInPoly(rx2,rz2,pts))
          roofBoxes.push({x:rx2,z:rz2,y:h+0.55,ang:hash01(bi*9.1)*3.14});
      }
      if(roofRoll>0.42){
        var sx2=cx+(hash01(bi*11.3)-0.5)*Math.min(6,maxx-minx-6);
        var sz2=cz+(hash01(bi*13.9)-0.5)*Math.min(6,maxz-minz-6);
        if(pointInPoly(sx2,sz2,pts))
          solarPanels.push({x:sx2,z:sz2,y:h+0.42,ang:hash01(bi*15.7)*3.14});
      }
    }
  });
  var fp=facadePBR();
  var nightWinTex=createNightWindowTexture(quality==="low",registerQualityTexture);
  wallMaterial=new THREE.MeshStandardMaterial({
    vertexColors:true,map:fp.map,normalMap:fp.normalMap,
    normalScale:new THREE.Vector2(.42,.42),
    roughnessMap:fp.roughnessMap,roughness:1.0,metalness:0.14,
    emissive:new THREE.Color(0xffe0a3),emissiveMap:nightWinTex,emissiveIntensity:0,
    envMapIntensity:1.35});
  var wallMesh=walls.build(wallMaterial,true);
  scene.add(wallMesh);
  var roofMesh=roofs.build(new THREE.MeshStandardMaterial(
    {vertexColors:true,map:sandTexture(),normalMap:normalMapFromTex(sandTexture(),0.9,256),
     normalScale:new THREE.Vector2(0.7,0.7),roughness:0.95,metalness:0}),true);
  scene.add(roofMesh);
  if(tileRoofs.n){
    var trTex=tileRoofTexture();
    var trMesh=tileRoofs.build(new THREE.MeshStandardMaterial({
      vertexColors:true,map:trTex,normalMap:normalMapFromTex(trTex,2.2,512),
      normalScale:new THREE.Vector2(1.05,1.05),
      roughness:0.78,metalness:0.04,envMapIntensity:0.7,side:THREE.DoubleSide}),true);
    scene.add(trMesh);
  }
  if(eaves.n){
    var eaveMesh=eaves.build(new THREE.MeshStandardMaterial({
      vertexColors:true,roughness:0.88,metalness:0,side:THREE.DoubleSide}),true);
    scene.add(eaveMesh);
  }
  if(yards.n){
    var ygTex=grassTexture();
    var yardMesh=yards.build(stadiumClipMaterial(new THREE.MeshStandardMaterial({
      vertexColors:true,map:ygTex,
      normalMap:normalMapFromTex(ygTex,1.5,512),normalScale:new THREE.Vector2(0.75,0.75),
      roughness:0.92,metalness:0,envMapIntensity:0.52,side:THREE.DoubleSide})));
    yardMesh.receiveShadow=true;scene.add(yardMesh);
  }
  /* rooftop water tanks / AC units */
  var tankGeo=new THREE.CylinderGeometry(1.1,1.1,1.6,10);
  var tanks=new THREE.InstancedMesh(tankGeo,new THREE.MeshStandardMaterial({
    color:0xe8e2d2,roughness:0.62,metalness:0.12}),Math.max(1,roofProps.length));
  var dummy=new THREE.Object3D();
  roofProps.forEach(function(p,i){
    dummy.position.set(p[0],p[1]+0.8,p[2]);dummy.rotation.set(0,p[3],0);
    dummy.scale.set(1,1,1);dummy.updateMatrix();tanks.setMatrixAt(i,dummy.matrix);
  });
  tanks.castShadow=true;scene.add(tanks);

  /* Instanced centre-city facade detail: parapets, balconies with
     rails, AC units, entrances, roof plant and solar panels. Local
     -z is outward for the facade transforms collected above. */
  var detailGroup=new THREE.Group();
  function instancedDetail(geo,mat,list,place,colored){
    if(!list.length)return;
    var mesh=new THREE.InstancedMesh(geo,mat,list.length);
    var d=new THREE.Object3D();
    list.forEach(function(it,i){
      place(d,it);d.updateMatrix();mesh.setMatrixAt(i,d.matrix);
      if(colored)mesh.setColorAt(i,new THREE.Color(it.col||0xffffff));
    });
    mesh.castShadow=true;mesh.receiveShadow=true;
    detailGroup.add(mesh);
  }
  var concreteMat=new THREE.MeshStandardMaterial({
    color:0xffffff,roughness:0.9,metalness:0});
  var detailMat=new THREE.MeshStandardMaterial({
    vertexColors:true,roughness:0.72,metalness:0.18});
  instancedDetail(new THREE.BoxGeometry(1,0.42,0.26),concreteMat,parapets,
    function(d,it){
      d.position.set(it.x,it.y,it.z);d.rotation.set(0,-it.ang,0);
      d.scale.set(it.len,1,1);
    },true);
  var balconyParts=[
    {geo:new THREE.BoxGeometry(2.25,0.16,1.02),
     m:partMatrix(0,0,-0.51),color:0xe6dcc6},
    {geo:new THREE.BoxGeometry(2.25,0.07,0.07),
     m:partMatrix(0,0.78,-0.98),color:0x3c4650},
    {geo:new THREE.BoxGeometry(2.25,0.05,0.05),
     m:partMatrix(0,0.42,-0.98),color:0x59636c},
    {geo:new THREE.BoxGeometry(0.07,0.07,1.0),
     m:partMatrix(-1.09,0.78,-0.5),color:0x3c4650},
    {geo:new THREE.BoxGeometry(0.07,0.07,1.0),
     m:partMatrix(1.09,0.78,-0.5),color:0x3c4650}
  ];
  [-1.05,-0.7,-0.35,0,0.35,0.7,1.05].forEach(function(px){
    balconyParts.push({geo:new THREE.BoxGeometry(0.045,0.78,0.045),
      m:partMatrix(px,0.4,-0.98),color:0x46525c});
  });
  /* a planter + green spill on the rail */
  balconyParts.push(
    {geo:new THREE.BoxGeometry(1.5,0.18,0.2),
     m:partMatrix(0,0.66,-1.02),color:0xa85f3d},
    {geo:new THREE.IcosahedronGeometry(0.24,1),
     m:partMatrix(-0.45,0.84,-1.02,0,0,0,1.5,0.55,0.7),color:0x5f9a4c},
    {geo:new THREE.IcosahedronGeometry(0.22,1),
     m:partMatrix(0.42,0.84,-1.02,0,0,0,1.5,0.55,0.7),color:0x74ad55});
  instancedDetail(mergeParts(balconyParts),detailMat,balconies,
    function(d,it){
      d.position.set(it.x,it.y,it.z);d.rotation.set(0,Math.PI-it.ang,0);
      d.scale.set(1,1,1);
    });
  var acGeo=mergeParts([
    {geo:new THREE.BoxGeometry(0.78,0.56,0.3),
     m:partMatrix(0,0,0),color:0xe4e0d4},
    {geo:new THREE.CylinderGeometry(0.19,0.19,0.035,18),
     m:partMatrix(0,0,-0.165,Math.PI/2,0,0),color:0x8a929c},
    {geo:new THREE.BoxGeometry(0.62,0.05,0.035),
     m:partMatrix(0,0.2,-0.165),color:0x6a7078}
  ]);
  instancedDetail(acGeo,detailMat,acUnits,function(d,it){
    d.position.set(it.x,it.y,it.z);d.rotation.set(0,Math.PI-it.ang,0);
    d.scale.set(1,1,1);
  });
  var doorGeo=mergeParts([
    {geo:new THREE.BoxGeometry(1.55,2.44,0.14),
     m:partMatrix(0,0,0),color:0x2e4a52},
    {geo:new THREE.BoxGeometry(0.62,1.7,0.16),
     m:partMatrix(-0.36,0.18,-0.01),color:0x9fc4d8},
    {geo:new THREE.BoxGeometry(0.62,1.7,0.16),
     m:partMatrix(0.36,0.18,-0.01),color:0x7fa8c0},
    {geo:new THREE.BoxGeometry(1.7,0.12,0.2),
     m:partMatrix(0,1.28,-0.02),color:0xe8762c}
  ]);
  instancedDetail(doorGeo,detailMat,doors,function(d,it){
    d.position.set(it.x,it.y,it.z);d.rotation.set(0,Math.PI-it.ang,0);
    d.scale.set(1,1,1);
  });
  var canopyGeo=mergeParts([
    {geo:new THREE.BoxGeometry(2.9,0.14,1.25),
     m:partMatrix(0,0,0),color:0x37555f},
    {geo:new THREE.BoxGeometry(2.9,0.2,0.08),
     m:partMatrix(0,-0.08,-0.62),color:0xe8762c},
    {geo:new THREE.CylinderGeometry(0.045,0.045,2.62,8),
     m:partMatrix(-1.32,-1.34,-0.52),color:0x59636c},
    {geo:new THREE.CylinderGeometry(0.045,0.045,2.62,8),
     m:partMatrix(1.32,-1.34,-0.52),color:0x59636c}
  ]);
  instancedDetail(canopyGeo,detailMat,canopies,function(d,it){
    d.position.set(it.x,it.y,it.z);d.rotation.set(0,Math.PI-it.ang,0);
    d.scale.set(1,1,1);
  });
  var roofBoxGeo=mergeParts([
    {geo:new THREE.BoxGeometry(2.5,1.1,1.8),
     m:partMatrix(0,0,0),color:0xd8d2c4},
    {geo:new THREE.BoxGeometry(2.7,0.14,2.0),
     m:partMatrix(0,0.62,0),color:0xa8947a},
    {geo:new THREE.CylinderGeometry(0.34,0.34,0.7,12),
     m:partMatrix(0.75,0.95,0.35),color:0xc9ced4}
  ]);
  instancedDetail(roofBoxGeo,detailMat,roofBoxes,function(d,it){
    d.position.set(it.x,it.y,it.z);d.rotation.set(0,it.ang,0);
    d.scale.set(1,1,1);
  });
  var solarGeo=mergeParts([
    {geo:new THREE.BoxGeometry(3.4,0.09,2.1),
     m:partMatrix(0,0.28,0,0.34,0,0),color:0x24486e},
    {geo:new THREE.BoxGeometry(3.5,0.05,0.08),
     m:partMatrix(0,0.62,-0.98),color:0xc9ced4},
    {geo:new THREE.BoxGeometry(0.08,0.55,0.08),
     m:partMatrix(-1.45,-0.05,0.75),color:0x8a929c},
    {geo:new THREE.BoxGeometry(0.08,0.55,0.08),
     m:partMatrix(1.45,-0.05,0.75),color:0x8a929c}
  ]);
  instancedDetail(solarGeo,new THREE.MeshStandardMaterial({
    vertexColors:true,roughness:0.28,metalness:0.45}),solarPanels,
    function(d,it){
      d.position.set(it.x,it.y,it.z);d.rotation.set(0,it.ang,0);
      d.scale.set(1,1,1);
    });
  scene.add(registerQualityGroup(detailGroup,"med"));
})();

/* ================= trees, lamps, cars ================= */
/* merge simple geometries into one, baking a colour (or shading
   multiplier) per part into vertex colours — one instanced draw call
   per tree part type, however detailed the silhouette */
function mergeParts(parts){
  var pos=[],nor=[],col=[],uv=[],tmpC=new THREE.Color();
  parts.forEach(function(part){
    var g=part.geo.index?part.geo.toNonIndexed():part.geo;
    if(part.m)g.applyMatrix4(part.m);
    var pa=g.attributes.position,na=g.attributes.normal,
        ca=g.attributes.color,ua=g.attributes.uv;
    tmpC.set(part.color===undefined?0xffffff:part.color);
    for(var i=0;i<pa.count;i++){
      pos.push(pa.getX(i),pa.getY(i),pa.getZ(i));
      nor.push(na.getX(i),na.getY(i),na.getZ(i));
      if(ua)uv.push(ua.getX(i),ua.getY(i));else uv.push(0,0);
      if(ca)col.push(ca.getX(i)*tmpC.r,ca.getY(i)*tmpC.g,ca.getZ(i)*tmpC.b);
      else col.push(tmpC.r,tmpC.g,tmpC.b);
    }
  });
  var geo=new THREE.BufferGeometry();
  geo.setAttribute("position",new THREE.Float32BufferAttribute(pos,3));
  geo.setAttribute("normal",new THREE.Float32BufferAttribute(nor,3));
  geo.setAttribute("color",new THREE.Float32BufferAttribute(col,3));
  geo.setAttribute("uv",new THREE.Float32BufferAttribute(uv,2));
  return geo;
}
function partMatrix(x,y,z,rx,ry,rz,sx,sy,sz){
  return new THREE.Matrix4().compose(
    new THREE.Vector3(x,y,z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx||0,ry||0,rz||0)),
    new THREE.Vector3(sx===undefined?1:sx,sy===undefined?1:sy,sz===undefined?1:sz));
}
/* One drooping palm frond: a tapered, serrated strip with a raised
   centre rib. The detailed version has more segments and a stronger
   saw-tooth edge, so the crown reads as separate leaflets. */
function frondGeometry(detailed){
  var segs=detailed?8:4,len=detailed?3.85:3.5,pos=[],col=[],idx=[];
  var cDark=new THREE.Color(0x2f6d2e),cMid=new THREE.Color(0x4d8f3a),
      cTip=new THREE.Color(0x8fbf62),tmp=new THREE.Color();
  for(var i=0;i<=segs;i++){
    var t=i/segs,x=t*len;
    var y=Math.sin(t*1.85)*0.92-t*t*1.72; /* rise, then droop */
    var baseW=0.42*(1-t*0.84)*(0.45+0.55*Math.sin(Math.min(1,t*1.7)*Math.PI/2));
    var serrate=detailed?(i%2?0.58:1):1;
    var w=baseW*serrate;
    var sweep=detailed?0.16*(1-t):0.05;
    pos.push(x-sweep,y,-w, x,y+0.10,0, x-sweep,y,w);
    tmp.copy(cDark).lerp(cMid,Math.min(1,t*1.5)).lerp(cTip,Math.max(0,t-0.45));
    for(var k=0;k<3;k++){
      var shade=k===1?1.08:0.92;
      col.push(tmp.r*shade,tmp.g*shade,tmp.b*shade);
    }
    if(i<segs){
      var a=i*3;
      idx.push(a,a+3,a+1, a+1,a+3,a+4, a+1,a+4,a+2, a+2,a+4,a+5);
    }
  }
  var g=new THREE.BufferGeometry();
  g.setAttribute("position",new THREE.Float32BufferAttribute(pos,3));
  g.setAttribute("color",new THREE.Float32BufferAttribute(col,3));
  g.setIndex(idx);g.computeVertexNormals();
  return g;
}
/* ================= leafy foliage =================
   Crowns and bushes are built from alpha-cut "sprig cards": a
   painted cluster of small leaves (light tones — the instance colour
   supplies the green) on many randomly turned cards scattered
   through each crown puff, around a darker solid core so the crown
   never reads as see-through. Every card's normal points out from
   the crown centre, so the whole crown shades as one soft volume
   (sunlit top, cool underside) while the cut-out edges give a real
   leafy silhouette instead of faceted balls. Each card is emitted
   with both windings (shared vertices) so both faces keep the
   outward normal. */
var leafTexMemo=null,leafCardMatMemo=null,leafCoreMatMemo=null;
function leafSprigTexture(){
  if(leafTexMemo)return leafTexMemo;
  var S=1024,c=document.createElement("canvas");c.width=c.height=S;
  var g=c.getContext("2d"),rng=mulberry(9191);
  var tones=["#6d895a","#84a070","#9cb786","#b6ce9f","#cfe2b9","#e8f3d8"];
  function leaf(x,y,len,ang,tone){
    var w=len*(0.36+rng()*0.15);
    g.save();g.translate(x,y);g.rotate(ang);
    g.fillStyle=tone;g.beginPath();
    g.moveTo(0,-len);g.quadraticCurveTo(w,-len*0.18,0,len);
    g.quadraticCurveTo(-w,-len*0.18,0,-len);g.fill();
    /* subtle sunlit edge highlight on upper-left half of each leaf */
    g.fillStyle="rgba(255,255,235,0.14)";g.beginPath();
    g.moveTo(0,-len*0.92);g.quadraticCurveTo(-w*0.72,-len*0.18,0,len*0.85);
    g.lineTo(0,-len*0.92);g.fill();
    g.strokeStyle="rgba(54,74,42,0.42)";g.lineWidth=1.8;
    g.beginPath();g.moveTo(0,-len*0.86);g.lineTo(0,len*0.9);g.stroke();
    g.restore();
  }
  /* sub-clumps around the centre: back layers darker, front lighter */
  var clumps=[[S/2,S/2,S*0.21]];
  for(var k=0;k<13;k++){
    var a=rng()*Math.PI*2,r=S*(0.11+rng()*0.23);
    clumps.push([S/2+Math.cos(a)*r,S/2+Math.sin(a)*r,S*(0.085+rng()*0.075)]);
  }
  for(var layer=0;layer<tones.length;layer++){
    clumps.forEach(function(cl){
      var count=layer===0?28:20;
      for(var i=0;i<count;i++){
        var aa=rng()*Math.PI*2,rr=Math.sqrt(rng())*cl[2];
        var x=cl[0]+Math.cos(aa)*rr,y=cl[1]+Math.sin(aa)*rr;
        /* keep inside a soft round envelope */
        if(Math.hypot(x-S/2,y-S/2)>S*0.475)continue;
        leaf(x,y,S*(0.020+rng()*0.017),aa+Math.PI/2+(rng()-0.5)*0.92,
          tones[Math.min(tones.length-1,layer+(rng()<0.32?1:0))]);
      }
    });
  }
  var t=new THREE.CanvasTexture(c);
  t.colorSpace=THREE.SRGBColorSpace;
  leafTexMemo=sharpTexture(t);
  return leafTexMemo;
}
function leafCardMaterial(){
  if(leafCardMatMemo)return leafCardMatMemo;
  var m=new THREE.MeshStandardMaterial({vertexColors:true,
    map:leafSprigTexture(),alphaTest:0.42,alphaToCoverage:true,
    roughness:0.72,metalness:0,envMapIntensity:0.75});
  /* keep distant crowns full (mip alpha lift) + gentle real-time wind sway */
  m.onBeforeCompile=function(sh){
    sh.uniforms.uWindTime=windUniforms.uWindTime;
    sh.vertexShader=sh.vertexShader.replace("#include <common>",
      "#include <common>\nuniform float uWindTime;");
    sh.vertexShader=sh.vertexShader.replace("#include <begin_vertex>",
      "#include <begin_vertex>\n"+
      "{vec3 wOff=vec3(0.0);\n"+
      "#ifdef USE_INSTANCING\n"+
      "wOff=instanceMatrix[3].xyz;\n"+
      "#endif\n"+
      "float wPh=(wOff.x+transformed.x)*0.28+(wOff.z+transformed.z)*0.22;\n"+
      "float wAmp=clamp(transformed.y*0.013,0.008,0.062);\n"+
      "transformed.x+=sin(uWindTime*1.65+wPh)*wAmp;\n"+
      "transformed.z+=cos(uWindTime*1.32+wPh*1.19)*wAmp*0.72;}");
    sh.fragmentShader=sh.fragmentShader.replace("#include <alphatest_fragment>",
      "{vec2 lfx=dFdx(vMapUv*1024.0),lfy=dFdy(vMapUv*1024.0);"+
      "float lfl=max(0.0,0.5*log2(max(dot(lfx,lfx),dot(lfy,lfy))));"+
      "diffuseColor.a=min(1.0,diffuseColor.a*(1.0+lfl*0.3));}\n"+
      "#include <alphatest_fragment>");
  };
  leafCardMatMemo=m;
  return m;
}
function leafCoreMaterial(){
  if(!leafCoreMatMemo)leafCoreMatMemo=new THREE.MeshStandardMaterial({
    vertexColors:true,roughness:0.95,metalness:0});
  return leafCoreMatMemo;
}
/* puffs: [x,y,z,radius,ySquash]; cards per puff scale with radius */
function leafCrownGeometry(puffs,density,seed){
  var rng=mulberry(seed||31337);
  var pos=[],nor=[],col=[],uv=[],idx=[],n=0;
  var cx=0,cy=0,cz=0,top=-1e9,bot=1e9;
  puffs.forEach(function(p){
    cx+=p[0];cy+=p[1];cz+=p[2];
    top=Math.max(top,p[1]+p[3]*p[4]);bot=Math.min(bot,p[1]-p[3]*p[4]);
  });
  cx/=puffs.length;cy/=puffs.length;cz/=puffs.length;
  var e=new THREE.Euler(),q=new THREE.Quaternion(),v=new THREE.Vector3();
  var corners=[[-1,-1],[1,-1],[1,1],[-1,1]];
  puffs.forEach(function(p){
    var cards=Math.max(5,Math.round(p[3]*p[3]*density));
    for(var k=0;k<cards;k++){
      /* points biased toward the puff's shell */
      var u=rng()*2-1,th=rng()*Math.PI*2,s=Math.sqrt(1-u*u);
      var rr=p[3]*(0.35+0.62*Math.cbrt(rng()));
      var px=p[0]+s*Math.cos(th)*rr,py=p[1]+u*rr*p[4],pz=p[2]+s*Math.sin(th)*rr;
      var half=p[3]*(0.56+rng()*0.26);
      e.set((rng()-0.5)*2.4,rng()*Math.PI*2,(rng()-0.5)*2.4);q.setFromEuler(e);
      var nx=px-cx,ny=(py-cy)*1.25+p[3]*0.25,nz=pz-cz;
      var nl=Math.hypot(nx,ny,nz)||1;nx/=nl;ny/=nl;nz/=nl;
      var hT=clamp((py-bot)/Math.max(0.5,top-bot),0,1);
      var shell=clamp(rr/p[3],0,1);
      var shade=(0.5+0.52*hT)*(0.78+0.26*shell);
      var flip=rng()<0.5,rot=Math.floor(rng()*4);
      for(var ci=0;ci<4;ci++){
        var cn=corners[ci];
        v.set(cn[0]*half,cn[1]*half,0).applyQuaternion(q);
        pos.push(px+v.x,py+v.y,pz+v.z);nor.push(nx,ny,nz);
        col.push(shade,shade,shade);
        var cu=corners[(ci+rot)%4];
        uv.push(flip?(1-(cu[0]+1)/2):(cu[0]+1)/2,(cu[1]+1)/2);
      }
      idx.push(n,n+1,n+2,n,n+2,n+3, n,n+2,n+1,n,n+3,n+2);
      n+=4;
    }
  });
  var geo=new THREE.BufferGeometry();
  geo.setAttribute("position",new THREE.Float32BufferAttribute(pos,3));
  geo.setAttribute("normal",new THREE.Float32BufferAttribute(nor,3));
  geo.setAttribute("color",new THREE.Float32BufferAttribute(col,3));
  geo.setAttribute("uv",new THREE.Float32BufferAttribute(uv,2));
  geo.setIndex(idx);
  geo.computeBoundingSphere();
  return geo;
}
/* the dark inner mass the cards sit on */
function leafCoreGeometry(puffs,shrink,shade){
  return mergeParts(puffs.map(function(p,i){
    return {geo:new THREE.IcosahedronGeometry(p[3]*shrink,1),
      m:partMatrix(p[0],p[1],p[2],i*0.4,i*0.7,0,1,p[4],1),
      color:new THREE.Color(shade,shade,shade).getHex()};
  }));
}
var CROWN_PUFFS=[
  [0,4.05,0,2.0,0.85],[1.3,3.5,0.4,1.45,0.82],[-1.25,3.55,-0.35,1.4,0.82],
  [0.35,4.85,-0.5,1.35,0.85],[-0.45,3.35,1.05,1.25,0.8],
  [0.75,3.4,-1.05,1.2,0.8],[-0.8,4.5,0.65,1.15,0.85]];
var PINE_PUFFS=[
  [0,2.4,0,1.45,0.75],[0.65,2.7,0.45,1.05,0.78],[-0.62,2.75,-0.4,1.0,0.78],
  [0,3.65,0,1.22,0.82],[0.38,4.4,-0.32,0.92,0.88],[-0.35,4.55,0.3,0.88,0.88],
  [0,5.45,0,0.78,1.0],[0,6.35,0,0.52,1.15]];
var BUSH_PUFFS=[
  [0,0.55,0,0.8,0.75],[0.58,0.66,0.24,0.58,0.8],[-0.55,0.62,-0.22,0.55,0.8],
  [0.1,0.85,-0.35,0.48,0.8],[-0.2,0.78,0.42,0.44,0.8]];
var extraTreeMeshes=[];
function makeTrees(spots,canopyColor,palmP){
  function trunkGeometry(detailed){
    var parts=[
      {geo:new THREE.CylinderGeometry(0.16,0.30,1.15,9),
       m:partMatrix(0,0.57,0),color:0x9c7c5c},
      {geo:new THREE.CylinderGeometry(0.13,0.18,1.15,9),
       m:partMatrix(0.03,1.62,0,0,0,-0.035),color:0xa68666},
      {geo:new THREE.CylinderGeometry(0.09,0.14,0.95,8),
       m:partMatrix(0.08,2.52,0.02,0,0,-0.07),color:0x917252},
      {geo:new THREE.CylinderGeometry(0.055,0.105,1.55,7),
       m:partMatrix(0.48,3.0,0.12,0,0,-0.66),color:0xa48464},
      {geo:new THREE.CylinderGeometry(0.05,0.1,1.42,7),
       m:partMatrix(-0.44,2.94,-0.14,0.3,0,0.7),color:0x917252}
    ];
    if(detailed){
      parts.push(
        {geo:new THREE.CylinderGeometry(0.04,0.08,1.25,7),
         m:partMatrix(0.12,3.18,0.48,0.72,0,-0.18),color:0x9c7c5c},
        {geo:new THREE.CylinderGeometry(0.035,0.07,1.1,7),
         m:partMatrix(-0.08,3.12,-0.44,-0.68,0,0.22),color:0xa68666},
        {geo:new THREE.SphereGeometry(0.34,10,8),
         m:partMatrix(0,0.18,0,0,0,0,1.25,0.55,1.25),color:0x886a4c});
    }
    return mergeParts(parts);
  }
  function canopyGeometry(detailed){
    /* overlapping rounded crowns; vertex colours are light/shade
       multipliers and the instance colour supplies the green */
    var puffs=detailed?[
      [0,3.95,0,2.05,0.92,0xe4ecd4,1],
      [1.28,3.38,0.38,1.38,0.9,0xbccaa6,1],
      [-1.2,3.48,-0.34,1.34,0.9,0xb2c29c,1],
      [0.34,4.82,-0.52,1.28,0.92,0xf2f6e4,1],
      [-0.42,3.22,1.02,1.18,0.88,0xa7ba94,0],
      [0.72,3.3,-1.0,1.12,0.88,0xc7d4b2,0],
      [-0.78,4.42,0.62,1.05,0.9,0xdbe6c8,0]
    ]:[
      [0,3.75,0,2.0,0.88,0xd9e2cc,0],
      [1.18,3.2,0.35,1.32,0.9,0xb4c4a2,0],
      [-1.12,3.3,-0.3,1.28,0.9,0xa9bb96,0],
      [0.28,4.6,-0.5,1.22,0.9,0xeef3e0,0],
      [-0.35,3.05,0.95,1.12,0.88,0x9db18c,0]
    ];
    return mergeParts(puffs.map(function(b,i){
      return {geo:new THREE.IcosahedronGeometry(b[3],b[6]),
        m:partMatrix(b[0],b[1],b[2],i*0.37,i*0.71,i*0.19,1,b[4],1),
        color:b[5]};
    }));
  }
  function pineGeometry(detailed){
    var seg=detailed?12:8;
    return mergeParts([
      {geo:new THREE.ConeGeometry(1.62,2.7,seg,1,true),
       m:partMatrix(0,2.55,0),color:0xaebfa0},
      {geo:new THREE.ConeGeometry(1.28,2.45,seg,1,true),
       m:partMatrix(0,3.98,0),color:0xc4d4b2},
      {geo:new THREE.ConeGeometry(0.88,2.15,seg,1,true),
       m:partMatrix(0,5.35,0),color:0xdce8cc},
      {geo:new THREE.ConeGeometry(0.42,1.15,seg,1,true),
       m:partMatrix(0,6.45,0),color:0xeef3e0}
    ]);
  }
  function palmGeometry(detailed){
    var parts=[],lean=0,segments=detailed?6:4;
    for(var pi2=0;pi2<segments;pi2++){
      lean+=detailed?0.105:0.14;
      var segH=detailed?1.28:1.85;
      parts.push({
        geo:new THREE.CylinderGeometry(
          0.20-pi2*0.014,0.24-pi2*0.014,segH,9,1,true),
        m:partMatrix(lean*0.72,0.62+pi2*(segH-0.06),0,0,0,-0.085),
        color:pi2%2?0xa07c56:0x8a6c48});
      if(detailed){ /* ring scar between trunk segments */
        parts.push({geo:new THREE.TorusGeometry(0.205-pi2*0.014,0.018,6,12),
          m:partMatrix(lean*0.72+0.05,1.22+pi2*(segH-0.06),0,
            Math.PI/2,0,-0.085),color:0x755434});
      }
    }
    var crownX=lean*0.72+0.28,crownY=detailed?7.55:7.35;
    var frond=frondGeometry(detailed),fronds=detailed?16:9;
    for(var fi=0;fi<fronds;fi++){
      var tier=fi<fronds*0.58?0:1;
      var tint=0.88+((fi*37)%10)*0.025;
      var tintCol=new THREE.Color(tint,tint,tint).getHex();
      parts.push({geo:frond.clone(),
        m:partMatrix(crownX,crownY+tier*0.38,0,0,
          (fi/fronds)*Math.PI*2+tier*0.31+(fi%3)*0.045,
          tier?0.38:-0.08-(fi%4)*0.035),
        color:tintCol});
    }
    parts.push(
      {geo:new THREE.IcosahedronGeometry(0.32,1),
       m:partMatrix(crownX+0.26,crownY-0.44,0.2,0,0,0,1,1.38,1),
       color:0xd98a34},
      {geo:new THREE.IcosahedronGeometry(0.27,1),
       m:partMatrix(crownX-0.22,crownY-0.5,-0.22,0,0,0,1,1.38,1),
       color:0xc97a2c},
      {geo:new THREE.IcosahedronGeometry(0.34,1),
       m:partMatrix(crownX,crownY-0.18,0,0,0,0,1,0.72,1),
       color:0x6d5a34});
    return mergeParts(parts);
  }

  var n=Math.max(1,spots.length);
  function instancedPair(detailedGeo,simpleGeo,matDetailed,matSimple){
    var detailed=new THREE.InstancedMesh(detailedGeo,matDetailed,n);
    var simple=new THREE.InstancedMesh(simpleGeo,matSimple,n);
    detailed.castShadow=true;simple.castShadow=true;
    detailed.receiveShadow=true;simple.receiveShadow=true;
    registerQualityVariants(detailed,simple);
    return {detailed:detailed,simple:simple};
  }
  var barkTex=barkTexture();
  var trunkMat=new THREE.MeshStandardMaterial({
    vertexColors:true,map:barkTex,
    normalMap:normalMapFromTex(barkTex,2.2,512),normalScale:new THREE.Vector2(0.95,0.95),
    roughness:0.93,metalness:0,envMapIntensity:0.48});
  var leafMat=new THREE.MeshStandardMaterial({
    vertexColors:true,roughness:0.92,metalness:0});
  var leafFlatMat=new THREE.MeshStandardMaterial({
    vertexColors:true,roughness:0.94,metalness:0,flatShading:true});
  var palmMat=new THREE.MeshStandardMaterial({
    vertexColors:true,roughness:0.78,metalness:0,envMapIntensity:0.65,side:THREE.DoubleSide});
  palmMat.onBeforeCompile=function(sh){
    sh.uniforms.uWindTime=windUniforms.uWindTime;
    sh.vertexShader=sh.vertexShader.replace("#include <common>",
      "#include <common>\nuniform float uWindTime;");
    sh.vertexShader=sh.vertexShader.replace("#include <begin_vertex>",
      "#include <begin_vertex>\n"+
      "{vec3 wOff=vec3(0.0);\n"+
      "#ifdef USE_INSTANCING\n"+
      "wOff=instanceMatrix[3].xyz;\n"+
      "#endif\n"+
      "float pAmp=max(0.0,transformed.y-5.8)*0.035;\n"+
      "float pPh=wOff.x*0.18+wOff.z*0.15+transformed.x*0.4;\n"+
      "transformed.x+=sin(uWindTime*1.45+pPh)*pAmp;\n"+
      "transformed.z+=cos(uWindTime*1.15+pPh*1.2)*pAmp*0.75;}");
  };
  var trunks=instancedPair(trunkGeometry(true),trunkGeometry(false),
    trunkMat,trunkMat);
  var cans=instancedPair(leafCrownGeometry(CROWN_PUFFS,5.2,4711),
    canopyGeometry(false),leafCardMaterial(),leafFlatMat);
  /* small dark inner heart under the leaf cards (never pokes outside) */
  var canCores=new THREE.InstancedMesh(
    leafCoreGeometry(CROWN_PUFFS,0.34,0.38),leafCoreMaterial(),n);
  canCores.castShadow=true;canCores.receiveShadow=true;
  registerQualityVariants(canCores,null);
  var pines=instancedPair(leafCrownGeometry(PINE_PUFFS,6.2,8221),
    pineGeometry(false),leafCardMaterial(),leafFlatMat);
  var pineCores=new THREE.InstancedMesh(
    leafCoreGeometry(PINE_PUFFS,0.34,0.36),leafCoreMaterial(),n);
  pineCores.castShadow=true;pineCores.receiveShadow=true;
  registerQualityVariants(pineCores,null);
  var palms=instancedPair(palmGeometry(true),palmGeometry(false),
    palmMat,palmMat);
  var dummy=new THREE.Object3D(),col=new THREE.Color();
  var trunkCount=0,canCount=0,pineCount=0,palmCount=0;
  function setPair(pair,index,color){
    pair.detailed.setMatrixAt(index,dummy.matrix);
    pair.simple.setMatrixAt(index,dummy.matrix);
    if(color){
      pair.detailed.setColorAt(index,color);
      pair.simple.setColorAt(index,color);
    }
  }
  spots.forEach(function(sp){
    var sc=0.78+rnd()*0.78,rot=rnd()*6.3,sy=sc*(0.9+rnd()*0.42);
    /* palms line the main streets, as they do in Arad */
    var near=nearestRoad(sp[0],sp[1],1);
    var nearMain=near&&near.d<near.w/2+7.5;
    var roll=rnd();
    if(roll<(palmP||0)*(nearMain?1:0.14)){
      var ps=0.84+rnd()*0.42;
      dummy.position.set(sp[0],0,sp[1]);dummy.rotation.set(0,rot,0);
      dummy.scale.set(ps,ps*(0.92+rnd()*0.3),ps);dummy.updateMatrix();
      col.setHSL(0.29+(rnd()-0.5)*0.03,0.16,0.9+rnd()*0.1);
      setPair(palms,palmCount,col);palmCount++;
      return;
    }
    dummy.position.set(sp[0],0,sp[1]);dummy.rotation.set(0,rot,0);
    dummy.scale.set(sc,sy,sc);dummy.updateMatrix();
    setPair(trunks,trunkCount,null);trunkCount++;
    if(roll>0.86){
      col.set(0x3a6134).offsetHSL((rnd()-0.5)*0.03,0,(rnd()-0.5)*0.05);
      setPair(pines,pineCount,col);
      pineCores.setMatrixAt(pineCount,dummy.matrix);
      pineCores.setColorAt(pineCount,col);
      pineCount++;
    }else{
      /* natural Mediterranean tree palette: olive, ficus, carob & sunlit gold-green */
      var treeTones=[0x587838,0x67833c,0x496a30,0x74893e,0x5f7d3a,0x828e40];
      col.set(treeTones[canCount%treeTones.length])
        .offsetHSL((rnd()-0.5)*0.025,-0.02,(rnd()-0.5)*0.065);
      setPair(cans,canCount,col);
      canCores.setMatrixAt(canCount,dummy.matrix);
      canCores.setColorAt(canCount,col);
      canCount++;
    }
  });
  [[trunks,trunkCount],[cans,canCount],[pines,pineCount],[palms,palmCount]]
    .forEach(function(pair){
      pair[0].detailed.count=pair[1];
      pair[0].simple.count=pair[1];
    });
  canCores.count=canCount;
  pineCores.count=pineCount;
  var grp=new THREE.Group();
  grp.add(canCores);grp.add(pineCores);
  [trunks,cans,pines,palms].forEach(function(pair){
    grp.add(pair.detailed);grp.add(pair.simple);
  });
  scene.add(grp);return grp;
}
var osmTreeSpots=[],treeCollisionSpots=[];
for(var ti=0;ti<D.tree.length;ti+=2){
  if(inStadiumRect(D.tree[ti],D.tree[ti+1],3))continue; /* no trees in the bowl */
  if(landmarkClearing(D.tree[ti],D.tree[ti+1]))continue; /* modelled plazas */
  /* some mapped trees sit on the drawn asphalt (median trees on a
     wide single-ribbon road, mapping drift): move the trunk to the
     verge/sidewalk edge, never leave it in the carriageway */
  var treeSpot=offRoadSpot(D.tree[ti],D.tree[ti+1],0.85);
  if(!treeSpot)continue;
  osmTreeSpots.push(treeSpot);
  treeCollisionSpots.push([treeSpot[0],treeSpot[1],0]);
}
makeTrees(osmTreeSpots,0x4f8a3e,0.55);
/* extra trees scattered in parks (quality-dependent) */
(function(){
  var spots=[],guard=0;
  while(spots.length<650&&guard++<9000&&parkPolys.length){
    var poly=parkPolys[Math.floor(rnd()*parkPolys.length)];
    var minx=1e9,minz=1e9,maxx=-1e9,maxz=-1e9;
    poly.forEach(function(p){minx=Math.min(minx,p[0]);maxx=Math.max(maxx,p[0]);minz=Math.min(minz,p[1]);maxz=Math.max(maxz,p[1])});
    var x=minx+rnd()*(maxx-minx),z=minz+rnd()*(maxz-minz);
    if(pointInPoly(x,z,poly)&&!inStadiumRect(x,z,4)&&!landmarkClearing(x,z)){
      /* park polygons run up to (and sometimes over) the street:
         keep scattered trunks off the asphalt */
      var parkSpot=offRoadSpot(x,z,1.0);
      if(parkSpot)spots.push(parkSpot);
    }
  }
  spots.forEach(function(sp){treeCollisionSpots.push([sp[0],sp[1],1])});
  extraTreeMeshes.push(makeTrees(spots,0x5c9a48,0.2));
})();
/* ================= tree collision & jump obstacles =================
   Trees are solid: the trunk pushes the rider out and slides them
   around it, like buildings. Obstacles (cone lines, striped barriers,
   crates and ramps) sit on residential streets and paths so the jump
   button matters: clear one in the air for bonus points, hit one and
   you slow down (cones get knocked over). */
var treeGrid=Object.groupBy(treeCollisionSpots,function(sp){
  return Math.floor(sp[0]/24)+","+Math.floor(sp[1]/24);
});
function slideVelocity(nx,nz){
  var vx=Math.cos(player.heading)*player.speed;
  var vz=Math.sin(player.heading)*player.speed;
  var vn=vx*nx+vz*nz;
  if(vn>=0)return;
  if(-vn>4.5)playThud();
  var tx=vx-vn*nx,tz=vz-vn*nz,tSpeed=Math.hypot(tx,tz);
  if(tSpeed>0.6&&player.speed>0.6){
    var target=Math.atan2(tz,tx);
    var diff=Math.atan2(Math.sin(target-player.heading),Math.cos(target-player.heading));
    player.heading+=diff*0.6;
    player.speed=Math.max(tSpeed*0.92,player.speed*0.3);
  }else player.speed*=0.2;
}
function collideTrees(){
  if(player.y-player.ground>2.4)return; /* sailed over the canopy */
  var gx=Math.floor(player.x/24),gz=Math.floor(player.z/24);
  for(var i=-1;i<=1;i++)for(var j=-1;j<=1;j++){
    var cell=treeGrid[(gx+i)+","+(gz+j)];if(!cell)continue;
    for(var k=0;k<cell.length;k++){
      var sp=cell[k];
      if(sp[2]&&quality==="low")continue; /* extra trees / furniture hidden on low */
      var dx=player.x-sp[0],dz=player.z-sp[1],d=Math.hypot(dx,dz),R=0.66;
      if(d>=R)continue;
      if(d<0.001){dx=-Math.cos(player.heading);dz=-Math.sin(player.heading);d=1}
      var nx=dx/d,nz=dz/d;
      player.x=sp[0]+nx*R;player.z=sp[1]+nz*R;
      slideVelocity(nx,nz);
    }
  }
}

var obstacles=[],obstacleGrid={},coneParts=null,lastObstacleToast=0;
function stripedTexture(c1,c2){
  var ss=texScale(128,128);
  var c=document.createElement("canvas");c.width=c.height=Math.round(128*ss);
  var g=c.getContext("2d");g.scale(ss,ss);
  g.fillStyle=c1;g.fillRect(0,0,128,128);
  g.fillStyle=c2;
  for(var i=-2;i<6;i++){
    g.save();g.translate(i*32,0);g.rotate(0.6);g.fillRect(0,-40,16,220);g.restore();
  }
  var t=new THREE.CanvasTexture(c);
  t.wrapS=t.wrapT=THREE.RepeatWrapping;t.colorSpace=THREE.SRGBColorSpace;
  return sharpTexture(t);
}
function crateTexture(){
  var ss=texScale(128,128);
  var c=document.createElement("canvas");c.width=c.height=Math.round(128*ss);
  var g=c.getContext("2d");g.scale(ss,ss);
  g.fillStyle="#b98a5a";g.fillRect(0,0,128,128);
  g.strokeStyle="#7d5a34";g.lineWidth=10;g.strokeRect(5,5,118,118);
  g.lineWidth=7;
  g.beginPath();g.moveTo(8,8);g.lineTo(120,120);g.moveTo(120,8);g.lineTo(8,120);g.stroke();
  g.strokeStyle="rgba(125,90,52,0.5)";g.lineWidth=2;
  for(var y=32;y<128;y+=32){g.beginPath();g.moveTo(0,y);g.lineTo(128,y);g.stroke()}
  var t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;
  return sharpTexture(t);
}
(function buildObstacles(){
  function insideBuilding(x,z){
    var cell=buildingGrid[Math.floor(x/60)+","+Math.floor(z/60)];
    if(!cell)return false;
    for(var i=0;i<cell.length;i++){
      var b=cell[i];
      if(x>=b.minx&&x<=b.maxx&&z>=b.minz&&z<=b.maxz&&pointInPoly(x,z,b.pts))return true;
    }
    return false;
  }
  function nearTree(x,z){
    var gx=Math.floor(x/24),gz=Math.floor(z/24);
    for(var i=-1;i<=1;i++)for(var j=-1;j<=1;j++){
      var cell=treeGrid[(gx+i)+","+(gz+j)];if(!cell)continue;
      for(var k=0;k<cell.length;k++)
        if(dist2(x,z,cell[k][0],cell[k][1])<2.4*2.4)return true;
    }
    return false;
  }
  function nearPoi(x,z){
    for(var i=0;i<D.poi.length;i++)
      if(dist2(x,z,D.poi[i][2],D.poi[i][3])<34*34)return true;
    /* keep jump obstacles off the bus-station roundabout */
    if(dist2(x,z,-301,372)<42*42)return true;
    if(landmarkClearing(x,z))return true;
    if(dist2(x,z,-591,558)<52*52)return true; /* Gan HaHamisha */
    return false;
  }
  var placed=[],types=["cones","barrier","crate","ramp","cones","crate","barrier","cones","ramp","crate"];
  var typeIdx=0;
  for(var si=0;si<roadSegments.length&&placed.length<120;si++){
    var seg=roadSegments[(si*37)%roadSegments.length];
    if(seg[4]!==2&&seg[4]!==4&&seg[4]!==5)continue;
    var len=Math.hypot(seg[2]-seg[0],seg[3]-seg[1]);
    if(len<24)continue;
    var ang=Math.atan2(seg[3]-seg[1],seg[2]-seg[0]);
    var t=0.35+((si*53)%30)/100;
    var off=seg[4]===2?((si%3)-1)*seg[5]*0.16:0;
    var x=seg[0]+(seg[2]-seg[0])*t-Math.sin(ang)*off;
    var z=seg[1]+(seg[3]-seg[1])*t+Math.cos(ang)*off;
    var tooClose=false;
    for(var pi=0;pi<placed.length;pi++)
      if(dist2(x,z,placed[pi][0],placed[pi][1])<62*62){tooClose=true;break}
    if(tooClose||nearPoi(x,z)||insideBuilding(x,z)||nearTree(x,z))continue;
    var type=types[typeIdx++%types.length];
    placed.push([x,z]);
    if(type==="cones"){
      for(var ci=-1;ci<=1;ci++)
        obstacles.push({type:"cone",x:x-Math.sin(ang)*ci*1.2,z:z+Math.cos(ang)*ci*1.2,
          ang:ang,r:0.36,h:0.62,coolUntil:0,knocked:false});
    }else if(type==="barrier"){
      obstacles.push({type:"barrier",x:x,z:z,ang:ang,r:1.08,h:0.82,coolUntil:0,knocked:false});
    }else if(type==="crate"){
      obstacles.push({type:"crate",x:x,z:z,ang:ang,r:0.7,h:0.95,coolUntil:0,knocked:false});
    }else{
      obstacles.push({type:"ramp",x:x,z:z,ang:ang,r:1.15,h:0.78,coolUntil:0,knocked:false});
    }
  }
  obstacles.forEach(function(o){
    var k=Math.floor(o.x/24)+","+Math.floor(o.z/24);
    (obstacleGrid[k]=obstacleGrid[k]||[]).push(o);
  });
  var dummy=new THREE.Object3D();
  function instanced(geo,mat,list,place){
    var mesh=new THREE.InstancedMesh(geo,mat,Math.max(1,list.length));
    list.forEach(function(o,i){place(o,i,dummy);dummy.updateMatrix();mesh.setMatrixAt(i,dummy.matrix)});
    mesh.count=list.length;mesh.castShadow=true;mesh.receiveShadow=true;
    scene.add(mesh);return mesh;
  }
  var cones=obstacles.filter(function(o){return o.type==="cone"});
  cones.forEach(function(o,i){o.instance=i});
  var coneGeo=new THREE.ConeGeometry(0.34,0.62,16);coneGeo.translate(0,0.31,0);
  var bandGeo=new THREE.CylinderGeometry(0.2,0.26,0.17,16);bandGeo.translate(0,0.34,0);
  var baseGeo=new THREE.BoxGeometry(0.56,0.06,0.56);baseGeo.translate(0,0.03,0);
  function conePlace(o,i,d){
    d.position.set(o.x,0,o.z);d.rotation.set(0,-o.ang,0);d.scale.set(1,1,1);
  }
  coneParts={
    cone:instanced(coneGeo,new THREE.MeshStandardMaterial({color:0xe85d1e,roughness:0.55}),cones,conePlace),
    band:instanced(bandGeo,new THREE.MeshStandardMaterial({color:0xf5f2e6,roughness:0.5}),cones,conePlace),
    base:instanced(baseGeo,new THREE.MeshStandardMaterial({color:0xc24e18,roughness:0.7}),cones,conePlace)
  };
  var barriers=obstacles.filter(function(o){return o.type==="barrier"});
  var plankGeo=new THREE.BoxGeometry(2.6,0.34,0.09);plankGeo.translate(0,0.66,0);
  instanced(plankGeo,new THREE.MeshStandardMaterial({map:stripedTexture("#f5f2e6","#d94f2a"),roughness:0.6}),
    barriers,function(o,i,d){d.position.set(o.x,0,o.z);d.rotation.set(0,-(o.ang+Math.PI/2),0);d.scale.set(1,1,1)});
  var legGeo=new THREE.BoxGeometry(0.1,0.66,0.55);legGeo.translate(0,0.33,0);
  var legList=[];
  barriers.forEach(function(o){legList.push({o:o,s:-1.1});legList.push({o:o,s:1.1})});
  instanced(legGeo,new THREE.MeshStandardMaterial({color:0x4a5058,roughness:0.5,metalness:0.5}),
    legList,function(e,i,d){
      d.position.set(e.o.x-Math.sin(e.o.ang)*e.s,0,e.o.z+Math.cos(e.o.ang)*e.s);
      d.rotation.set(0,-(e.o.ang+Math.PI/2),0);d.scale.set(1,1,1);
    });
  var crates=obstacles.filter(function(o){return o.type==="crate"});
  var crateGeo=new THREE.BoxGeometry(0.98,0.98,0.98);crateGeo.translate(0,0.49,0);
  instanced(crateGeo,new THREE.MeshStandardMaterial({map:crateTexture(),roughness:0.8}),
    crates,function(o,i,d){d.position.set(o.x,0,o.z);d.rotation.set(0,-o.ang+0.4,0);d.scale.set(1,1,1)});
  /* wedge ramp: low edge at local -x, high lip at +x (road direction) */
  var ramps=obstacles.filter(function(o){return o.type==="ramp"});
  var wedge=new THREE.BufferGeometry();
  var A=[-1.1,0,-0.8],Bp=[1.1,0,-0.8],C=[1.1,0.78,-0.8],
      Dp=[-1.1,0,0.8],E=[1.1,0,0.8],F=[1.1,0.78,0.8];
  var tris=[A,C,F, A,F,Dp, Bp,E,F, Bp,F,C, A,Bp,C, Dp,F,E];
  var posArr=[],uvArr=[];
  tris.forEach(function(v){posArr.push(v[0],v[1],v[2]);uvArr.push((v[0]+1.1)/2.2,(v[2]+0.8)/1.6)});
  wedge.setAttribute("position",new THREE.Float32BufferAttribute(posArr,3));
  wedge.setAttribute("uv",new THREE.Float32BufferAttribute(uvArr,2));
  wedge.computeVertexNormals();
  instanced(wedge,new THREE.MeshStandardMaterial({map:stripedTexture("#f2b544","#2b2f36"),roughness:0.65,side:THREE.DoubleSide}),
    ramps,function(o,i,d){d.position.set(o.x,0,o.z);d.rotation.set(0,-o.ang,0);d.scale.set(1,1,1)});
})();
function knockCone(o){
  if(o.knocked||!coneParts)return;
  o.knocked=true;
  var dummy=new THREE.Object3D();
  dummy.position.set(o.x+Math.cos(player.heading)*0.35,0.1,o.z+Math.sin(player.heading)*0.35);
  dummy.rotation.set(Math.PI/2.15,-o.ang,0);dummy.scale.set(1,1,1);dummy.updateMatrix();
  [coneParts.cone,coneParts.band,coneParts.base].forEach(function(m){
    m.setMatrixAt(o.instance,dummy.matrix);m.instanceMatrix.needsUpdate=true;
  });
}
function obstacleBonus(o,pts,label){
  var now=performance.now();
  if(now<o.coolUntil)return;
  o.coolUntil=now+25000;
  score+=pts;updateScore();queueDiscovery(pts);
  tone(990,0.3,0,"triangle",0.12);tone(1320,0.35,0.09,"triangle",0.1);
  if(now-lastObstacleToast>3500){
    lastObstacleToast=now;
    toast(label,"+"+pts+" נקודות בונוס");
  }
  if(particleFX)particleFX.emitCelebration(player.x,player.y,player.z,22);
}
function collideObstacles(){
  var gx=Math.floor(player.x/24),gz=Math.floor(player.z/24);
  for(var i=-1;i<=1;i++)for(var j=-1;j<=1;j++){
    var cell=obstacleGrid[(gx+i)+","+(gz+j)];if(!cell)continue;
    for(var k=0;k<cell.length;k++){
      var o=cell[k];
      if(o.knocked)continue;
      var dx=player.x-o.x,dz=player.z-o.z,d=Math.hypot(dx,dz);
      if(d>o.r+0.9)continue;
      if(o.type==="ramp"){
        var dot=(Math.cos(player.heading)*Math.cos(o.ang)+
                 Math.sin(player.heading)*Math.sin(o.ang))*Math.sign(player.speed||1);
        if(player.y<=0.03&&d<1.3&&Math.abs(player.speed)>2.5&&dot>0.25){
          player.vy=3.8+Math.abs(player.speed)*0.34;player.y=0.06;player.air=true;
          obstacleBonus(o,10,"רמפה! 🚀");
        }else if(player.y<o.h-0.14&&d<o.r+0.45&&(Math.abs(player.speed)<=2.5||dot<-0.15)){
          if(d<0.001){dx=-Math.cos(player.heading);dz=-Math.sin(player.heading);d=1}
          var rnx=dx/d,rnz=dz/d;
          player.x=o.x+rnx*(o.r+0.45);player.z=o.z+rnz*(o.r+0.45);
          slideVelocity(rnx,rnz);
        }
        continue;
      }
      if(player.y>=o.h-0.14){
        if(d<o.r+0.45)obstacleBonus(o,15,"קפצתם מעל מכשול! ⤒");
        continue;
      }
      if(d<o.r+0.5){
        if(d<0.001){dx=-Math.cos(player.heading);dz=-Math.sin(player.heading);d=1}
        var nx=dx/d,nz=dz/d;
        player.x=o.x+nx*(o.r+0.5);player.z=o.z+nz*(o.r+0.5);
        if(o.type==="cone"){
          knockCone(o);
          player.speed*=0.72;
          tone(180,0.18,0,"triangle",0.1);
        }else slideVelocity(nx,nz);
      }
    }
  }
}
/* playground props: colourful blocks in playgrounds */
(function(){
  var spots=[];
  D.a.forEach(function(a){
    if(a[0]!==1)return;
    var pts=polyPts(a,1),cx=0,cz=0;
    pts.forEach(function(p){cx+=p[0];cz+=p[1]});
    spots.push([cx/pts.length,cz/pts.length]);
  });
  var geo=new THREE.BoxGeometry(2.6,1.8,2.2);geo.translate(0,0.9,0);
  var mesh=new THREE.InstancedMesh(geo,new THREE.MeshStandardMaterial({
    color:0xffffff,roughness:0.52,metalness:0.08,envMapIntensity:0.65}),Math.max(1,spots.length));
  var dummy=new THREE.Object3D(),cols=[0xe8762c,0x2ea39a,0xd94f6a,0xf2b544,0x5b8dd9];
  spots.forEach(function(s,i){
    dummy.position.set(s[0],0,s[1]);dummy.rotation.set(0,rnd()*3,0);dummy.scale.set(1,1,1);
    dummy.updateMatrix();mesh.setMatrixAt(i,dummy.matrix);
    mesh.setColorAt(i,new THREE.Color(cols[i%cols.length]));
  });
  mesh.castShadow=true;scene.add(mesh);
})();
/* street lamps: tapered pole, curved arm reaching over the road,
   rounded head with a warm lens; instanced frame + lens */
var lampGroup;
(function(){
  var spots=lampSpots.filter(function(s){return !inStadiumRect(s[0],s[1],1)}).slice(0,1400);
  var frameGeo=mergeParts([
    {geo:new THREE.CylinderGeometry(0.20,0.28,0.55,12),
     m:partMatrix(0,0.27,0),color:0x4a5058},
    {geo:new THREE.CylinderGeometry(0.065,0.11,5.7,10),
     m:partMatrix(0,3.1,0),color:0x5a6068},
    {geo:new THREE.CylinderGeometry(0.05,0.065,1.25,8),
     m:partMatrix(0.42,6.08,0,0,0,-1.08),color:0x5a6068},
    {geo:new THREE.CylinderGeometry(0.042,0.05,1.15,8),
     m:partMatrix(1.12,6.38,0,0,0,-1.42),color:0x646c74},
    {geo:new THREE.SphereGeometry(0.5,16,10),
     m:partMatrix(1.78,6.42,0,0,0,0,1.45,0.30,0.62),color:0x343b43},
    {geo:new THREE.BoxGeometry(0.34,0.62,0.10),
     m:partMatrix(0,1.25,0.13),color:0x3c4249}
  ]);
  var lensGeo=mergeParts([
    {geo:new THREE.SphereGeometry(0.5,16,10),
     m:partMatrix(1.78,6.34,0,0,0,0,1.28,0.18,0.5),color:0xfff0bd}
  ]);
  var frames=new THREE.InstancedMesh(frameGeo,
    new THREE.MeshStandardMaterial({vertexColors:true,
      roughness:0.48,metalness:0.55}),Math.max(1,spots.length));
  lampLensMat=new THREE.MeshStandardMaterial({vertexColors:true,
    emissive:0xffdf8a,emissiveIntensity:0.55,roughness:0.35});
  var lenses=new THREE.InstancedMesh(lensGeo,
    lampLensMat,
    Math.max(1,spots.length));
  var dummy=new THREE.Object3D();
  var haloSpots=[];
  spots.forEach(function(s,i){
    var near=nearestRoad(s[0],s[1],2);
    var ang=near?Math.atan2(near.z-s[1],near.x-s[0]):s[2];
    dummy.position.set(s[0],0,s[1]);dummy.rotation.set(0,-ang,0);
    dummy.scale.set(1,1,1);dummy.updateMatrix();
    frames.setMatrixAt(i,dummy.matrix);lenses.setMatrixAt(i,dummy.matrix);
    /* place glow halo & road light pool at the actual luminaire lens (+1.78m along the arm) */
    haloSpots.push([s[0]+Math.cos(ang)*1.78,s[1]+Math.sin(ang)*1.78,ang]);
  });
  frames.count=spots.length;lenses.count=spots.length;
  frames.castShadow=true;
  lampGroup=new THREE.Group();lampGroup.add(frames);lampGroup.add(lenses);
  scene.add(lampGroup);
  lampHaloPool=createLampHalos(haloSpots);
  scene.add(lampHaloPool.group);
})();
/* parked cars: one detailed instanced model (rounded extruded body,
   glass cabin, wheels with hubcaps, lights, mirrors) — the body mesh
   carries the per-car colour, the trim mesh is shared vertex colour */
var carGroup;
(function(){
  var spots=carSpots.filter(function(s){
    return !inStadiumRect(s[0],s[1],3)&&!landmarkClearing(s[0],s[1])&&
      roadClearance(s[0],s[1]).c>-1.15;
  }).slice(0,420);
  function profile(pts,depth){
    var shape=new THREE.Shape();
    pts.forEach(function(p,i){i?shape.lineTo(p[0],p[1]):shape.moveTo(p[0],p[1])});
    shape.closePath();
    var geo=new THREE.ExtrudeGeometry(shape,{depth:depth,bevelEnabled:true,
      bevelThickness:0.075,bevelSize:0.075,bevelSegments:3,steps:1,
      curveSegments:6});
    geo.translate(0,0,-depth/2);
    return geo;
  }
  var bodyGeo=profile([[-2.02,0.30],[-2.10,0.52],[-2.08,0.72],
    [-1.92,0.88],[-1.55,0.95],[-0.7,0.98],[0.55,0.97],[1.35,0.92],
    [1.82,0.82],[2.06,0.64],[2.12,0.44],[2.02,0.30]],1.62);
  var glassParts=[
    {geo:profile([[-1.28,0.90],[-1.12,1.24],[-0.88,1.42],[-0.45,1.48],
      [0.34,1.48],[0.68,1.34],[0.94,1.08],[1.10,0.90]],1.4),
     m:partMatrix(0,0,0),color:0x142432}];
  var trimParts=[
    {geo:new THREE.SphereGeometry(0.5,18,12),
     m:partMatrix(-0.16,1.485,0,0,0,0,2.45,0.15,1.42),color:0x3a4149}];
  [-1,1].forEach(function(sd){
    trimParts.push(
      {geo:new THREE.BoxGeometry(0.07,0.13,0.2),
       m:partMatrix(0.92,1.12,sd*0.88),color:0x2c3038},
      {geo:new THREE.SphereGeometry(0.1,10,8),
       m:partMatrix(2.02,0.68,sd*0.56,0,0,0,0.55,0.72,1.3),color:0xfff3c4},
      {geo:new THREE.BoxGeometry(0.05,0.13,0.42),
       m:partMatrix(-2.1,0.72,sd*0.54),color:0xd93a2e},
      {geo:new THREE.BoxGeometry(2.9,0.06,0.03),
       m:partMatrix(-0.1,0.52,sd*0.845),color:0x2c3038},
      {geo:new THREE.BoxGeometry(0.025,0.5,0.025),
       m:partMatrix(0.58,0.66,sd*0.855),color:0x2c3038},
      {geo:new THREE.BoxGeometry(0.025,0.5,0.025),
       m:partMatrix(-0.62,0.66,sd*0.855),color:0x2c3038},
      {geo:new THREE.BoxGeometry(0.22,0.035,0.035),
       m:partMatrix(0.28,0.82,sd*0.86),color:0x22262c},
      {geo:new THREE.BoxGeometry(0.22,0.035,0.035),
       m:partMatrix(-0.92,0.82,sd*0.86),color:0x22262c},
      {geo:new THREE.BoxGeometry(0.045,0.52,0.045),
       m:partMatrix(-0.08,1.18,sd*0.72),color:0x2c3038});
    [1.32,-1.32].forEach(function(wx){
      trimParts.push(
        {geo:new THREE.CylinderGeometry(0.345,0.345,0.24,18),
         m:partMatrix(wx,0.345,sd*0.74,Math.PI/2,0,0),color:0x1c1e22},
        {geo:new THREE.CylinderGeometry(0.19,0.19,0.255,14),
         m:partMatrix(wx,0.345,sd*0.74,Math.PI/2,0,0),color:0xc9ced4},
        {geo:new THREE.CylinderGeometry(0.44,0.44,0.05,20),
         m:partMatrix(wx,0.37,sd*0.8,Math.PI/2,0,0),color:0x14161a});
      for(var spoke=0;spoke<5;spoke++)
        trimParts.push({geo:new THREE.BoxGeometry(0.075,0.34,0.265),
          m:partMatrix(wx,0.345,sd*0.74,0,0,spoke*Math.PI/5),
          color:0x9aa2aa});
    });
  });
  trimParts.push(
    {geo:new THREE.BoxGeometry(0.06,0.2,0.95),
     m:partMatrix(2.1,0.6,0),color:0x1c1e22},
    {geo:new THREE.BoxGeometry(0.04,0.16,0.52),
     m:partMatrix(-2.13,0.5,0),color:0xf2d13c},
    {geo:new THREE.BoxGeometry(0.04,0.16,0.52),
     m:partMatrix(2.14,0.42,0),color:0xf7f4ea},
    {geo:new THREE.CylinderGeometry(0.045,0.045,0.2,10),
     m:partMatrix(-2.12,0.24,0.55,0,0,Math.PI/2),color:0x8a929c});
  [-0.28,-0.14,0,0.14,0.28].forEach(function(gz){
    trimParts.push({geo:new THREE.BoxGeometry(0.035,0.16,0.045),
      m:partMatrix(2.14,0.6,gz),color:0xc9ced4});
  });
  var bodies=new THREE.InstancedMesh(bodyGeo,
    new THREE.MeshPhysicalMaterial({color:0xffffff,roughness:0.20,
      metalness:0.24,clearcoat:0.95,clearcoatRoughness:0.08,
      envMapIntensity:1.15}),
    Math.max(1,spots.length));
  var glass=new THREE.InstancedMesh(mergeParts(glassParts),
    new THREE.MeshPhysicalMaterial({vertexColors:true,roughness:0.05,
      metalness:0.12,clearcoat:1.0,clearcoatRoughness:0.04,
      envMapIntensity:1.65}),
    Math.max(1,spots.length));
  var trim=new THREE.InstancedMesh(mergeParts(trimParts),
    new THREE.MeshStandardMaterial({vertexColors:true,roughness:0.46,
      metalness:0.38,envMapIntensity:0.92}),
    Math.max(1,spots.length));
  var pShadeGeo=new THREE.PlaneGeometry(4.7,2.15);pShadeGeo.rotateX(-Math.PI/2);
  var pShadeMat=new THREE.MeshBasicMaterial({map:shadeTexture(),transparent:true,
    opacity:0.44,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1});
  var pShades=new THREE.InstancedMesh(pShadeGeo,pShadeMat,Math.max(1,spots.length));
  pShades.renderOrder=2;
  var cols=[0xf0f0ee,0xc8ccd0,0x8a929c,0x3c4a5c,0x7a2e2e,0x2e5a7a,0xd8d2c4,0x22262c,0xb8a888];
  var dummy=new THREE.Object3D();
  spots.forEach(function(s,i){
    dummy.position.set(s[0],0.08,s[1]);dummy.rotation.set(0,-s[2],0);
    var sc=0.94+rnd()*0.14;
    dummy.scale.set(sc,0.96+rnd()*0.16,1);
    dummy.updateMatrix();bodies.setMatrixAt(i,dummy.matrix);
    glass.setMatrixAt(i,dummy.matrix);trim.setMatrixAt(i,dummy.matrix);
    dummy.position.set(s[0],0.115,s[1]);dummy.scale.set(sc,1,1);
    dummy.updateMatrix();pShades.setMatrixAt(i,dummy.matrix);
    bodies.setColorAt(i,new THREE.Color(cols[Math.floor(rnd()*cols.length)]));
  });
  bodies.castShadow=true;glass.castShadow=true;trim.castShadow=true;
  bodies.receiveShadow=true;glass.receiveShadow=true;trim.receiveShadow=true;
  carGroup=new THREE.Group();
  carGroup.add(bodies);carGroup.add(glass);carGroup.add(trim);carGroup.add(pShades);
  scene.add(carGroup);
})();

/* ================= street signs & place labels ================= */
function textTexture(text,opts){
  opts=opts||{};
  var fs=opts.fontSize||44;
  var c=document.createElement("canvas");
  var g0=c.getContext("2d");
  g0.font="800 "+fs+"px Heebo, Arial, sans-serif";
  var tw=Math.ceil(g0.measureText(text).width);
  var lw=Math.min(640,Math.max(128,tw+44)),lh=fs+34,ss=2;
  c.width=lw*ss;c.height=lh*ss;
  var g=c.getContext("2d");g.scale(ss,ss);
  if(opts.bg){
    g.fillStyle=opts.bg;
    var r=14;g.beginPath();
    g.moveTo(r,2);g.lineTo(lw-r,2);g.quadraticCurveTo(lw-2,2,lw-2,r);
    g.lineTo(lw-2,lh-r);g.quadraticCurveTo(lw-2,lh-2,lw-r,lh-2);
    g.lineTo(r,lh-2);g.quadraticCurveTo(2,lh-2,2,lh-r);
    g.lineTo(2,r);g.quadraticCurveTo(2,2,r,2);g.fill();
    if(opts.border){g.strokeStyle=opts.border;g.lineWidth=4;g.stroke()}
  }
  g.font="800 "+fs+"px Heebo, Arial, sans-serif";
  g.textAlign="center";g.textBaseline="middle";
  g.fillStyle=opts.fg||"#ffffff";
  g.fillText(text,lw/2,lh/2+2);
  var t=new THREE.CanvasTexture(c);
  t.colorSpace=THREE.SRGBColorSpace;
  return {tex:sharpTexture(t),aspect:lw/lh};
}
var signMeshes=[];
(function buildSigns(){
  var poleGeo=new THREE.CylinderGeometry(0.06,0.06,3.1,6);poleGeo.translate(0,1.55,0);
  var poles=new THREE.InstancedMesh(poleGeo,new THREE.MeshLambertMaterial({color:0x6a7078}),D.sign.length);
  var dummy=new THREE.Object3D();
  var texMemo={};
  D.sign.forEach(function(s,i){
    var name=s[0],x=s[1],z=s[2],ang=s[3];
    var nx=-Math.sin(ang),nz=Math.cos(ang);
    var px=x+nx*5.2,pz=z+nz*5.2;
    dummy.position.set(px,0,pz);dummy.rotation.set(0,0,0);dummy.scale.set(1,1,1);
    dummy.updateMatrix();poles.setMatrixAt(i,dummy.matrix);
    if(!texMemo[name])texMemo[name]=textTexture(name,{bg:"#14532d",border:"#ffffff",fontSize:42});
    var tt=texMemo[name];
    var h=0.72,w=h*tt.aspect;
    var mesh=new THREE.Mesh(new THREE.PlaneGeometry(w,h),
      new THREE.MeshBasicMaterial({map:tt.tex,side:THREE.DoubleSide}));
    mesh.position.set(px,2.95,pz);
    mesh.rotation.y=-ang+Math.PI/2;
    mesh.visible=false;
    mesh.userData={x:px,z:pz};
    scene.add(mesh);signMeshes.push(mesh);
  });
  scene.add(poles);
})();
var labelSprites=[];
function addLabel(text,x,z,y,scale,bg,fg,range){
  var tt=textTexture(text,{bg:bg,fg:fg,fontSize:40,border:"rgba(255,255,255,0.55)"});
  var spr=new THREE.Sprite(new THREE.SpriteMaterial({map:tt.tex,depthWrite:false,transparent:true,opacity:0.84}));
  spr.position.set(x,y,z);
  spr.scale.set(scale*tt.aspect,scale,1);
  spr.visible=false;
  spr.userData={x:x,z:z,range:range||650,width:spr.scale.x,height:scale};
  scene.add(spr);labelSprites.push(spr);
  return spr;
}
(function buildLabels(){
  var majorCats={"עירייה":1,"מרכז מסחרי":1,"שוק":1,"תחנה מרכזית":1,"פארק":1,"מצפה":1,"מוזיאון":1,"ספרייה":1,"איצטדיון":1,"מרכז ספורט":1,"בית ספר":1,"מתנ״ס":1,"מרכז תרבות":1};
  D.poi.forEach(function(p){
    if(!majorCats[p[1]])return;
    addLabel(p[0],p[2],p[3],24,3.8,"rgba(16,42,54,0.84)","#ffffff",720);
  });
  D.hood.forEach(function(hd){
    addLabel("שכונת "+hd[0].replace(/"/g,"״"),hd[1],hd[2],40,8.5,"rgba(122,72,26,0.82)","#fff3dd",1500);
  });
})();
/* mission beacon (upgraded volumetric shader beam + pulsing rings + crystal) */
var upgradedBeacon=createUpgradedBeacon();
var beacon=upgradedBeacon.group;
scene.add(beacon);

/* ================= street greenery & bus stops =================
   Rounded bushes soften the main-street verges and bus-stop shelters
   (dark frame, glass back, wooden bench, yellow sign) stand along the
   main roads — instanced, quality-gated where it matters. */
function insideBuildingAt(x,z,pad){
  var cell=buildingGrid[Math.floor(x/60)+","+Math.floor(z/60)];
  if(!cell)return false;
  for(var i=0;i<cell.length;i++){
    var b=cell[i];
    if(x>=b.minx-pad&&x<=b.maxx+pad&&z>=b.minz-pad&&z<=b.maxz+pad&&
       pointInPoly(x,z,b.pts))return true;
  }
  return false;
}
function nearTreeAt(x,z,r){
  var gx=Math.floor(x/24),gz=Math.floor(z/24);
  for(var i=-1;i<=1;i++)for(var j=-1;j<=1;j++){
    var cell=treeGrid[(gx+i)+","+(gz+j)];if(!cell)continue;
    for(var k=0;k<cell.length;k++)
      if(dist2(x,z,cell[k][0],cell[k][1])<r*r)return true;
  }
  return false;
}
var greeneryGroup=new THREE.Group();scene.add(greeneryGroup);
(function buildBushes(){
  var spots=[],placedGrid={};
  D.r.forEach(function(r){
    var w=r[0],cls=r[1];if(cls>1)return;
    var pts=polyPts(r,2),acc=rnd()*18;
    for(var i=0;i<pts.length-1&&spots.length<650;i++){
      var ax=pts[i][0],az=pts[i][1],bx=pts[i+1][0],bz=pts[i+1][1];
      var segL=Math.hypot(bx-ax,bz-az);if(segL<2)continue;
      var ux=(bx-ax)/segL,uz=(bz-az)/segL,nx=-uz,nz=ux;
      for(var d=acc;d<segL;d+=15+rnd()*16){
        if(rnd()<0.34)continue; /* gaps, not a hedge wall */
        var side=rnd()<0.5?1:-1;
        var off=side*(w/2+2.5+rnd()*1.7);
        var x=ax+ux*d+nx*off,z=az+uz*d+nz*off;
        var gk=Math.floor(x/8)+","+Math.floor(z/8);
        if(placedGrid[gk])continue;
        if(inStadiumRect(x,z,3)||dist2(x,z,-301,372)<21*21)continue;
        if(dist2(x,z,-318,421)<36*36)continue; /* terminal forecourt */
        if(landmarkClearing(x,z))continue;
        if(insideBuildingAt(x,z,0.6)||nearTreeAt(x,z,1.7))continue;
        /* the offset is from THIS carriageway only: on a dual
           carriageway or beside a parallel service road / junction
           the bush would land on the neighbouring asphalt. Keep
           only spots whose foliage clears every road. */
        var bushClear=roadClearance(x,z).c;
        if(bushClear<1.35)continue;
        placedGrid[gk]=1;spots.push([x,z,bushClear]);
        if(spots.length>=650)break;
      }
      acc=(acc+segL)%24;
    }
  });
  var bushGeo=mergeParts([
    {geo:new THREE.IcosahedronGeometry(0.78,1),
     m:partMatrix(0,0.52,0,0.3,0.6,0,1.18,0.8,1),color:0xc9d6b8},
    {geo:new THREE.IcosahedronGeometry(0.56,1),
     m:partMatrix(0.56,0.68,0.22,0.5,0.2,0),color:0xe2ebcf},
    {geo:new THREE.IcosahedronGeometry(0.52,1),
     m:partMatrix(-0.53,0.62,-0.2,0.1,0.8,0),color:0xb2c49c},
    {geo:new THREE.IcosahedronGeometry(0.44,1),
     m:partMatrix(0.08,0.82,-0.34),color:0xdbe6c8},
    {geo:new THREE.IcosahedronGeometry(0.4,1),
     m:partMatrix(-0.18,0.76,0.42),color:0xa7ba94},
    {geo:new THREE.IcosahedronGeometry(0.36,1),
     m:partMatrix(0.72,0.46,-0.28),color:0xc7d4b2}
  ]);
  var bushes=new THREE.InstancedMesh(leafCrownGeometry(BUSH_PUFFS,9,2024),
    leafCardMaterial(),Math.max(1,spots.length));
  var bushCores=new THREE.InstancedMesh(leafCoreGeometry(BUSH_PUFFS,0.36,0.40),
    leafCoreMaterial(),Math.max(1,spots.length));
  var flowerParts=[];
  [[-0.55,0.78,0.28],[0.1,0.98,0.34],[0.62,0.86,0.3],
   [-0.25,0.9,-0.42],[0.48,0.72,-0.48],[0.86,0.58,0.05],
   [-0.78,0.62,-0.05],[0.28,0.82,0.58]].forEach(function(fp,i){
    flowerParts.push({geo:new THREE.IcosahedronGeometry(0.055,0),
      m:partMatrix(fp[0],fp[1],fp[2]),
      color:[0xf2a8c0,0xf7f2e6,0xf2d13c,0xe8762c][i%4]});
  });
  var bushFlowers=new THREE.InstancedMesh(mergeParts(flowerParts),
    new THREE.MeshStandardMaterial({vertexColors:true,roughness:0.72}),
    Math.max(1,spots.length));
  var dummy=new THREE.Object3D(),col=new THREE.Color();
  spots.forEach(function(sp,i){
    /* cap the size by the road clearance so foliage never spills
       onto the asphalt */
    var sc=Math.min(0.75+rnd()*0.85,(sp[2]||2)*0.8);
    dummy.position.set(sp[0],0,sp[1]);dummy.rotation.set(0,rnd()*6.3,0);
    dummy.scale.set(sc,sc*(0.85+rnd()*0.35),sc);dummy.updateMatrix();
    bushes.setMatrixAt(i,dummy.matrix);
    bushCores.setMatrixAt(i,dummy.matrix);
    bushFlowers.setMatrixAt(i,dummy.matrix);
    if(rnd()<0.08)col.set(0x738b4a).lerp(new THREE.Color(0xc46a8a),0.38); /* flowering */
    else col.set(0x4b6e34).offsetHSL((rnd()-0.5)*0.035,-0.02,(rnd()-0.5)*0.07);
    bushes.setColorAt(i,col);bushCores.setColorAt(i,col);
  });
  bushes.count=spots.length;bushFlowers.count=spots.length;
  bushCores.count=spots.length;
  bushes.castShadow=true;bushes.receiveShadow=true;
  bushCores.castShadow=true;bushCores.receiveShadow=true;
  greeneryGroup.add(bushCores);
  greeneryGroup.add(bushes);greeneryGroup.add(bushFlowers);
})();
function busStopSignTexture(){
  var ss=texScale(192,256);
  var c=document.createElement("canvas");
  c.width=Math.round(192*ss);c.height=Math.round(256*ss);
  var g=c.getContext("2d");g.scale(ss,ss);
  g.fillStyle="#f2c230";g.fillRect(0,0,192,256);
  g.strokeStyle="#33302a";g.lineWidth=7;g.strokeRect(4,4,184,248);
  /* blue bus pictogram */
  g.fillStyle="#1d4e89";g.fillRect(16,16,160,86);
  g.fillStyle="#ffffff";
  g.beginPath();
  if(g.roundRect)g.roundRect(46,30,100,54,10);else g.rect(46,30,100,54);
  g.fill();
  g.fillStyle="#1d4e89";g.fillRect(56,40,80,24);
  g.fillStyle="#f2c230";
  g.beginPath();g.arc(66,76,6,0,Math.PI*2);g.arc(126,76,6,0,Math.PI*2);g.fill();
  g.fillStyle="#33302a";g.fillRect(52,84,16,9);g.fillRect(124,84,16,9);
  g.fillStyle="#22262c";g.textAlign="center";
  g.font="900 37px Heebo, Arial, sans-serif";
  g.fillText("תחנת",96,148);
  g.fillText("אוטובוס",96,190);
  g.fillStyle="rgba(34,38,44,0.75)";
  g.fillRect(28,212,136,7);g.fillRect(44,230,104,7);
  var t=new THREE.CanvasTexture(c);
  t.colorSpace=THREE.SRGBColorSpace;
  return sharpTexture(t);
}
(function buildBusStops(){
  var spots=[]; /* [x,z,rotY,ang,side] */
  D.r.forEach(function(r){
    var w=r[0],cls=r[1];if(cls>1||spots.length>=56)return;
    var pts=polyPts(r,2),acc=90+rnd()*160,side=rnd()<0.5?1:-1;
    for(var i=0;i<pts.length-1;i++){
      var ax=pts[i][0],az=pts[i][1],bx=pts[i+1][0],bz=pts[i+1][1];
      var segL=Math.hypot(bx-ax,bz-az);if(segL<2)continue;
      var ux=(bx-ax)/segL,uz=(bz-az)/segL,nx=-uz,nz=ux;
      for(var d=acc;d<segL;d+=235){
        side=-side;
        var off=side*(w/2+3.15);
        var x=ax+ux*d+nx*off,z=az+uz*d+nz*off;
        if(inStadiumRect(x,z,4)||dist2(x,z,-301,372)<26*26)continue;
        if(dist2(x,z,-318,421)<42*42)continue;
        if(landmarkClearing(x,z))continue;
        if(insideBuildingAt(x,z,1.4)||nearTreeAt(x,z,2.3))continue;
        var tooClose=false;
        for(var q=0;q<spots.length;q++)
          if(dist2(x,z,spots[q][0],spots[q][1])<105*105){tooClose=true;break}
        if(tooClose||spots.length>=56)continue;
        /* shelter front (+Z local) faces the road */
        var rotY=Math.atan2(-side*nx,-side*nz);
        spots.push([x,z,rotY,Math.atan2(uz,ux),side]);
      }
      acc=(acc+segL)%235;
    }
  });
  if(!spots.length)return;
  var frameCol=0x2e4a52;
  var frameGeo=mergeParts([
    {geo:new THREE.BoxGeometry(0.12,2.55,0.12),m:partMatrix(-2.25,1.27,-0.78),color:frameCol},
    {geo:new THREE.BoxGeometry(0.12,2.55,0.12),m:partMatrix(2.25,1.27,-0.78),color:frameCol},
    {geo:new THREE.BoxGeometry(0.12,2.55,0.12),m:partMatrix(-2.25,1.27,0.82),color:frameCol},
    {geo:new THREE.BoxGeometry(0.12,2.55,0.12),m:partMatrix(2.25,1.27,0.82),color:frameCol},
    {geo:new THREE.BoxGeometry(5.15,0.13,2.15),m:partMatrix(0,2.62,0.02,0.045,0,0),color:0x37555f},
    {geo:new THREE.BoxGeometry(5.15,0.2,0.09),m:partMatrix(0,2.52,1.06),color:0x24404a},
    {geo:new THREE.CylinderGeometry(0.055,0.055,3.1,8),m:partMatrix(3.15,1.55,0.55),color:0x5a6068}
  ]);
  var benchGeo=mergeParts([
    {geo:new THREE.BoxGeometry(3.7,0.09,0.46),m:partMatrix(0,0.64,-0.38),color:0xa9743f},
    {geo:new THREE.BoxGeometry(3.7,0.34,0.07),m:partMatrix(0,1.02,-0.62,-0.16,0,0),color:0xb9824c},
    {geo:new THREE.BoxGeometry(0.09,0.6,0.4),m:partMatrix(-1.65,0.3,-0.38),color:0x3c4249},
    {geo:new THREE.BoxGeometry(0.09,0.6,0.4),m:partMatrix(1.65,0.3,-0.38),color:0x3c4249},
    {geo:new THREE.BoxGeometry(1.15,1.55,0.06),m:partMatrix(-1.62,1.42,-0.72),color:0xe9e5da},
    {geo:new THREE.BoxGeometry(1.15,0.3,0.07),m:partMatrix(-1.62,2.02,-0.72),color:0x2e7ea6}
  ]);
  var glassGeo=mergeParts([
    {geo:new THREE.PlaneGeometry(4.45,1.75),m:partMatrix(0,1.42,-0.8),color:0xffffff},
    {geo:new THREE.PlaneGeometry(1.55,1.75),m:partMatrix(-2.28,1.42,0.02,0,Math.PI/2,0),color:0xffffff}
  ]);
  var signGeo=new THREE.PlaneGeometry(0.92,1.22);
  signGeo.translate(3.15,2.25,0.55);
  function instanced(geo,mat,shadow){
    var mesh=new THREE.InstancedMesh(geo,mat,spots.length);
    var dummy=new THREE.Object3D();
    spots.forEach(function(sp,i){
      dummy.position.set(sp[0],0,sp[1]);dummy.rotation.set(0,sp[2],0);
      dummy.scale.set(1,1,1);dummy.updateMatrix();
      mesh.setMatrixAt(i,dummy.matrix);
    });
    mesh.castShadow=!!shadow;mesh.receiveShadow=true;
    scene.add(mesh);return mesh;
  }
  instanced(frameGeo,new THREE.MeshLambertMaterial({vertexColors:true}),true);
  instanced(benchGeo,new THREE.MeshLambertMaterial({vertexColors:true}),true);
  instanced(glassGeo,new THREE.MeshLambertMaterial({
    color:0xbfe0ea,transparent:true,opacity:0.3,side:THREE.DoubleSide,
    depthWrite:false}),false);
  instanced(signGeo,new THREE.MeshBasicMaterial({
    map:busStopSignTexture(),side:THREE.DoubleSide}),true);
  /* shelters are solid along their full 4.5m span */
  spots.forEach(function(sp){
    var tx=Math.cos(sp[3]),tz=Math.sin(sp[3]);
    [-1.9,-0.65,0.65,1.9].forEach(function(off){
      var cx=sp[0]+tx*off,cz=sp[1]+tz*off;
      var k=Math.floor(cx/24)+","+Math.floor(cz/24);
      (treeGrid[k]=treeGrid[k]||[]).push([cx,cz,0]);
    });
  });
})();

/* ================= centre-city street furniture & planting =================
   Benches, planters, bins, bike racks, bollards and clipped hedges
   along the main central streets, plus grass tufts and flower
   patches in the parks. Everything is instanced and quality-gated;
   placement is clearance-checked so nothing sits on asphalt, inside
   a building, or in a modelled plaza. */
(function buildStreetFurniture(){
  var rng=mulberry(20261228);
  var benches=[],planters=[],bins=[],racks=[],bollards=[],hedges=[];
  var placed={};
  function tryPlace(list,x,z,ang,max,spacing){
    if(list.length>=max)return false;
    var gk=Math.floor(x/spacing)+","+Math.floor(z/spacing);
    if(placed[gk])return false;
    if(inStadiumRect(x,z,3)||landmarkClearing(x,z))return false;
    if(insideBuildingAt(x,z,0.75)||nearTreeAt(x,z,1.55))return false;
    if(roadClearance(x,z).c<0.72)return false;
    placed[gk]=1;list.push({x:x,z:z,ang:ang});
    return true;
  }
  for(var si=0;si<roadSegments.length;si+=3){
    var seg=roadSegments[si];
    if(seg[4]>1)continue;
    var mx=(seg[0]+seg[2])/2,mz=(seg[1]+seg[3])/2;
    if(dist2(mx,mz,-430,300)>920*920)continue;
    var dx=seg[2]-seg[0],dz=seg[3]-seg[1],len=Math.hypot(dx,dz);
    if(len<18)continue;
    var ux=dx/len,uz=dz/len,nx=-uz,nz=ux,ang=Math.atan2(dz,dx);
    for(var d=9+rng()*10;d<len-6;d+=24+rng()*22){
      var side=rng()<0.5?1:-1;
      var off=side*(seg[5]/2+1.3);
      var x=seg[0]+ux*d+nx*off,z=seg[1]+uz*d+nz*off;
      var face=side>0?Math.PI-ang:-ang;
      var roll=rng();
      var placedOne=false;
      if(roll<0.30)placedOne=tryPlace(benches,x,z,face,110,13);
      else if(roll<0.58)placedOne=tryPlace(planters,x,z,face,130,11);
      else if(roll<0.76)placedOne=tryPlace(bins,x,z,face,85,15);
      else if(roll<0.90)placedOne=tryPlace(racks,x,z,face,55,17);
      if(placedOne&&rng()<0.42){
        var bx=x+ux*2.1,bz=z+uz*2.1;
        if(roadClearance(bx,bz).c>0.55&&!insideBuildingAt(bx,bz,0.5)&&
           !landmarkClearing(bx,bz))
          bollards.push({x:bx,z:bz,ang:face});
      }
      /* clipped hedge on the verge behind the sidewalk */
      if(rng()<0.52&&hedges.length<300){
        var hx=seg[0]+ux*(d+7)+nx*side*(seg[5]/2+2.25);
        var hz=seg[1]+uz*(d+7)+nz*side*(seg[5]/2+2.25);
        if(roadClearance(hx,hz).c>1.12&&!insideBuildingAt(hx,hz,0.7)&&
           !nearTreeAt(hx,hz,1.8)&&!landmarkClearing(hx,hz)&&
           !inStadiumRect(hx,hz,3))
          hedges.push({x:hx,z:hz,ang:face});
      }
    }
  }
  var furnitureGroup=new THREE.Group();
  var furnitureMat=new THREE.MeshStandardMaterial({
    vertexColors:true,roughness:0.68,metalness:0.22});
  function addInstanced(geo,list,solid){
    if(!list.length)return;
    var mesh=new THREE.InstancedMesh(geo,furnitureMat,list.length);
    var dummy=new THREE.Object3D();
    list.forEach(function(it,i){
      dummy.position.set(it.x,0,it.z);
      dummy.rotation.set(0,it.ang,0);
      dummy.scale.set(1,1,1);dummy.updateMatrix();
      mesh.setMatrixAt(i,dummy.matrix);
      if(solid){
        var k=Math.floor(it.x/24)+","+Math.floor(it.z/24);
        (treeGrid[k]=treeGrid[k]||[]).push([it.x,it.z,2]);
      }
    });
    mesh.castShadow=true;mesh.receiveShadow=true;
    furnitureGroup.add(mesh);
  }
  var benchParts=[];
  [-0.18,0,0.18].forEach(function(zo){
    benchParts.push({geo:new THREE.BoxGeometry(2.05,0.07,0.15),
      m:partMatrix(0,0.48,zo),color:0xa9743f});
  });
  [0.78,1.02].forEach(function(yo){
    benchParts.push({geo:new THREE.BoxGeometry(2.05,0.16,0.06),
      m:partMatrix(0,yo,-0.31,-0.14,0,0),color:0xb9824c});
  });
  [-0.92,0.92].forEach(function(xo){
    benchParts.push(
      {geo:new THREE.BoxGeometry(0.09,0.48,0.55),
       m:partMatrix(xo,0.24,0),color:0x2e4a52},
      {geo:new THREE.BoxGeometry(0.09,0.72,0.09),
       m:partMatrix(xo,0.72,-0.31,-0.14,0,0),color:0x2e4a52},
      {geo:new THREE.BoxGeometry(0.09,0.07,0.58),
       m:partMatrix(xo,0.72,0.02),color:0x37555f});
  });
  addInstanced(mergeParts(benchParts),benches,true);
  var planterParts=[
    {geo:new THREE.BoxGeometry(1.65,0.52,0.72),
     m:partMatrix(0,0.26,0),color:0xcbb894},
    {geo:new THREE.BoxGeometry(1.78,0.13,0.84),
     m:partMatrix(0,0.56,0),color:0xe0d0aa},
    {geo:new THREE.BoxGeometry(1.5,0.08,0.58),
     m:partMatrix(0,0.62,0),color:0x5d4630},
    {geo:new THREE.IcosahedronGeometry(0.42,1),
     m:partMatrix(-0.42,0.86,0,0.3,0.5,0,1.25,0.78,0.9),color:0x5f9a4c},
    {geo:new THREE.IcosahedronGeometry(0.46,1),
     m:partMatrix(0.38,0.9,0.05,0.5,0.2,0,1.25,0.82,0.92),color:0x74ad55},
    {geo:new THREE.IcosahedronGeometry(0.3,1),
     m:partMatrix(0,1.02,-0.12),color:0x86b95f}
  ];
  [[-0.62,1.08,0.22],[0.05,1.18,0.24],[0.68,1.1,0.2],
   [-0.2,1.05,-0.3],[0.5,1.16,-0.26]].forEach(function(fp,i){
    planterParts.push({geo:new THREE.IcosahedronGeometry(0.06,0),
      m:partMatrix(fp[0],fp[1],fp[2]),
      color:[0xf2a8c0,0xf7f2e6,0xf2d13c,0xe8762c,0xc94f6a][i]});
  });
  addInstanced(mergeParts(planterParts),planters,true);
  var binParts=[
    {geo:new THREE.CylinderGeometry(0.30,0.26,0.78,14),
     m:partMatrix(0,0.42,0),color:0x37555f},
    {geo:new THREE.SphereGeometry(0.31,14,8,0,Math.PI*2,0,Math.PI/2),
     m:partMatrix(0,0.81,0,0,0,0,1,0.62,1),color:0x2e4a52},
    {geo:new THREE.BoxGeometry(0.34,0.16,0.05),
     m:partMatrix(0,0.66,0.29),color:0x14181d},
    {geo:new THREE.TorusGeometry(0.305,0.022,6,18),
     m:partMatrix(0,0.72,0,Math.PI/2,0,0),color:0xe8762c},
    {geo:new THREE.TorusGeometry(0.285,0.018,6,18),
     m:partMatrix(0,0.18,0,Math.PI/2,0,0),color:0x9fc4d8}
  ];
  addInstanced(mergeParts(binParts),bins,true);
  var rackParts=[];
  [-0.72,0,0.72].forEach(function(xo){
    rackParts.push(
      {geo:new THREE.TorusGeometry(0.34,0.035,8,18,Math.PI),
       m:partMatrix(xo,0.42,0,0,Math.PI/2,0),color:0x8a929c},
      {geo:new THREE.CylinderGeometry(0.035,0.035,0.44,8),
       m:partMatrix(xo,0.22,0.34),color:0x8a929c},
      {geo:new THREE.CylinderGeometry(0.035,0.035,0.44,8),
       m:partMatrix(xo,0.22,-0.34),color:0x8a929c});
  });
  addInstanced(mergeParts(rackParts),racks,true);
  var bollardGeo=mergeParts([
    {geo:new THREE.CylinderGeometry(0.11,0.13,0.82,12),
     m:partMatrix(0,0.41,0),color:0x3c4650},
    {geo:new THREE.SphereGeometry(0.11,12,8),
     m:partMatrix(0,0.82,0,0,0,0,1,0.62,1),color:0x46525c},
    {geo:new THREE.CylinderGeometry(0.117,0.117,0.14,12),
     m:partMatrix(0,0.64,0),color:0xf7f4ea}
  ]);
  addInstanced(bollardGeo,bollards,false);
  var HEDGE_PUFFS=[
    [-1.05,0.56,0,0.68,0.82],[0,0.62,0,0.72,0.85],[1.05,0.56,0,0.68,0.82]];
  if(hedges.length){
    var hCards=new THREE.InstancedMesh(leafCrownGeometry(HEDGE_PUFFS,7.5,7719),
      leafCardMaterial(),hedges.length);
    var hCores=new THREE.InstancedMesh(leafCoreGeometry(HEDGE_PUFFS,0.36,0.40),
      leafCoreMaterial(),hedges.length);
    var hd=new THREE.Object3D(),hc=new THREE.Color();
    hedges.forEach(function(it,i){
      hd.position.set(it.x,0,it.z);hd.rotation.set(0,it.ang,0);
      hd.scale.set(1,1,1);hd.updateMatrix();
      hCards.setMatrixAt(i,hd.matrix);hCores.setMatrixAt(i,hd.matrix);
      hc.set([0x4c6e32,0x587a38,0x45662e][i%3]).offsetHSL(0,0,(rng()-0.5)*0.05);
      hCards.setColorAt(i,hc);hCores.setColorAt(i,hc);
    });
    hCards.castShadow=true;hCards.receiveShadow=true;
    hCores.castShadow=true;hCores.receiveShadow=true;
    furnitureGroup.add(hCores);furnitureGroup.add(hCards);
  }
  scene.add(registerQualityGroup(furnitureGroup,"med"));

  /* ================= neighborhood stone garden walls + leafy hedges =================
     Along residential streets, low dressed-stone garden walls with
     cream-white concrete coping, square white corner/interval piers,
     and lush leafy hedges peeking over the top — opening cleanly at
     every street junction, driveway and path. Merged into two single
     meshes plus instanced hedges so draw calls stay tiny. */
  (function buildNeighborhoodWalls(){
    var wallGb=new GeoBuilder(),capGb=new GeoBuilder();
    var hedgeSpots=[],wrng=mulberry(8842);
    var cWall=new THREE.Color(0xf2e8d4),cWallBot=new THREE.Color(0xcabca4);
    var cCap=new THREE.Color(0xf5f1e6),cCapSide=new THREE.Color(0xdcd6c8);
    function nearResBuilding(x,z){
      var gx=Math.floor(x/60),gz=Math.floor(z/60);
      for(var a=-1;a<=1;a++)for(var b=-1;b<=1;b++){
        var cell=buildingGrid[(gx+a)+","+(gz+b)];if(!cell)continue;
        for(var k=0;k<cell.length;k++){
          var bu=cell[k];
          if(x>=bu.minx-24&&x<=bu.maxx+24&&z>=bu.minz-24&&z<=bu.maxz+24)return true;
        }
      }
      return false;
    }
    function wallClear(x,z){
      if(inStadiumRect(x,z,5)||landmarkClearing(x,z))return false;
      if(dist2(x,z,-301,372)<26*26||dist2(x,z,-318,421)<42*42)return false;
      if(insideBuildingAt(x,z,0.95)||nearTreeAt(x,z,1.25))return false;
      var cell=roadGrid[Math.floor(x/80)+","+Math.floor(z/80)];
      if(cell)for(var k=0;k<cell.length;k++){
        var s=roadSegments[cell[k]];
        if(s[4]>5)continue;
        var r=segDist(x,z,s);
        var minC=s[4]<=2?s[5]/2+2.08:s[4]===3?s[5]/2+1.2:s[5]/2+0.9;
        if(r.d<minC)return false;
      }
      return true;
    }
    function emitBox(gb,cx,cz,ux,uz,len,thick,y0,y1,cTop,cBot,uvPerM){
      var nx=-uz,nz=ux,hl=len*0.5,ht=thick*0.5;
      var p0=[cx-ux*hl-nx*ht,cz-uz*hl-nz*ht];
      var p1=[cx+ux*hl-nx*ht,cz+uz*hl-nz*ht];
      var p2=[cx+ux*hl+nx*ht,cz+uz*hl+nz*ht];
      var p3=[cx-ux*hl+nx*ht,cz-uz*hl+nz*ht];
      var u=len/(uvPerM||3.6),v=(y1-y0)/(uvPerM||3.6);
      /* 4 vertical sides + top */
      gb.quadCols([p0[0],y0,p0[1]],[p1[0],y0,p1[1]],[p1[0],y1,p1[1]],[p0[0],y1,p0[1]],
        cBot,cBot,cTop,cTop,[[0,0],[u,0],[u,v],[0,v]]);
      gb.quadCols([p2[0],y0,p2[1]],[p3[0],y0,p3[1]],[p3[0],y1,p3[1]],[p2[0],y1,p2[1]],
        cBot,cBot,cTop,cTop,[[0,0],[u,0],[u,v],[0,v]]);
      gb.quadCols([p1[0],y0,p1[1]],[p2[0],y0,p2[1]],[p2[0],y1,p2[1]],[p1[0],y1,p1[1]],
        cBot,cBot,cTop,cTop,[[0,0],[0.15,0],[0.15,v],[0,v]]);
      gb.quadCols([p3[0],y0,p3[1]],[p0[0],y0,p0[1]],[p0[0],y1,p0[1]],[p3[0],y1,p3[1]],
        cBot,cBot,cTop,cTop,[[0,0],[0.15,0],[0.15,v],[0,v]]);
      gb.quad([p0[0],y1,p0[1]],[p1[0],y1,p1[1]],[p2[0],y1,p2[1]],[p3[0],y1,p3[1]],cTop);
    }
    function emitPier(x,z,ux,uz){
      emitBox(capGb,x,z,ux,uz,0.46,0.46,0.02,1.16,cCap,cCapSide,2);
      emitBox(capGb,x,z,ux,uz,0.54,0.54,1.16,1.24,cCap,cCap,2);
    }
    var segCount=0;
    for(var si=0;si<roadSegments.length&&segCount<1600;si++){
      var seg=roadSegments[si];
      if(seg[4]!==1&&seg[4]!==2)continue;
      var dx=seg[2]-seg[0],dz=seg[3]-seg[1],len=Math.hypot(dx,dz);
      if(len<14)continue;
      var ux=dx/len,uz=dz/len,nx=-uz,nz=ux;
      var w=seg[5],ang=Math.atan2(dz,dx);
      for(var side=-1;side<=1;side+=2){
        /* sample along the back of the sidewalk in 2.6m steps and join valid runs */
        var off=side*(w/2+2.32),step=2.6;
        var runStart=-1;
        function flushRun(dA,dB){
          var rLen=dB-dA;
          if(rLen<4.2)return;
          segCount++;
          var midD=(dA+dB)*0.5;
          var cx=seg[0]+ux*midD+nx*off,cz=seg[1]+uz*midD+nz*off;
          emitBox(wallGb,cx,cz,ux,uz,rLen,0.34,0.02,0.96,cWall,cWallBot,3.4);
          emitBox(capGb,cx,cz,ux,uz,rLen+0.12,0.44,0.96,1.06,cCap,cCapSide,3);
          /* white corner pillars at both ends + every ~8.5m */
          var piers=Math.max(1,Math.round(rLen/8.5));
          for(var pi=0;pi<=piers;pi++){
            var pd=dA+rLen*pi/piers;
            emitPier(seg[0]+ux*pd+nx*off,seg[1]+uz*pd+nz*off,ux,uz);
          }
          /* lush leafy hedges tucked right behind the garden wall */
          var hOff=side*(w/2+2.68);
          for(var hd=dA+1.4;hd<dB-1.0&&hedgeSpots.length<3000;hd+=2.7){
            if(wrng()<0.14)continue;
            var hx=seg[0]+ux*hd+nx*hOff,hz=seg[1]+uz*hd+nz*hOff;
            if(!insideBuildingAt(hx,hz,0.45)&&roadClearance(hx,hz).c>0.75){
              hedgeSpots.push({x:hx,z:hz,ang:-ang,sy:0.95+wrng()*0.5});
            }
          }
        }
        for(var d=4.5;d<=len-4.5;d+=step){
          var px=seg[0]+ux*d+nx*off,pz=seg[1]+uz*d+nz*off;
          var ok=wallClear(px,pz)&&nearResBuilding(px+nx*side*8,pz+nz*side*8);
          if(ok){if(runStart<0)runStart=d}
          else{if(runStart>=0){flushRun(runStart,d-step);runStart=-1}}
        }
        if(runStart>=0)flushRun(runStart,len-4.5);
      }
    }
    var wallGroup=new THREE.Group();
    if(wallGb.n){
      var gwTex=gardenWallTexture();
      var wMesh=wallGb.build(new THREE.MeshStandardMaterial({
        vertexColors:true,map:gwTex,normalMap:normalMapFromTex(gwTex,2.2,512),
        normalScale:new THREE.Vector2(1.0,1.0),
        roughness:0.88,metalness:0.02,envMapIntensity:0.55}),true);
      wallGroup.add(wMesh);
    }
    if(capGb.n){
      var cMesh=capGb.build(new THREE.MeshStandardMaterial({
        vertexColors:true,map:sandTexture(),bumpMap:sandTexture(),bumpScale:0.02,
        roughness:0.86,metalness:0}),true);
      wallGroup.add(cMesh);
    }
    if(hedgeSpots.length){
      var W_HEDGE_PUFFS=[
        [-1.02,1.22,0,0.74,0.84],[0,1.38,0,0.82,0.88],[1.02,1.22,0,0.74,0.84]];
      var whCards=new THREE.InstancedMesh(leafCrownGeometry(W_HEDGE_PUFFS,7.2,5123),
        leafCardMaterial(),hedgeSpots.length);
      var whCores=new THREE.InstancedMesh(leafCoreGeometry(W_HEDGE_PUFFS,0.38,0.40),
        leafCoreMaterial(),hedgeSpots.length);
      var hd2=new THREE.Object3D(),hc2=new THREE.Color();
      var hedgePalette=[0x496a30,0x577838,0x3f5e2a,0x64803a,0x507234];
      hedgeSpots.forEach(function(it,i){
        hd2.position.set(it.x,0,it.z);hd2.rotation.set(0,it.ang,0);
        hd2.scale.set(1.05,it.sy,1.0);hd2.updateMatrix();
        whCards.setMatrixAt(i,hd2.matrix);whCores.setMatrixAt(i,hd2.matrix);
        hc2.set(hedgePalette[i%hedgePalette.length])
          .offsetHSL((wrng()-0.5)*0.02,0,(wrng()-0.5)*0.06);
        whCards.setColorAt(i,hc2);whCores.setColorAt(i,hc2);
      });
      whCards.castShadow=true;whCards.receiveShadow=true;
      whCores.castShadow=true;whCores.receiveShadow=true;
      wallGroup.add(whCores);wallGroup.add(whCards);
    }
    scene.add(registerQualityGroup(wallGroup,"med"));
  })();

  /* grass tufts + flower patches in parks (high quality) */
  var tuftSpots=[],flowerSpots=[],guard=0;
  while(tuftSpots.length<1900&&guard++<16000&&parkPolys.length){
    var poly=parkPolys[Math.floor(rng()*parkPolys.length)];
    var minx=1e9,minz=1e9,maxx=-1e9,maxz=-1e9;
    poly.forEach(function(pt){
      minx=Math.min(minx,pt[0]);maxx=Math.max(maxx,pt[0]);
      minz=Math.min(minz,pt[1]);maxz=Math.max(maxz,pt[1]);
    });
    var gx=minx+rng()*(maxx-minx),gz=minz+rng()*(maxz-minz);
    if(!pointInPoly(gx,gz,poly)||inStadiumRect(gx,gz,3)||
       landmarkClearing(gx,gz)||insideBuildingAt(gx,gz,0.3))continue;
    if(roadClearance(gx,gz).c<0.22)continue;
    tuftSpots.push([gx,gz]);
    if(flowerSpots.length<520&&rng()<0.30)flowerSpots.push([gx,gz]);
  }
  var plantingGroup=new THREE.Group();
  if(tuftSpots.length){
    var bladeTex=(function(){
      var ss=texScale(128,128);
      var c=document.createElement("canvas");
      c.width=c.height=Math.round(128*ss);
      var g=c.getContext("2d"),brng=mulberry(991);g.scale(ss,ss);
      g.clearRect(0,0,128,128);
      for(var i=0;i<46;i++){
        var bx=8+brng()*112,lean=(brng()-0.5)*34,h=58+brng()*62;
        g.strokeStyle=["#4d8742","#74ad55","#5f9a4c","#93bd6e"][i%4];
        g.lineWidth=2.4+brng()*2.2;g.lineCap="round";
        g.beginPath();g.moveTo(bx,128);
        g.quadraticCurveTo(bx+lean*0.3,128-h*0.62,bx+lean,128-h);g.stroke();
      }
      var t=new THREE.CanvasTexture(c);
      t.colorSpace=THREE.SRGBColorSpace;
      return sharpTexture(t);
    })();
    var pos=[],uv=[],idx=[],vi=0;
    [0,Math.PI/3,2*Math.PI/3].forEach(function(rot){
      var ca=Math.cos(rot)*0.36,sa=Math.sin(rot)*0.36;
      pos.push(-ca,0,-sa, ca,0,sa, ca,0.46,sa, -ca,0.46,-sa);
      uv.push(0,0,1,0,1,1,0,1);
      idx.push(vi,vi+1,vi+2,vi,vi+2,vi+3);vi+=4;
    });
    var tuftGeo=new THREE.BufferGeometry();
    tuftGeo.setAttribute("position",new THREE.Float32BufferAttribute(pos,3));
    tuftGeo.setAttribute("uv",new THREE.Float32BufferAttribute(uv,2));
    tuftGeo.setIndex(idx);tuftGeo.computeVertexNormals();
    var tufts=new THREE.InstancedMesh(tuftGeo,
      new THREE.MeshStandardMaterial({map:bladeTex,alphaTest:0.32,
        side:THREE.DoubleSide,roughness:0.94,metalness:0}),
      tuftSpots.length);
    var td=new THREE.Object3D(),tc=new THREE.Color();
    tuftSpots.forEach(function(sp,i){
      var sc=0.75+rng()*0.85;
      td.position.set(sp[0],0.04,sp[1]);
      td.rotation.set(0,rng()*6.28,0);
      td.scale.set(sc,sc*(0.8+rng()*0.55),sc);td.updateMatrix();
      tufts.setMatrixAt(i,td.matrix);
      tc.setHSL(0.29+(rng()-0.5)*0.035,0.42,0.5+rng()*0.16);
      tufts.setColorAt(i,tc);
    });
    tufts.receiveShadow=true;
    plantingGroup.add(tufts);
  }
  if(flowerSpots.length){
    var flowerGeo=mergeParts([
      {geo:new THREE.IcosahedronGeometry(0.09,0),
       m:partMatrix(0,0.16,0),color:0xffffff},
      {geo:new THREE.IcosahedronGeometry(0.07,0),
       m:partMatrix(0.16,0.12,0.08),color:0xf2d8e8},
      {geo:new THREE.IcosahedronGeometry(0.07,0),
       m:partMatrix(-0.15,0.13,-0.06),color:0xfff0bd},
      {geo:new THREE.CylinderGeometry(0.018,0.024,0.16,6),
       m:partMatrix(0,0.06,0),color:0x4d8742}
    ]);
    var flowers=new THREE.InstancedMesh(flowerGeo,
      new THREE.MeshStandardMaterial({vertexColors:true,roughness:0.72}),
      flowerSpots.length);
    var fd=new THREE.Object3D(),fc=new THREE.Color();
    flowerSpots.forEach(function(sp,i){
      var sc=0.8+rng()*0.9;
      fd.position.set(sp[0],0.05,sp[1]);
      fd.rotation.set(0,rng()*6.28,0);fd.scale.set(sc,sc,sc);
      fd.updateMatrix();flowers.setMatrixAt(i,fd.matrix);
      fc.set([0xf2a8c0,0xf7f2e6,0xf2d13c,0xe8762c,0xc94f6a][i%5]);
      flowers.setColorAt(i,fc);
    });
    plantingGroup.add(flowers);
  }
  scene.add(registerQualityGroup(plantingGroup,"high"));
})();

/* ================= build the municipal stadium =================
   Local frame: x=u (along the pitch, goals at ±42), z=s (s>0 west
   terraces + street entrance, s<0 east brick wall). Pitch at y=-3. */
var stadiumBall={u:0,s:0,vu:0,vs:0,mesh:null,goalCool:0};
function updateStadiumBall(dt){
  var b=stadiumBall;
  if(!b.mesh)return;
  var pl=stadiumLocal(player.x,player.z);
  if(Math.abs(pl[0])>62||Math.abs(pl[1])>52)return;
  b.goalCool=Math.max(0,b.goalCool-dt);
  /* the rider dribbles / shoots the ball */
  var dx=b.u-pl[0],dz=b.s-pl[1],d=Math.hypot(dx,dz);
  if(d<1.05&&Math.abs(player.speed)>0.4){
    var vx=Math.cos(player.heading)*player.speed,vz=Math.sin(player.heading)*player.speed;
    var pvu=vx*ST.ux+vz*ST.uz,pvs=-(vx*ST.vx+vz*ST.vz);
    var push=2.2+Math.abs(player.speed)*0.55;
    b.vu=pvu*0.82+(d>0.01?dx/d*push:0);
    b.vs=pvs*0.82+(d>0.01?dz/d*push:0);
    tone(210,0.12,0,"triangle",0.08);
  }
  var prevU=b.u;
  b.u+=b.vu*dt;b.s+=b.vs*dt;
  var fr=Math.exp(-dt*0.85);b.vu*=fr;b.vs*=fr;
  if(Math.abs(b.vu)<0.05)b.vu=0;
  if(Math.abs(b.vs)<0.05)b.vs=0;
  /* goal: only when crossing the goal line into the mouth */
  if(b.goalCool<=0&&Math.abs(b.s)<3.5&&
     ((prevU<=42.4&&b.u>42.4)||(prevU>=-42.4&&b.u<-42.4))){
    b.goalCool=3;b.u=0;b.s=0;b.vu=0;b.vs=0;
    score+=25;updateScore();queueDiscovery(25);
    toast("⚽ גול באצטדיון העירוני!","+25 נקודות בונוס · הכדור חזר למרכז המגרש");
    tone(784,0.35,0,"triangle",0.12);tone(1046,0.45,0.12,"triangle",0.12);
  }
  /* bounce off the pitch fence / brick wall */
  if(b.u>49.7){b.u=49.7;b.vu=-Math.abs(b.vu)*0.55}
  if(b.u<-49.7){b.u=-49.7;b.vu=Math.abs(b.vu)*0.55}
  if(b.s>37.7){b.s=37.7;b.vs=-Math.abs(b.vs)*0.55}
  if(b.s<-38.7){b.s=-38.7;b.vs=Math.abs(b.vs)*0.55}
  b.mesh.position.set(b.u,-2.64,b.s);
  b.mesh.rotation.z-=b.vu*dt/0.36;
  b.mesh.rotation.x+=b.vs*dt/0.36;
}
(function buildStadium(){
  var G=new THREE.Group();
  G.position.set(ST.cx,0,ST.cz);
  G.rotation.y=-Math.atan2(ST.uz,ST.ux);
  scene.add(G);
  function canvasTex(w,h,draw,rx,ry){
    var ss=texScale(w,h);
    var c=document.createElement("canvas");
    c.width=Math.round(w*ss);c.height=Math.round(h*ss);
    var g=c.getContext("2d");g.scale(ss,ss);
    draw(g,w,h);
    var t=new THREE.CanvasTexture(c);
    t.wrapS=t.wrapT=THREE.RepeatWrapping;t.colorSpace=THREE.SRGBColorSpace;
    if(rx)t.repeat.set(rx,ry||1);
    return sharpTexture(t);
  }
  var grassTex=canvasTex(1024,768,function(g,w,h){
    for(var i=0;i<12;i++){g.fillStyle=i%2?"#5d9c46":"#6cab52";g.fillRect(0,i*h/12,w,h/12)}
    for(var n=0;n<9000;n++){
      g.fillStyle=n%3?"rgba(255,255,220,0.05)":"rgba(20,60,20,0.08)";
      g.fillRect(Math.random()*w,Math.random()*h,2.2,2.2);
    }
    /* worn earth in front of the goals + centre */
    g.fillStyle="rgba(168,132,84,0.5)";
    [[52,h/2],[w-52,h/2],[w/2,h/2]].forEach(function(p){
      g.beginPath();g.ellipse(p[0],p[1],52,34,0,0,7);g.fill();
    });
  });
  var brickTex=canvasTex(512,256,function(g,w,h){
    g.fillStyle="#c9b096";g.fillRect(0,0,w,h);
    var cols=["#9a5a44","#a4654c","#8f5240","#a97152","#95573f"];
    for(var r=0;r<10;r++)for(var i=-1;i<9;i++){
      g.fillStyle=cols[Math.floor(Math.random()*cols.length)];
      g.fillRect(i*64+(r%2)*32+2,r*26+2,60,22);
    }
  });
  var rockTex=canvasTex(512,512,function(g,w,h){
    g.fillStyle="#c3a173";g.fillRect(0,0,w,h);
    for(var n=0;n<5200;n++){
      g.fillStyle=["rgba(140,105,66,0.25)","rgba(232,210,170,0.25)","rgba(110,88,58,0.2)"][n%3];
      g.fillRect(Math.random()*w,Math.random()*h,3,3);
    }
    for(var i=0;i<150;i++){
      g.fillStyle=["#9a8a74","#b09a78","#8a7a64","#c0aa84"][i%4];
      g.beginPath();
      g.ellipse(Math.random()*w,Math.random()*h,4+Math.random()*11,3+Math.random()*7,Math.random()*3,0,7);
      g.fill();
    }
    g.strokeStyle="rgba(122,132,74,0.55)";g.lineWidth=2;
    for(var j=0;j<260;j++){
      var x=Math.random()*w,y=Math.random()*h;
      g.beginPath();g.moveTo(x,y);g.lineTo(x+(Math.random()-0.5)*14,y-6-Math.random()*10);g.stroke();
    }
  });
  var chainTex=canvasTex(128,128,function(g,w,h){
    g.clearRect(0,0,w,h);
    g.strokeStyle="rgba(196,204,210,0.95)";g.lineWidth=3;
    for(var i=-4;i<9;i++){
      g.beginPath();g.moveTo(i*32,0);g.lineTo(i*32+128,128);g.stroke();
      g.beginPath();g.moveTo(i*32+128,0);g.lineTo(i*32,128);g.stroke();
    }
  });
  var doorTex=canvasTex(256,256,function(g,w,h){
    g.fillStyle="#2e6da8";g.fillRect(0,0,w,h);
    for(var x=0;x<w;x+=32){
      g.fillStyle="rgba(255,255,255,0.16)";g.fillRect(x,0,7,h);
      g.fillStyle="rgba(0,0,0,0.22)";g.fillRect(x+22,0,7,h);
    }
    g.strokeStyle="#1d4a73";g.lineWidth=14;g.strokeRect(4,4,w-8,h-8);
    g.fillStyle="#d8dee4";g.beginPath();g.arc(w-34,h/2,9,0,7);g.fill();
  });
  var concMat=new THREE.MeshLambertMaterial({color:0xd6cbb2});
  var concDark=new THREE.MeshLambertMaterial({color:0xb3a586});
  var metalMat=new THREE.MeshLambertMaterial({color:0x7d868e});
  var whiteMat=new THREE.MeshLambertMaterial({color:0xf5f2e6});
  function addBox(w,h,d,mat,u,y,s,ry,rx){
    var m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat);
    m.position.set(u,y,s);
    if(ry)m.rotation.y=ry;
    if(rx)m.rotation.x=rx;
    m.castShadow=true;m.receiveShadow=true;G.add(m);return m;
  }
  function collider(u,s,r){
    var w=stadiumWorld(u,s);ST_COLLIDERS.push([w[0],w[1],r]);
  }
  /* ---- merged concrete / earthwork geometry ---- */
  var gb=new GeoBuilder(),gbRock=new GeoBuilder(),gbWhite=new GeoBuilder();
  var C=function(hex){return new THREE.Color(hex)};
  function quadTop(b,u0,u1,s0,s1,y,col){
    b.quad([u0,y,s1],[u1,y,s1],[u1,y,s0],[u0,y,s0],col);
  }
  function wallS(b,s,u0,u1,y0,y1,col){b.quad([u0,y0,s],[u1,y0,s],[u1,y1,s],[u0,y1,s],col)}
  function wallU(b,u,s0,s1,y0,y1,col){b.quad([u,y0,s0],[u,y0,s1],[u,y1,s1],[u,y1,s0],col)}
  /* walkway ring around the grass + strip in front of the brick wall */
  quadTop(gb,-50.4,50.4,36,38.4,-2.97,C(0xcabfa4));
  quadTop(gb,-50.4,50.4,-39.5,-36,-2.97,C(0xcabfa4));
  quadTop(gb,48,50.4,-36,36,-2.97,C(0xcabfa4));
  quadTop(gb,-50.4,-48,-36,36,-2.97,C(0xcabfa4));
  /* west bare-concrete terraces: 10 wide steps, wrapping the corners */
  var aisles=[-40,-28,-4,8,20,32,44];
  for(var i=0;i<10;i++){
    var s0=38.4+i*0.9,s1=s0+0.9,hh=-2.7+i*0.3;
    var e1=s1-36,uMin=-(48+e1),uMax=48+2.4+(e1-2.4)*6/9;
    quadTop(gb,uMin,uMax,s0,s1,hh,C(i%2?0xb7ae9c:0xc0b7a4));
    wallS(gb,s0,uMin,uMax,i===0?-3:hh-0.3,hh,C(0x98907c));
    /* aisle tread patches + entrance-stair overlay */
    aisles.forEach(function(a){quadTop(gb,a-1.1,a+1.1,s0,s1,hh+0.02,C(0xe2d7ba))});
    quadTop(gb,-20,-12,s0,s1,hh+0.03,C(0xe8dec4));
  }
  /* entrance-stair side curbs (west) */
  [-20.15,-11.85].forEach(function(u){
    gb.quad([u,-2.55,38.4],[u,0.45,47.4],[u,0.05,47.4],[u,-2.95,38.4],C(0xb3a586));
  });
  /* earthy banks: east (behind brick wall), north, south + west corners */
  function bankQuad(a,b2,c,d){
    var wht=C(0xffffff);
    gbRock.quad(a,b2,c,d,wht,[[0,0],[14,0],[14,3],[0,3]]);
  }
  bankQuad([-59.4,0,-47.4],[56.4,0,-47.4],[56.4,-2.7,-39.5],[-59.4,-2.7,-39.5]);
  bankQuad([-59.4,0,38.4],[-59.4,0,-38.4],[-50.4,-3,-38.4],[-50.4,-3,38.4]);
  bankQuad([56.4,0,-38.4],[56.4,0,38.4],[50.4,-3,38.4],[50.4,-3,-38.4]);
  bankQuad([-59.4,0,47.4],[-50.4,0,47.4],[-50.4,-3,38.4],[-59.4,0,38.4]);
  bankQuad([50.4,0,47.4],[56.4,0,47.4],[56.4,0,38.4],[50.4,-3,38.4]);
  /* ramp wedges through the banks (east gate, south, north stairs) */
  function rampWedge(u0,u1,s0,s1,y0,y1,col){
    /* sloped strip from (s0,y0) to (s1,y1) spanning u0..u1, or along u
       when u0==u1 is not used; ends use rampWedgeU below */
    gb.quad([u0,y0,s0],[u1,y0,s0],[u1,y1,s1],[u0,y1,s1],col);
  }
  rampWedge(-24,-16,-38.4,-47.4,-2.94,0.06,C(0xd3c6ab));
  [-24.15,-15.85].forEach(function(u){
    gb.quad([u,-2.5,-38.4],[u,0.5,-47.4],[u,0.1,-47.4],[u,-2.9,-38.4],C(0xb3a586));
  });
  /* south ramp + north stairs (sloped strips along u) */
  gb.quad([50.4,-2.94,2],[56.4,0.06,2],[56.4,0.06,10],[50.4,-2.94,10],C(0xd3c6ab));
  gb.quad([-50.4,-2.94,-10],[-59.4,0.06,-10],[-59.4,0.06,-2],[-50.4,-2.94,-2],C(0xd3c6ab));
  for(var st=1;st<10;st++){ /* stair nosing lines on the north stairs */
    var su=-50.4-st*0.9,sy=-3+st*0.3;
    quadTop(gb,su-0.16,su+0.16,-10,-2,sy+0.115,C(0xf2b544));
  }
  /* promenade ring at street level + low back walls / curbs */
  quadTop(gb,-60.7,57.7,47.4,48.7,0.12,C(0xc9b995));
  quadTop(gb,-60.7,57.7,-48.7,-47.4,0.12,C(0xc9b995));
  quadTop(gb,-60.7,-59.4,-47.4,47.4,0.12,C(0xc9b995));
  quadTop(gb,56.4,57.7,-47.4,47.4,0.12,C(0xc9b995));
  wallS(gb,47.4,-59.4,-20,0,0.85,C(0xc9bda2));
  wallS(gb,47.4,-12,56.4,0,0.85,C(0xc9bda2));
  wallS(gb,-47.4,-59.4,-24,0,0.35,C(0xbfae90));
  wallS(gb,-47.4,-16,56.4,0,0.35,C(0xbfae90));
  wallU(gb,-59.4,-47.4,-10,0,0.35,C(0xbfae90));
  wallU(gb,-59.4,-2,47.4,0,0.35,C(0xbfae90));
  wallU(gb,56.4,-47.4,2,0,0.35,C(0xbfae90));
  wallU(gb,56.4,10,47.4,0,0.35,C(0xbfae90));
  /* white pitch markings */
  var wy=-2.95,wc=C(0xf7f4e8);
  function lineU(u,s0,s1){quadTop(gbWhite,u-0.09,u+0.09,s0,s1,wy,wc)}
  function lineS(s,u0,u1){quadTop(gbWhite,u0,u1,s-0.09,s+0.09,wy,wc)}
  lineS(27,-42,42);lineS(-27,-42,42);lineU(42,-27,27);lineU(-42,-27,27);
  lineU(0,-27,27);
  [1,-1].forEach(function(sgn){
    lineU(sgn*25.5,-20.15,20.15);
    lineS(20.15,Math.min(sgn*25.5,sgn*42),Math.max(sgn*25.5,sgn*42));
    lineS(-20.15,Math.min(sgn*25.5,sgn*42),Math.max(sgn*25.5,sgn*42));
    lineU(sgn*36.5,-9.16,9.16);
    lineS(9.16,Math.min(sgn*36.5,sgn*42),Math.max(sgn*36.5,sgn*42));
    lineS(-9.16,Math.min(sgn*36.5,sgn*42),Math.max(sgn*36.5,sgn*42));
  });
  for(var ci=0;ci<44;ci++){ /* centre circle */
    var a0=ci/44*Math.PI*2,a1=(ci+1)/44*Math.PI*2;
    gbWhite.quad(
      [Math.cos(a0)*9.06,wy,Math.sin(a0)*9.06],[Math.cos(a1)*9.06,wy,Math.sin(a1)*9.06],
      [Math.cos(a1)*9.24,wy,Math.sin(a1)*9.24],[Math.cos(a0)*9.24,wy,Math.sin(a0)*9.24],wc);
  }
  var gbMesh=gb.build(new THREE.MeshLambertMaterial({vertexColors:true,side:THREE.DoubleSide}));
  gbMesh.castShadow=true;gbMesh.receiveShadow=true;G.add(gbMesh);
  var rockMesh=gbRock.build(new THREE.MeshLambertMaterial({vertexColors:true,map:rockTex,side:THREE.DoubleSide}));
  rockMesh.receiveShadow=true;G.add(rockMesh);
  var whiteMesh=gbWhite.build(new THREE.MeshLambertMaterial({vertexColors:true,side:THREE.DoubleSide}));
  whiteMesh.receiveShadow=true;G.add(whiteMesh);

  /* ---- grass pitch with mowing stripes ---- */
  var grass=new THREE.Mesh(new THREE.PlaneGeometry(96,72),
    new THREE.MeshLambertMaterial({map:grassTex}));
  grass.rotation.x=-Math.PI/2;grass.position.y=-2.99;
  grass.receiveShadow=true;G.add(grass);
  [0,31,-31].forEach(function(u){ /* centre + penalty spots */
    var spot=new THREE.Mesh(new THREE.CircleGeometry(0.34,18),whiteMat);
    spot.rotation.x=-Math.PI/2;spot.position.set(u,-2.94,0);G.add(spot);
  });

  /* ---- east brick wall with blue doors ---- */
  [[-50.4,-24],[-16,50.4]].forEach(function(seg){
    var len=seg[1]-seg[0],mid=(seg[0]+seg[1])/2;
    var bt=registerQualityTexture(brickTex.clone());bt.needsUpdate=true;bt.repeat.set(len/7,1);
    addBox(len,2.4,0.5,new THREE.MeshLambertMaterial({map:bt}),mid,-1.8,-39.5);
    addBox(len,0.18,0.72,concMat,mid,-0.51,-39.5);
  });
  var doorMat=new THREE.MeshLambertMaterial({map:doorTex});
  var beigeDoorMat=new THREE.MeshLambertMaterial({map:doorTex,color:0xd8c9a8});
  [-44,-36,-28,-8,2,22,32,42].forEach(function(u){
    addBox(3.4,2.15,0.12,doorMat,u,-1.92,-39.16);
  });
  addBox(3.4,2.15,0.12,beigeDoorMat,12,-1.92,-39.16);
  /* gate doors swung open at the east entrance */
  [[-24,1],[-16,-1]].forEach(function(gd){
    var hinge=new THREE.Group();
    hinge.position.set(gd[0],-1.92,-39.3);
    hinge.rotation.y=gd[1]*2.35;
    var panel=new THREE.Mesh(new THREE.BoxGeometry(3.9,2.15,0.1),doorMat);
    panel.position.x=gd[1]*1.95;panel.castShadow=true;
    hinge.add(panel);G.add(hinge);
  });

  /* ---- chain-link fences (pitch fence, wall fence, rim fence) ---- */
  var fenceSegs=[
    [-50.4,38.4,-20,38.4,-3,1.15],[-12,38.4,50.4,38.4,-3,1.15],
    [-50.4,-38.4,-50.4,-10,-3,1.15],[-50.4,-2,-50.4,38.4,-3,1.15],
    [50.4,-38.4,50.4,2,-3,1.15],[50.4,10,50.4,38.4,-3,1.15],
    [-50.4,-39.5,-24,-39.5,-0.6,1.5],[-16,-39.5,50.4,-39.5,-0.6,1.5],
    [-59.55,47.55,-20,47.55,0,1.15],[-12,47.55,56.55,47.55,0,1.15],
    [-59.55,-47.55,-24,-47.55,0,1.0],[-16,-47.55,56.55,-47.55,0,1.0],
    [-59.55,-47.55,-59.55,-10,0,1.15],[-59.55,-2,-59.55,47.55,0,1.15],
    [56.55,-47.55,56.55,2,0,1.15],[56.55,10,56.55,47.55,0,1.15]
  ];
  var postSpots=[];
  fenceSegs.forEach(function(f){
    var du=f[2]-f[0],ds=f[3]-f[1],len=Math.hypot(du,ds);
    var ct=registerQualityTexture(chainTex.clone());ct.needsUpdate=true;ct.repeat.set(len/1.1,f[5]/1.1);
    var panel=new THREE.Mesh(new THREE.PlaneGeometry(len,f[5]),
      new THREE.MeshLambertMaterial({map:ct,side:THREE.DoubleSide,alphaTest:0.12}));
    panel.position.set((f[0]+f[2])/2,f[4]+f[5]/2,(f[1]+f[3])/2);
    panel.rotation.y=-Math.atan2(ds,du);
    G.add(panel);
    var rail=new THREE.Mesh(new THREE.BoxGeometry(len,0.06,0.06),metalMat);
    rail.position.set((f[0]+f[2])/2,f[4]+f[5],(f[1]+f[3])/2);
    rail.rotation.y=-Math.atan2(ds,du);
    G.add(rail);
    var n=Math.max(2,Math.round(len/4.5));
    for(var pi=0;pi<=n;pi++)
      postSpots.push([f[0]+du*pi/n,f[1]+ds*pi/n,f[4],f[5]+0.08]);
  });
  var postGeo=new THREE.CylinderGeometry(0.045,0.045,1,6);postGeo.translate(0,0.5,0);
  var posts=new THREE.InstancedMesh(postGeo,metalMat,postSpots.length);
  var dummy=new THREE.Object3D();
  postSpots.forEach(function(p,i){
    dummy.position.set(p[0],p[2],p[1]);
    dummy.rotation.set((rnd()-0.5)*0.05,0,(rnd()-0.5)*0.05);
    dummy.scale.set(1,p[3],1);dummy.updateMatrix();
    posts.setMatrixAt(i,dummy.matrix);
  });
  G.add(posts);

  /* ---- goals with nets, corner flags, training cones, ball ---- */
  var netTex=canvasTex(128,128,function(g,w,h){
    g.clearRect(0,0,w,h);g.strokeStyle="rgba(245,245,240,0.9)";g.lineWidth=2;
    for(var i=0;i<=w;i+=16){
      g.beginPath();g.moveTo(i,0);g.lineTo(i,h);g.stroke();
      g.beginPath();g.moveTo(0,i);g.lineTo(w,i);g.stroke();
    }
  },10,3);
  var netMat=new THREE.MeshBasicMaterial({map:netTex,side:THREE.DoubleSide,
    transparent:true,opacity:0.5,depthWrite:false});
  [1,-1].forEach(function(sgn){
    var gu=sgn*42;
    [-3.66,3.66].forEach(function(s){
      var post=new THREE.Mesh(new THREE.CylinderGeometry(0.09,0.09,2.44,10),whiteMat);
      post.position.set(gu,-3+1.22,s);post.castShadow=true;G.add(post);
      collider(gu,s,0.22);
      G.add(tube([gu,-0.56,s],[gu+sgn*1.9,-3,s],0.045,metalMat));
      var side=new THREE.Mesh(new THREE.PlaneGeometry(1.9,2.44),netMat);
      side.position.set(gu+sgn*0.95,-1.78,s);G.add(side);
    });
    var bar=new THREE.Mesh(new THREE.CylinderGeometry(0.09,0.09,7.5,10),whiteMat);
    bar.rotation.x=Math.PI/2;bar.position.set(gu,-0.56,0);bar.castShadow=true;G.add(bar);
    var back=new THREE.Mesh(new THREE.PlaneGeometry(7.32,2.44),netMat);
    back.position.set(gu+sgn*1.9,-1.78,0);back.rotation.y=Math.PI/2;G.add(back);
    var top=new THREE.Mesh(new THREE.PlaneGeometry(1.9,7.32),netMat);
    top.rotation.x=-Math.PI/2;top.position.set(gu+sgn*0.95,-0.58,0);G.add(top);
  });
  [[42,27],[42,-27],[-42,27],[-42,-27]].forEach(function(c){
    var pole=new THREE.Mesh(new THREE.CylinderGeometry(0.03,0.03,1.5,6),
      new THREE.MeshLambertMaterial({color:0xf2b544}));
    pole.position.set(c[0],-2.25,c[1]);G.add(pole);
    addBox(0.5,0.32,0.03,new THREE.MeshLambertMaterial({color:0xe8762c}),
      c[0]+0.26,-1.68,c[1]);
  });
  var coneGeo=new THREE.ConeGeometry(0.22,0.42,12);
  var coneMat=new THREE.MeshLambertMaterial({color:0xe85d1e});
  for(var cn=0;cn<6;cn++){
    var cone=new THREE.Mesh(coneGeo,coneMat);
    cone.position.set(6+cn*2.4,-2.79,19);cone.castShadow=true;G.add(cone);
  }
  var ballTex=canvasTex(256,128,function(g,w,h){
    g.fillStyle="#f6f4ee";g.fillRect(0,0,w,h);g.fillStyle="#22262c";
    for(var i=0;i<14;i++){
      g.beginPath();
      g.arc((i%7)*38+18,Math.floor(i/7)*64+32,13,0,7);g.fill();
    }
  });
  stadiumBall.mesh=new THREE.Mesh(new THREE.SphereGeometry(0.36,20,14),
    new THREE.MeshLambertMaterial({map:ballTex}));
  stadiumBall.mesh.position.set(0,-2.64,0);
  stadiumBall.mesh.castShadow=true;G.add(stadiumBall.mesh);
  /* team benches on the west walkway */
  [-7,7].forEach(function(u){
    addBox(4.6,0.14,0.55,concDark,u,-2.5,37.4);
    addBox(4.6,0.5,0.12,concDark,u,-2.28,37.68);
    addBox(0.16,0.5,0.5,metalMat,u-2,-2.75,37.4);
    addBox(0.16,0.5,0.5,metalMat,u+2,-2.75,37.4);
  });

  /* ---- small booth at the top of the terraces (as in the photo) ---- */
  addBox(7,2.9,3.4,new THREE.MeshLambertMaterial({color:0xe6dcc4}),26,1.45,45.4);
  addBox(7.7,0.28,4.1,concDark,26,3.04,45.4);
  var boothWin=new THREE.Mesh(new THREE.PlaneGeometry(6.2,1.15),
    new THREE.MeshLambertMaterial({color:0x2c4a5e}));
  boothWin.position.set(26,1.95,43.68);boothWin.rotation.y=Math.PI;G.add(boothWin);
  var boothWinBack=new THREE.Mesh(new THREE.PlaneGeometry(5.4,1.0),
    new THREE.MeshLambertMaterial({color:0x2c4a5e}));
  boothWinBack.position.set(26,1.95,47.12);G.add(boothWinBack);
  collider(23.4,45.4,1.9);collider(28.6,45.4,1.9);

  /* ---- entrances: west sign + ticket booth, south gate sign ---- */
  function signPlane(text,w,h,bg){
    var tt=textTexture(text,{bg:bg||"rgba(20,83,45,0.95)",fg:"#ffffff",
      fontSize:46,border:"rgba(255,255,255,0.8)"});
    var m=new THREE.Mesh(new THREE.PlaneGeometry(w,h),
      new THREE.MeshBasicMaterial({map:tt.tex}));
    return m;
  }
  [-20.7,-11.3].forEach(function(u){
    addBox(0.55,4.2,0.55,concMat,u,2.1,48.1);collider(u,48.1,0.55);
  });
  addBox(10.6,1.2,0.45,new THREE.MeshLambertMaterial({color:0x14532d}),-16,4.45,48.1);
  var sign1=signPlane("אצטדיון עירוני ערד ⚽",9.6,1.05);
  sign1.position.set(-16,4.45,48.36);G.add(sign1);
  var sign2=signPlane("אצטדיון עירוני ערד ⚽",9.6,1.05);
  sign2.position.set(-16,4.45,47.84);sign2.rotation.y=Math.PI;G.add(sign2);
  addBox(2.4,2.7,2.2,new THREE.MeshLambertMaterial({color:0xe6dcc4}),-25.5,1.35,49.2);
  addBox(2.9,0.24,2.7,concDark,-25.5,2.82,49.2);
  var tickWin=new THREE.Mesh(new THREE.PlaneGeometry(1.7,1.0),
    new THREE.MeshLambertMaterial({color:0x2c4a5e}));
  tickWin.position.set(-25.5,1.7,50.32);G.add(tickWin);
  var tickSign=signPlane("קופות",1.9,0.55,"rgba(232,118,44,0.95)");
  tickSign.position.set(-25.5,2.45,50.34);G.add(tickSign);
  collider(-25.5,49.2,1.7);
  [1.2,10.8].forEach(function(s){
    addBox(0.5,3.6,0.5,concMat,57.0,1.8,s);collider(57.0,s,0.5);
  });
  addBox(0.45,1.0,10.8,new THREE.MeshLambertMaterial({color:0x14532d}),57.0,3.85,6);
  var sign3=signPlane("כניסה לאצטדיון",7.6,0.9);
  sign3.position.set(57.26,3.85,6);sign3.rotation.y=Math.PI/2;G.add(sign3);

  /* ---- tall floodlight poles at the corners ---- */
  [[-56,44],[53,44],[-56,-44],[53,-44]].forEach(function(c){
    var w=stadiumWorld(c[0],c[1]);
    var baseY=stadiumGroundY(w[0],w[1]);
    addBox(1.3,0.7,1.3,concDark,c[0],baseY+0.35,c[1]);
    var pole=new THREE.Mesh(new THREE.CylinderGeometry(0.17,0.26,16.5,10),metalMat);
    pole.position.set(c[0],baseY+8.25,c[1]);pole.castShadow=true;G.add(pole);
    collider(c[0],c[1],0.5);
    var head=new THREE.Group();
    head.position.set(c[0],baseY+16.7,c[1]);
    head.rotation.order="YXZ";
    head.rotation.y=Math.atan2(-c[0],-c[1]);
    head.rotation.x=0.42;
    var frame=new THREE.Mesh(new THREE.BoxGeometry(2.7,1.7,0.22),
      new THREE.MeshLambertMaterial({color:0x3c4249}));
    frame.castShadow=true;head.add(frame);
    var lampMat=new THREE.MeshBasicMaterial({color:0xfff6d8});
    for(var ly=0;ly<2;ly++)for(var lx=0;lx<3;lx++){
      var lamp=new THREE.Mesh(new THREE.PlaneGeometry(0.68,0.58),lampMat);
      lamp.position.set(-0.85+lx*0.85,-0.42+ly*0.84,0.13);
      head.add(lamp);
    }
    G.add(head);
  });

  /* ---- rocks & dry bushes scattered on the earthy banks ---- */
  var rockSpots=[],bushSpots=[],guard=0;
  while(rockSpots.length<130&&guard++<3000){
    var zone=Math.floor(rnd()*3),ru,rs;
    if(zone===0){ru=-58+rnd()*7;rs=-36+rnd()*72;if(rs>-11&&rs<-1)continue}
    else if(zone===1){ru=51+rnd()*4.6;rs=-36+rnd()*72;if(rs>1&&rs<11)continue}
    else{ru=-48+rnd()*96;rs=-46+rnd()*4.6;if(ru>-25&&ru<-15)continue}
    rockSpots.push([ru,rs]);
    if(bushSpots.length<70&&rnd()<0.55)bushSpots.push([ru+(rnd()-0.5)*2,rs+(rnd()-0.5)*2]);
  }
  var rockGeo=new THREE.IcosahedronGeometry(0.42,0);
  var rocks=new THREE.InstancedMesh(rockGeo,
    new THREE.MeshLambertMaterial({color:0xa89478,flatShading:true}),rockSpots.length);
  rockSpots.forEach(function(p,i){
    var w=stadiumWorld(p[0],p[1]);
    var sc=0.5+rnd()*1.3;
    dummy.position.set(p[0],stadiumGroundY(w[0],w[1])+0.12*sc,p[1]);
    dummy.rotation.set(rnd()*3,rnd()*3,rnd()*3);
    dummy.scale.set(sc,sc*0.7,sc);dummy.updateMatrix();
    rocks.setMatrixAt(i,dummy.matrix);
  });
  rocks.castShadow=true;G.add(rocks);
  var bushGeo=new THREE.IcosahedronGeometry(0.62,1);bushGeo.scale(1,0.62,1);
  var bushes=new THREE.InstancedMesh(bushGeo,
    new THREE.MeshLambertMaterial({color:0x77804e,flatShading:true}),bushSpots.length);
  bushSpots.forEach(function(p,i){
    var w=stadiumWorld(p[0],p[1]);
    var sc=0.7+rnd()*0.9;
    dummy.position.set(p[0],stadiumGroundY(w[0],w[1])+0.3*sc,p[1]);
    dummy.rotation.set(0,rnd()*3,0);
    dummy.scale.set(sc,sc,sc);dummy.updateMatrix();
    bushes.setMatrixAt(i,dummy.matrix);
  });
  bushes.castShadow=true;G.add(bushes);

  /* ---- trees behind the east brick wall (as in the photo) ---- */
  var treeSpots=[];
  for(var tu=-46;tu<=46;tu+=6.2){
    var ts=-54-rnd()*7;
    if(tu>-27&&tu<-13&&ts>-58)continue; /* keep the gate path clear */
    treeSpots.push([tu+(rnd()-0.5)*2.4,ts]);
  }
  for(var nu=-34;nu<=34;nu+=8.5)treeSpots.push([-65-rnd()*4,nu+(rnd()-0.5)*3]);
  var worldTrees=treeSpots.map(function(p){
    var w=stadiumWorld(p[0],p[1]);
    ST_COLLIDERS.push([w[0],w[1],0.55]);
    return w;
  });
  makeTrees(worldTrees,0x4e7a43);
})();

/* ================= central bus station + roundabout =================
   Modelled on the real place (user Street View photos, Yehuda 30,
   2026-12-28): the long low beige stone-clad terminal south-west of
   the roundabout, vertical brown stripes and tall dark windows, glass
   entrance with a canopy and a yellow sign, a small side annex, a big
   red-and-white paved forecourt with teal-green arched railings, a
   tall sign pole with a red circular sign and a waiting bus. The
   roundabout island has geometric light-paved diamond patterns with
   planted beds, dry mulch, white rocks and yucca/agave plants, and a
   black-and-white curb; pedestrian-crossing signs stand at the
   approaches, and the white police station rises east of the circle
   behind a stone retaining wall. Footprints are the real OSM ones;
   the generic building rendering for these two is suppressed above. */
var TERM_COLLIDERS=[]; /* [x,z,radius,height] */
var TERM_FORECOURT=null;
var ISLAND_C=[-301,372],ISLAND_R=14.8;
var SE_BED=[[-264,412],[-251,415],[-252,431],[-266,429]];
function terminalSurface(x,z){
  if(dist2(x,z,ISLAND_C[0],ISLAND_C[1])<15.8*15.8)return "sidewalk";
  if(TERM_FORECOURT&&pointInPoly(x,z,TERM_FORECOURT))return "sidewalk";
  if(pointInPoly(x,z,SE_BED))return "path"; /* mulch bed */
  return null;
}
function collideTerminal(){
  if(dist2(player.x,player.z,-300,398)>135*135)return;
  var airH=player.y-(player.ground||0);
  for(var i=0;i<TERM_COLLIDERS.length;i++){
    var c=TERM_COLLIDERS[i];
    if(airH>c[3])continue; /* jumped clear over it */
    var dx=player.x-c[0],dz=player.z-c[1],d=Math.hypot(dx,dz),R=c[2]+0.5;
    if(d>=R)continue;
    if(d<0.001){dx=-Math.cos(player.heading);dz=-Math.sin(player.heading);d=1}
    var nx=dx/d,nz=dz/d;
    player.x=c[0]+nx*R;player.z=c[1]+nz*R;
    slideVelocity(nx,nz);
  }
}
(function buildTerminalRoundabout(){
  var G=new THREE.Group();scene.add(G);
  function canvasTex(w,h,draw,rx,ry){
    var ss=texScale(w,h);
    var c=document.createElement("canvas");
    c.width=Math.round(w*ss);c.height=Math.round(h*ss);
    var g=c.getContext("2d");g.scale(ss,ss);
    draw(g,w,h);
    var t=new THREE.CanvasTexture(c);
    t.wrapS=t.wrapT=THREE.RepeatWrapping;t.colorSpace=THREE.SRGBColorSpace;
    if(rx)t.repeat.set(rx,ry||1);
    return sharpTexture(t);
  }
  function speckle(g,w,h,n,cols,s){
    for(var i=0;i<n;i++){
      g.fillStyle=cols[i%cols.length];
      g.fillRect(Math.random()*w,Math.random()*h,s,s);
    }
  }
  function findBuilding(cx,cz,hMin,hMax){
    var best=null,bd=1e18;
    D.b.forEach(function(b){
      if(b[0]<hMin||b[0]>hMax)return;
      var pts=polyPts(b,2),mx=0,mz=0;
      pts.forEach(function(p){mx+=p[0];mz+=p[1]});
      mx/=pts.length;mz/=pts.length;
      var d=dist2(mx,mz,cx,cz);
      if(d<bd){bd=d;best={h:b[0],pts:pts,cx:mx,cz:mz}}
    });
    return best;
  }
  /* extrude a real footprint with a facade texture wrapped around its
     perimeter (u = distance along the walls), flat roof on top */
  function extrude(pts,h,tex,roofHex){
    var p=pts.slice(),area2=0,i;
    for(i=0;i<p.length;i++){
      var a=p[i],b=p[(i+1)%p.length];
      area2+=a[0]*b[1]-b[0]*a[1];
    }
    if(area2>0)p.reverse();
    var per=0;
    for(i=0;i<p.length;i++){
      var q=p[(i+1)%p.length];
      per+=Math.hypot(q[0]-p[i][0],q[1]-p[i][1]);
    }
    var gb=new GeoBuilder(),white=new THREE.Color(0xffffff),cum=0;
    for(i=0;i<p.length;i++){
      var A=p[i],Bp=p[(i+1)%p.length];
      var len=Math.hypot(Bp[0]-A[0],Bp[1]-A[1]);
      gb.quad([A[0],0,A[1]],[Bp[0],0,Bp[1]],[Bp[0],h,Bp[1]],[A[0],h,A[1]],
        white,[[cum/per,0],[(cum+len)/per,0],[(cum+len)/per,1],[cum/per,1]]);
      cum+=len;
    }
    var walls=gb.build(new THREE.MeshLambertMaterial({map:tex,vertexColors:true}),true);
    G.add(walls);
    var rgb=new GeoBuilder(),rc=new THREE.Color(roofHex);
    try{
      var shape=p.map(function(pt){return new THREE.Vector2(pt[0],pt[1])});
      THREE.ShapeUtils.triangulateShape(shape,[]).forEach(function(t){
        var A=p[t[0]],Bp=p[t[1]],C=p[t[2]];
        rgb.tri([A[0],h,A[1]],[C[0],h,C[1]],[Bp[0],h,Bp[1]],rc);
      });
    }catch(e){}
    var roof=rgb.build(new THREE.MeshLambertMaterial({vertexColors:true,side:THREE.DoubleSide}),true);
    G.add(roof);
    return per;
  }
  function addBox(w,h,d,mat,x,y,z,ry){
    var m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat);
    m.position.set(x,y,z);
    if(ry)m.rotation.y=ry;
    m.castShadow=true;m.receiveShadow=true;G.add(m);return m;
  }
  function collider(x,z,r,h){TERM_COLLIDERS.push([x,z,r,h||2.4])}
  var rockSpots=[],yuccaSpots=[];
  function addRock(x,z,s){rockSpots.push([x,z,s])}
  function addYucca(x,z,s,collide){
    yuccaSpots.push([x,z,s]);
    if(collide)collider(x,z,0.42*s,1.25*s);
  }

  /* ---------- the terminal building ---------- */
  var term=findBuilding(-320,422,3,8);
  var TERM_H=6.4;
  var termTex=canvasTex(2048,320,function(g,w,h){
    var pxm=w/101,pym=h/TERM_H; /* ~101m perimeter, drawn to scale */
    g.fillStyle="#d9c9a8";g.fillRect(0,0,w,h);
    speckle(g,w,h,5200,["rgba(160,135,95,0.16)","rgba(240,228,200,0.2)","rgba(130,108,76,0.12)"],3);
    /* stone courses */
    g.strokeStyle="rgba(150,126,90,0.4)";g.lineWidth=1.4;
    for(var y=0;y<h;y+=0.45*pym){g.beginPath();g.moveTo(0,y);g.lineTo(w,y);g.stroke()}
    for(var jx=0;jx<w;jx+=1.7*pxm){
      g.beginPath();g.moveTo(jx,0);g.lineTo(jx,h);g.stroke();
    }
    /* parapet band + coping, dark plinth */
    g.fillStyle="#c4ad84";g.fillRect(0,0,w,0.85*pym);
    g.fillStyle="#a68f66";g.fillRect(0,0,w,7);
    g.fillStyle="#8a7558";g.fillRect(0,h-0.5*pym,w,0.5*pym);
    /* vertical brown stripes with tall narrow dark windows between */
    for(var x=0.6;x<101;x+=3.35){
      g.fillStyle="#a98a63";
      g.fillRect(x*pxm,0.85*pym,0.55*pxm,h-1.35*pym);
      g.fillStyle="rgba(90,68,44,0.55)";
      g.fillRect(x*pxm,0.85*pym,3,h-1.35*pym);
      var wx=(x+1.12)*pxm,ww=1.15*pxm;
      var wy=(TERM_H-4.75)*pym,wh=3.8*pym;
      g.fillStyle="#5a4632";g.fillRect(wx-4,wy-4,ww+8,wh+8);
      var grad=g.createLinearGradient(wx,wy,wx,wy+wh);
      grad.addColorStop(0,"#4a5d63");grad.addColorStop(0.45,"#2e3d42");
      grad.addColorStop(1,"#22303a");
      g.fillStyle=grad;g.fillRect(wx,wy,ww,wh);
      g.fillStyle="rgba(255,255,255,0.22)";g.fillRect(wx+4,wy+8,ww*0.3,wh*0.55);
      g.fillStyle="#5a4632";g.fillRect(wx,wy+wh*0.52,ww,4);
    }
  });
  extrude(term.pts,TERM_H,termTex,0xbfae90);
  /* roof plant: AC boxes + a vent */
  var concMat=new THREE.MeshLambertMaterial({color:0xcabfa4});
  var metalMat=new THREE.MeshLambertMaterial({color:0x7d868e});
  [[-332,424],[-318,419],[-306,417]].forEach(function(p,i){
    addBox(2.6,1.0,1.8,metalMat,p[0],TERM_H+0.5,p[1],i*0.7);
  });
  /* front facade = longest footprint edge (faces the roundabout) */
  var F=null,E=null,frontLen=0;
  for(var fi=0;fi<term.pts.length;fi++){
    var fa=term.pts[fi],fb=term.pts[(fi+1)%term.pts.length];
    var fl=Math.hypot(fb[0]-fa[0],fb[1]-fa[1]);
    if(fl>frontLen){frontLen=fl;F=fa;E=fb}
  }
  if(E[0]<F[0]){var tmp=F;F=E;E=tmp} /* F = west end, E = east end */
  var dir=[(E[0]-F[0])/frontLen,(E[1]-F[1])/frontLen];
  var out=[-dir[1],dir[0]];
  if((term.cx-(F[0]+E[0])/2)*out[0]+(term.cz-(F[1]+E[1])/2)*out[1]>0)
    out=[-out[0],-out[1]]; /* outward, away from the building centre */
  function frontPt(t,off){
    return [F[0]+dir[0]*t*frontLen+out[0]*off,
            F[1]+dir[1]*t*frontLen+out[1]*off];
  }
  var ryFacade=-Math.atan2(dir[1],dir[0]);
  var signRy=Math.atan2(out[0],out[1]);
  function signPlane(text,w,h,bg,fg){
    var tt=textTexture(text,{bg:bg,fg:fg,fontSize:52,
      border:"rgba(255,255,255,0.65)"});
    return new THREE.Mesh(new THREE.PlaneGeometry(w,h),
      new THREE.MeshBasicMaterial({map:tt.tex}));
  }
  /* glass entrance + canopy + yellow sign, right of centre as in the photo */
  var glassTex=canvasTex(512,256,function(g,w,h){
    var grad=g.createLinearGradient(0,0,0,h);
    grad.addColorStop(0,"#5d7d8c");grad.addColorStop(0.5,"#33505e");
    grad.addColorStop(1,"#24383f");
    g.fillStyle=grad;g.fillRect(0,0,w,h);
    g.fillStyle="rgba(255,255,255,0.18)";
    g.beginPath();g.moveTo(40,h);g.lineTo(190,0);g.lineTo(280,0);
    g.lineTo(130,h);g.fill();
    g.fillStyle="#2b2f36";
    for(var x=0;x<=w;x+=64)g.fillRect(x-3,0,6,h);
    g.fillRect(0,0,w,8);g.fillRect(0,h-8,w,8);
    /* double doors in the middle */
    g.fillStyle="rgba(20,30,36,0.85)";g.fillRect(w/2-52,h*0.32,104,h*0.68);
    g.fillStyle="#d8dee4";
    g.fillRect(w/2-14,h*0.62,5,34);g.fillRect(w/2+9,h*0.62,5,34);
  });
  var entC=frontPt(0.42,0.85);
  addBox(9.4,3.5,1.7,new THREE.MeshLambertMaterial({map:glassTex}),
    entC[0],1.75,entC[1],ryFacade);
  var canC=frontPt(0.42,1.55);
  addBox(10.6,0.22,3.1,new THREE.MeshLambertMaterial({color:0x8a7558}),
    canC[0],3.72,canC[1],ryFacade);
  [-4.6,4.6].forEach(function(s){
    var pp=frontPt(0.42+s/frontLen,2.85);
    var pole=new THREE.Mesh(new THREE.CylinderGeometry(0.07,0.07,3.62,8),metalMat);
    pole.position.set(pp[0],1.81,pp[1]);pole.castShadow=true;G.add(pole);
    collider(pp[0],pp[1],0.3,3.6);
  });
  /* entrance signage as in Naama's simulation: "טרמינל" over
     "מרכז תחבורה ערד" */
  var msP=frontPt(0.42,0.22);
  var mainSign=signPlane("טרמינל",7.6,1.25,
    "rgba(58,52,40,0.96)","#ffd23e");
  mainSign.position.set(msP[0],5.62,msP[1]);mainSign.rotation.y=signRy;
  G.add(mainSign);
  var subSign=signPlane("מרכז תחבורה ערד",9.2,0.82,
    "rgba(58,52,40,0.96)","#ffffff");
  subSign.position.set(msP[0],4.62,msP[1]);subSign.rotation.y=signRy;
  G.add(subSign);
  [0.34,0.42,0.5].forEach(function(t){
    var cp=frontPt(t,0.9);collider(cp[0],cp[1],1.5,3.6);
  });
  /* small side annex at the east end, with its own yellow sign */
  var annexC=frontPt(1.24,0);
  addBox(11,4.1,7,new THREE.MeshLambertMaterial({color:0xd9c9a8}),
    annexC[0],2.05,annexC[1],ryFacade);
  addBox(11.7,0.3,7.7,concMat,annexC[0],4.25,annexC[1],ryFacade);
  [-4,-1.35,1.35,4].forEach(function(s){
    var sp=frontPt(1.24+s/frontLen,3.56);
    addBox(0.55,3.3,0.14,new THREE.MeshLambertMaterial({color:0xa98a63}),
      sp[0],1.95,sp[1],ryFacade);
  });
  var annexWin=frontPt(1.24,3.58);
  addBox(8.6,1.55,0.12,new THREE.MeshLambertMaterial({map:glassTex}),
    annexWin[0],1.75,annexWin[1],ryFacade);
  var annexSign=signPlane("קיוסק",4.6,0.9,"#ffffff","#1d6fb8");
  var asP=frontPt(1.24,3.62);
  annexSign.position.set(asP[0],3.35,asP[1]);annexSign.rotation.y=signRy;
  G.add(annexSign);
  /* blue arches across the kiosk glass front */
  var kioskBlue=new THREE.MeshLambertMaterial({color:0x1d6fb8});
  [-3.3,-1.1,1.1,3.3].forEach(function(off){
    var ap=frontPt(1.24+off/frontLen,3.78);
    var arc=new THREE.Mesh(new THREE.TorusGeometry(1.0,0.09,8,20,Math.PI),
      kioskBlue);
    arc.position.set(ap[0],2.45,ap[1]);arc.rotation.y=signRy;
    arc.castShadow=true;G.add(arc);
    [-1,1].forEach(function(sd){
      var lp=frontPt(1.24+(off+sd)/frontLen,3.78);
      var leg=new THREE.Mesh(new THREE.CylinderGeometry(0.075,0.075,2.45,8),
        kioskBlue);
      leg.position.set(lp[0],1.22,lp[1]);leg.castShadow=true;G.add(leg);
    });
  });
  [1.1,1.24,1.38].forEach(function(t){
    var cp=frontPt(t,0);collider(cp[0],cp[1],3.7,4.3);
  });

  /* ---------- red-and-white paved forecourt ---------- */
  var paveTex=canvasTex(512,512,function(g,w,h){
    var n=8,s=w/n;
    for(var i=0;i<n;i++)for(var j=0;j<n;j++){
      g.fillStyle=(i+j)%2?"#b4655a":"#e8ddc8";
      g.fillRect(i*s,j*s,s,s);
    }
    speckle(g,w,h,2600,["rgba(90,60,45,0.14)","rgba(255,250,235,0.16)"],2.4);
    g.strokeStyle="rgba(120,100,80,0.65)";g.lineWidth=3;
    for(var k=0;k<=n;k++){
      g.beginPath();g.moveTo(k*s,0);g.lineTo(k*s,h);g.stroke();
      g.beginPath();g.moveTo(0,k*s);g.lineTo(w,k*s);g.stroke();
    }
  });
  function groundQuad(corners,y,tex,uvScale){
    var gb=new GeoBuilder(),white=new THREE.Color(0xffffff);
    var d01=Math.hypot(corners[1][0]-corners[0][0],corners[1][1]-corners[0][1]);
    var d12=Math.hypot(corners[2][0]-corners[1][0],corners[2][1]-corners[1][1]);
    gb.quad([corners[0][0],y,corners[0][1]],[corners[1][0],y,corners[1][1]],
      [corners[2][0],y,corners[2][1]],[corners[3][0],y,corners[3][1]],white,
      [[0,0],[d01/uvScale,0],[d01/uvScale,d12/uvScale],[0,d12/uvScale]]);
    var m=gb.build(new THREE.MeshLambertMaterial({
      map:tex,vertexColors:true,side:THREE.DoubleSide}));
    m.receiveShadow=true;G.add(m);return m;
  }
  var fc=[frontPt(-0.26,0.1),frontPt(1.32,0.1),frontPt(1.32,10.7),frontPt(-0.26,10.7)];
  TERM_FORECOURT=fc;
  groundQuad([frontPt(-0.29,-0.2),frontPt(1.35,-0.2),
    frontPt(1.35,11.15),frontPt(-0.29,11.15)],0.075,
    canvasTex(64,64,function(g,w,h){g.fillStyle="#b3a586";g.fillRect(0,0,w,h)}),4);
  /* below asphalt height: the street clipping the forecourt's
     north-east corner draws over the paving, not under it */
  groundQuad(fc,0.095,paveTex,2.5);
  /* parking bay lines at the west end */
  var bayGb=new GeoBuilder(),bayCol=new THREE.Color(0xf5f2e6);
  for(var bt=-0.235;bt<0.1;bt+=0.078){
    var b0=frontPt(bt,5.2),b1=frontPt(bt,10.3);
    var px=dir[0]*0.09,pz=dir[1]*0.09;
    bayGb.quad([b0[0]-px,0.17,b0[1]-pz],[b0[0]+px,0.17,b0[1]+pz],
      [b1[0]+px,0.17,b1[1]+pz],[b1[0]-px,0.17,b1[1]-pz],bayCol);
  }
  var bayMesh=bayGb.build(new THREE.MeshLambertMaterial({
    vertexColors:true,side:THREE.DoubleSide}));
  bayMesh.receiveShadow=true;G.add(bayMesh);

  /* ---------- teal-green arched railings ---------- */
  var tealMat=new THREE.MeshLambertMaterial({color:0x1f7a72});
  function railing(a,b){
    var len=Math.hypot(b[0]-a[0],b[1]-a[1]);
    var n=Math.max(1,Math.round(len/2.2)),step=len/n;
    var ux=(b[0]-a[0])/len,uz=(b[1]-a[1])/len;
    var ry=-Math.atan2(uz,ux);
    var postGeo=new THREE.CylinderGeometry(0.045,0.045,1.08,7);
    postGeo.translate(0,0.54,0);
    var posts=new THREE.InstancedMesh(postGeo,tealMat,n+1);
    var arcGeo=new THREE.TorusGeometry(step/2,0.034,6,16,Math.PI);
    var arcs=new THREE.InstancedMesh(arcGeo,tealMat,n);
    var dummy=new THREE.Object3D();
    for(var i=0;i<=n;i++){
      dummy.position.set(a[0]+ux*step*i,0.1,a[1]+uz*step*i);
      dummy.rotation.set(0,0,0);dummy.scale.set(1,1,1);
      dummy.updateMatrix();posts.setMatrixAt(i,dummy.matrix);
      if(i<n){
        dummy.position.set(a[0]+ux*step*(i+0.5),0.12,a[1]+uz*step*(i+0.5));
        dummy.rotation.set(0,ry,0);
        dummy.scale.set(1,1.9/step,1); /* squash the arch to railing height */
        dummy.updateMatrix();arcs.setMatrixAt(i,dummy.matrix);
      }
    }
    posts.castShadow=true;arcs.castShadow=true;
    G.add(posts);G.add(arcs);
    G.add(tube([a[0],1.16,a[1]],[b[0],1.16,b[1]],0.045,tealMat));
    G.add(tube([a[0],0.58,a[1]],[b[0],0.58,b[1]],0.028,tealMat));
    for(var d=0.55;d<len;d+=1.1)
      collider(a[0]+ux*d,a[1]+uz*d,0.4,1.05);
  }
  /* along the forecourt edge, with a gap at the entrance crossing */
  railing(frontPt(-0.26,10.7),frontPt(0.355,10.7));
  railing(frontPt(0.485,10.7),frontPt(1.32,10.7));
  railing(frontPt(-0.26,10.7),frontPt(-0.26,4.2));
  railing(frontPt(1.32,10.7),frontPt(1.32,5.2));

  /* ---------- tall sign pole with the red circular sign ---------- */
  var poleP=frontPt(0.2,9.1);
  var signPole=new THREE.Mesh(new THREE.CylinderGeometry(0.09,0.12,7.6,9),tealMat);
  signPole.position.set(poleP[0],3.8,poleP[1]);signPole.castShadow=true;G.add(signPole);
  collider(poleP[0],poleP[1],0.35,7.6);
  var poleSignTex=canvasTex(256,400,function(g,w,h){
    g.fillStyle="#14524c";g.fillRect(0,0,w,h);
    g.strokeStyle="#e8ddc8";g.lineWidth=6;g.strokeRect(6,6,w-12,h-12);
    g.fillStyle="#ffd23e";g.textAlign="center";
    g.font="800 40px Heebo, Arial, sans-serif";
    g.fillText("תחנה",w/2,58);g.fillText("מרכזית",w/2,104);
    /* red circle with a white bus pictogram */
    g.fillStyle="#c0392b";
    g.beginPath();g.arc(w/2,212,76,0,7);g.fill();
    g.strokeStyle="#f5f2e6";g.lineWidth=7;
    g.beginPath();g.arc(w/2,212,76,0,7);g.stroke();
    g.fillStyle="#f5f2e6";
    g.fillRect(w/2-44,168,88,72);
    g.fillStyle="#14524c";
    g.fillRect(w/2-36,178,72,26);
    g.fillRect(w/2-3,178,6,26);
    g.beginPath();g.arc(w/2-26,244,11,0,7);g.fill();
    g.beginPath();g.arc(w/2+26,244,11,0,7);g.fill();
    g.fillStyle="#e8ddc8";g.font="700 27px Heebo, Arial, sans-serif";
    g.fillText("ערד",w/2,332);
    g.font="600 20px Heebo, Arial, sans-serif";
    g.fillText("אוטובוסים לכל הארץ",w/2,364);
  });
  addBox(1.75,2.75,0.16,tealMat,poleP[0],5.9,poleP[1],ryFacade);
  [1,-1].forEach(function(sgn){
    var face=new THREE.Mesh(new THREE.PlaneGeometry(1.6,2.6),
      new THREE.MeshBasicMaterial({map:poleSignTex}));
    face.position.set(poleP[0]+out[0]*0.1*sgn,5.9,poleP[1]+out[1]*0.1*sgn);
    face.rotation.y=sgn>0?signRy:signRy+Math.PI;
    G.add(face);
  });

  /* ---------- forecourt lamps, benches, planters ---------- */
  [0.1,0.62,1.22].forEach(function(t){
    var lp=frontPt(t,9.9);
    var pole=new THREE.Mesh(new THREE.CylinderGeometry(0.08,0.11,7,8),metalMat);
    pole.position.set(lp[0],3.5,lp[1]);pole.castShadow=true;G.add(pole);
    [-1,1].forEach(function(s){
      var tip=[lp[0]+dir[0]*1.5*s,lp[1]+dir[1]*1.5*s];
      G.add(tube([lp[0],6.95,lp[1]],[tip[0],7.25,tip[1]],0.05,metalMat));
      addBox(0.85,0.14,0.34,new THREE.MeshLambertMaterial({
        color:0x3c4249,emissive:0x554411}),tip[0],7.22,tip[1],ryFacade);
    });
    collider(lp[0],lp[1],0.35,7);
  });
  [0.29,0.55].forEach(function(t){
    var bp=frontPt(t,2.3);
    addBox(2.3,0.12,0.55,new THREE.MeshLambertMaterial({color:0x9a6b42}),
      bp[0],0.52,bp[1],ryFacade);
    var backP=frontPt(t,1.98);
    addBox(2.3,0.5,0.1,tealMat,backP[0],0.82,backP[1],ryFacade);
    [-0.95,0.95].forEach(function(s){
      var lp2=frontPt(t+s/frontLen,2.3);
      addBox(0.12,0.52,0.5,metalMat,lp2[0],0.26,lp2[1],ryFacade);
    });
    collider(bp[0],bp[1],1.05,1.0);
  });
  [0.18,0.66].forEach(function(t){
    var pp=frontPt(t,2.3);
    addBox(2.4,0.58,0.9,concMat,pp[0],0.29,pp[1],ryFacade);
    [-0.7,0,0.7].forEach(function(s){
      var yp=frontPt(t+s/frontLen,2.3);
      addYucca(yp[0],yp[1],0.62,false);
      addRock(yp[0]+dir[0]*0.32,yp[1]+dir[1]*0.32,0.34);
    });
    collider(pp[0],pp[1],1.15,0.95);
  });

  /* palms, shade trees and a bush row on the wide paved forecourt
     (clearance-checked so nothing stands on the asphalt) */
  var foreTrees=[];
  [[-0.16,8.9],[0.08,9.2],[0.3,8.9],[0.58,9.2],[0.96,8.9],[1.26,9.2]]
    .forEach(function(o){
      var tp=frontPt(o[0],o[1]);
      if(roadClearance(tp[0],tp[1]).c>=1.1){
        foreTrees.push(tp);collider(tp[0],tp[1],0.55,7);
      }
    });
  if(foreTrees.length)makeTrees(foreTrees,0x4f8a3e,0.55);
  var bushMat=new THREE.MeshLambertMaterial({color:0x4e7a3a,flatShading:true});
  var bushMat2=new THREE.MeshLambertMaterial({color:0x5c8a48,flatShading:true});
  for(var bt2=0.02;bt2<1.3;bt2+=0.055){
    if((bt2>0.6&&bt2<0.9)||(bt2>0.32&&bt2<0.53))continue; /* bus + entrance clear */
    var bp2=frontPt(bt2,3.1);
    var bush=new THREE.Mesh(new THREE.IcosahedronGeometry(0.62,0),
      (Math.round(bt2*100)%2)?bushMat:bushMat2);
    bush.position.set(bp2[0],0.5,bp2[1]);
    bush.scale.set(1.25,0.8,1);
    bush.castShadow=true;G.add(bush);
  }

  /* ---------- a waiting bus + parked cars ---------- */
  var busSideTex=canvasTex(1024,256,function(g,w,h){
    g.fillStyle="#f0ede4";g.fillRect(0,0,w,h);
    g.fillStyle="#1f7a72";g.fillRect(0,h*0.62,w,h*0.2);
    g.fillStyle="#e8762c";g.fillRect(0,h*0.58,w,7);
    g.fillStyle="#2c3e4a";
    for(var x=36;x<w-70;x+=92)g.fillRect(x,h*0.16,76,h*0.34);
    g.fillStyle="rgba(255,255,255,0.25)";
    for(var x2=36;x2<w-70;x2+=92)g.fillRect(x2+6,h*0.2,20,h*0.26);
    g.fillStyle="#22262c";
    g.beginPath();g.arc(w*0.18,h*0.94,42,0,7);g.fill();
    g.beginPath();g.arc(w*0.82,h*0.94,42,0,7);g.fill();
    /* blank advertising panel, as in the simulation */
    g.fillStyle="#f7f4ea";g.fillRect(w*0.3,h*0.4,w*0.4,h*0.4);
    g.strokeStyle="#8a929c";g.lineWidth=5;
    g.strokeRect(w*0.3,h*0.4,w*0.4,h*0.4);
    g.fillStyle="#6a7078";g.textAlign="center";g.textBaseline="middle";
    g.font="800 44px Heebo, Arial, sans-serif";
    g.fillText("שטח פרסום",w/2,h*0.6);
  });
  var busC=frontPt(0.74,6.7);
  var bus=new THREE.Group();
  bus.position.set(busC[0],0,busC[1]);bus.rotation.y=ryFacade;G.add(bus);
  var busBody=new THREE.Mesh(new THREE.BoxGeometry(11,2.55,2.55),
    new THREE.MeshLambertMaterial({color:0xf0ede4}));
  busBody.position.y=1.78;busBody.castShadow=true;bus.add(busBody);
  [1,-1].forEach(function(s){
    var side=new THREE.Mesh(new THREE.PlaneGeometry(10.9,2.45),
      new THREE.MeshLambertMaterial({map:busSideTex}));
    side.position.set(0,1.78,s*1.29);
    if(s<0)side.rotation.y=Math.PI;
    bus.add(side);
  });
  var shield=new THREE.Mesh(new THREE.PlaneGeometry(2.3,1.15),
    new THREE.MeshLambertMaterial({color:0x2c3e4a}));
  shield.position.set(5.51,2.15,0);shield.rotation.y=Math.PI/2;bus.add(shield);
  var dest=signPlane("ערד 🚌",1.7,0.42,"#22262c","#ffb26b");
  dest.position.set(5.52,2.95,0);dest.rotation.y=Math.PI/2;bus.add(dest);
  var busRoof=new THREE.Mesh(new THREE.BoxGeometry(4.2,0.28,1.7),metalMat);
  busRoof.position.set(-0.6,3.2,0);busRoof.castShadow=true;bus.add(busRoof);
  [[-3.6,1.24],[3.6,1.24],[-3.6,-1.24],[3.6,-1.24]].forEach(function(p){
    var wheel=new THREE.Mesh(new THREE.CylinderGeometry(0.52,0.52,0.34,16),
      new THREE.MeshLambertMaterial({color:0x22262c}));
    wheel.rotation.x=Math.PI/2;
    wheel.position.set(p[0],0.52,p[1]);wheel.castShadow=true;bus.add(wheel);
  });
  [0.63,0.74,0.85].forEach(function(t){
    var cp=frontPt(t,6.7);collider(cp[0],cp[1],2.15,3.2);
  });
  var carCols=[0xf0f0ee,0x8a929c,0x7a2e2e,0x2e5a7a];
  [-0.195,-0.117,-0.039,0.039].forEach(function(t,i){
    var cp=frontPt(t,7.5);
    var car=new THREE.Group();
    car.position.set(cp[0],0.1,cp[1]);car.rotation.y=signRy;G.add(car);
    var paint=new THREE.MeshStandardMaterial({
      color:carCols[i%carCols.length],roughness:0.38,metalness:0.22});
    var body=new THREE.Mesh(new THREE.SphereGeometry(0.5,20,14),paint);
    body.scale.set(1.78,1.05,4.25);body.position.y=0.62;
    body.castShadow=true;car.add(body);
    var skirt=new THREE.Mesh(new THREE.BoxGeometry(1.72,0.34,4.05),
      new THREE.MeshLambertMaterial({color:0x2c3038}));
    skirt.position.y=0.34;car.add(skirt);
    var cab=new THREE.Mesh(new THREE.SphereGeometry(0.5,20,14),
      new THREE.MeshStandardMaterial({color:0x22384a,roughness:0.22,metalness:0.3}));
    cab.scale.set(1.56,0.95,2.15);cab.position.set(0,1.14,0.12);
    cab.castShadow=true;car.add(cab);
    var roof=new THREE.Mesh(new THREE.SphereGeometry(0.5,16,10),paint);
    roof.scale.set(1.5,0.22,1.9);roof.position.set(0,1.52,0.1);car.add(roof);
    [[-0.8,-1.38],[0.8,-1.38],[-0.8,1.38],[0.8,1.38]].forEach(function(p){
      var wheel=new THREE.Mesh(new THREE.CylinderGeometry(0.345,0.345,0.24,18),
        new THREE.MeshLambertMaterial({color:0x1c1e22}));
      wheel.rotation.z=Math.PI/2;wheel.position.set(p[0],0.345,p[1]);
      wheel.castShadow=true;car.add(wheel);
      var hub=new THREE.Mesh(new THREE.CylinderGeometry(0.19,0.19,0.255,14),
        new THREE.MeshLambertMaterial({color:0xc9ced4}));
      hub.rotation.z=Math.PI/2;hub.position.copy(wheel.position);car.add(hub);
    });
    [-0.55,0.55].forEach(function(off){
      var head=new THREE.Mesh(new THREE.SphereGeometry(0.1,10,8),
        new THREE.MeshBasicMaterial({color:0xfff3c4}));
      head.scale.set(1.3,0.72,0.55);head.position.set(off,0.7,-2.08);car.add(head);
      var tail=new THREE.Mesh(new THREE.BoxGeometry(0.42,0.13,0.05),
        new THREE.MeshBasicMaterial({color:0xd93a2e}));
      tail.position.set(off,0.74,2.1);car.add(tail);
    });
    collider(cp[0],cp[1],1.95,1.55);
  });

  /* ---------- the roundabout island: diamond paving + planted beds ---------- */
  var mulchTex=canvasTex(512,512,function(g,w,h){
    g.fillStyle="#6b4a33";g.fillRect(0,0,w,h);
    speckle(g,w,h,9000,["rgba(46,30,18,0.5)","rgba(150,110,74,0.45)",
      "rgba(110,80,52,0.5)","rgba(190,155,110,0.3)"],3.4);
  });
  var islandTex=canvasTex(1024,1024,function(g,w,h){
    g.fillStyle="#d8cdb2";g.fillRect(0,0,w,h);
    g.save();
    g.beginPath();g.arc(512,512,512,0,7);g.clip();
    /* geometric diamond lattice: light paving alternating with
       planted beds, as in the photo */
    g.translate(512,512);g.rotate(Math.PI/4);
    var cell=128;
    for(var i=-7;i<7;i++)for(var j=-7;j<7;j++){
      var kind=((i+j)%3+3)%3;
      g.fillStyle=kind===0?"#6b4a33":kind===1?"#6d8f4e":"#e2d8c0";
      g.fillRect(i*cell,j*cell,cell,cell);
      if(kind!==2){
        for(var n=0;n<130;n++){
          g.fillStyle=kind===0?"rgba(46,30,18,0.45)":"rgba(52,84,36,0.5)";
          g.fillRect(i*cell+Math.random()*cell,j*cell+Math.random()*cell,4,4);
        }
      }
    }
    g.strokeStyle="#f5f0e0";g.lineWidth=13;
    for(var k=-7;k<=7;k++){
      g.beginPath();g.moveTo(k*cell,-920);g.lineTo(k*cell,920);g.stroke();
      g.beginPath();g.moveTo(-920,k*cell);g.lineTo(920,k*cell);g.stroke();
    }
    g.restore();
    /* dry mulch ring around the edge + planted centre */
    g.strokeStyle="#6b4a33";g.lineWidth=86;
    g.beginPath();g.arc(512,512,468,0,7);g.stroke();
    for(var n2=0;n2<2600;n2++){
      var an=Math.random()*Math.PI*2,rr=428+Math.random()*80;
      g.fillStyle=n2%2?"rgba(46,30,18,0.5)":"rgba(170,132,90,0.45)";
      g.fillRect(512+Math.cos(an)*rr,512+Math.sin(an)*rr,4,4);
    }
    g.strokeStyle="#f5f0e0";g.lineWidth=10;
    g.beginPath();g.arc(512,512,420,0,7);g.stroke();
    g.fillStyle="#5d8446";
    g.beginPath();g.arc(512,512,118,0,7);g.fill();
    g.strokeStyle="#6b4a33";g.lineWidth=26;
    g.beginPath();g.arc(512,512,128,0,7);g.stroke();
    speckle(g,w,h,1500,["rgba(120,100,70,0.18)","rgba(255,250,235,0.2)"],3);
  });
  var island=new THREE.Mesh(
    new THREE.CylinderGeometry(ISLAND_R,ISLAND_R+0.45,0.24,56),
    [new THREE.MeshLambertMaterial({map:mulchTex}),
     new THREE.MeshLambertMaterial({map:islandTex}),
     new THREE.MeshLambertMaterial({color:0x6b4a33})]);
  island.position.set(ISLAND_C[0],0.12,ISLAND_C[1]);
  island.receiveShadow=true;G.add(island);
  /* black-and-white curb ring around the island: one smooth annulus */
  smoothCurbRing(ISLAND_C[0],ISLAND_C[1],ISLAND_R+0.42,ISLAND_R+0.42,
    [0x2b2f36,0xf5f2e6],G,0.32);
  /* white rocks + yucca/agave on the island */
  for(var ri=0;ri<52;ri++){
    var ra=rnd()*Math.PI*2,rr2=11.2+rnd()*2.7;
    var rx=ISLAND_C[0]+Math.cos(ra)*rr2,rz=ISLAND_C[1]+Math.sin(ra)*rr2;
    var rs=0.45+rnd()*0.65;
    addRock(rx,rz,rs);
    if(rs>0.82)collider(rx,rz,0.55,0.85);
  }
  for(var rj=0;rj<22;rj++){
    var ra2=rnd()*Math.PI*2,rr3=3+rnd()*7.6;
    addRock(ISLAND_C[0]+Math.cos(ra2)*rr3,ISLAND_C[1]+Math.sin(ra2)*rr3,
      0.35+rnd()*0.5);
  }
  for(var yi=0;yi<20;yi++){
    var ya=yi/20*Math.PI*2+rnd()*0.24,yr=10.6+rnd()*2.6;
    addYucca(ISLAND_C[0]+Math.cos(ya)*yr,ISLAND_C[1]+Math.sin(ya)*yr,
      0.95+rnd()*0.55,true);
  }
  for(var yj=0;yj<11;yj++){
    var ya2=rnd()*Math.PI*2,yr2=1.2+rnd()*8.4;
    addYucca(ISLAND_C[0]+Math.cos(ya2)*yr2,ISLAND_C[1]+Math.sin(ya2)*yr2,
      0.8+rnd()*0.6,true);
  }
  /* landscaped corner bed south-east of the circle (mulch, rocks, yucca) */
  groundQuad(SE_BED,0.16,mulchTex,3);
  for(var bi2=0;bi2<15;bi2++)
    addRock(-265+rnd()*13,413.5+rnd()*16,0.4+rnd()*0.6);
  [[-261,417],[-256,421],[-262,426],[-254,428],[-258,414.5]].forEach(function(p){
    addYucca(p[0],p[1],1.0+rnd()*0.4,true);
  });
  (function(){ /* black-and-white curb along the bed's road edge */
    var a=[-266,429],b=[-264,412],n=9;
    var geo=new THREE.BoxGeometry(1.7,0.3,0.45);
    var mesh=new THREE.InstancedMesh(geo,
      new THREE.MeshLambertMaterial({color:0xffffff}),n);
    var dummy=new THREE.Object3D(),col=new THREE.Color();
    var ry=-Math.atan2(b[1]-a[1],b[0]-a[0]);
    for(var i=0;i<n;i++){
      var t=(i+0.5)/n;
      dummy.position.set(a[0]+(b[0]-a[0])*t,0.15,a[1]+(b[1]-a[1])*t);
      dummy.rotation.set(0,ry,0);dummy.scale.set(1,1,1);
      dummy.updateMatrix();mesh.setMatrixAt(i,dummy.matrix);
      mesh.setColorAt(i,col.set(i%2?0x2b2f36:0xf5f2e6));
    }
    mesh.castShadow=true;G.add(mesh);
  })();

  /* ---------- the white police station east of the circle ---------- */
  var police=findBuilding(-248,391,12,20);
  var POL_H=15.9;
  var policeTex=canvasTex(1024,640,function(g,w,h){
    var pxm=w/66,pym=h/POL_H;
    g.fillStyle="#eef0ea";g.fillRect(0,0,w,h);
    speckle(g,w,h,2400,["rgba(170,175,165,0.18)","rgba(255,255,255,0.25)"],3);
    g.fillStyle="#d5d9d2";g.fillRect(0,0,w,1.0*pym); /* top band */
    g.fillStyle="#b9beb4";g.fillRect(0,0,w,6);
    g.fillStyle="#c9cdc2";g.fillRect(0,h-1.1*pym,w,1.1*pym); /* ground floor */
    for(var x=0.4;x<66;x+=3.3){ /* pilasters + window grid */
      g.fillStyle="rgba(180,186,176,0.8)";
      g.fillRect(x*pxm,1.0*pym,0.34*pxm,h-2.1*pym);
      for(var f=0;f<5;f++){
        var wy=(POL_H-(2.9+f*2.9))*pym,wh=1.7*pym;
        var wx=(x+0.75)*pxm,ww=1.7*pxm;
        g.fillStyle="#8a929c";g.fillRect(wx-3,wy-3,ww+6,wh+6);
        var grad=g.createLinearGradient(wx,wy,wx,wy+wh);
        grad.addColorStop(0,"#7d99ac");grad.addColorStop(1,"#3d5566");
        g.fillStyle=grad;g.fillRect(wx,wy,ww,wh);
        g.fillStyle="rgba(255,255,255,0.3)";g.fillRect(wx+4,wy+5,ww*0.28,wh*0.5);
      }
    }
  });
  extrude(police.pts,POL_H,policeTex,0xc9cdc2);
  [[-254,390],[-245,394]].forEach(function(p,i){
    addBox(2.8,1.1,2.0,metalMat,p[0],POL_H+0.55,p[1],i*0.9);
  });
  /* POLICE sign on the face toward the roundabout */
  var pF=null,pE=null,pLen=0;
  for(var pi2=0;pi2<police.pts.length;pi2++){
    var pa=police.pts[pi2],pb=police.pts[(pi2+1)%police.pts.length];
    var pl=Math.hypot(pb[0]-pa[0],pb[1]-pa[1]);
    if(pl>pLen){pLen=pl;pF=pa;pE=pb}
  }
  var pDir=[(pE[0]-pF[0])/pLen,(pE[1]-pF[1])/pLen];
  var pOut=[-pDir[1],pDir[0]];
  var pMid=[(pF[0]+pE[0])/2,(pF[1]+pE[1])/2];
  if((police.cx-pMid[0])*pOut[0]+(police.cz-pMid[1])*pOut[1]>0)
    pOut=[-pOut[0],-pOut[1]];
  var polSign=signPlane("משטרת ערד · POLICE",13,1.5,"#f5f6f2","#1d4e89");
  polSign.position.set(pMid[0]+pOut[0]*0.2,14.35,pMid[1]+pOut[1]*0.2);
  polSign.rotation.y=Math.atan2(pOut[0],pOut[1]);
  G.add(polSign);
  /* antenna mast on the roof, as in the photo */
  var mast=new THREE.Mesh(new THREE.CylinderGeometry(0.06,0.1,8.5,7),metalMat);
  mast.position.set(police.cx,POL_H+4.25,police.cz);
  mast.castShadow=true;G.add(mast);
  [2.2,4.4,6.4].forEach(function(dy,i){
    addBox(2.4-i*0.55,0.09,0.09,metalMat,police.cx,POL_H+dy,police.cz,i*0.8);
  });
  var beaconLight=new THREE.Mesh(new THREE.SphereGeometry(0.17,10,8),
    new THREE.MeshBasicMaterial({color:0xd94f2a}));
  beaconLight.position.set(police.cx,POL_H+8.6,police.cz);G.add(beaconLight);
  addLabel("משטרת ערד",police.cx,police.cz,26,4.2,
    "rgba(29,78,137,0.9)","#ffffff",700);
  /* stone retaining wall + trees in front of the station */
  var stoneTex=canvasTex(512,256,function(g,w,h){
    g.fillStyle="#c9b096";g.fillRect(0,0,w,h);
    var cols=["#b8a284","#c4ae8e","#a89272","#cdb694","#b09a78"];
    for(var r=0;r<6;r++)for(var i=-1;i<7;i++){
      g.fillStyle=cols[Math.floor(Math.random()*cols.length)];
      var sx=i*84+(r%2)*42+3,sy=r*43+3;
      g.beginPath();
      if(g.roundRect)g.roundRect(sx,sy,78,37,9);else g.rect(sx,sy,78,37);
      g.fill();
    }
    speckle(g,w,h,1800,["rgba(110,90,64,0.25)","rgba(240,228,200,0.2)"],3);
  });
  var wallPts=[[-272,375],[-264,368],[-252,366],[-242,376]];
  for(var wi=0;wi<wallPts.length-1;wi++){
    var wa=wallPts[wi],wb=wallPts[wi+1];
    var wl=Math.hypot(wb[0]-wa[0],wb[1]-wa[1]);
    var wry=-Math.atan2(wb[1]-wa[1],wb[0]-wa[0]);
    var wt=registerQualityTexture(stoneTex.clone());wt.needsUpdate=true;wt.repeat.set(wl/6,1);
    addBox(wl,1.05,0.45,new THREE.MeshLambertMaterial({map:wt}),
      (wa[0]+wb[0])/2,0.52,(wa[1]+wb[1])/2,wry);
    addBox(wl,0.14,0.62,concMat,(wa[0]+wb[0])/2,1.11,(wa[1]+wb[1])/2,wry);
    for(var wd=1;wd<wl;wd+=2)
      collider(wa[0]+(wb[0]-wa[0])*wd/wl,wa[1]+(wb[1]-wa[1])*wd/wl,0.55,1.1);
  }
  var policeTrees=[[-262,372],[-254,369],[-268,379],[-246,372]];
  policeTrees.forEach(function(p){collider(p[0],p[1],0.55,3)});
  makeTrees(policeTrees,0x4e7a43);
  [[-258,374],[-250,371],[-265,366]].forEach(function(p){
    addYucca(p[0],p[1],0.95,true);
    addRock(p[0]+1.1,p[1]+0.7,0.55);
  });

  /* ---------- pedestrian-crossing signs at the approaches ---------- */
  var crossingTex=canvasTex(256,256,function(g,w,h){
    g.fillStyle="#1d5fa8";g.fillRect(0,0,w,h);
    g.strokeStyle="#f5f2e6";g.lineWidth=10;g.strokeRect(8,8,w-16,h-16);
    g.fillStyle="#f5f2e6";
    g.beginPath();
    g.moveTo(w/2,34);g.lineTo(w-36,h-40);g.lineTo(36,h-40);
    g.closePath();g.fill();
    /* pedestrian pictogram */
    g.strokeStyle="#1d2733";g.fillStyle="#1d2733";
    g.lineWidth=13;g.lineCap="round";
    g.beginPath();g.arc(w/2+4,102,15,0,7);g.fill();
    g.beginPath();g.moveTo(w/2,122);g.lineTo(w/2-4,158);g.stroke();
    g.beginPath();g.moveTo(w/2-2,132);g.lineTo(w/2-30,152);g.stroke();
    g.beginPath();g.moveTo(w/2-2,132);g.lineTo(w/2+26,146);g.stroke();
    g.beginPath();g.moveTo(w/2-4,158);g.lineTo(w/2-26,192);g.stroke();
    g.beginPath();g.moveTo(w/2-4,158);g.lineTo(w/2+24,188);g.stroke();
    /* zebra stripes under the feet */
    g.fillRect(w/2-52,202,26,12);g.fillRect(w/2-13,202,26,12);
    g.fillRect(w/2+26,202,26,12);
  });
  /* [x,z, facing normal x, facing normal z] — signs face the drivers */
  [[-260,434,0,1],[-350,418,-0.88,0.47],[-244,354,0.85,-0.53],
   [-332,350,-0.45,-0.89],[-334,394,-0.88,0.47]].forEach(function(s){
    var pole=new THREE.Mesh(new THREE.CylinderGeometry(0.055,0.055,3.3,7),metalMat);
    pole.position.set(s[0],1.65,s[1]);pole.castShadow=true;G.add(pole);
    var ry=Math.atan2(s[2],s[3]);
    [0,Math.PI].forEach(function(flip){
      var face=new THREE.Mesh(new THREE.PlaneGeometry(0.98,0.98),
        new THREE.MeshBasicMaterial({map:crossingTex}));
      face.position.set(s[0]+s[2]*0.04*(flip?-1:1),2.85,
        s[1]+s[3]*0.04*(flip?-1:1));
      face.rotation.y=ry+flip;
      G.add(face);
    });
    addBox(1.04,1.04,0.06,metalMat,s[0],2.85,s[1],ry);
    collider(s[0],s[1],0.32,3.3);
  });
  /* blue mandatory-direction signs on the island edge */
  var dirSignTex=canvasTex(256,256,function(g,w,h){
    g.fillStyle="#1d5fa8";
    g.beginPath();g.arc(128,128,124,0,7);g.fill();
    g.strokeStyle="#f5f2e6";g.lineWidth=9;
    g.beginPath();g.arc(128,128,116,0,7);g.stroke();
    g.strokeStyle="#f5f2e6";g.lineWidth=26;g.lineCap="round";
    g.beginPath();g.arc(128,140,62,Math.PI*1.05,Math.PI*1.95);g.stroke();
    g.fillStyle="#f5f2e6";
    g.beginPath();
    g.moveTo(196,96);g.lineTo(228,150);g.lineTo(164,150);
    g.closePath();g.fill();
  });
  [[0,1],[-0.88,0.47],[0,-1],[0.85,-0.53]].forEach(function(n){
    var px=ISLAND_C[0]+n[0]*13.1,pz=ISLAND_C[1]+n[1]*13.1;
    var pole=new THREE.Mesh(new THREE.CylinderGeometry(0.05,0.05,1.7,7),metalMat);
    pole.position.set(px,0.95,pz);pole.castShadow=true;G.add(pole);
    var face=new THREE.Mesh(new THREE.CircleGeometry(0.47,28),
      new THREE.MeshBasicMaterial({map:dirSignTex,transparent:true}));
    face.position.set(px+n[0]*0.05,1.95,pz+n[1]*0.05);
    face.rotation.y=Math.atan2(n[0],n[1]);
    G.add(face);
    collider(px,pz,0.3,2.2);
  });

  /* ---------- white rocks + yucca (instanced) ---------- */
  var rockGeo=new THREE.IcosahedronGeometry(0.55,0);
  var rocks=new THREE.InstancedMesh(rockGeo,
    new THREE.MeshLambertMaterial({color:0xffffff,flatShading:true}),
    Math.max(1,rockSpots.length));
  var dummy=new THREE.Object3D(),rcol=new THREE.Color();
  rockSpots.forEach(function(p,i){
    dummy.position.set(p[0],0.16*p[2],p[1]);
    dummy.rotation.set(rnd()*3,rnd()*3,rnd()*3);
    dummy.scale.set(p[2],p[2]*0.62,p[2]*(0.8+rnd()*0.4));
    dummy.updateMatrix();rocks.setMatrixAt(i,dummy.matrix);
    rocks.setColorAt(i,rcol.set(0xe8e2d4).offsetHSL(0,0,(rnd()-0.5)*0.07));
  });
  rocks.castShadow=true;rocks.receiveShadow=true;G.add(rocks);
  var yuccaTex=canvasTex(256,256,function(g,w,h){
    g.clearRect(0,0,w,h);
    var cols=["#5d7d4a","#6d8f52","#4e6d42","#7d9a5e","#66855a"];
    for(var i=0;i<34;i++){
      var ang=(-82+i*(164/33))*Math.PI/180;
      var len=120+Math.random()*95-Math.abs(i-16.5)*2.2;
      var bx=w/2,by=h-14;
      var tx=bx+Math.sin(ang)*len,ty=by-Math.cos(ang)*len;
      var px2=Math.cos(ang)*7,py2=Math.sin(ang)*7;
      g.fillStyle=cols[i%cols.length];
      g.beginPath();
      g.moveTo(bx-px2,by-py2);g.lineTo(tx,ty);g.lineTo(bx+px2,by+py2);
      g.closePath();g.fill();
    }
    g.fillStyle="#4a3a28";
    g.beginPath();g.ellipse(w/2,h-12,26,12,0,0,7);g.fill();
  });
  var yuccaGeo=new THREE.PlaneGeometry(1.7,1.35);
  yuccaGeo.translate(0,0.6,0);
  var yuccas=new THREE.InstancedMesh(yuccaGeo,
    new THREE.MeshLambertMaterial({map:yuccaTex,alphaTest:0.32,
      side:THREE.DoubleSide}),Math.max(1,yuccaSpots.length*2));
  yuccaSpots.forEach(function(p,i){
    for(var k=0;k<2;k++){
      dummy.position.set(p[0],0.1,p[1]);
      dummy.rotation.set(0,rnd()*3+k*Math.PI/2,0);
      dummy.scale.set(p[2],p[2],p[2]);
      dummy.updateMatrix();
      yuccas.setMatrixAt(i*2+k,dummy.matrix);
    }
  });
  yuccas.castShadow=true;G.add(yuccas);
})();
/* ================= hand-modelled landmarks =================
   Five places modelled on the user's Google Street View screenshots
   (2026-12-28, reference only, nothing rendered from the photos):
   Arad Mall (קניון ערד) — huge low beige stone-panel box, orange
   Shufersal signs, entrance pergola with teal beams, tall orange
   pylon sign, teal fences/railings, palm row on Yerushalayim st;
   the municipal market (שוק עירוני) — iconic white tensile fabric
   tent roof with sail peaks on tall masts, open sides, blue small
   canopies, chain-link fence, brick plaza and parking;
   Mitzpe Moav (מצפה מואב) — brick observation plaza at the end of
   Moav st, curved stone wall, desert gravel, path to the hilltop
   white Tumarkin plane sculpture over the Dead Sea vista;
   Gan HaHamisha (גן החמישה) — memorial park by road 31: tall
   stacked-stone bulbusim column, Israeli flags, white curved
   concrete memorial, stone terraces, lawns and lavender rows;
   Eagles Park (פארק הנשרים) — tall weathered poles with carved
   eagles on top, one pair draped with a carved snake, circular
   stone bench rings, paved path, rocks and grass terrace.
   Footprints/positions are the real OSM ones; generic building
   rendering for the mall/market/Moav bits is suppressed above.
   Everything procedural canvas textures, painted in code. */
var LAND_COLLIDERS=[]; /* [x,z,radius,height] */
var LAND_SURF=[]; /* [kind, polygon] paved/gravel surfaces */
var LAND_CENTERS=[[-563,31,165],[-560,680,140],[2580,-65,150],
  [-591,558,105],[-1602,1082,105],
  /* batch 2 */
  [-460,330,230],[-483,469,90],[34,-127,90],[-434,155,90],[-950,645,200],
  [1835,-55,190]];
function landmarkSurface(x,z){
  var best=null,bestArea=1e18;
  for(var i=0;i<LAND_SURF.length;i++){
    var s=LAND_SURF[i];
    if(s[2]<bestArea&&pointInPoly(x,z,s[1])){best=s[0];bestArea=s[2]}
  }
  return best;
}
function collideLandmarks(){
  var near=false;
  for(var i=0;i<LAND_CENTERS.length;i++){
    var c=LAND_CENTERS[i];
    if(dist2(player.x,player.z,c[0],c[1])<c[2]*c[2]){near=true;break}
  }
  if(!near)return;
  var airH=player.y-(player.ground||0);
  for(var j=0;j<LAND_COLLIDERS.length;j++){
    var col=LAND_COLLIDERS[j];
    if(airH>col[3])continue;
    var dx=player.x-col[0],dz=player.z-col[1];
    var d=Math.hypot(dx,dz),R=col[2]+0.5;
    if(d>=R)continue;
    if(d<0.001){dx=-Math.cos(player.heading);dz=-Math.sin(player.heading);d=1}
    var nx=dx/d,nz=dz/d;
    player.x=col[0]+nx*R;player.z=col[1]+nz*R;
    slideVelocity(nx,nz);
  }
}
(function buildLandmarks(){
  var G=new THREE.Group();scene.add(G);
  function canvasTex(w,h,draw,rx,ry){
    var ss=texScale(w,h);
    var c=document.createElement("canvas");
    c.width=Math.round(w*ss);c.height=Math.round(h*ss);
    var g=c.getContext("2d");g.scale(ss,ss);
    draw(g,w,h);
    var t=new THREE.CanvasTexture(c);
    t.wrapS=t.wrapT=THREE.RepeatWrapping;t.colorSpace=THREE.SRGBColorSpace;
    if(rx)t.repeat.set(rx,ry||1);
    return sharpTexture(t);
  }
  function speckle(g,w,h,n,cols,s){
    for(var i=0;i<n;i++){
      g.fillStyle=cols[i%cols.length];
      g.fillRect(Math.random()*w,Math.random()*h,s,s);
    }
  }
  function collider(x,z,r,h){LAND_COLLIDERS.push([x,z,r,h||2.4])}
  function surf(kind,poly){
    var a=0;
    for(var i=0;i<poly.length;i++){
      var p=poly[i],q=poly[(i+1)%poly.length];a+=p[0]*q[1]-q[0]*p[1];
    }
    LAND_SURF.push([kind,poly,Math.abs(a)*0.5||1e12]);
  }
  function addBox(w,h,d,mat,x,y,z,ry,parent){
    var m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat);
    m.position.set(x,y,z);
    if(ry)m.rotation.y=ry;
    m.castShadow=true;m.receiveShadow=true;
    (parent||G).add(m);return m;
  }
  function addCyl(rTop,rBot,h,mat,x,y,z,seg,parent){
    var m=new THREE.Mesh(
      new THREE.CylinderGeometry(rTop,rBot,h,seg||12),mat);
    m.position.set(x,y,z);
    m.castShadow=true;m.receiveShadow=true;
    (parent||G).add(m);return m;
  }
  function signPlane(text,w,h,bg,fg){
    var tt=textTexture(text,{bg:bg,fg:fg,fontSize:52,
      border:"rgba(255,255,255,0.65)"});
    return new THREE.Mesh(new THREE.PlaneGeometry(w,h),
      new THREE.MeshBasicMaterial({map:tt.tex}));
  }
  function placeSign(mesh,x,y,z,ox,oz){
    mesh.position.set(x,y,z);
    mesh.rotation.y=Math.atan2(ox,oz);
    G.add(mesh);return mesh;
  }
  /* local frame: u along dir, s along perp (south when ang=0) */
  function frame(cx,cz,ang){
    var dir=[Math.cos(ang),Math.sin(ang)],perp=[-Math.sin(ang),Math.cos(ang)];
    return {cx:cx,cz:cz,ang:ang,dir:dir,perp:perp,ry:-ang,
      pt:function(u,s){
        return [cx+dir[0]*u+perp[0]*s,cz+dir[1]*u+perp[1]*s];
      }};
  }
  /* a building facade A->B with outward normal away from (cx,cz) */
  function facade(A,B,cx,cz){
    var len=Math.hypot(B[0]-A[0],B[1]-A[1]);
    var dir=[(B[0]-A[0])/len,(B[1]-A[1])/len];
    var out=[-dir[1],dir[0]];
    var mid=[(A[0]+B[0])/2,(A[1]+B[1])/2];
    if((cx-mid[0])*out[0]+(cz-mid[1])*out[1]>0)out=[-out[0],-out[1]];
    return {len:len,dir:dir,out:out,ry:-Math.atan2(dir[1],dir[0]),
      pt:function(t,off){
        return [A[0]+dir[0]*t*len+out[0]*off,
                A[1]+dir[1]*t*len+out[1]*off];
      }};
  }
  function groundQuad(corners,y,tex,uvScale){
    var gb=new GeoBuilder(),white=new THREE.Color(0xffffff);
    var d01=Math.hypot(corners[1][0]-corners[0][0],corners[1][1]-corners[0][1]);
    var d12=Math.hypot(corners[2][0]-corners[1][0],corners[2][1]-corners[1][1]);
    gb.quad([corners[0][0],y,corners[0][1]],[corners[1][0],y,corners[1][1]],
      [corners[2][0],y,corners[2][1]],[corners[3][0],y,corners[3][1]],white,
      [[0,0],[d01/uvScale,0],[d01/uvScale,d12/uvScale],[0,d12/uvScale]]);
    var m=gb.build(new THREE.MeshLambertMaterial({
      map:tex,vertexColors:true,side:THREE.DoubleSide}));
    m.receiveShadow=true;G.add(m);return m;
  }
  function quadOf(fr,u0,u1,s0,s1){
    return [fr.pt(u0,s0),fr.pt(u1,s0),fr.pt(u1,s1),fr.pt(u0,s1)];
  }
  function extrude(pts,h,tex,roofHex,uvScaleM){
    var p=pts.slice(),area2=0,i;
    for(i=0;i<p.length;i++){
      var a=p[i],b=p[(i+1)%p.length];
      area2+=a[0]*b[1]-b[0]*a[1];
    }
    if(area2>0)p.reverse();
    var gb=new GeoBuilder(),white=new THREE.Color(0xffffff),cum=0;
    for(i=0;i<p.length;i++){
      var A=p[i],Bp=p[(i+1)%p.length];
      var len=Math.hypot(Bp[0]-A[0],Bp[1]-A[1]);
      gb.quad([A[0],0,A[1]],[Bp[0],0,Bp[1]],[Bp[0],h,Bp[1]],[A[0],h,A[1]],
        white,[[cum/uvScaleM,0],[(cum+len)/uvScaleM,0],
               [(cum+len)/uvScaleM,1],[cum/uvScaleM,1]]);
      cum+=len;
    }
    var walls=gb.build(new THREE.MeshLambertMaterial(
      {map:tex,vertexColors:true}),true);
    G.add(walls);
    var rgb=new GeoBuilder(),rc=new THREE.Color(roofHex);
    try{
      var shape=p.map(function(pt){return new THREE.Vector2(pt[0],pt[1])});
      THREE.ShapeUtils.triangulateShape(shape,[]).forEach(function(t){
        var A=p[t[0]],Bp=p[t[1]],C=p[t[2]];
        rgb.tri([A[0],h,A[1]],[C[0],h,C[1]],[Bp[0],h,Bp[1]],rc,
          [[A[0]/14,A[1]/14],[C[0]/14,C[1]/14],[Bp[0]/14,Bp[1]/14]]);
      });
    }catch(e){}
    var roof=rgb.build(new THREE.MeshLambertMaterial(
      {vertexColors:true,map:sandTexture(),side:THREE.DoubleSide}),true);
    G.add(roof);
  }
  /* instanced merged geometry: spots [{x,z,ry,s,sy,col}] */
  function instanced(geo,mat,spots,shadow){
    if(!spots.length)return null;
    var mesh=new THREE.InstancedMesh(geo,mat,spots.length);
    var dummy=new THREE.Object3D(),col=new THREE.Color();
    spots.forEach(function(sp,i){
      dummy.position.set(sp.x,sp.y||0,sp.z);
      dummy.rotation.set(sp.rx||0,sp.ry||0,sp.rz||0);
      dummy.scale.set(sp.s||1,sp.sy||sp.s||1,sp.s||1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i,dummy.matrix);
      if(sp.col!==undefined)mesh.setColorAt(i,col.set(sp.col));
    });
    mesh.castShadow=shadow!==false;mesh.receiveShadow=true;
    G.add(mesh);return mesh;
  }
  var rockSpots=[],yuccaSpots=[],benchSpots=[],lampSpots2=[],carSpots2=[];
  function addRock(x,z,s,col){rockSpots.push([x,z,s,col])}
  function addYucca(x,z,s,collide){
    yuccaSpots.push([x,z,s]);
    if(collide)collider(x,z,0.42*s,1.25*s);
  }
  function addBench(x,z,ry){
    benchSpots.push({x:x,z:z,ry:ry});
    collider(x,z,1.0,1.0);
  }
  function addLamp(x,z,ry){
    lampSpots2.push({x:x,z:z,ry:ry||0});
    collider(x,z,0.35,7);
  }
  function addCar(x,z,ry,col){
    carSpots2.push({x:x,z:z,ry:ry,col:col});
    collider(x,z,1.95,1.55);
  }
  /* shared materials + textures */
  var tealMat=new THREE.MeshLambertMaterial({color:0x1f7a72});
  var steelMat=new THREE.MeshLambertMaterial({color:0x7d868e});
  var darkSteel=new THREE.MeshLambertMaterial({color:0x3c4a52});
  var concMat=new THREE.MeshLambertMaterial({color:0xcabfa4});
  var whiteMat=new THREE.MeshLambertMaterial({color:0xf2f0e8});
  var stoneTex=canvasTex(512,256,function(g,w,h){
    g.fillStyle="#c9b096";g.fillRect(0,0,w,h);
    var cols=["#b8a284","#c4ae8e","#a89272","#cdb694","#b09a78"];
    for(var r=0;r<6;r++)for(var i=-1;i<7;i++){
      g.fillStyle=cols[Math.floor(Math.random()*cols.length)];
      var sx=i*84+(r%2)*42+3,sy=r*43+3;
      g.beginPath();
      if(g.roundRect)g.roundRect(sx,sy,78,37,9);else g.rect(sx,sy,78,37);
      g.fill();
    }
    speckle(g,w,h,1800,["rgba(110,90,64,0.25)","rgba(240,228,200,0.2)"],3);
  });
  var stoneMat=new THREE.MeshLambertMaterial({map:stoneTex});
  function stoneWall(a,b,h){
    var len=Math.hypot(b[0]-a[0],b[1]-a[1]);
    var ry=-Math.atan2(b[1]-a[1],b[0]-a[0]);
    var t=registerQualityTexture(stoneTex.clone());t.needsUpdate=true;t.repeat.set(len/6,1);
    addBox(len,h,0.45,new THREE.MeshLambertMaterial({map:t}),
      (a[0]+b[0])/2,h/2,(a[1]+b[1])/2,ry);
    addBox(len,0.14,0.62,concMat,(a[0]+b[0])/2,h+0.07,(a[1]+b[1])/2,ry);
    for(var d=1;d<len;d+=2)
      collider(a[0]+(b[0]-a[0])*d/len,a[1]+(b[1]-a[1])*d/len,0.55,h+0.15);
  }
  var brickTex=canvasTex(512,512,function(g,w,h){
    g.fillStyle="#b98a72";g.fillRect(0,0,w,h);
    var cols=["#c09378","#b28268","#c69c80","#a87a62","#bb8d70"];
    for(var r=0;r<16;r++)for(var i=-1;i<9;i++){
      g.fillStyle=cols[Math.floor(Math.random()*cols.length)];
      g.fillRect(i*64+(r%2)*32+2,r*32+2,60,28);
    }
    speckle(g,w,h,3200,["rgba(90,60,45,0.16)","rgba(255,240,220,0.14)"],2.4);
  });
  var paveTex=canvasTex(512,512,function(g,w,h){
    g.fillStyle="#d8cdb2";g.fillRect(0,0,w,h);
    var cols=["#ded2b8","#d2c4a6","#e4d8c0","#cbbc9c"];
    for(var r=0;r<8;r++)for(var i=0;i<8;i++){
      g.fillStyle=cols[Math.floor(Math.random()*cols.length)];
      g.fillRect(i*64+2,r*64+2,60,60);
    }
    speckle(g,w,h,2600,["rgba(120,100,70,0.16)","rgba(255,250,235,0.16)"],2.4);
  });
  var gravelTex=canvasTex(512,512,function(g,w,h){
    g.fillStyle="#d3bd94";g.fillRect(0,0,w,h);
    speckle(g,w,h,15000,["rgba(150,120,80,0.5)","rgba(240,225,190,0.55)",
      "rgba(110,88,58,0.45)","rgba(200,175,135,0.5)"],3.2);
  });
  var grassTex2=canvasTex(512,512,function(g,w,h){
    g.fillStyle="#6d9a4e";g.fillRect(0,0,w,h);
    speckle(g,w,h,15000,["rgba(70,120,50,0.55)","rgba(140,185,95,0.5)",
      "rgba(95,140,65,0.55)","rgba(180,195,120,0.32)"],3.4);
  });
  var asphaltTex2=canvasTex(512,512,function(g,w,h){
    g.fillStyle="#5a5c60";g.fillRect(0,0,w,h);
    speckle(g,w,h,12000,["rgba(40,42,46,0.5)","rgba(150,152,156,0.4)",
      "rgba(90,92,96,0.5)"],2.6);
  });
  var chainTex=canvasTex(128,128,function(g,w,h){
    g.clearRect(0,0,w,h);
    g.strokeStyle="rgba(190,198,202,0.95)";g.lineWidth=2.4;
    for(var i=-4;i<9;i++){
      g.beginPath();g.moveTo(i*32,0);g.lineTo(i*32+128,128);g.stroke();
      g.beginPath();g.moveTo(i*32+128,0);g.lineTo(i*32,128);g.stroke();
    }
  });
  var chainMat=new THREE.MeshLambertMaterial({map:chainTex,
    transparent:true,alphaTest:0.18,side:THREE.DoubleSide});
  /* straight fence: chain-link mesh (mat=chainMat) or teal bars */
  function fence(a,b,h,mat){
    var len=Math.hypot(b[0]-a[0],b[1]-a[1]);
    var ry=-Math.atan2(b[1]-a[1],b[0]-a[0]);
    var mx=(a[0]+b[0])/2,mz=(a[1]+b[1])/2;
    if(mat===chainMat){
      var t=registerQualityTexture(chainTex.clone());t.needsUpdate=true;t.repeat.set(len/1.1,h/1.1);
      var mesh=new THREE.Mesh(new THREE.PlaneGeometry(len,h),
        new THREE.MeshLambertMaterial({map:t,transparent:true,
          alphaTest:0.18,side:THREE.DoubleSide}));
      mesh.position.set(mx,h/2+0.08,mz);mesh.rotation.y=ry;
      mesh.castShadow=true;G.add(mesh);
    }else{
      var n=Math.max(2,Math.round(len/0.55));
      var barGeo=mergeParts([{geo:new THREE.BoxGeometry(0.045,h,0.045),
        m:partMatrix(0,h/2,0),color:0xffffff}]);
      var spots=[];
      for(var i=0;i<=n;i++)
        spots.push({x:a[0]+(b[0]-a[0])*i/n,z:a[1]+(b[1]-a[1])*i/n,
          col:0x1f8a80});
      instanced(barGeo,new THREE.MeshLambertMaterial(
        {vertexColors:true}),spots,false);
      addBox(len,0.07,0.07,tealMat,mx,h+0.04,mz,ry);
      addBox(len,0.05,0.05,tealMat,mx,h*0.55,mz,ry);
    }
    var pn=Math.max(1,Math.round(len/4.5));
    for(var pi=0;pi<=pn;pi++){
      var px=a[0]+(b[0]-a[0])*pi/pn,pz=a[1]+(b[1]-a[1])*pi/pn;
      addCyl(0.05,0.05,h+0.12,mat===chainMat?steelMat:tealMat,
        px,(h+0.12)/2,pz,7);
    }
    for(var d=0.55;d<len;d+=1.1)
      collider(a[0]+(b[0]-a[0])*d/len,a[1]+(b[1]-a[1])*d/len,0.4,h);
  }
  /* teal arched railing, like the terminal forecourt */
  function railing(a,b){
    var len=Math.hypot(b[0]-a[0],b[1]-a[1]);
    var n=Math.max(1,Math.round(len/2.2)),step=len/n;
    var ux=(b[0]-a[0])/len,uz=(b[1]-a[1])/len;
    var ry=-Math.atan2(uz,ux);
    var postGeo=new THREE.CylinderGeometry(0.045,0.045,1.08,7);
    postGeo.translate(0,0.54,0);
    var posts=new THREE.InstancedMesh(postGeo,tealMat,n+1);
    var arcGeo=new THREE.TorusGeometry(step/2,0.034,6,16,Math.PI);
    var arcs=new THREE.InstancedMesh(arcGeo,tealMat,n);
    var dummy=new THREE.Object3D();
    for(var i=0;i<=n;i++){
      dummy.position.set(a[0]+ux*step*i,0.1,a[1]+uz*step*i);
      dummy.rotation.set(0,0,0);dummy.scale.set(1,1,1);
      dummy.updateMatrix();posts.setMatrixAt(i,dummy.matrix);
      if(i<n){
        dummy.position.set(a[0]+ux*step*(i+0.5),0.12,a[1]+uz*step*(i+0.5));
        dummy.rotation.set(0,ry,0);
        dummy.scale.set(1,1.9/step,1);
        dummy.updateMatrix();arcs.setMatrixAt(i,dummy.matrix);
      }
    }
    posts.castShadow=true;arcs.castShadow=true;
    G.add(posts);G.add(arcs);
    G.add(tube([a[0],1.16,a[1]],[b[0],1.16,b[1]],0.045,tealMat));
    G.add(tube([a[0],0.58,a[1]],[b[0],0.58,b[1]],0.028,tealMat));
    for(var d=0.55;d<len;d+=1.1)
      collider(a[0]+ux*d,a[1]+uz*d,0.4,1.05);
  }
  var glassTex2=canvasTex(512,256,function(g,w,h){
    var grad=g.createLinearGradient(0,0,0,h);
    grad.addColorStop(0,"#5d7d8c");grad.addColorStop(0.5,"#33505e");
    grad.addColorStop(1,"#24383f");
    g.fillStyle=grad;g.fillRect(0,0,w,h);
    g.fillStyle="rgba(255,255,255,0.18)";
    g.beginPath();g.moveTo(40,h);g.lineTo(190,0);g.lineTo(280,0);
    g.lineTo(130,h);g.fill();
    g.fillStyle="#2b2f36";
    for(var x=0;x<=w;x+=64)g.fillRect(x-3,0,6,h);
    g.fillRect(0,0,w,8);g.fillRect(0,h-8,w,8);
    g.fillStyle="rgba(20,30,36,0.85)";g.fillRect(w/2-52,h*0.32,104,h*0.68);
    g.fillStyle="#d8dee4";
    g.fillRect(w/2-14,h*0.62,5,34);g.fillRect(w/2+9,h*0.62,5,34);
  });
  var glassMat=new THREE.MeshLambertMaterial({map:glassTex2});
  var flagTex=canvasTex(512,384,function(g,w,h){
    g.fillStyle="#f7f7f2";g.fillRect(0,0,w,h);
    g.fillStyle="#1d4e9e";
    g.fillRect(0,h*0.13,w,h*0.15);
    g.fillRect(0,h*0.72,w,h*0.15);
    g.strokeStyle="#1d4e9e";g.lineWidth=13;g.lineJoin="round";
    var cx=w/2,cy=h/2,R=h*0.21;
    [0,Math.PI].forEach(function(flip){
      g.beginPath();
      for(var i=0;i<=3;i++){
        var a=flip-Math.PI/2+i*Math.PI*2/3;
        var x=cx+Math.cos(a)*R,y=cy+Math.sin(a)*R;
        if(i===0)g.moveTo(x,y);else g.lineTo(x,y);
      }
      g.stroke();
    });
  });
  function flagPole(x,z,h){
    addCyl(0.05,0.08,h,steelMat,x,h/2,z,8);
    addCyl(0.32,0.42,0.5,concMat,x,0.25,z,10);
    var geo=new THREE.PlaneGeometry(2.5,1.65,14,6);
    var pos=geo.attributes.position;
    for(var i=0;i<pos.count;i++){
      var px=pos.getX(i),py=pos.getY(i);
      var t=(px+1.25)/2.5;
      pos.setZ(i,Math.sin(t*5.2+py*1.4)*0.16*t);
      pos.setY(i,py-Math.sin(t*Math.PI)*0.07);
    }
    geo.computeVertexNormals();
    var flag=new THREE.Mesh(geo,new THREE.MeshLambertMaterial(
      {map:flagTex,side:THREE.DoubleSide}));
    flag.position.set(x+1.28,h-1.05,z);
    flag.rotation.y=-0.35;
    flag.castShadow=true;G.add(flag);
    collider(x,z,0.45,h);
  }

  /* ================= קניון ערד — Arad Mall ================= */
  (function buildMall(){
    var pts=[[-562,103],[-505,69],[-564,-28],[-567,-31],[-571,-32],
             [-575,-31],[-625,0]];
    var MALL_H=12.6;
    var panelTex=canvasTex(1024,512,function(g,w,h){
      g.fillStyle="#cfc0a2";g.fillRect(0,0,w,h);
      /* large stone panels, subtle tint variation, blank walls */
      for(var r=0;r<6;r++)for(var i=0;i<8;i++){
        var v=Math.random()*22-11;
        g.fillStyle="rgb("+(207+v|0)+","+(192+v|0)+","+(162+v|0)+")";
        g.fillRect(i*128+2,r*85.3+2,124,81.3);
      }
      speckle(g,w,h,7000,["rgba(150,128,92,0.16)",
        "rgba(242,232,208,0.18)","rgba(120,100,70,0.12)"],3);
      g.strokeStyle="rgba(132,112,80,0.75)";g.lineWidth=3;
      for(var x=0;x<=w;x+=128){
        g.beginPath();g.moveTo(x,0);g.lineTo(x,h);g.stroke();
      }
      for(var y=0;y<=h;y+=85.3){
        g.beginPath();g.moveTo(0,y);g.lineTo(w,y);g.stroke();
      }
      /* parapet band + coping, dark plinth */
      g.fillStyle="#bfb08e";g.fillRect(0,0,w,34);
      g.fillStyle="#a08a64";g.fillRect(0,0,w,8);
      g.fillStyle="#8a7a5e";g.fillRect(0,h-26,w,26);
      /* weathering streaks */
      for(var s2=0;s2<22;s2++){
        g.fillStyle="rgba(140,118,84,"+(0.05+Math.random()*0.07)+")";
        g.fillRect(Math.random()*w,30,3+Math.random()*9,h-56);
      }
    });
    extrude(pts,MALL_H,panelTex,0xbfae90,24);
    /* roof plant + skylight strips */
    [[-575,18],[-552,44],[-588,-2],[-540,8]].forEach(function(p,i){
      addBox(4.2,1.3,2.6,steelMat,p[0],MALL_H+0.65,p[1],i*0.6);
    });
    [[-566,30,0.55],[-580,2,0.55]].forEach(function(p){
      addBox(26,0.5,3.4,new THREE.MeshLambertMaterial({color:0x7d99ac}),
        p[0],MALL_H+0.25,p[1],p[2]);
    });
    var south=facade([-562,103],[-505,69],-567,7);
    var east=facade([-505,69],[-564,-28],-567,7);
    var west=facade([-625,0],[-562,103],-567,7);
    function shufersalSign(w2,h2){
      var t=canvasTex(1024,224,function(g,w,h){
        g.fillStyle="#f28c1e";g.fillRect(0,0,w,h);
        g.strokeStyle="rgba(255,255,255,0.85)";g.lineWidth=8;
        g.strokeRect(8,8,w-16,h-16);
        g.fillStyle="#ffffff";g.textAlign="center";g.textBaseline="middle";
        g.font="900 118px Heebo, Arial, sans-serif";
        g.fillText("שופרסל",w/2,h/2+6);
      });
      return new THREE.Mesh(new THREE.PlaneGeometry(w2,h2),
        new THREE.MeshBasicMaterial({map:t}));
    }
    /* ---- south front (Haknaim): forecourt, pergola, entrance ---- */
    var fc=[south.pt(-0.06,0.2),south.pt(1.06,0.2),
            south.pt(1.06,14),south.pt(-0.06,14)];
    surf("sidewalk",fc);
    /* below asphalt height: the service road clipping the east
       corner draws over the paving instead of under it */
    groundQuad(fc,0.09,paveTex,7);
    var parkS=[south.pt(-0.06,14),south.pt(1.06,14),
               south.pt(1.06,27),south.pt(-0.06,27)];
    surf("road",parkS);
    groundQuad(parkS,0.09,asphaltTex2,9);
    /* entrance glass + canopy + sign */
    var ent=south.pt(0.5,0.8);
    addBox(15,4.4,1.6,glassMat,ent[0],2.2,ent[1],south.ry);
    var can=south.pt(0.5,2.2);
    addBox(17,0.28,4.4,tealMat,can[0],4.65,can[1],south.ry);
    var ms=south.pt(0.5,0.35);
    placeSign(signPlane("קניון ערד 🛍",13,1.7,"#14524c","#ffffff"),
      ms[0],6.1,ms[1],south.out[0],south.out[1]);
    [0.4,0.5,0.6].forEach(function(t){
      var cp=south.pt(t,1.1);collider(cp[0],cp[1],1.7,4.6);
    });
    /* pergola: stone columns + teal beams, west of the entrance */
    var colSpots=[];
    [0.13,0.2,0.27,0.34].forEach(function(t){
      [4.5,10.5].forEach(function(off){
        var pp=south.pt(t,off);
        colSpots.push({x:pp[0],z:pp[1],col:0xd8c9a8,s:1,sy:1});
        collider(pp[0],pp[1],0.5,4.4);
      });
    });
    var pergColGeo=mergeParts([
      {geo:new THREE.CylinderGeometry(0.3,0.36,4.3,10),
       m:partMatrix(0,2.15,0),color:0xffffff},
      {geo:new THREE.BoxGeometry(0.95,0.3,0.95),
       m:partMatrix(0,4.42,0),color:0xe8e0cc}]);
    instanced(pergColGeo,new THREE.MeshLambertMaterial(
      {vertexColors:true}),colSpots);
    [4.5,7.5,10.5].forEach(function(off){
      var a=south.pt(0.1,off),b=south.pt(0.37,off);
      var mid=[(a[0]+b[0])/2,(a[1]+b[1])/2];
      addBox(Math.hypot(b[0]-a[0],b[1]-a[1]),0.24,0.3,tealMat,
        mid[0],4.62,mid[1],south.ry);
    });
    for(var bt=0.11;bt<0.375;bt+=0.033){
      var bp=south.pt(bt,7.5);
      addBox(0.22,0.2,7.4,tealMat,bp[0],4.8,bp[1],south.ry);
    }
    /* big signs high on the south wall */
    var sh1=south.pt(0.85,0.3);
    placeSign(shufersalSign(16.5,3.6),sh1[0],9.9,sh1[1],
      south.out[0],south.out[1]);
    var rd1=south.pt(0.67,0.3);
    placeSign(signPlane("קניון",6.2,3.6,"#c0392b","#ffffff"),
      rd1[0],9.9,rd1[1],south.out[0],south.out[1]);
    /* forecourt railings + planter wall + steps to the parking */
    railing(south.pt(-0.04,13.6),south.pt(0.4,13.6));
    railing(south.pt(0.6,13.6),south.pt(1.04,13.6));
    stoneWall(south.pt(0.02,14.6),south.pt(0.38,14.6),0.75);
    stoneWall(south.pt(0.62,14.6),south.pt(0.98,14.6),0.75);
    [0.22,0.78].forEach(function(t){
      var pp=south.pt(t,11.8);
      addBox(3.2,0.6,1.1,concMat,pp[0],0.3,pp[1],south.ry);
      [-1,0,1].forEach(function(k){
        var yp=south.pt(t+k*0.016,11.8);
        addYucca(yp[0],yp[1],0.7,false);
        addRock(yp[0]+south.dir[0]*0.4,yp[1]+south.dir[1]*0.4,0.36);
      });
      collider(pp[0],pp[1],1.5,0.95);
    });
    [0.16,0.84].forEach(function(t){
      var bp2=south.pt(t,6.5);
      addBench(bp2[0],bp2[1],south.ry+Math.PI);
    });
    /* south parking: bay lines + cars + lamps */
    var bayCol=new THREE.Color(0xf5f2e6),bayGb=new GeoBuilder();
    for(var bt2=-0.02;bt2<1.04;bt2+=0.075){
      var b0=south.pt(bt2,15.4),b1=south.pt(bt2,25.6);
      var px=south.dir[0]*0.09,pz=south.dir[1]*0.09;
      bayGb.quad([b0[0]-px,0.15,b0[1]-pz],[b0[0]+px,0.15,b0[1]+pz],
        [b1[0]+px,0.15,b1[1]+pz],[b1[0]-px,0.15,b1[1]-pz],bayCol);
    }
    var bayMesh=bayGb.build(new THREE.MeshLambertMaterial(
      {vertexColors:true,side:THREE.DoubleSide}));
    bayMesh.receiveShadow=true;G.add(bayMesh);
    var carCols=[0xf0f0ee,0x8a929c,0xc9a227,0x2e5a7a,0x7a2e2e,0xd8d2c4];
    [0.06,0.21,0.36,0.66,0.81,0.96].forEach(function(t,i){
      var cp=south.pt(t,20.6);
      addCar(cp[0],cp[1],Math.atan2(south.out[0],south.out[1]),
        carCols[i%carCols.length]);
    });
    [0.12,0.5,0.88].forEach(function(t){
      var lp=south.pt(t,24.5);addLamp(lp[0],lp[1],south.ry);
    });
    /* ---- east front (Yerushalayim): sidewalk, palms, teal fence ----
       The near carriageway's kerb is only ~5.4m from the facade
       (centreline ~9.9m, width 9m), so the sidewalk strip ends at
       4.75m — at 8.5m it lay across the lane, and palms planted at
       11.5m stood almost on the centreline. Palms now line the
       sidewalk verge beside the mall (trunks ~1m clear of the
       asphalt); the teal fence stays in the median beyond the far
       kerb, as in the photo. */
    var walkE=[east.pt(-0.02,0.2),east.pt(1.02,0.2),
               east.pt(1.02,4.75),east.pt(-0.02,4.75)];
    surf("sidewalk",walkE);
    groundQuad(walkE,0.12,paveTex,7);
    var lt=east.pt(0.1,0.35);
    placeSign(signPlane("קניון ערד",15,2.3,"#d8c9a8","#14524c"),
      lt[0],11.1,lt[1],east.out[0],east.out[1]);
    var sh2=east.pt(0.33,0.3);
    placeSign(shufersalSign(14,3.1),sh2[0],9.7,sh2[1],
      east.out[0],east.out[1]);
    var entE=east.pt(0.58,0.8);
    addBox(10,4.2,1.6,glassMat,entE[0],2.1,entE[1],east.ry);
    [-5.4,5.4].forEach(function(k){
      var pp=east.pt(0.58+k/east.len,1.7);
      addBox(0.42,4.6,0.42,new THREE.MeshLambertMaterial(
        {color:0xc0392b}),pp[0],2.3,pp[1],east.ry);
      collider(pp[0],pp[1],0.45,4.6);
    });
    var canE=east.pt(0.58,2.1);
    addBox(12,0.26,4.2,concMat,canE[0],4.5,canE[1],east.ry);
    [0.54,0.58,0.62].forEach(function(t){
      var cp=east.pt(t,1.1);collider(cp[0],cp[1],1.6,4.4);
    });
    var shut=east.pt(0.87,0.35);
    addBox(6.5,3.8,0.5,new THREE.MeshLambertMaterial({color:0x9aa0a4}),
      shut[0],1.9,shut[1],east.ry);
    /* palm row on the sidewalk verge beside the facade (gap at the
       east entrance canopy), teal fence in the median */
    var palmSpots=[];
    for(var pt2=0.05;pt2<0.98;pt2+=0.093){
      if(pt2>0.52&&pt2<0.64)continue; /* entrance canopy */
      var pp2=east.pt(pt2,4.3);
      palmSpots.push(pp2);
      collider(pp2[0],pp2[1],0.55,7);
    }
    makeTrees(palmSpots,0x4f8a3e,1);
    fence(east.pt(0.0,16),east.pt(0.47,16),1.25,tealMat);
    fence(east.pt(0.69,16),east.pt(1.0,16),1.25,tealMat);
    /* ---- west parking (the mapped parking area) ---- */
    var parkW=[west.pt(0.04,1),west.pt(0.96,1),
               west.pt(0.96,17),west.pt(0.04,17)];
    surf("road",parkW);
    groundQuad(parkW,0.08,asphaltTex2,9);
    [0.18,0.34,0.5,0.66,0.82].forEach(function(t,i){
      var cp=west.pt(t,8.5);
      addCar(cp[0],cp[1],Math.atan2(west.out[0],west.out[1]),
        carCols[(i+2)%carCols.length]);
    });
    [0.26,0.58,0.9].forEach(function(t){
      var lp=west.pt(t,14.5);addLamp(lp[0],lp[1],west.ry);
    });
    /* ---- tall orange pylon sign by the road ---- */
    var pyl=[-484,96];
    addCyl(0.22,0.3,12.5,tealMat,pyl[0],6.25,pyl[1],10);
    addCyl(0.9,1.1,0.7,concMat,pyl[0],0.35,pyl[1],12);
    var pylTex=canvasTex(512,768,function(g,w,h){
      g.fillStyle="#f28c1e";g.fillRect(0,0,w,h);
      g.strokeStyle="#14524c";g.lineWidth=18;g.strokeRect(9,9,w-18,h-18);
      g.fillStyle="#ffffff";g.textAlign="center";
      g.font="900 104px Heebo, Arial, sans-serif";
      g.fillText("שופרסל",w/2,190);
      g.font="900 92px Heebo, Arial, sans-serif";
      g.fillText("דיל",w/2,320);
      g.fillStyle="#14524c";g.fillRect(40,392,w-80,10);
      g.fillStyle="#ffffff";
      g.font="900 96px Heebo, Arial, sans-serif";
      g.fillText("קניון",w/2,540);
      g.fillText("ערד",w/2,668);
    });
    addBox(3.7,5.4,0.32,tealMat,pyl[0],10.2,pyl[1],0.5);
    [1,-1].forEach(function(sgn){
      var face=new THREE.Mesh(new THREE.PlaneGeometry(3.45,5.15),
        new THREE.MeshBasicMaterial({map:pylTex}));
      var nx=Math.sin(0.5)*sgn,nz=Math.cos(0.5)*sgn;
      face.position.set(pyl[0]+nx*0.19,10.2,pyl[1]+nz*0.19);
      face.rotation.y=0.5+(sgn>0?0:Math.PI);
      G.add(face);
    });
    collider(pyl[0],pyl[1],0.85,12.5);
    /* tourist direction signpost at the south-east corner */
    var dsp=[-496,80];
    addCyl(0.06,0.06,3.6,steelMat,dsp[0],1.8,dsp[1],8);
    [["מצפה מואב ←","#14524c"],["שוק עירוני ←","#1d5fa8"],
     ["גן החמישה →","#6a4a1e"]].forEach(function(s3,i){
      placeSign(signPlane(s3[0],3.1,0.62,s3[1],"#ffffff"),
        dsp[0],3.25-i*0.72,dsp[1],0.86,0.51);
    });
    collider(dsp[0],dsp[1],0.35,3.6);
    addLabel("קניון ערד",-563,31,24,5,"rgba(180,90,20,0.9)","#ffffff",850);
  })();

  /* ================= שוק עירוני — municipal market ================= */
  (function buildMarket(){
    var fr=frame(-562,678,0.087);
    var U=59,S=26;
    /* paved slab + south brick plaza + parking apron */
    var slab=quadOf(fr,-U-3,U+3,-S-3,S+3);
    surf("sidewalk",slab);
    /* slab/plaza sit below asphalt height: the street along the
       market's south side (and the diagonal at the east end) draws
       over the paving where they cross, never under it */
    groundQuad(slab,0.09,paveTex,8);
    var plaza=quadOf(fr,-U-3,U+3,S+3,S+21);
    surf("sidewalk",quadOf(fr,-U-3,40,S+14,S+21));
    groundQuad(plaza,0.095,brickTex,6);
    var apron=quadOf(fr,-U-3,U+3,S+21,S+40);
    surf("road",apron);
    groundQuad(apron,0.08,asphaltTex2,9);
    /* ---- the white tensile tent roof ---- */
    var peaks=[-42,-14,14,42];
    function tentH(u,s){
      var g=0;
      for(var i=0;i<peaks.length;i++){
        var du=(u-peaks[i])/17,ds=s/16;
        g=Math.max(g,Math.exp(-(du*du+ds*ds)));
      }
      var edge=1-Math.pow(Math.abs(s)/S,3)*0.16
                  -Math.pow(Math.abs(u)/U,6)*0.22;
      return (6.1+7.9*g)*edge+0.35*Math.sin(u*0.55)*Math.abs(s)/S;
    }
    var cols=41,rows=21,pos=[],uv=[],idx=[];
    for(var j=0;j<rows;j++)for(var i2=0;i2<cols;i2++){
      var u=-U+2*U*i2/(cols-1),s=-S+2*S*j/(rows-1);
      var p=fr.pt(u,s);
      pos.push(p[0],tentH(u,s),p[1]);
      uv.push(u/9,s/9);
      if(i2<cols-1&&j<rows-1){
        var a=j*cols+i2,b=a+1,c=a+cols,d=c+1;
        idx.push(a,c,b,b,c,d);
      }
    }
    var tentGeo=new THREE.BufferGeometry();
    tentGeo.setAttribute("position",
      new THREE.Float32BufferAttribute(pos,3));
    tentGeo.setAttribute("uv",new THREE.Float32BufferAttribute(uv,2));
    tentGeo.setIndex(idx);tentGeo.computeVertexNormals();
    var fabricTex=canvasTex(512,512,function(g,w,h){
      g.fillStyle="#f0ece0";g.fillRect(0,0,w,h);
      speckle(g,w,h,5000,["rgba(190,180,155,0.22)",
        "rgba(255,255,250,0.3)","rgba(160,150,128,0.16)"],3);
      g.strokeStyle="rgba(150,142,120,0.65)";g.lineWidth=3;
      for(var x=0;x<=w;x+=128){
        g.beginPath();g.moveTo(x,0);g.lineTo(x,h);g.stroke();
      }
      for(var y=0;y<=h;y+=128){
        g.beginPath();g.moveTo(0,y);g.lineTo(w,y);g.stroke();
      }
      g.strokeStyle="rgba(120,112,92,0.4)";g.lineWidth=1.4;
      for(var d=-h;d<w;d+=64){
        g.beginPath();g.moveTo(d,0);g.lineTo(d+h,h);g.stroke();
      }
    });
    var tent=new THREE.Mesh(tentGeo,new THREE.MeshLambertMaterial(
      {map:fabricTex,side:THREE.DoubleSide}));
    tent.castShadow=true;tent.receiveShadow=true;G.add(tent);
    /* masts at the peaks + stay cables to the eaves */
    var cableMat=new THREE.MeshLambertMaterial({color:0x4a5058});
    peaks.forEach(function(pu){
      var p=fr.pt(pu,0),top=tentH(pu,0)+0.4;
      addCyl(0.16,0.24,top,darkSteel,p[0],top/2,p[1],10);
      addCyl(0.7,0.9,0.6,concMat,p[0],0.3,p[1],12);
      collider(p[0],p[1],0.85,top);
      [[pu,-S],[pu,S],[pu-26,-S],[pu+26,S],
       [pu-26,S],[pu+26,-S]].forEach(function(e){
        var eu=clamp(e[0],-U,U),ep=fr.pt(eu,e[1]);
        G.add(tube([p[0],top-0.3,p[1]],
          [ep[0],tentH(eu,e[1])+0.1,ep[1]],0.035,cableMat));
      });
    });
    /* perimeter columns + eave beams */
    var colSpots=[];
    for(var cu=-U;cu<=U;cu+=11.8){
      [-S,S].forEach(function(cs){
        var p=fr.pt(cu,cs);
        colSpots.push({x:p[0],z:p[1],col:0x5a6a72,s:1,
          sy:tentH(cu,cs)/6.3});
        collider(p[0],p[1],0.5,6.3);
      });
    }
    for(var cs2=-S+13;cs2<S;cs2+=13){
      [-U,U].forEach(function(cu2){
        var p=fr.pt(cu2,cs2);
        colSpots.push({x:p[0],z:p[1],col:0x5a6a72,s:1,
          sy:tentH(cu2,cs2)/6.3});
        collider(p[0],p[1],0.5,6.3);
      });
    }
    var mktColGeo=mergeParts([
      {geo:new THREE.CylinderGeometry(0.14,0.18,6.3,9),
       m:partMatrix(0,3.15,0),color:0xffffff},
      {geo:new THREE.BoxGeometry(0.7,0.5,0.7),
       m:partMatrix(0,0.25,0),color:0xd8d2c2}]);
    instanced(mktColGeo,new THREE.MeshLambertMaterial(
      {vertexColors:true}),colSpots);
    [[-U,-S,U,-S],[U,-S,U,S],[U,S,-U,S],[-U,S,-U,-S]].forEach(
      function(e){
        var a=fr.pt(e[0],e[1]),b=fr.pt(e[2],e[3]);
        var len=Math.hypot(b[0]-a[0],b[1]-a[1]);
        var mid=[(a[0]+b[0])/2,(a[1]+b[1])/2];
        addBox(len,0.32,0.24,darkSteel,mid[0],6.05,mid[1],
          -Math.atan2(b[1]-a[1],b[0]-a[0]));
      });
    /* market stalls in rows under the tent */
    var stallGeo=mergeParts([
      {geo:new THREE.BoxGeometry(4.4,1.05,2.2),
       m:partMatrix(0,0.62,0),color:0xe2ddd2},
      {geo:new THREE.BoxGeometry(4.7,0.14,2.9),
       m:partMatrix(0,2.62,0,0.1,0,0),color:0xffffff},
      {geo:new THREE.CylinderGeometry(0.05,0.05,2.6,6),
       m:partMatrix(-2.1,1.3,-1.25),color:0x6a7078},
      {geo:new THREE.CylinderGeometry(0.05,0.05,2.6,6),
       m:partMatrix(2.1,1.3,-1.25),color:0x6a7078},
      {geo:new THREE.CylinderGeometry(0.05,0.05,2.6,6),
       m:partMatrix(-2.1,1.3,1.25),color:0x6a7078},
      {geo:new THREE.CylinderGeometry(0.05,0.05,2.6,6),
       m:partMatrix(2.1,1.3,1.25),color:0x6a7078},
      {geo:new THREE.BoxGeometry(0.85,0.6,0.85),
       m:partMatrix(-1.5,1.45,0.3),color:0xc9a86a},
      {geo:new THREE.BoxGeometry(0.8,0.55,0.8),
       m:partMatrix(0.1,1.42,-0.35),color:0xa8b86a},
      {geo:new THREE.BoxGeometry(0.85,0.6,0.85),
       m:partMatrix(1.6,1.45,0.25),color:0xc97a5a}]);
    var stallCols=[0xd94f6a,0x2ea39a,0xf2b544,0x5b8dd9,0xe8762c,
                   0x6a4fa3,0x4e9a5a,0xf2f0e6];
    var stallSpots=[],si=0;
    [-15,-5,5,15].forEach(function(s3){
      for(var u3=-48;u3<=48;u3+=12){
        if(Math.abs(u3)<7&&s3>0)continue; /* entrance aisle */
        var p=fr.pt(u3,s3);
        stallSpots.push({x:p[0],z:p[1],ry:fr.ry+(s3<0?Math.PI:0),
          col:stallCols[si++%stallCols.length]});
        collider(p[0],p[1],2.05,2.7);
      }
    });
    instanced(stallGeo,new THREE.MeshLambertMaterial(
      {vertexColors:true}),stallSpots);
    /* blue small canopies along the south eave */
    var blueMat=new THREE.MeshLambertMaterial({color:0x2e7ea6});
    for(var bu=-45;bu<=45;bu+=15){
      if(Math.abs(bu)<8)continue;
      var bp=fr.pt(bu,S+2.6);
      var cone=new THREE.Mesh(new THREE.ConeGeometry(2.7,1.7,4),blueMat);
      cone.position.set(bp[0],3.6,bp[1]);
      cone.rotation.y=fr.ry+Math.PI/4;
      cone.castShadow=true;G.add(cone);
      addCyl(0.07,0.07,3.1,darkSteel,bp[0],1.55,bp[1],8);
      collider(bp[0],bp[1],0.45,3.4);
    }
    /* sign on the south fascia */
    var sgn=fr.pt(0,S+0.6);
    placeSign(signPlane("שוק עירוני · ערד 🧺",24,2.3,"#14524c","#ffffff"),
      sgn[0],7.4,sgn[1],fr.perp[0],fr.perp[1]);
    /* chain-link fence with gates */
    var FU=U+3.5,FS=S+3.5;
    fence(fr.pt(-FU,-FS),fr.pt(18,-FS),2.1,chainMat);
    fence(fr.pt(32,-FS),fr.pt(FU,-FS),2.1,chainMat);
    fence(fr.pt(-FU,FS),fr.pt(-7,FS),2.1,chainMat);
    fence(fr.pt(7,FS),fr.pt(FU,FS),2.1,chainMat);
    fence(fr.pt(-FU,-FS),fr.pt(-FU,-6),2.1,chainMat);
    fence(fr.pt(-FU,6),fr.pt(-FU,FS),2.1,chainMat);
    fence(fr.pt(FU,-FS),fr.pt(FU,-6),2.1,chainMat);
    fence(fr.pt(FU,6),fr.pt(FU,FS),2.1,chainMat);
    [[-7,FS],[7,FS],[18,-FS],[32,-FS]].forEach(function(gp){
      var p=fr.pt(gp[0],gp[1]);
      addCyl(0.09,0.09,2.5,tealMat,p[0],1.25,p[1],8);
      collider(p[0],p[1],0.4,2.5);
    });
    /* plaza benches, lamps, trees, parked cars */
    [-38,-20,20,38].forEach(function(u4){
      var p=fr.pt(u4,S+14.5);
      addBench(p[0],p[1],fr.ry+Math.PI);
    });
    [-48,0,40].forEach(function(u5){
      var p=fr.pt(u5,S+18);
      addLamp(p[0],p[1],fr.ry);
    });
    /* east tree at u=38: u=52 stood in the diagonal carriageway */
    var mktTrees=[fr.pt(-52,S+14),fr.pt(38,S+14),
                  fr.pt(-30,S+16),fr.pt(30,S+16)];
    mktTrees.forEach(function(p){collider(p[0],p[1],0.55,5)});
    makeTrees(mktTrees,0x4e7a43,0);
    var carCols2=[0xf0f0ee,0x8a929c,0x2e5a7a,0xd8d2c4,0x7a2e2e];
    [-44,-30,-16,2,16,24].forEach(function(u6,i){
      var p=fr.pt(u6,S+30);
      addCar(p[0],p[1],fr.ry,carCols2[i%carCols2.length]);
    });
    /* little decorative windmill east of the market, as in the photo */
    var wm=fr.pt(U+17,14);
    addCyl(0.12,0.2,7.5,steelMat,wm[0],3.75,wm[1],8);
    collider(wm[0],wm[1],0.5,7.5);
    var hub=new THREE.Group();
    hub.position.set(wm[0],7.6,wm[1]);
    hub.rotation.y=Math.atan2(fr.perp[0],fr.perp[1]);
    G.add(hub);
    for(var bl=0;bl<12;bl++){
      var blade=new THREE.Mesh(new THREE.BoxGeometry(0.34,2.1,0.05),
        new THREE.MeshLambertMaterial({color:0xd8dee4}));
      var ba=bl/12*Math.PI*2;
      blade.position.set(Math.cos(ba)*1.25,Math.sin(ba)*1.25,0.25);
      blade.rotation.z=ba+Math.PI/2;
      blade.castShadow=true;hub.add(blade);
    }
    var hubCap=new THREE.Mesh(new THREE.SphereGeometry(0.24,10,8),
      darkSteel);
    hubCap.position.z=0.3;hub.add(hubCap);
    addBox(0.08,0.9,1.7,steelMat,wm[0]-fr.perp[0]*1.1,7.6,
      wm[1]-fr.perp[1]*1.1,fr.ry);
    addLabel("שוק עירוני",-562,678,26,5,"rgba(20,82,76,0.9)",
      "#ffffff",850);
  })();

  /* ================= מצפה מואב — Moav lookout ================= */
  (function buildMoav(){
    var fr=frame(2550,-66,-0.1);
    /* desert gravel surround + brick observation plaza */
    var gravel=quadOf(fr,-46,44,-34,34);
    surf("path",gravel);
    groundQuad(gravel,0.06,gravelTex,7);
    var plaza=quadOf(fr,-25,21,-17,17);
    surf("sidewalk",plaza);
    groundQuad(plaza,0.13,brickTex,6);
    /* curved stone bench-wall on the west/north edge */
    var arcC=fr.pt(-4,0);
    var prev=null;
    for(var ai=0;ai<=14;ai++){
      var a=Math.PI*0.62+ai/14*Math.PI*0.95;
      var p=[arcC[0]+Math.cos(a)*16.5,arcC[1]+Math.sin(a)*16.5];
      if(prev)stoneWall(prev,p,0.62);
      prev=p;
    }
    /* benches facing the Dead Sea vista (east) */
    [-9,0,9].forEach(function(s){
      var p=fr.pt(13,s);
      addBench(p[0],p[1],fr.ry+Math.PI/2);
    });
    /* stone name sign at the approach + vista info board */
    var signP=fr.pt(-21,11),signAng=fr.ry+0.5;
    var signNx=Math.sin(signAng),signNz=Math.cos(signAng);
    addBox(3.6,1.15,0.55,stoneMat,signP[0],0.58,signP[1],signAng);
    placeSign(signPlane("מצפה מואב",3.3,0.95,"#6a5638","#fff3dd"),
      signP[0]+signNx*0.31,0.72,signP[1]+signNz*0.31,signNx,signNz);
    collider(signP[0],signP[1],1.5,1.3);
    var infoP=fr.pt(18,-13);
    addCyl(0.07,0.07,2.2,darkSteel,infoP[0],1.1,infoP[1],8);
    placeSign(signPlane("ים המלח והרי מואב ←",3.6,0.85,"#14524c","#ffffff"),
      infoP[0],2.05,infoP[1],-fr.dir[0],-fr.dir[1]);
    collider(infoP[0],infoP[1],0.4,2.3);
    /* coin telescope pointing east */
    var telP=fr.pt(17,-4);
    addCyl(0.09,0.13,1.25,darkSteel,telP[0],0.62,telP[1],8);
    var tel=addCyl(0.17,0.21,0.95,steelMat,telP[0]+0.2,1.42,telP[1],10);
    tel.rotation.z=1.15;tel.rotation.y=fr.ry;
    collider(telP[0],telP[1],0.45,1.7);
    /* green mesh fence along the north edge, as in the photo */
    var greenMat=new THREE.MeshLambertMaterial({color:0x2e9a4e,
      transparent:true,opacity:0.55,side:THREE.DoubleSide});
    [[-25,-19,2,-19],[10,-19,24,-19]].forEach(function(e){
      var a=fr.pt(e[0],e[1]),b=fr.pt(e[2],e[3]);
      var len=Math.hypot(b[0]-a[0],b[1]-a[1]);
      var mesh=new THREE.Mesh(new THREE.PlaneGeometry(len,1.7),greenMat);
      mesh.position.set((a[0]+b[0])/2,0.95,(a[1]+b[1])/2);
      mesh.rotation.y=-Math.atan2(b[1]-a[1],b[0]-a[0]);
      G.add(mesh);
      for(var d=0;d<=len;d+=4.5){
        var px=a[0]+(b[0]-a[0])*d/len,pz=a[1]+(b[1]-a[1])*d/len;
        addCyl(0.045,0.045,1.95,steelMat,px,0.97,pz,7);
      }
      for(var d2=0.55;d2<len;d2+=1.1)
        collider(a[0]+(b[0]-a[0])*d2/len,a[1]+(b[1]-a[1])*d2/len,0.4,1.8);
    });
    /* shade trees + teal lamps on the approach */
    var moavTrees=[fr.pt(-32,-13),fr.pt(-29,13),fr.pt(-38,2)];
    moavTrees.forEach(function(p){collider(p[0],p[1],0.55,5)});
    makeTrees(moavTrees,0x5c8a48,0);
    [[-18,-15],[-18,15],[14,15]].forEach(function(e){
      var p=fr.pt(e[0],e[1]);
      lampSpots2.push({x:p[0],z:p[1],ry:fr.ry,col:0x1f7a72});
      collider(p[0],p[1],0.35,7);
    });
    /* path east to the sculpture hill + viewpoint terrace */
    var path=quadOf(fr,21,64,-2.4,2.4);
    surf("path",path);
    groundQuad(path,0.1,paveTex,5);
    var terr=fr.pt(61,0);
    var disc=addCyl(7.5,7.9,0.22,new THREE.MeshLambertMaterial(
      {map:brickTex}),terr[0],0.11,terr[1],28);
    disc.castShadow=false;
    surf("sidewalk",[fr.pt(54,-7),fr.pt(68,-7),fr.pt(68,7),fr.pt(54,7)]);
    [-4,4].forEach(function(s){
      var p=fr.pt(62,s);
      addBench(p[0],p[1],fr.ry+Math.PI/2);
    });
    /* the hill + white Tumarkin plane sculpture */
    var hill=fr.pt(92,0);
    var mound=addCyl(13.5,25,4.6,new THREE.MeshLambertMaterial(
      {map:gravelTex,color:0xcbb088}),hill[0],2.3,hill[1],24);
    mound.castShadow=false;
    for(var hi=0;hi<28;hi++){
      var ha=hi/28*Math.PI*2;
      collider(hill[0]+Math.cos(ha)*22.5,hill[1]+Math.sin(ha)*22.5,
        2.8,4.4);
    }
    var plane=new THREE.Group();
    plane.position.set(hill[0],4.6,hill[1]);
    plane.scale.setScalar(1.3);
    plane.rotation.y=fr.ry+Math.PI/2; /* nose east, over the vista */
    G.add(plane);
    var planeMat=new THREE.MeshLambertMaterial({color:0xf4f2ea});
    var fus=new THREE.Mesh(new THREE.CylinderGeometry(0.85,0.4,15,12),
      planeMat);
    fus.rotation.x=Math.PI/2-0.32;
    fus.position.set(0,3.6,0.6);
    fus.castShadow=true;plane.add(fus);
    var nose=new THREE.Mesh(new THREE.ConeGeometry(0.85,2.6,12),planeMat);
    nose.rotation.x=Math.PI/2-0.32;
    nose.position.set(0,5.9,7.6);
    nose.castShadow=true;plane.add(nose);
    [-1,1].forEach(function(sgn){
      var wing=new THREE.Mesh(new THREE.BoxGeometry(7.6,0.22,2.5),
        planeMat);
      wing.position.set(sgn*3.9,3.15,-0.4);
      wing.rotation.z=sgn*0.16;
      wing.rotation.y=-sgn*0.34;
      wing.castShadow=true;plane.add(wing);
      var tip=new THREE.Mesh(new THREE.BoxGeometry(0.2,1.5,1.7),planeMat);
      tip.position.set(sgn*7.4,3.9,-1.65);
      tip.castShadow=true;plane.add(tip);
    });
    var tail=new THREE.Mesh(new THREE.BoxGeometry(0.22,3.1,2.2),planeMat);
    tail.position.set(0,2.9,-6.2);
    tail.rotation.x=0.3;tail.castShadow=true;plane.add(tail);
    [-1,1].forEach(function(sgn){
      var stab=new THREE.Mesh(new THREE.BoxGeometry(3.4,0.18,1.5),
        planeMat);
      stab.position.set(sgn*1.8,1.75,-6.4);
      stab.rotation.y=-sgn*0.3;
      stab.castShadow=true;plane.add(stab);
      var strut=new THREE.Mesh(new THREE.CylinderGeometry(0.13,0.17,3.4,8),
        steelMat);
      strut.position.set(sgn*1.15,1.55,0.9);
      strut.rotation.z=sgn*0.42;
      strut.castShadow=true;plane.add(strut);
    });
    collider(hill[0],hill[1],3.2,9);
    /* desert rocks + yucca scattered around the plaza */
    for(var ri=0;ri<46;ri++){
      var ru=-44+rnd()*96,rs=(rnd()<0.5?-1:1)*(20+rnd()*15);
      var rp=fr.pt(ru,rs);
      var rsc=0.4+rnd()*1.15;
      addRock(rp[0],rp[1],rsc,0xd8c4a0);
      if(rsc>1.05)collider(rp[0],rp[1],0.8,0.9);
      if(ri%3===0)addYucca(rp[0]+1.6,rp[1]+0.8,0.8+rnd()*0.5,true);
    }
    addLabel("מצפה מואב",2550,-66,20,4.6,"rgba(122,72,26,0.9)",
      "#ffffff",900);
  })();

  /* ================= גן החמישה — Gan HaHamisha ================= */
  (function buildHamisha(){
    var fr=frame(-591,558,-0.12);
    /* lawn + memorial plaza */
    var lawn=quadOf(fr,-54,54,-25,27);
    surf("grass",lawn);
    groundQuad(lawn,0.07,grassTex2,9);
    var plaza=quadOf(fr,-17,21,-12,13);
    surf("sidewalk",plaza);
    groundQuad(plaza,0.13,brickTex,6);
    /* stone terraces west + entrance steps south */
    [[-20.5,0.45],[-24.5,0.9],[-28.5,1.35]].forEach(function(t){
      var p=fr.pt(t[0],0);
      addBox(3.8,t[1],22,stoneMat,p[0],t[1]/2,p[1],fr.ry);
      for(var d=-9;d<=9;d+=3){
        var cp=fr.pt(t[0],d);
        collider(cp[0],cp[1],1.7,t[1]+0.15);
      }
    });
    [0.18,0.36,0.54].forEach(function(h,i){
      var p=fr.pt(1,14.2+i*1.05);
      addBox(9,h,1.15,concMat,p[0],h/2,p[1],fr.ry);
    });
    /* the bulbusim column: stacked rounded stones */
    var colP=fr.pt(-7,-2);
    addCyl(2.3,2.7,0.85,stoneMat,colP[0],0.42,colP[1],14);
    var stoneCols=[0xc4ae8e,0xb8a284,0xcdb694,0xa89272,0xbfae90];
    var cy=0.85;
    for(var si=0;si<14;si++){
      var t=si/13;
      var r=1.08*(1-t*0.5)*(0.92+((si*37)%10)/38);
      var stone=new THREE.Mesh(new THREE.IcosahedronGeometry(r,1),
        new THREE.MeshLambertMaterial(
          {color:stoneCols[si%stoneCols.length],flatShading:true}));
      stone.position.set(colP[0]+Math.sin(si*2.4)*0.13,cy+r*0.52,
        colP[1]+Math.cos(si*1.9)*0.13);
      stone.scale.set(1,0.62,1);
      stone.rotation.y=si*0.83;
      stone.castShadow=true;stone.receiveShadow=true;G.add(stone);
      cy+=r*0.82;
    }
    collider(colP[0],colP[1],1.95,cy);
    /* Israeli flags beside the column */
    [[3,-7],[8.5,-7]].forEach(function(e){
      var p=fr.pt(e[0],e[1]);
      flagPole(p[0],p[1],9.5);
    });
    /* white curved concrete memorial (the C structure) */
    var memP=fr.pt(16.5,4);
    addBox(6.4,0.5,3.4,concMat,memP[0],0.25,memP[1],fr.ry+0.4);
    var cGeo=new THREE.TorusGeometry(2.65,0.58,12,28,Math.PI*1.3);
    var cMesh=new THREE.Mesh(cGeo,whiteMat);
    cMesh.position.set(memP[0],3.05,memP[1]);
    cMesh.rotation.y=fr.ry+0.4;
    cMesh.rotation.z=Math.PI*0.15;
    cMesh.castShadow=true;cMesh.receiveShadow=true;G.add(cMesh);
    var plaqueP=fr.pt(16.5,5.6);
    addBox(2.6,1.25,0.28,new THREE.MeshLambertMaterial({color:0x8a6a42}),
      plaqueP[0],1.05,plaqueP[1],fr.ry+0.4);
    placeSign(signPlane("לזכר החמישה",2.45,0.62,"#5a4632","#f2e4c4"),
      plaqueP[0]+fr.perp[0]*0.2,1.15,plaqueP[1]+fr.perp[1]*0.2,
      fr.perp[0],fr.perp[1]);
    collider(memP[0],memP[1],2.4,5.6);
    /* low stone walls, benches, flower beds */
    stoneWall(fr.pt(-17,14.5),fr.pt(-4.5,14.5),0.7);
    stoneWall(fr.pt(6.5,14.5),fr.pt(21,14.5),0.7);
    stoneWall(fr.pt(-17,-13),fr.pt(21,-13),0.7);
    [[-13,8,0],[12,-9,Math.PI],[-2,-9.5,Math.PI],[19,10,0]].forEach(
      function(e){
        var p=fr.pt(e[0],e[1]);
        addBench(p[0],p[1],fr.ry+e[2]);
      });
    var flowerTex=canvasTex(256,256,function(g,w,h){
      g.fillStyle="#4e7a3d";g.fillRect(0,0,w,h);
      speckle(g,w,h,2600,["rgba(217,79,106,0.85)","rgba(242,181,68,0.85)",
        "rgba(242,240,230,0.8)","rgba(70,120,50,0.6)"],5);
    });
    [[-14,10.8],[13,10.8],[-14,-10.8]].forEach(function(e){
      var p=fr.pt(e[0],e[1]);
      addBox(7.5,0.42,1.7,new THREE.MeshLambertMaterial(
        {map:flowerTex}),p[0],0.21,p[1],fr.ry);
      collider(p[0],p[1],2.6,0.75);
    });
    /* name sign at the south entrance */
    var signP=fr.pt(1,17.5);
    addBox(4.2,1.25,0.55,stoneMat,signP[0],0.62,signP[1],fr.ry);
    placeSign(signPlane("גן החמישה",3.9,1.0,"#4a3a28","#fff3dd"),
      signP[0]+fr.perp[0]*0.32,0.78,signP[1]+fr.perp[1]*0.32,
      fr.perp[0],fr.perp[1]);
    collider(signP[0],signP[1],1.8,1.4);
    /* lavender rows along the south verge, as in the photo */
    var lavGeo=mergeParts([
      {geo:new THREE.IcosahedronGeometry(0.42,0),
       m:partMatrix(0,0.34,0,0,0,0,1.25,0.8,1),color:0x9db8a8},
      {geo:new THREE.IcosahedronGeometry(0.3,0),
       m:partMatrix(0.22,0.55,0.1),color:0xb8a8d8}]);
    var lavSpots=[];
    for(var lu=-48;lu<=48;lu+=3.1){
      [19.2,21.6].forEach(function(ls){
        var p=fr.pt(lu+((ls*7)%1.4),ls);
        var lavSpot={x:p[0],z:p[1],ry:rnd()*6.3,
          s:0.52+rnd()*0.3,col:rnd()<0.4?0x8a7ab8:0x6d9a72};
        /* the rows run into road 31 at the east end: keep only
           plants whose foliage clears the carriageway */
        if(roadClearance(p[0],p[1]).c>=0.55)lavSpots.push(lavSpot);
      });
    }
    instanced(lavGeo,new THREE.MeshLambertMaterial(
      {vertexColors:true,flatShading:true}),lavSpots,false);
    /* extra shade trees on the lawn */
    var hamTrees=[fr.pt(-38,-16),fr.pt(-34,14),fr.pt(34,-15),
                  fr.pt(40,12),fr.pt(-46,0)];
    hamTrees.forEach(function(p){collider(p[0],p[1],0.55,5)});
    makeTrees(hamTrees,0x4e7a43,0.25);
    addLabel("גן החמישה",-591,558,19,4.4,"rgba(46,90,58,0.9)",
      "#ffffff",800);
  })();

  /* ================= פארק הנשרים — Eagles Park ================= */
  (function buildNesharim(){
    var fr=frame(-1602,1082,0.3);
    /* grass terrace on a dirt apron, stone-edged to the south */
    var apron=quadOf(fr,-52,52,-36,38);
    surf("path",apron);
    groundQuad(apron,0.05,gravelTex,8);
    var lawn=quadOf(fr,-46,46,-30,31);
    surf("grass",lawn);
    groundQuad(lawn,0.09,grassTex2,9);
    /* paved path winding through the poles */
    var pathPts=[[-7,30],[-6,20],[-11,3],[-4,-14],[1,-22]]
      .map(function(e){return fr.pt(e[0],e[1])});
    var pathGb=new GeoBuilder();
    ribbon(pathGb,pathPts,3.3,0.15,new THREE.Color(0xffffff),5,1);
    var pathMesh=pathGb.build(new THREE.MeshLambertMaterial(
      {map:paveTex,vertexColors:true,side:THREE.DoubleSide}));
    pathMesh.receiveShadow=true;G.add(pathMesh);
    surf("sidewalk",[fr.pt(-14,32),fr.pt(-1,32),fr.pt(6,-24),
                     fr.pt(-4,-24)]);
    var woodTex=canvasTex(256,512,function(g,w,h){
      g.fillStyle="#a89880";g.fillRect(0,0,w,h);
      for(var i=0;i<70;i++){
        g.strokeStyle="rgba("+(110+Math.random()*60|0)+","+
          (92+Math.random()*44|0)+","+(64+Math.random()*30|0)+",0.55)";
        g.lineWidth=1.5+Math.random()*3;
        var x=Math.random()*w;
        g.beginPath();g.moveTo(x,0);
        g.bezierCurveTo(x+9,h*0.33,x-9,h*0.66,x+5,h);
        g.stroke();
      }
      speckle(g,w,h,2200,["rgba(90,74,52,0.3)",
        "rgba(230,220,196,0.3)"],3);
    });
    var woodMat=new THREE.MeshLambertMaterial({map:woodTex});
    var bronzeMat=new THREE.MeshLambertMaterial({color:0x6a5138});
    var bronzeDark=new THREE.MeshLambertMaterial({color:0x4e3a28});
    function eagle(parent,y,ry,scale,spread){
      var e=new THREE.Group();
      e.position.y=y;e.rotation.y=ry;e.scale.setScalar(scale);
      parent.add(e);
      var body=new THREE.Mesh(new THREE.SphereGeometry(0.42,12,10),
        bronzeMat);
      body.scale.set(0.82,0.9,1.55);
      body.rotation.x=0.5;
      body.castShadow=true;e.add(body);
      var head=new THREE.Mesh(new THREE.SphereGeometry(0.24,10,8),
        bronzeDark);
      head.position.set(0,0.34,0.58);
      head.castShadow=true;e.add(head);
      var beak=new THREE.Mesh(new THREE.ConeGeometry(0.13,0.42,8),
        new THREE.MeshLambertMaterial({color:0xc9a227}));
      beak.position.set(0,0.26,0.88);
      beak.rotation.x=Math.PI/2+0.45;
      e.add(beak);
      [-1,1].forEach(function(sgn){
        var wing=new THREE.Mesh(new THREE.BoxGeometry(2.35,0.09,0.85),
          bronzeMat);
        wing.position.set(sgn*1.28,0.22+spread*0.34,-0.12);
        wing.rotation.z=sgn*(0.12+spread*0.5);
        wing.rotation.y=-sgn*0.22;
        wing.castShadow=true;e.add(wing);
        var tip=new THREE.Mesh(new THREE.BoxGeometry(1.15,0.07,0.55),
          bronzeDark);
        tip.position.set(sgn*2.75,0.3+spread*0.95,-0.42);
        tip.rotation.z=sgn*(0.3+spread*0.55);
        tip.rotation.y=-sgn*0.4;
        tip.castShadow=true;e.add(tip);
      });
      var tail=new THREE.Mesh(new THREE.BoxGeometry(0.72,0.08,0.85),
        bronzeDark);
      tail.position.set(0,-0.08,-0.82);
      tail.rotation.x=-0.35;
      tail.castShadow=true;e.add(tail);
      [-0.16,0.16].forEach(function(lx){
        var leg=new THREE.Mesh(new THREE.CylinderGeometry(0.06,0.07,0.5,7),
          bronzeDark);
        leg.position.set(lx,-0.42,0.12);
        e.add(leg);
      });
      return e;
    }
    /* [u,s,height,kind,ry,spread] */
    var poles=[
      [-17,11,10.5,"eagle",0.7,0.9],
      [-4,-3,11.6,"eagle",-0.5,0.25],
      [14,7,9.2,"snakeA",0,0],
      [24,3,9.8,"snakeB",0,0],
      [35,-5,10.8,"eagle",2.4,1],
      [7,-21,8.2,"eagle",1.5,0.7],
      [-27,-13,9.4,"eagle",-1.8,0.45]
    ];
    var poleTops={};
    poles.forEach(function(pd){
      var p=fr.pt(pd[0],pd[1]),h=pd[2];
      var grp=new THREE.Group();
      grp.position.set(p[0],0,p[1]);
      grp.rotation.z=Math.sin(pd[0]*1.7)*0.022;
      grp.rotation.x=Math.cos(pd[1]*2.1)*0.02;
      G.add(grp);
      var trunk=new THREE.Mesh(
        new THREE.CylinderGeometry(0.34,0.52,h,11),woodMat);
      trunk.position.y=h/2;
      trunk.castShadow=true;trunk.receiveShadow=true;grp.add(trunk);
      var knot=new THREE.Mesh(new THREE.CylinderGeometry(0.13,0.2,1.5,8),
        woodMat);
      knot.position.set(0.42,h*0.62,0.1);
      knot.rotation.z=-0.8;
      knot.castShadow=true;grp.add(knot);
      /* circular stone bench ring at the base */
      var ring=new THREE.Mesh(new THREE.CylinderGeometry(1.75,1.85,0.42,20),
        stoneMat);
      ring.position.y=0.42;
      ring.castShadow=true;ring.receiveShadow=true;grp.add(ring);
      var ringBase=new THREE.Mesh(
        new THREE.CylinderGeometry(1.25,1.45,0.42,16),concMat);
      ringBase.position.y=0.12;
      ringBase.receiveShadow=true;grp.add(ringBase);
      collider(p[0],p[1],1.95,h);
      poleTops[pd[3]]=[p[0],h,p[1]];
      if(pd[3]==="eagle")eagle(grp,h+0.62,pd[4],1.15,pd[5]);
    });
    /* the carved snake draped between its two poles */
    var sA=poleTops.snakeA,sB=poleTops.snakeB;
    var snakePts=[
      new THREE.Vector3(sA[0],sA[1]-2.9,sA[2]+0.42),
      new THREE.Vector3(sA[0]+0.5,sA[1]-1.5,sA[2]+0.4),
      new THREE.Vector3(sA[0]+0.25,sA[1]-0.25,sA[2]+0.3),
      new THREE.Vector3((sA[0]+sB[0])/2,(sA[1]+sB[1])/2-0.85,
        (sA[2]+sB[2])/2),
      new THREE.Vector3(sB[0]-0.25,sB[1]-0.2,sB[2]+0.3),
      new THREE.Vector3(sB[0]+0.45,sB[1]-1.7,sB[2]+0.35),
      new THREE.Vector3(sB[0]+0.15,sB[1]-3.1,sB[2]+0.45)
    ];
    var snake=new THREE.Mesh(
      new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3(snakePts),42,0.17,8),
      new THREE.MeshLambertMaterial({color:0x7a5c38}));
    snake.castShadow=true;G.add(snake);
    var snakeHead=new THREE.Mesh(new THREE.ConeGeometry(0.24,0.75,9),
      new THREE.MeshLambertMaterial({color:0x6a4c2c}));
    snakeHead.position.set(sA[0],sA[1]-3.35,sA[2]+0.48);
    snakeHead.rotation.x=Math.PI;
    snakeHead.castShadow=true;G.add(snakeHead);
    /* big rocks between the poles + stone edging to the south */
    [[3,13,1.5],[8,15,1.25],[13,12,1.05],[-12,18,0.9],[20,16,1.1],
     [-20,-2,1.0],[28,10,0.85]].forEach(function(e){
      var p=fr.pt(e[0],e[1]);
      addRock(p[0],p[1],e[2],0xcbb694);
      collider(p[0],p[1],e[2]*0.85,e[2]*0.8);
    });
    for(var eu=-44;eu<=44;eu+=3.4){
      var ep=fr.pt(eu,31.5);
      /* the south street curves through the edging line: rocks and
         wall segments keep off its asphalt */
      if(roadClearance(ep[0],ep[1]).c>=0.7)
        addRock(ep[0],ep[1],0.55+((eu*13)%10)/22,0xd8c4a0);
    }
    for(var wu=-44;wu<44;wu+=4){
      if(Math.abs(wu+6)<4)continue; /* gap at the path entrance */
      var wa=fr.pt(wu,33),wb=fr.pt(wu+4,33);
      if(roadClearance(wa[0],wa[1]).c>=0.6&&
         roadClearance(wb[0],wb[1]).c>=0.6)
        stoneWall(wa,wb,0.55);
    }
    /* grass tufts, bin, teal lamp, wooden name sign */
    for(var gi=0;gi<26;gi++){
      var gp=fr.pt(-42+rnd()*84,-26+rnd()*54);
      var gs=0.55+rnd()*0.5;
      if(roadClearance(gp[0],gp[1]).c>=0.75)
        addYucca(gp[0],gp[1],gs,false);
    }
    var binP=fr.pt(-1.5,21);
    addBox(0.72,1.05,0.72,new THREE.MeshLambertMaterial(
      {color:0x9a4a2e}),binP[0],0.53,binP[1],fr.ry);
    addBox(0.8,0.1,0.8,darkSteel,binP[0],1.1,binP[1],fr.ry);
    collider(binP[0],binP[1],0.6,1.15);
    var lampP=fr.pt(29,13);
    lampSpots2.push({x:lampP[0],z:lampP[1],ry:fr.ry,col:0x1f7a72});
    collider(lampP[0],lampP[1],0.35,7);
    var signP=fr.pt(-8,36.5);
    [-1.5,1.5].forEach(function(k){
      var pp=fr.pt(-8+k,36.5);
      addCyl(0.09,0.11,2.3,woodMat,pp[0],1.15,pp[1],8);
      collider(pp[0],pp[1],0.4,2.3);
    });
    addBox(4.4,1.15,0.22,woodMat,signP[0],1.95,signP[1],fr.ry);
    placeSign(signPlane("פארק הנשרים 🦅",4.2,1.02,"#5a4632","#fff3dd"),
      signP[0]+fr.perp[0]*0.16,1.95,signP[1]+fr.perp[1]*0.16,
      fr.perp[0],fr.perp[1]);
    /* palms at the west edge */
    var neshTrees=[fr.pt(-40,20),fr.pt(-37,-22),fr.pt(42,18)];
    neshTrees.forEach(function(p){collider(p[0],p[1],0.55,7)});
    makeTrees(neshTrees,0x4f8a3e,0.85);
    addLabel("פארק הנשרים",-1602,1082,21,4.8,"rgba(90,64,32,0.9)",
      "#ffffff",850);
  })();

  /* ================= batch 2 landmarks =================
     Modelled on the user's second batch of Street View screenshots
     (2026-12-28, reference only): Kikar HaBanim + Inbar hotel, the
     Moav-st hotels (Yefe Nof / Margua), Avishur pedestrian mall with
     its triangle-pattern paving, the Elazar Ben Yair roundabout with
     the rusty corten sculpture, the Yerushalayim roundabout by Beit
     HaLehem with golden ibex sculptures, and the commercial-centre
     plaza (brick paving, wide stairs, teal railings, GOLF signs,
     orange kiosk, bollards, blue lamps). Real OSM footprints and
     island polygons; generic rendering suppressed/cleared above. */
  (function buildBatch2(){
    var clumpSpots=[],curbSpots=[],bollardSpots=[];
    var terraMat=new THREE.MeshLambertMaterial({color:0xb45a3c});
    var cortenMat=new THREE.MeshLambertMaterial({color:0x8a4a2c});
    var goldMat=new THREE.MeshLambertMaterial({color:0xc9973f});
    var blueMat=new THREE.MeshLambertMaterial({color:0x1d6fb8});
    var woodMat2=new THREE.MeshLambertMaterial({color:0x7a5636});
    function groundRibbon(pts,width,y,tex,uvScale,kind){
      var gb=new GeoBuilder(),white=new THREE.Color(0xffffff);
      ribbon(gb,pts,width,y,white,uvScale||7,width/(uvScale||7));
      var m=gb.build(new THREE.MeshLambertMaterial({
        map:tex,vertexColors:true,side:THREE.DoubleSide}));
      m.receiveShadow=true;G.add(m);
      for(var i=0;i<pts.length-1;i++){
        var a=pts[i],b=pts[i+1];
        var dx=b[0]-a[0],dz=b[1]-a[1],L=Math.hypot(dx,dz)||1;
        var nx=-dz/L*width/2,nz=dx/L*width/2;
        surf(kind||"sidewalk",[[a[0]+nx,a[1]+nz],[b[0]+nx,b[1]+nz],
          [b[0]-nx,b[1]-nz],[a[0]-nx,a[1]-nz]]);
      }
    }
    function disc(cx,cz,rx,rz,y,tex,uvScale){
      var t=registerQualityTexture(tex.clone());t.needsUpdate=true;
      t.repeat.set(rx*2/(uvScale||8),rz*2/(uvScale||8));
      var m=new THREE.Mesh(new THREE.CylinderGeometry(1,1.04,0.24,48),
        new THREE.MeshLambertMaterial({map:t}));
      m.position.set(cx,y,cz);m.scale.set(rx,1,rz);
      m.receiveShadow=true;m.castShadow=false;G.add(m);
      var poly=[];
      for(var i=0;i<12;i++){
        var a=i/12*Math.PI*2;
        poly.push([cx+Math.cos(a)*rx,cz+Math.sin(a)*rz]);
      }
      surf("path",poly);
      return m;
    }
    function curbRing(cx,cz,rx,rz,n,cols){
      /* one smooth continuous ring (the old instanced boxes pointed
         radially with gaps between them, which read as a broken
         red-and-white fringe around the island) */
      smoothCurbRing(cx,cz,rx,rz,cols,G,0.34);
    }
    function clumpRing(cx,cz,rx,rz,n,s,cols,y){
      for(var i=0;i<n;i++){
        var a=i/n*Math.PI*2+(rnd()-0.5)*0.08;
        var rr=0.92+rnd()*0.14;
        clumpSpots.push({x:cx+Math.cos(a)*rx*rr,y:y||0.42,
          z:cz+Math.sin(a)*rz*rr,ry:rnd()*3,
          s:s*(0.8+rnd()*0.45),sy:s*(0.62+rnd()*0.3),
          col:cols[i%cols.length]});
      }
    }
    function clumpRow(a,b,n,s,cols,y){
      for(var i=0;i<n;i++){
        var t=n===1?0.5:i/(n-1);
        clumpSpots.push({x:a[0]+(b[0]-a[0])*t+(rnd()-0.5)*0.7,
          y:y||0.42,z:a[1]+(b[1]-a[1])*t+(rnd()-0.5)*0.7,
          ry:rnd()*3,s:s*(0.8+rnd()*0.45),sy:s*(0.62+rnd()*0.3),
          col:cols[i%cols.length]});
      }
    }
    function safeTrees(spots,canopy,palmP){
      var ok=spots.filter(function(p){
        return roadClearance(p[0],p[1]).c>=0.95&&
          !insideBuildingAt(p[0],p[1],0.6);
      });
      ok.forEach(function(p){collider(p[0],p[1],0.55,7)});
      if(ok.length)makeTrees(ok,canopy,palmP);
      return ok;
    }
    function hotelTex(base,strip,floors,cols,arch){
      return canvasTex(1024,512,function(g,w,h){
        g.fillStyle=base;g.fillRect(0,0,w,h);
        speckle(g,w,h,4200,["rgba(150,128,92,0.14)",
          "rgba(255,250,235,0.16)"],3);
        var fh=h/floors,cw=w/cols;
        for(var f=0;f<floors;f++){
          var y=f*fh;
          g.fillStyle="rgba(120,100,72,0.35)";g.fillRect(0,y,w,3);
          for(var c=0;c<cols;c++){
            var x=c*cw;
            if(strip){g.fillStyle=strip;g.fillRect(x,0,10,h)}
            var isGround=f===floors-1;
            if(arch&&isGround){
              g.fillStyle="#b45a3c";
              g.fillRect(x+4,y+6,cw-8,fh-6);
              g.fillStyle="#2e3c46";
              g.beginPath();
              g.moveTo(x+cw*0.24,y+fh);
              g.lineTo(x+cw*0.24,y+fh*0.42);
              g.arc(x+cw/2,y+fh*0.42,cw*0.26,Math.PI,0);
              g.lineTo(x+cw*0.76,y+fh);
              g.closePath();g.fill();
            }else{
              var grad=g.createLinearGradient(x,y,x+cw,y+fh);
              grad.addColorStop(0,"#7d99ac");grad.addColorStop(1,"#33454f");
              g.fillStyle="#e9e2d2";
              g.fillRect(x+cw*0.18,y+fh*0.2,cw*0.64,fh*0.58);
              g.fillStyle=grad;
              g.fillRect(x+cw*0.22,y+fh*0.24,cw*0.56,fh*0.5);
              g.fillStyle="rgba(90,75,55,0.8)";
              g.fillRect(x+cw*0.48,y+fh*0.24,4,fh*0.5);
            }
          }
        }
        g.fillStyle="rgba(105,86,62,0.55)";g.fillRect(0,0,w,16);
      });
    }
    function archBand(A,B,cx,cz,h){
      var f=facade(A,B,cx,cz);
      var t=canvasTex(1024,192,function(g,w,hh){
        g.fillStyle="#c46a44";g.fillRect(0,0,w,hh);
        for(var i=0;i<8;i++){
          var x=i*w/8;
          g.fillStyle="#2e3c46";
          g.beginPath();
          g.moveTo(x+w*0.035,hh);g.lineTo(x+w*0.035,hh*0.45);
          g.arc(x+w/16,hh*0.45,w*0.0275,Math.PI,0);
          g.lineTo(x+w*0.09,hh);g.closePath();g.fill();
          g.fillStyle="rgba(255,235,210,0.5)";
          g.fillRect(x+w*0.045,hh*0.55,7,hh*0.3);
        }
      });
      var mid=f.pt(0.5,0.32);
      var mesh=new THREE.Mesh(new THREE.PlaneGeometry(f.len,h),
        new THREE.MeshLambertMaterial({map:t}));
      mesh.position.set(mid[0],h/2+0.1,mid[1]);
      mesh.rotation.y=Math.atan2(f.out[0],f.out[1]);
      mesh.castShadow=true;G.add(mesh);
    }
    function pergola(x,z,ry,w,d,h,mat){
      var fr=frame(x,z,-ry);
      [[-w/2,-d/2],[w/2,-d/2],[-w/2,d/2],[w/2,d/2]].forEach(function(o){
        var p=fr.pt(o[0],o[1]);
        addBox(0.28,h,0.28,mat||woodMat2,p[0],h/2,p[1],ry);
        collider(p[0],p[1],0.42,h);
      });
      [-d/2,0,d/2].forEach(function(s){
        var p=fr.pt(0,s);
        addBox(w+0.7,0.18,0.24,mat||woodMat2,p[0],h+0.1,p[1],ry);
      });
      for(var u=-w/2;u<=w/2;u+=0.85){
        var p2=fr.pt(u,0);
        addBox(0.16,0.14,d+0.7,mat||woodMat2,p2[0],h+0.3,p2[1],ry);
      }
    }
    function stairs(x,z,ry,w,steps,mat){
      var fr=frame(x,z,-ry);
      for(var i=0;i<steps;i++){
        var p=fr.pt(0,(i-(steps-1)/2)*0.42);
        addBox(w,0.16+i*0.13,0.46,mat||concMat,
          p[0],(0.16+i*0.13)/2,p[1],ry);
      }
    }
    function shelter(x,z,ry){
      var fr=frame(x,z,-ry);
      [[-2.4,-0.7],[2.4,-0.7],[-2.4,0.7],[2.4,0.7]].forEach(function(o){
        var p=fr.pt(o[0],o[1]);
        addCyl(0.06,0.06,2.6,darkSteel,p[0],1.3,p[1],7);
        collider(p[0],p[1],0.32,2.6);
      });
      var roof=fr.pt(0,0);
      addBox(5.6,0.14,2.0,darkSteel,roof[0],2.68,roof[1],ry);
      var back=fr.pt(0,-0.72);
      addBox(5.2,1.7,0.08,glassMat,back[0],1.35,back[1],ry);
      var bench=fr.pt(0,-0.35);
      addBox(4.6,0.1,0.5,woodMat2,bench[0],0.62,bench[1],ry);
      var sign=fr.pt(2.9,0.7);
      addCyl(0.05,0.05,3.1,steelMat,sign[0],1.55,sign[1],7);
      placeSign(signPlane("תחנת אוטובוס",1.9,0.55,"#f2c230","#1d2733"),
        sign[0],2.95,sign[1],fr.perp[0],fr.perp[1]);
      collider(sign[0],sign[1],0.3,3.1);
    }

    /* ---- כיכר הבנים + מלון ענבר ---- */
    (function habanimInbar(){
      var cx=-483,cz=469;
      disc(cx,cz,13.2,11.2,0.13,grassTex2,7);
      disc(cx,cz,8.6,7.2,0.2,gravelTex,6);
      curbRing(cx,cz,13.55,11.55,44,[0xc23b2e,0xf4efe2]);
      /* stone-clad raised planter ring + central date palm */
      var planter=new THREE.Mesh(
        new THREE.TorusGeometry(9.1,0.48,10,56),stoneMat);
      planter.position.set(cx,0.42,cz);
      planter.rotation.x=Math.PI/2;planter.scale.set(1,0.86,1);
      planter.castShadow=true;planter.receiveShadow=true;G.add(planter);
      for(var pi3=0;pi3<16;pi3++){
        var pa=pi3/16*Math.PI*2;
        collider(cx+Math.cos(pa)*9.1,cz+Math.sin(pa)*7.8,0.62,0.95);
      }
      makeTrees([[cx,cz]],0x4f8a3e,1);
      collider(cx,cz,0.6,8);
      clumpRing(cx,cz,11.7,9.8,52,0.62,
        [0xc94f6d,0xf2e6c8,0x7a4fa3,0xe8762c,0x4e7a3a],0.4);
      clumpRing(cx,cz,9.6,8.0,36,0.85,[0x3f6b3a,0x4e7a3a,0x5c8a48],0.55);
      /* three white arches in descending heights at the centre of
         the square, as in Naama's simulation */
      [[476,7.4,6.6],[469,6.2,5.6],[462.5,5.0,4.6]].forEach(function(a){
        var z=a[0],w=a[1],h=a[2];
        [-w/2,w/2].forEach(function(off){
          addBox(0.55,h,0.55,whiteMat,cx+off,h/2,z,0);
          collider(cx+off,z,0.62,h);
        });
        var arc=new THREE.Mesh(
          new THREE.TorusGeometry(w/2,0.3,8,24,Math.PI),whiteMat);
        arc.position.set(cx,h,z);arc.castShadow=true;G.add(arc);
      });
      /* bush ring around the island */
      clumpRing(cx,cz,12.6,10.6,44,0.72,
        [0x3f6b3a,0x4e7a3a,0x5c8a48,0xc94f6d],0.45);
      placeSign(signPlane("כיכר הבנים",5.6,1.25,"#f2ead8","#7a3a1e"),
        cx,1.55,480.6,0,1);
      [-2.2,2.2].forEach(function(off){
        addCyl(0.06,0.06,1.5,steelMat,cx+off,0.75,480.4,7);
        collider(cx+off,480.4,0.32,1.6);
      });
      flagPole(cx-7,cz-3,7.5);flagPole(cx+7,cz-3,7.5);
      safeTrees([[-506,447],[-459,447],[-507,493],[-457,494]],
        0x4f8a3e,1);
      safeTrees([[-512,455],[-450,488],[-520,469],[-446,469],
        [-514,482],[-452,452],[-518,448],[-448,500]],
        0x4f8a3e,0.5);
      /* Hevron st sign on the south-east corner */
      addCyl(0.06,0.06,3.1,steelMat,-459,1.55,490,7);
      collider(-459,490,0.35,3.1);
      placeSign(signPlane("רחוב חברון",2.9,0.72,"#14532d","#ffffff"),
        -459,2.95,490,0.7,0.7);
      placeSign(signPlane("רחוב חברון",2.9,0.72,"#14532d","#ffffff"),
        -459,2.95,490,-0.7,-0.7);
      /* a waiting bus south of the square, blank ad panel on its side */
      (function habanimBus(){
        var busTex=canvasTex(1024,256,function(g,w,h){
          g.fillStyle="#f0ede4";g.fillRect(0,0,w,h);
          g.fillStyle="#1f7a72";g.fillRect(0,h*0.62,w,h*0.2);
          g.fillStyle="#e8762c";g.fillRect(0,h*0.58,w,7);
          g.fillStyle="#2c3e4a";
          for(var x=36;x<w-70;x+=92)g.fillRect(x,h*0.16,76,h*0.34);
          g.fillStyle="rgba(255,255,255,0.25)";
          for(var x2=36;x2<w-70;x2+=92)g.fillRect(x2+6,h*0.2,20,h*0.26);
          g.fillStyle="#f7f4ea";g.fillRect(w*0.3,h*0.4,w*0.4,h*0.4);
          g.strokeStyle="#8a929c";g.lineWidth=5;
          g.strokeRect(w*0.3,h*0.4,w*0.4,h*0.4);
          g.fillStyle="#6a7078";g.textAlign="center";g.textBaseline="middle";
          g.font="800 44px Heebo, Arial, sans-serif";
          g.fillText("שטח פרסום",w/2,h*0.6);
        });
        var bus=new THREE.Group();
        bus.position.set(-466.5,0,515);G.add(bus);
        var body=new THREE.Mesh(new THREE.BoxGeometry(2.55,2.55,11),
          new THREE.MeshLambertMaterial({color:0xf0ede4}));
        body.position.y=1.78;body.castShadow=true;bus.add(body);
        [1,-1].forEach(function(sd){
          var side=new THREE.Mesh(new THREE.PlaneGeometry(10.9,2.45),
            new THREE.MeshLambertMaterial({map:busTex}));
          side.position.set(sd*1.29,1.78,0);
          side.rotation.y=sd>0?Math.PI/2:-Math.PI/2;
          bus.add(side);
        });
        var shield=new THREE.Mesh(new THREE.PlaneGeometry(2.3,1.15),
          new THREE.MeshLambertMaterial({color:0x2c3e4a}));
        shield.position.set(0,2.15,5.51);bus.add(shield);
        var roof=new THREE.Mesh(new THREE.BoxGeometry(1.7,0.28,4.2),
          steelMat);
        roof.position.set(0,3.2,-0.6);roof.castShadow=true;bus.add(roof);
        [[-1.24,-3.6],[1.24,-3.6],[-1.24,3.6],[1.24,3.6]]
          .forEach(function(pp){
            var wheel=new THREE.Mesh(
              new THREE.CylinderGeometry(0.52,0.52,0.34,16),
              new THREE.MeshLambertMaterial({color:0x22262c}));
            wheel.rotation.z=Math.PI/2;
            wheel.position.set(pp[0],0.52,pp[1]);
            wheel.castShadow=true;bus.add(wheel);
          });
        [-4,0,4].forEach(function(dz){collider(-466.5,515+dz,2.0,3.2)});
      })();

      /* Inbar hotel at its real footprint */
      var inbarTex=hotelTex("#f0e7d2",null,5,12,true);
      extrude([[-482,415],[-475,438],[-450,441],[-429,429],
        [-438,414],[-457,425],[-468,410]],18.5,inbarTex,0xbfae90,34);
      /* stepped terraces descending to the north-west */
      extrude([[-468,410],[-471,405],[-484,410],[-482,415]],
        15,inbarTex,0xbfae90,20);
      extrude([[-471,405],[-475,401],[-486,405],[-484,410]],
        12,inbarTex,0xbfae90,20);
      extrude([[-475,401],[-478,396],[-489,400],[-486,405]],
        9,inbarTex,0xbfae90,20);
      extrude([[-478,396],[-481,391],[-491,395],[-489,400]],
        6,inbarTex,0xbfae90,20);
      /* terracotta east tower + glass strip */
      var eastF=facade([-429,429],[-438,414],-457,425);
      var towerC=eastF.pt(0.5,0.55);
      addBox(eastF.len,19.6,1.1,terraMat,towerC[0],9.8,towerC[1],eastF.ry);
      var glassC=eastF.pt(0.5,1.25);
      addBox(3.2,17.5,0.35,glassMat,glassC[0],9.2,glassC[1],eastF.ry);
      /* arched ground floor on the south and west fronts */
      archBand([-475,438],[-450,441],-457,425,3.7);
      archBand([-450,441],[-429,429],-457,425,3.7);
      archBand([-482,415],[-475,438],-457,425,3.7);
      /* roof sign, entrance canopy, flags, stone wall, palms */
      placeSign(signPlane("מלון ענבר",13,2.2,
        "#1d5fa8","#ffffff"),-451,21.6,440.5,0.12,1);
      placeSign(signPlane("INBAR HOTEL",13,1.7,
        "#1d5fa8","#ffffff"),-451,19.7,440.5,0.12,1);
      [-457,-445].forEach(function(x){
        addCyl(0.09,0.09,2.4,steelMat,x,19.4,439.5,7);
      });
      addBox(9,0.3,3.6,tealMat,-440,4.3,438.5,-0.5);
      [-443.5,-436.5].forEach(function(x){
        addCyl(0.12,0.12,4.3,tealMat,x,2.15,440,8);
        collider(x,440,0.4,4.3);
      });
      flagPole(-431,444,7);flagPole(-447,447,7);
      stoneWall([-479,447],[-452,449],0.85);
      stoneWall([-434,447],[-420,443],0.85);
      clumpRow([-477,445.5],[-454,447.5],14,0.7,
        [0x4e7a3a,0xc94f6d,0x5c8a48],0.5);
      safeTrees([[-466,452],[-470,455],[-458,454],[-492,408]],0x4f8a3e,1);
      addLabel("מלון ענבר",-457,425,27,4.8,"rgba(163,59,42,0.9)",
        "#ffffff",850);
      addLabel("כיכר הבנים",cx,cz,15,4.2,"rgba(122,58,30,0.9)",
        "#ffffff",750);
    })();

    /* ---- מדרחוב אבישור + רחבת המרכז המסחרי ---- */
    (function avishurPlaza(){
      var triTex=canvasTex(512,512,function(g,w,h){
        g.fillStyle="#d9d2c2";g.fillRect(0,0,w,h);
        var cols=["#cfc6b2","#e2dac8","#b9c0c4","#8d9aa2","#d5cbb4"];
        var s=128;
        for(var r=0;r<h/s;r++)for(var c=0;c<w/s;c++){
          var x=c*s,y=r*s;
          g.fillStyle=cols[(r+c)%cols.length];
          g.beginPath();g.moveTo(x,y);g.lineTo(x+s,y);g.lineTo(x,y+s);
          g.closePath();g.fill();
          g.fillStyle=cols[(r*2+c+2)%cols.length];
          g.beginPath();g.moveTo(x+s,y);g.lineTo(x+s,y+s);g.lineTo(x,y+s);
          g.closePath();g.fill();
          if((r+c)%3===0){
            g.fillStyle="#5d6d78";
            g.beginPath();
            g.moveTo(x+s*0.5,y+s*0.12);g.lineTo(x+s*0.88,y+s*0.5);
            g.lineTo(x+s*0.5,y+s*0.88);g.lineTo(x+s*0.12,y+s*0.5);
            g.closePath();g.fill();
          }
        }
        g.strokeStyle="rgba(105,95,78,0.65)";g.lineWidth=3;
        for(var i=0;i<=4;i++){
          g.beginPath();g.moveTo(i*s,0);g.lineTo(i*s,h);g.stroke();
          g.beginPath();g.moveTo(0,i*s);g.lineTo(w,i*s);g.stroke();
        }
        speckle(g,w,h,2600,["rgba(110,95,70,0.16)",
          "rgba(255,250,235,0.16)"],2.4);
      });
      var plazaTex=canvasTex(512,512,function(g,w,h){
        g.fillStyle="#b8a894";g.fillRect(0,0,w,h);
        var cols=["#c2b098","#ac9a80","#cbbba2","#a08a6e","#bfae94"];
        for(var r=0;r<16;r++)for(var i=-1;i<9;i++){
          g.fillStyle=cols[Math.floor(Math.random()*cols.length)];
          g.fillRect(i*64+(r%2)*32+2,r*32+2,60,28);
        }
        speckle(g,w,h,3200,["rgba(90,70,50,0.16)",
          "rgba(255,244,220,0.14)"],2.4);
      });
      /* Avishur pedestrian mall: triangle paving, as emphasised */
      groundRibbon([[-505,205],[-448,298]],11.5,0.152,triTex,6.5);
      groundRibbon([[-519,343],[-467,316]],10,0.150,triTex,6.5);
      groundRibbon([[-490,178],[-482,192],[-511,209],[-519,195]],7,0.146,triTex,6.5);
      /* commercial-centre plaza: wide brick paving */
      groundRibbon([[-448,298],[-415,278],[-397,308],[-430,328]],
        13,0.143,plazaTex,7);
      groundRibbon([[-456,303],[-436,318],[-384,416]],12,0.139,plazaTex,7);
      groundRibbon([[-448,298],[-380,258]],11,0.134,plazaTex,7);
      groundRibbon([[-467,316],[-430,328],[-398,382]],11,0.131,plazaTex,7);

      var avFr=frame(-476.5,251.5,Math.atan2(93,57));
      /* trees in square pits along the promenade */
      var pitSpots=[];
      for(var u=-42;u<=42;u+=14){
        var side=(Math.round(u/14)%2===0)?4.4:-4.4;
        var p=avFr.pt(u,side);
        if(roadClearance(p[0],p[1]).c>=0.95&&
           !insideBuildingAt(p[0],p[1],0.6)){
          pitSpots.push(p);
          addBox(1.9,0.22,1.9,concMat,p[0],0.11,p[1],avFr.ry);
          clumpRow([p[0]-0.6,p[1]],[p[0]+0.6,p[1]],3,0.42,
            [0x4e7a3a,0x5c8a48],0.3);
        }
      }
      safeTrees(pitSpots,0x5c8a48,0.25);
      /* white wall west, metal fence east, teal bike rails */
      var wallA=avFr.pt(-38,6.1),wallB=avFr.pt(6,6.1);
      addBox(Math.hypot(wallB[0]-wallA[0],wallB[1]-wallA[1]),1.7,0.35,
        whiteMat,(wallA[0]+wallB[0])/2,0.85,(wallA[1]+wallB[1])/2,avFr.ry);
      for(var wd=0;wd<=44;wd+=3){
        var wp=avFr.pt(-38+wd,6.1);collider(wp[0],wp[1],0.5,1.7);
      }
      fence(avFr.pt(-30,-6.1),avFr.pt(22,-6.1),1.65,chainMat);
      [-18,-8,2].forEach(function(u){
        var a=avFr.pt(u,-4.9),b=avFr.pt(u+5,-4.9);
        G.add(tube([a[0],0,a[1]],[a[0],0.85,a[1]],0.045,tealMat));
        G.add(tube([a[0],0.85,a[1]],[b[0],0.85,b[1]],0.045,tealMat));
        G.add(tube([b[0],0.85,b[1]],[b[0],0,b[1]],0.045,tealMat));
        collider((a[0]+b[0])/2,(a[1]+b[1])/2,0.45,0.9);
      });
      pergola(-488,232,avFr.ry,7,4.5,2.7,woodMat2);
      pergola(-462,282,avFr.ry,7,4.5,2.7,tealMat);
      [[-496,218],[-472,258],[-457,284]].forEach(function(p){
        addBench(p[0],p[1],avFr.ry+Math.PI/2);
      });
      placeSign(signPlane("מדרחוב אבישור",6.4,1.35,"#14524c","#ffffff"),
        -498,3.1,210,-0.55,-0.84);
      [-500.5,-495.5].forEach(function(x){
        addCyl(0.07,0.07,3.1,tealMat,x,1.55,211,7);
        collider(x,211,0.35,3.1);
      });

      /* plaza: wide stairs, teal railings, stone walls, bollards */
      stairs(-390,408,0.62,11,6,concMat);
      stairs(-410,418,0.62,13,6,concMat);
      stairs(-452,292,-0.55,9,5,concMat);
      railing([-399,316],[-390,358]);
      railing([-390,374],[-384,408]);
      railing([-452,306],[-443,344]);
      stoneWall([-458,352],[-446,392],0.8);
      stoneWall([-442,398],[-420,414],0.8);
      stoneWall([-470,300],[-452,288],0.8);
      for(var bx=-412;bx<=-386;bx+=4.3)
        bollardSpots.push({x:bx,y:0,z:419-(bx+412)*0.35,ry:0,s:1,sy:1,
          col:0xd8d2c4});
      for(var bx2=-458;bx2<=-438;bx2+=4)
        bollardSpots.push({x:bx2,y:0,z:290+(bx2+458)*0.3,ry:0,s:1,sy:1,
          col:0xd8d2c4});
      bollardSpots.forEach(function(p){collider(p.x,p.z,0.42,0.95)});
      /* blue lamp posts, benches, shelters, palms and shade trees */
      [[-438,300],[-414,286],[-402,330],[-392,382],[-452,330],
       [-430,356]].forEach(function(p){
        lampSpots2.push({x:p[0],z:p[1],ry:0.6,col:0x1d6fb8});
        collider(p[0],p[1],0.35,7);
      });
      [[-424,306],[-408,352],[-440,372],[-398,398]].forEach(function(p){
        addBench(p[0],p[1],0.6);
      });
      shelter(-374,332,-0.62);
      shelter(-512,330,1.05);
      safeTrees([[-458,318],[-420,322],[-404,366],[-444,396],
        [-386,300],[-470,272]],0x4f8a3e,0.85);
      clumpRow([-456,356],[-448,388],12,0.72,
        [0x4e7a3a,0x5c8a48,0xc94f6d],0.5);
      clumpRow([-396,322],[-388,356],10,0.72,
        [0x4e7a3a,0x5c8a48],0.5);
      /* orange kiosk */
      (function kiosk(){
        var x=-418,z=292,ry=0.55;
        addBox(3.4,2.5,2.6,new THREE.MeshLambertMaterial(
          {color:0xe8762c}),x,1.25,z,ry);
        addBox(4.1,0.22,3.3,new THREE.MeshLambertMaterial(
          {color:0xc0392b}),x,2.75,z,ry);
        addBox(3.0,1.15,0.16,glassMat,x-0.68,1.55,z-1.11,ry);
        placeSign(signPlane("קיוסק",2.6,0.7,"#ffffff","#c0392b"),
          x-0.81,2.35,z-1.32,-0.52,-0.85);
        collider(x,z,2.0,2.8);
      })();
      /* GOLF store signs on the east commercial building */
      placeSign(signPlane("GOLF · GOLF · GOLF",14,2.1,
        "#f2f0e8","#2456a6"),-403,7.4,288,-1,0.25);
      placeSign(signPlane("GOLF",6.5,2.0,"#f2f0e8","#c0392b"),
        -393,7.2,314,-0.8,0.6);
      /* colourful shop awnings along the north plaza edge */
      [[-438,292,0xc0392b],[-424,284,0x1d6fb8],[-410,278,0xe8762c],
       [-396,276,0x1f7a72]].forEach(function(a){
        addBox(6.5,0.16,2.4,new THREE.MeshLambertMaterial(
          {color:a[2]}),a[0],3.15,a[1],-0.55);
      });
      addLabel("מדרחוב אבישור",-476,252,16,4.2,"rgba(20,82,76,0.9)",
        "#ffffff",800);
      addLabel("רחבת המרכז המסחרי",-422,340,17,4.4,
        "rgba(90,64,32,0.9)","#ffffff",800);
    })();

    /* ---- כיכר אלעזר בן יאיר: corten sculpture ---- */
    (function benYair(){
      var cx=34,cz=-127;
      disc(cx,cz,12.6,12.6,0.13,gravelTex,6);
      curbRing(cx,cz,12.95,12.95,44,[0x22262c,0xf4efe2]);
      clumpRing(cx,cz,10.6,10.6,54,1.05,[0x2f5230,0x3f6b3a,0x4e7a3a],0.62);
      clumpRing(cx,cz,12.0,12.0,60,0.5,
        [0xc94f6d,0xf2e6c8,0xe8762c,0xd94f6a],0.36);
      clumpRing(cx,cz,7.6,7.6,26,0.72,[0x6d8f52,0x8a9a6a,0x5c7a48],0.5);
      for(var i=0;i<14;i++){
        var a=i/14*Math.PI*2+0.4,rr=4.5+(i%4)*1.5;
        addYucca(cx+Math.cos(a)*rr,cz+Math.sin(a)*rr,0.8,false);
        if(i%2===0)addRock(cx+Math.cos(a+0.3)*(rr+1.6),
          cz+Math.sin(a+0.3)*(rr+1.6),0.55,0xe8e2d4);
      }
      /* tall rusty abstract plates + figure with round head + rod */
      function plate(x,z,ry,w,h,lean){
        var shape=new THREE.Shape();
        shape.moveTo(-w/2,0);shape.lineTo(w/2,0);
        shape.lineTo(w*0.08,h);shape.lineTo(-w*0.3,h*0.72);
        shape.closePath();
        var geo=new THREE.ExtrudeGeometry(shape,
          {depth:0.34,bevelEnabled:false});
        var m=new THREE.Mesh(geo,cortenMat);
        m.position.set(x,0.25,z);m.rotation.y=ry;m.rotation.z=lean||0;
        m.castShadow=true;m.receiveShadow=true;G.add(m);
        collider(x,z,1.5,h);
        return m;
      }
      plate(cx-2.6,cz-1,0.7,4.6,7.6,-0.1);
      plate(cx+1.8,cz+1.6,0.7,2.6,4.6,0.14);
      var head=new THREE.Mesh(new THREE.CylinderGeometry(0.85,0.85,0.3,20),
        cortenMat);
      head.position.set(cx+2.6,5.6,cz+2.2);
      head.rotation.set(Math.PI/2,0,0.7);head.castShadow=true;G.add(head);
      G.add(tube([cx-2.2,7.2,cz-0.8],[cx+7.5,9.2,cz+5.5],0.07,cortenMat));
      var sail=new THREE.Mesh(new THREE.ConeGeometry(0.8,2.2,4),cortenMat);
      sail.position.set(cx+7.5,9.0,cz+5.5);sail.rotation.z=-1.1;
      sail.castShadow=true;G.add(sail);
      /* stone wall behind the sculpture, along the island's north edge */
      stoneWall([cx-10,cz-8.5],[cx,cz-10.5],0.85);
      stoneWall([cx,cz-10.5],[cx+10,cz-8.5],0.85);
      placeSign(signPlane("כיכר אלעזר בן יאיר",6.2,1.2,
        "#f2ead8","#7a3a1e"),cx,1.45,cz+11.5,0,1);
      safeTrees([[12,-108],[58,-108],[10,-148],[60,-148]],0x5c8a48,0.2);
      addLabel("כיכר אלעזר בן יאיר",cx,cz,15,4.2,
        "rgba(138,74,44,0.92)","#ffffff",800);
    })();

    /* ---- כיכר ירושלים ליד בית הלחם: golden ibexes ---- */
    (function yerushalayim(){
      var cx=-434,cz=155;
      disc(cx,cz,16.4,14.6,0.13,grassTex2,7);
      curbRing(cx,cz,16.75,14.95,52,[0x22262c,0xf4efe2]);
      clumpRing(cx,cz,14.8,13.0,48,0.55,
        [0xe8a33d,0xc94f6d,0xf2e6c8,0x4e7a3a],0.38);
      function ibex(x,z,ry,s){
        var grp=new THREE.Group();
        grp.position.set(x,0.25,z);grp.rotation.y=ry;grp.scale.set(s,s,s);
        function part(geo,px,py,pz,rz){
          var m=new THREE.Mesh(geo,goldMat);
          m.position.set(px,py,pz);if(rz)m.rotation.z=rz;
          m.castShadow=true;grp.add(m);return m;
        }
        var body=part(new THREE.CapsuleGeometry(0.42,1.15,5,10),
          0,1.25,0,Math.PI/2);
        body.scale.set(1,1,0.82);
        part(new THREE.CylinderGeometry(0.17,0.24,0.85,8),
          0.82,1.72,0,-0.65);
        part(new THREE.CapsuleGeometry(0.2,0.42,4,8),1.18,2.05,0,1.15);
        [-0.16,0.16].forEach(function(off){
          var horn=new THREE.Mesh(
            new THREE.TorusGeometry(0.42,0.055,6,16,Math.PI*1.15),goldMat);
          horn.position.set(1.05,2.28,off);
          horn.rotation.set(0,off>0?0.25:-0.25,2.35);
          horn.castShadow=true;grp.add(horn);
          part(new THREE.ConeGeometry(0.09,0.34,6),1.02,2.08,off*2.2,0);
        });
        [[-0.62,-0.24],[-0.62,0.24],[0.58,-0.24],[0.58,0.24]]
          .forEach(function(o){
            part(new THREE.CylinderGeometry(0.075,0.06,1.05,7),
              o[0],0.55,o[1],0);
          });
        part(new THREE.CylinderGeometry(0.05,0.09,0.55,6),
          -0.92,1.42,0,0.8);
        G.add(grp);
        addRock(x,z,1.05,0xd8cdb4);
        collider(x,z,1.25*s,2.3*s);
      }
      /* dark wooden pergola at the centre of the island */
      pergola(cx,cz,0.4,7.5,4.8,2.85,
        new THREE.MeshLambertMaterial({color:0x4a3421}));
      ibex(cx-8.5,cz-4.5,0.5,1.05);
      ibex(cx+7.5,cz-6,-2.4,1.0);
      ibex(cx+9,cz+5.5,2.7,0.92);
      ibex(cx-6,cz+7.5,-0.7,0.88);
      safeTrees([[cx-3,cz-8],[cx+3.5,cz-9],[cx,cz+9.5]],0x4f8a3e,1);
      for(var i=0;i<10;i++){
        var a=i/10*Math.PI*2+0.25;
        addRock(cx+Math.cos(a)*12.5,cz+Math.sin(a)*11,0.6,0xe0d6bc);
        addYucca(cx+Math.cos(a+0.3)*10.5,cz+Math.sin(a+0.3)*9.2,0.75,false);
      }
      placeSign(signPlane("כיכר ירושלים",5.4,1.2,"#f2ead8","#7a3a1e"),
        cx,1.45,cz+14,0,1);
      addLabel("כיכר ירושלים",cx,cz,15,4.2,"rgba(122,58,30,0.9)",
        "#ffffff",800);
    })();

    /* ---- איזור המלונות במואב: יפה נוף / מרגוע ---- */
    (function hotels(){
      groundQuad([[1745,-165],[1935,-165],[1935,-58],[1745,-58]],
        0.075,gravelTex,9);
      groundQuad([[1745,-38],[1935,-38],[1935,48],[1745,48]],
        0.075,gravelTex,9);
      surf("path",[[1745,-165],[1935,-165],[1935,-58],[1745,-58]]);
      surf("path",[[1745,-38],[1935,-38],[1935,48],[1745,48]]);
      var yefeTex=hotelTex("#e8dfca","rgba(255,255,255,0.55)",5,14,false);
      var marguaTex=hotelTex("#dcc39c","rgba(255,250,235,0.8)",6,12,false);
      var annexTex=hotelTex("#e2d4b4",null,2,10,false);
      /* north complex: long low blocks + pool + antenna */
      extrude([[1793,-144],[1852,-144],[1853,-126],[1861,-120],
        [1884,-120],[1883,-110],[1861,-110],[1859,-104],[1843,-104],
        [1838,-101],[1782,-101],[1782,-118],[1845,-119],[1844,-127],
        [1793,-127]],8,yefeTex,0xbfae90,40);
      extrude([[1861,-110],[1883,-110],[1889,-111],[1890,-76],
        [1773,-74],[1772,-92],[1861,-93]],11,yefeTex,0xbfae90,44);
      extrude([[1812,-91.5],[1812,-75.7],[1853,-75.7],[1852,-91.8]],
        16.5,yefeTex,0xbfae90,34);
      addBox(13,0.35,20,new THREE.MeshLambertMaterial({color:0x3f9db8}),
        1747.5,0.22,-137,0);
      stoneWall([1738,-126],[1757,-126],0.7);
      stoneWall([1738,-148],[1757,-148],0.7);
      placeSign(signPlane("מלון יפה נוף",13,2.1,"#f2ead8","#1d5fa8"),
        1831,13.2,-73.4,0,1);
      (function antenna(x,z,baseY){
        addCyl(0.09,0.16,17,steelMat,x,baseY+8.5,z,7);
        [4,8,12,15.5].forEach(function(h,i){
          addBox(3.4-i*0.55,0.09,0.09,steelMat,x,baseY+h,z,i*0.5);
          addBox(0.09,0.09,3.4-i*0.55,steelMat,x,baseY+h+0.5,z,i*0.5);
        });
        var dish=new THREE.Mesh(new THREE.SphereGeometry(0.85,12,8,0,
          Math.PI*2,0,Math.PI/2.4),new THREE.MeshLambertMaterial({color:0xf4f2ea,side:THREE.DoubleSide}));
        dish.position.set(x+1.1,baseY+6.5,z);dish.rotation.z=-1.15;
        G.add(dish);
      })(1802,-122,8);
      /* south complex: Margua tall block, low annex, small villas */
      extrude([[1850,-20],[1850,-6],[1874,-6],[1874,-33],[1855,-34],
        [1855,-20]],7,annexTex,0xbfae90,36);
      extrude([[1801,-20],[1850,-20],[1850,-6],[1801,-6]],
        19.5,marguaTex,0xa89070,38);
      extrude([[1825,-5.92],[1825,19],[1808,19],[1808,30],[1844,30],
        [1844,-5.92]],8,annexTex,0xbfae90,30);
      [[[1879,-21],[1879,-10],[1900,-11],[1899,-21]],
       [[1904,-18],[1904,-8],[1924,-8],[1924,-19]],
       [[1904,22],[1905,32],[1925,30],[1924,19]],
       [[1881,13],[1882,23],[1902,21],[1901,10]],
       [[1857,3],[1859,13],[1879,11],[1877,0]],
       [[1780,4],[1780,14],[1800,14],[1800,3]],
       [[1780,-18],[1780,-8],[1800,-8],[1800,-19]]]
        .forEach(function(pts){extrude(pts,6,annexTex,0xbfae90,20)});
      placeSign(signPlane("מרגוע ערד · MARGUA ARAD",15,2.2,
        "#f2ead8","#1d6b5a"),1825.5,16.2,-20.3,0,-1);
      placeSign(signPlane("מרגוע",7,2.4,"#1d6b5a","#ffffff"),
        1825,21.3,-13,0,-1);
      /* stone retaining walls along Moav st, both sides */
      stoneWall([1768,-37],[1802,-37],1.15);
      stoneWall([1812,-37],[1856,-37],1.15);
      stoneWall([1866,-37],[1912,-37],1.15);
      stoneWall([1768,-56],[1830,-56],1.0);
      stoneWall([1842,-56],[1912,-56],1.0);
      clumpRow([1772,-34.5],[1908,-34.5],34,0.68,
        [0x4e7a3a,0x5c8a48,0xc94f6d],0.48);
      clumpRow([1772,-53.5],[1908,-53.5],30,0.68,
        [0x4e7a3a,0x6d8f52],0.48);
      safeTrees([[1786,-30],[1906,-30],[1762,-66],[1902,-66],
        [1758,-112],[1918,-96],[1770,24],[1912,38]],0x4f8a3e,0.9);
      var carCols2=[0xf0f0ee,0x8a929c,0x2e5a7a,0xd8d2c4,0x7a2e2e];
      [1792,1812,1832,1852,1872].forEach(function(x,i){
        addCar(x,-63,Math.PI/2,carCols2[i%carCols2.length]);
      });
      [1886,1906].forEach(function(x,i){
        addCar(x,2,Math.PI/2,carCols2[(i+2)%carCols2.length]);
      });
      flagPole(1808,-40,7.5);flagPole(1868,-40,7.5);
      addLabel("מלון יפה נוף",1832,-95,25,4.8,"rgba(29,95,168,0.9)",
        "#ffffff",900);
      addLabel("מלון מרגוע",1826,-13,27,4.8,"rgba(29,107,90,0.9)",
        "#ffffff",900);
    })();


    /* ---- סוף רחוב יהודה: six identical residential towers ----
       Between Muza and Givim, along the curving street: light-stone
       facades, dark glass balconies on every floor except the
       entrance floor (plain windows + doors there, no glass balcony),
       roof pergolas, a parking bay at the side of the road (no
       red-and-white curb on the building side; cars park in the
       bay, not on the sidewalk), a wide reddish sidewalk behind
       the bay, a low stone wall, planters with pink bushes, palms
       and shade trees, street lamps and a pedestrian-crossing
       sign. No white cubes,
       no numbering on the buildings. Real OSM footprints, h=40;
       generic rendering suppressed above, collision kept. */
    (function yehudaEnd(){
      var TOWERS=[
        [[-861,645],[-851,669],[-829,660],[-839,636]],
        [[-904,655],[-898,682],[-875,677],[-881,650]],
        [[-946,656],[-946,683],[-920,683],[-920,656]],
        [[-988,649],[-995,673],[-974,679],[-967,655]],
        [[-1025,632],[-1038,654],[-1018,666],[-1005,644]],
        [[-1061,609],[-1042,623],[-1058,643],[-1076,629]]
      ];
      var TH=40,FLOORS=13;
      var towerTex=canvasTex(1024,1024,function(g,w,h){
        g.fillStyle="#e6dcc4";g.fillRect(0,0,w,h);
        speckle(g,w,h,5200,["rgba(160,140,105,0.15)",
          "rgba(255,250,235,0.18)","rgba(130,112,82,0.1)"],3);
        /* stone courses */
        g.strokeStyle="rgba(155,135,100,0.35)";g.lineWidth=1.4;
        for(var y=0;y<h;y+=26){g.beginPath();g.moveTo(0,y);g.lineTo(w,y);g.stroke()}
        var fh=h/FLOORS,bays=6,bw=w/bays;
        for(var f=0;f<FLOORS;f++){
          /* canvas y grows downward: f=0 is the top floor,
             f=FLOORS-1 is the entrance floor */
          var top=f*fh,ground=(f===FLOORS-1);
          g.fillStyle="rgba(140,118,86,0.5)";g.fillRect(0,top,w,4);
          for(var b=0;b<bays;b++){
            var x=b*bw;
            g.fillStyle="rgba(170,150,115,0.55)";g.fillRect(x,top,7,fh);
            if(ground){
              /* entrance floor: plain windows, no glass balcony */
              var grad=g.createLinearGradient(x,top,x,top+fh);
              grad.addColorStop(0,"#5d707c");grad.addColorStop(1,"#33454f");
              g.fillStyle="#f2ead8";
              g.fillRect(x+bw*0.24,top+fh*0.2,bw*0.52,fh*0.58);
              g.fillStyle=grad;
              g.fillRect(x+bw*0.28,top+fh*0.24,bw*0.44,fh*0.5);
              g.fillStyle="rgba(90,75,55,0.8)";
              g.fillRect(x+bw*0.48,top+fh*0.24,4,fh*0.5);
            }else{
              /* dark glass balcony across the bay */
              var bg2=g.createLinearGradient(x,top,x,top+fh);
              bg2.addColorStop(0,"#3d4f5c");bg2.addColorStop(0.55,"#26363f");
              bg2.addColorStop(1,"#1d2b33");
              g.fillStyle=bg2;
              g.fillRect(x+bw*0.1,top+fh*0.3,bw*0.8,fh*0.62);
              g.fillStyle="rgba(255,255,255,0.2)";
              g.fillRect(x+bw*0.16,top+fh*0.36,bw*0.18,fh*0.44);
              g.fillStyle="rgba(16,24,30,0.9)";
              g.fillRect(x+bw*0.1,top+fh*0.3,bw*0.8,5);
              g.fillRect(x+bw*0.48,top+fh*0.3,5,fh*0.62);
              g.fillStyle="#c9b896";
              g.fillRect(x+bw*0.06,top+fh*0.92,bw*0.88,fh*0.08);
              /* window above the balcony glass */
              g.fillStyle="#46565f";
              g.fillRect(x+bw*0.3,top+fh*0.08,bw*0.4,fh*0.18);
            }
          }
        }
        g.fillStyle="#b3a07c";g.fillRect(0,0,w,14);
        g.fillStyle="#8a7a5e";g.fillRect(0,h-16,w,16);
      });
      var slabSpots=[],glassSpots=[],postSpots=[],slatSpots=[],crossSpots=[];
      TOWERS.forEach(function(pts){
        extrude(pts,TH,towerTex,0xa8947a,26);
        var cx2=0,cz2=0;
        pts.forEach(function(pt){cx2+=pt[0];cz2+=pt[1]});
        cx2/=pts.length;cz2/=pts.length;
        /* street face = longest edge on the north (street) side */
        var best=null;
        for(var i=0;i<pts.length;i++){
          var A=pts[i],Bp=pts[(i+1)%pts.length];
          var len=Math.hypot(Bp[0]-A[0],Bp[1]-A[1]);
          var mz=(A[1]+Bp[1])/2;
          if(len>14&&(!best||mz<best.mz))best={A:A,B:Bp,len:len,mz:mz};
        }
        var f=facade(best.A,best.B,cx2,cz2);
        /* 3D balcony slabs + dark glass fronts, floors above entrance */
        for(var fl=1;fl<FLOORS;fl++){
          var fy=fl*(TH/FLOORS);
          for(var bay=0;bay<4;bay++){
            var t=0.16+bay*0.225;
            var sp=f.pt(t,0.62),gp=f.pt(t,1.12);
            slabSpots.push({x:sp[0],y:fy+0.1,z:sp[1],ry:f.ry});
            glassSpots.push({x:gp[0],y:fy+0.72,z:gp[1],ry:f.ry});
          }
        }
        /* entrance: dark doors + canopy on the street face */
        var doorP=f.pt(0.5,0.12);
        addBox(4.6,3.0,0.24,new THREE.MeshLambertMaterial({color:0x2e3c46}),
          doorP[0],1.5,doorP[1],f.ry);
        var canP=f.pt(0.5,1.25);
        addBox(6.2,0.22,2.6,concMat,canP[0],3.35,canP[1],f.ry);
        [-2.7,2.7].forEach(function(off){
          var pp=f.pt(0.5+off/f.len,2.3);
          addCyl(0.08,0.08,3.35,steelMat,pp[0],1.67,pp[1],8);
          collider(pp[0],pp[1],0.35,3.4);
        });
        /* parapet around the roof edge */
        for(var pi=0;pi<pts.length;pi++){
          var PA=pts[pi],PB=pts[(pi+1)%pts.length];
          var plen=Math.hypot(PB[0]-PA[0],PB[1]-PA[1]);
          var pry=-Math.atan2(PB[1]-PA[1],PB[0]-PA[0]);
          addBox(plen,0.55,0.32,concMat,(PA[0]+PB[0])/2,TH+0.27,
            (PA[1]+PB[1])/2,pry);
        }
        /* roof pergola, aligned with the street face */
        var ang=Math.atan2(f.dir[1],f.dir[0]);
        var fr=frame(cx2,cz2,ang);
        [[-4.2,-2.6],[4.2,-2.6],[-4.2,2.6],[4.2,2.6]].forEach(function(o){
          var pp2=fr.pt(o[0],o[1]);
          postSpots.push({x:pp2[0],y:TH+1.3,z:pp2[1],ry:f.ry});
        });
        [-2.6,0,2.6].forEach(function(sv){
          var pp3=fr.pt(0,sv);
          slatSpots.push({x:pp3[0],y:TH+2.72,z:pp3[1],ry:f.ry});
        });
        for(var u=-4.2;u<=4.2;u+=1.05){
          var pp4=fr.pt(u,0);
          crossSpots.push({x:pp4[0],y:TH+2.92,z:pp4[1],ry:f.ry+Math.PI/2});
        }
      });
      instanced(new THREE.BoxGeometry(3.6,0.18,1.15),
        new THREE.MeshLambertMaterial({color:0xd8cdb2}),slabSpots);
      instanced(new THREE.BoxGeometry(3.6,1.1,0.09),
        new THREE.MeshLambertMaterial({color:0x26363f}),glassSpots);
      instanced(new THREE.BoxGeometry(0.3,2.6,0.3),
        new THREE.MeshLambertMaterial({color:0x7a5636}),postSpots);
      instanced(new THREE.BoxGeometry(9.4,0.16,0.26),
        new THREE.MeshLambertMaterial({color:0x8a6540}),slatSpots);
      instanced(new THREE.BoxGeometry(6.2,0.14,0.22),
        new THREE.MeshLambertMaterial({color:0x8a6540}),crossSpots);

      /* Parking bay (מפרץ חניה) along the building side of the
         street: NO red-and-white curb here (the generic curb is
         suppressed along this stretch) — the bay asphalt is flush
         with the road, marked with a white line and bay dividers,
         with a plain concrete curb at its back and the wide
         reddish sidewalk behind that. Cars park in the bay, never
         on the sidewalk. Offsets are metres south of the street
         centreline: road edge 4.5, bay 4.35-7.1, plain curb
         7.08-7.56, sidewalk 7.1-11.6. */
      var baySamples=[],bayLen=0;
      (function(){
        var segs=[];
        for(var i=0;i<YEHUDA_BAY_PTS.length-1;i++){
          var a=YEHUDA_BAY_PTS[i],b=YEHUDA_BAY_PTS[i+1];
          var len=Math.hypot(b[0]-a[0],b[1]-a[1]);
          segs.push({a:a,b:b,len:len,start:bayLen});
          bayLen+=len;
        }
        for(var s=0;s<=bayLen+0.01;s+=3){
          var ss=Math.min(s,bayLen),seg=segs[segs.length-1];
          for(var j=0;j<segs.length;j++)
            if(ss<=segs[j].start+segs[j].len){seg=segs[j];break}
          var t=seg.len?clamp((ss-seg.start)/seg.len,0,1):0;
          var ux=(seg.b[0]-seg.a[0])/seg.len;
          var uz=(seg.b[1]-seg.a[1])/seg.len;
          baySamples.push({s:ss,
            x:seg.a[0]+(seg.b[0]-seg.a[0])*t,
            z:seg.a[1]+(seg.b[1]-seg.a[1])*t,
            ux:ux,uz:uz,nx:-uz,nz:ux});
        }
      })();
      function bayAt(s){
        var sm=baySamples[baySamples.length-1];
        for(var i=0;i<baySamples.length;i++)
          if(baySamples[i].s>=s){sm=baySamples[i];break}
        return sm;
      }
      function bayPt(sm,off){
        return [sm.x+sm.nx*off,sm.z+sm.nz*off];
      }
      function bayOuter(sm){
        /* taper the bay into the road at both ends */
        var ramp=clamp(Math.min(sm.s,bayLen-sm.s)/9,0,1);
        return 4.35+2.75*ramp*ramp*(3-2*ramp);
      }
      (function buildBay(){
        var gb=new GeoBuilder(),white=new THREE.Color(0xffffff);
        var gm=new GeoBuilder(),markCol=new THREE.Color(0xf4efe2);
        var gc=new GeoBuilder(),curbCol=new THREE.Color(0xd8d2c2);
        for(var i=0;i<baySamples.length-1;i++){
          var A=baySamples[i],B=baySamples[i+1];
          var ai=bayPt(A,4.35),ao=bayPt(A,bayOuter(A));
          var bi=bayPt(B,4.35),bo=bayPt(B,bayOuter(B));
          gb.quad([ai[0],0.125,ai[1]],[bi[0],0.125,bi[1]],
            [bo[0],0.125,bo[1]],[ao[0],0.125,ao[1]],white,
            [[A.s/9,0],[B.s/9,0],[B.s/9,0.31],[A.s/9,0.31]]);
          surf("road",[ai,bi,bo,ao]);
          /* white line between the driving lane and the bay */
          var al=bayPt(A,4.44),al2=bayPt(A,4.64);
          var bl=bayPt(B,4.44),bl2=bayPt(B,4.64);
          gm.quad([al[0],0.14,al[1]],[bl[0],0.14,bl[1]],
            [bl2[0],0.14,bl2[1]],[al2[0],0.14,al2[1]],markCol);
          /* plain (unpainted) curb at the back of the bay */
          if(bayOuter(A)>=7.05&&bayOuter(B)>=7.05){
            var ac=bayPt(A,7.08),ac2=bayPt(A,7.56);
            var bc=bayPt(B,7.08),bc2=bayPt(B,7.56);
            gc.quad([ac[0],0.2,ac[1]],[bc[0],0.2,bc[1]],
              [bc2[0],0.2,bc2[1]],[ac2[0],0.2,ac2[1]],curbCol);
            gc.quad([ac[0],0.12,ac[1]],[bc[0],0.12,bc[1]],
              [bc[0],0.2,bc[1]],[ac[0],0.2,ac[1]],curbCol);
          }
        }
        /* bay divider ticks */
        for(var s=12;s<bayLen-10;s+=6.5){
          var sm=bayAt(s),p0=bayPt(sm,4.68),p1=bayPt(sm,7.0);
          gm.quad(
            [p0[0]-sm.ux*0.08,0.14,p0[1]-sm.uz*0.08],
            [p0[0]+sm.ux*0.08,0.14,p0[1]+sm.uz*0.08],
            [p1[0]+sm.ux*0.08,0.14,p1[1]+sm.uz*0.08],
            [p1[0]-sm.ux*0.08,0.14,p1[1]-sm.uz*0.08],markCol);
        }
        var bayMesh=gb.build(new THREE.MeshLambertMaterial({
          map:asphaltTex2,vertexColors:true,side:THREE.DoubleSide}));
        bayMesh.receiveShadow=true;G.add(bayMesh);
        var markMesh=gm.build(new THREE.MeshLambertMaterial({
          vertexColors:true,side:THREE.DoubleSide}));
        markMesh.receiveShadow=true;G.add(markMesh);
        var curbMesh=gc.build(new THREE.MeshLambertMaterial({
          vertexColors:true,side:THREE.DoubleSide}));
        curbMesh.castShadow=true;curbMesh.receiveShadow=true;
        G.add(curbMesh);
      })();
      /* wide reddish sidewalk behind the parking bay */
      var walkPts=[];
      for(var ws=0;ws<=bayLen;ws+=12)walkPts.push(bayPt(bayAt(ws),9.35));
      walkPts.push(bayPt(bayAt(bayLen),9.35));
      groundRibbon(walkPts,4.5,0.145,brickTex,6);
      /* low stone wall stretches on the building side, gaps at
         the tower entrances */
      stoneWall([-868,652],[-884,655],0.75);
      stoneWall([-912,660],[-928,662],0.75);
      stoneWall([-958,662],[-974,660],0.75);
      stoneWall([-1002,650],[-1016,642],0.75);
      stoneWall([-1042,630],[-1052,620],0.75);
      /* planters with pink bushes along the sidewalk */
      [[-858,637],[-900,650],[-948,652],[-995,644],[-1032,626],
       [-1060,602]].forEach(function(pp){
        addBox(3.2,0.55,1.0,concMat,pp[0],0.28,pp[1],0.1);
        collider(pp[0],pp[1],1.3,0.9);
        clumpRow([pp[0]-1.2,pp[1]],[pp[0]+1.2,pp[1]],4,0.55,
          [0xd94f6a,0xc94f6d,0xe88ca0,0x4e7a3a],0.72);
      });
      /* palms and shade trees between the towers */
      safeTrees([[-868,640],[-912,646],[-958,648],[-1002,636],
        [-1040,616],[-820,632],[-1080,600],[-886,690],[-1006,686]],
        0x4f8a3e,0.5);
      /* cars parked IN the bay (centre 5.75m from the centreline,
         parallel to the street, facing the eastbound direction of
         the carriageway) — clear of the driving lane and of the
         sidewalk; gaps left at the two driveway crossings */
      var carCols3=[0xf0f0ee,0x8a929c,0x2e5a7a,0x7a2e2e,0xd8d2c4,0x3c4650];
      [20,33,49,62,88,101,124,137,153,166,182,195,211,224]
        .forEach(function(s,i){
          var sm=bayAt(s),pp=bayPt(sm,5.75);
          addCar(pp[0],pp[1],-Math.PI/2-Math.atan2(sm.uz,sm.ux),
            carCols3[i%carCols3.length]);
        });
      /* street lamps on the sidewalk behind the bay + a
         pedestrian-crossing sign */
      [28,92,156,220].forEach(function(s){
        var sm=bayAt(s),pp=bayPt(sm,8.05);
        lampSpots2.push({x:pp[0],z:pp[1],
          ry:-Math.atan2(sm.uz,sm.ux)});
        collider(pp[0],pp[1],0.35,7);
      });
      addCyl(0.06,0.06,3.0,steelMat,-818,1.5,634,7);
      collider(-818,634,0.35,3.0);
      placeSign(signPlane("🚶 מעבר חציה",2.4,0.72,"#1d6fb8","#ffffff"),
        -818,2.85,634,0.85,-0.5);
      placeSign(signPlane("🚶 מעבר חציה",2.4,0.72,"#1d6fb8","#ffffff"),
        -818,2.85,634,-0.85,0.5);
      addLabel("סוף רחוב יהודה",-950,645,52,5.2,
        "rgba(122,58,30,0.9)","#ffffff",900);
    })();

    /* shared instanced clumps / curbs / bollards for batch 2 */
    var clumpGeo=mergeParts([
      {geo:new THREE.IcosahedronGeometry(0.72,0),
       m:partMatrix(0,0,0,0.4,0.7,0,1,0.78,1),color:0xffffff},
      {geo:new THREE.IcosahedronGeometry(0.48,0),
       m:partMatrix(0.5,0.22,0.18),color:0xe8e8e8},
      {geo:new THREE.IcosahedronGeometry(0.44,0),
       m:partMatrix(-0.48,0.18,-0.15),color:0xd8d8d8}]);
    instanced(clumpGeo,new THREE.MeshLambertMaterial(
      {vertexColors:true,flatShading:true}),clumpSpots,false);
    var curbGeo=mergeParts([{geo:new THREE.BoxGeometry(1.55,0.32,0.55),
      m:partMatrix(0,0,0),color:0xffffff}]);
    instanced(curbGeo,new THREE.MeshLambertMaterial(
      {vertexColors:true}),curbSpots,false);
    var bollardGeo=mergeParts([
      {geo:new THREE.CylinderGeometry(0.17,0.21,0.92,10),
       m:partMatrix(0,0.46,0),color:0xffffff},
      {geo:new THREE.CylinderGeometry(0.19,0.19,0.12,10),
       m:partMatrix(0,0.82,0),color:0x8a929c}]);
    instanced(bollardGeo,new THREE.MeshLambertMaterial(
      {vertexColors:true}),bollardSpots);
  })();

  /* ---- shared instanced props: benches, lamps, cars, rocks, yucca ---- */
  var benchGeo=mergeParts([
    {geo:new THREE.BoxGeometry(2.3,0.12,0.55),
     m:partMatrix(0,0.52,0),color:0x9a6b42},
    {geo:new THREE.BoxGeometry(2.3,0.5,0.1),
     m:partMatrix(0,0.85,-0.3,-0.14,0,0),color:0x1f7a72},
    {geo:new THREE.BoxGeometry(0.12,0.52,0.5),
     m:partMatrix(-0.95,0.26,0),color:0x3c4249},
    {geo:new THREE.BoxGeometry(0.12,0.52,0.5),
     m:partMatrix(0.95,0.26,0),color:0x3c4249}]);
  instanced(benchGeo,new THREE.MeshLambertMaterial(
    {vertexColors:true}),benchSpots);
  var lampGeo=mergeParts([
    {geo:new THREE.CylinderGeometry(0.07,0.11,7,8),
     m:partMatrix(0,3.5,0),color:0xffffff},
    {geo:new THREE.BoxGeometry(2.9,0.09,0.09),
     m:partMatrix(0,6.98,0),color:0xffffff},
    {geo:new THREE.BoxGeometry(0.85,0.14,0.34),
     m:partMatrix(-1.45,7.05,0),color:0x3c4249},
    {geo:new THREE.BoxGeometry(0.85,0.14,0.34),
     m:partMatrix(1.45,7.05,0),color:0x3c4249}]);
  lampSpots2.forEach(function(sp){
    if(sp.col===undefined)sp.col=0x7d868e;
  });
  instanced(lampGeo,new THREE.MeshLambertMaterial(
    {vertexColors:true}),lampSpots2);
  var carParts=[
    {geo:new THREE.SphereGeometry(0.5,20,14),
     m:partMatrix(0,0.62,0,0,0,0,1.78,1.02,4.25),color:0xffffff},
    {geo:new THREE.BoxGeometry(1.7,0.32,4.0),
     m:partMatrix(0,0.34,0),color:0x2c3038},
    {geo:new THREE.SphereGeometry(0.5,20,14),
     m:partMatrix(0,1.14,0.12,0,0,0,1.56,0.92,2.15),color:0x22384a},
    {geo:new THREE.SphereGeometry(0.5,16,10),
     m:partMatrix(0,1.5,0.1,0,0,0,1.48,0.2,1.85),color:0xffffff}];
  [-1,1].forEach(function(sd){
    carParts.push(
      {geo:new THREE.SphereGeometry(0.1,10,8),
       m:partMatrix(sd*0.55,0.7,-2.06,0,0,0,1.3,0.72,0.55),color:0xfff3c4},
      {geo:new THREE.BoxGeometry(0.42,0.13,0.05),
       m:partMatrix(sd*0.55,0.74,2.08),color:0xd93a2e},
      {geo:new THREE.BoxGeometry(0.07,0.13,0.2),
       m:partMatrix(sd*0.9,1.12,-0.85),color:0x2c3038});
    [1.38,-1.38].forEach(function(wz){
      carParts.push(
        {geo:new THREE.CylinderGeometry(0.345,0.345,0.24,18),
         m:partMatrix(sd*0.78,0.345,wz,0,0,Math.PI/2),color:0x1c1e22},
        {geo:new THREE.CylinderGeometry(0.19,0.19,0.255,14),
         m:partMatrix(sd*0.78,0.345,wz,0,0,Math.PI/2),color:0xc9ced4});
    });
  });
  var carGeo=mergeParts(carParts);
  instanced(carGeo,new THREE.MeshLambertMaterial(
    {vertexColors:true}),carSpots2);
  var rockGeo2=new THREE.IcosahedronGeometry(0.55,0);
  var rocks2=new THREE.InstancedMesh(rockGeo2,
    new THREE.MeshLambertMaterial({color:0xffffff,flatShading:true}),
    Math.max(1,rockSpots.length));
  var dummy2=new THREE.Object3D(),rcol=new THREE.Color();
  rockSpots.forEach(function(p,i){
    dummy2.position.set(p[0],0.2*p[2],p[1]);
    dummy2.rotation.set(rnd()*3,rnd()*3,rnd()*3);
    dummy2.scale.set(p[2]*1.5,p[2]*0.95,p[2]*1.3);
    dummy2.updateMatrix();rocks2.setMatrixAt(i,dummy2.matrix);
    rocks2.setColorAt(i,rcol.set(p[3]||0xe8e2d4)
      .offsetHSL(0,0,(rnd()-0.5)*0.06));
  });
  rocks2.castShadow=true;rocks2.receiveShadow=true;G.add(rocks2);
  var yuccaTex2=canvasTex(256,256,function(g,w,h){
    g.clearRect(0,0,w,h);
    var cols=["#5d7d4a","#6d8f52","#4e6d42","#7d9a5e","#66855a"];
    for(var i=0;i<34;i++){
      var ang=(-82+i*(164/33))*Math.PI/180;
      var len=120+Math.random()*95-Math.abs(i-16.5)*2.2;
      var bx=w/2,by=h-14;
      var tx=bx+Math.sin(ang)*len,ty=by-Math.cos(ang)*len;
      var px2=Math.cos(ang)*7,py2=Math.sin(ang)*7;
      g.fillStyle=cols[i%cols.length];
      g.beginPath();
      g.moveTo(bx-px2,by-py2);g.lineTo(tx,ty);g.lineTo(bx+px2,by+py2);
      g.closePath();g.fill();
    }
    g.fillStyle="#4a3a28";
    g.beginPath();g.ellipse(w/2,h-12,26,12,0,0,7);g.fill();
  });
  var yuccaGeo2=new THREE.PlaneGeometry(1.7,1.35);
  yuccaGeo2.translate(0,0.6,0);
  var yuccas2=new THREE.InstancedMesh(yuccaGeo2,
    new THREE.MeshLambertMaterial({map:yuccaTex2,alphaTest:0.32,
      side:THREE.DoubleSide}),Math.max(1,yuccaSpots.length*2));
  yuccaSpots.forEach(function(p,i){
    for(var k=0;k<2;k++){
      dummy2.position.set(p[0],0.08,p[1]);
      dummy2.rotation.set(0,rnd()*3+k*Math.PI/2,0);
      dummy2.scale.set(p[2],p[2],p[2]);
      dummy2.updateMatrix();
      yuccas2.setMatrixAt(i*2+k,dummy2.matrix);
    }
  });
  yuccas2.castShadow=true;G.add(yuccas2);
})();

function updateVisibility(px,pz){
  var signRange=quality==="low"?170:280;
  for(var i=0;i<signMeshes.length;i++){
    var m=signMeshes[i];
    m.visible=dist2(px,pz,m.userData.x,m.userData.z)<signRange*signRange;
  }
  for(var j=0;j<labelSprites.length;j++){
    var s=labelSprites[j],r=s.userData.range;
    var dd=dist2(px,pz,s.userData.x,s.userData.z);s.visible=dd<r*r&&dd>45*45;
    if(!s.visible)continue;
    var d=Math.sqrt(dd);
    var limit=Math.min(1,d*.19/s.userData.width,d*.043/s.userData.height);
    s.scale.set(s.userData.width*limit,s.userData.height*limit,1);
    s.material.opacity=.94*clamp((r-d)/(r*.32),0,1);
  }
}

/* ================= characters & vehicles ================= */
/* The chosen character/vehicle is remembered per nickname
   (hooks.loadPrefs/savePrefs). */
var CHARACTERS={
  boy:{name:"שלמה",emoji:"🧒",sub:"קסדה צהובה ומלא מרץ",scale:0.96,headScale:0.98,skin:0xd9a077,shirt:0x1f7a8c,pants:0x2e3d55,hair:0x3a2a1c,style:"short",shoe:0xe8762c,dot:"#1f7a8c"},
  kippah:{name:"אריאל",emoji:"👦",sub:"כיפה כחולה וציצית",scale:0.93,headScale:0.98,skin:0xc98a5e,shirt:0xf2f0e6,pants:0x22262c,hair:0x17110c,style:"kippah",shoe:0x333a45,dot:"#2456a6"},
  teen:{name:"איתן",emoji:"🧑",sub:"כובע הפוך וסטייל",scale:1.06,headScale:0.95,skin:0xb97a52,shirt:0x6a4fa3,pants:0x1d2733,hair:0x0f0f12,style:"cap",shoe:0xf2b544,dot:"#6a4fa3"},
  girl:{name:"שירה",emoji:"👧",sub:"שיער אסוף וחיוך",scale:0.94,headScale:0.98,skin:0xe8b48c,shirt:0xd94f6a,pants:0x5b8dd9,skirt:0xf2b544,hair:0x201612,style:"ponytail",shoe:0xf5f2e6,dot:"#d94f6a"},
  yoni:{name:"יוני",emoji:"👶",sub:"פעוט מתוק, הכי קטן בעיר",scale:0.66,headScale:1.16,skin:0xf0c09a,shirt:0xf2b544,pants:0x3d6ea5,hair:0x4a3220,style:"toddler",shoe:0xd94f6a,dot:"#f2b544"},
  shay:{name:"שי",emoji:"👧🏻",sub:"ילדה קטנה עם קוקיות",scale:0.76,headScale:1.08,skin:0xeab892,shirt:0xf28bb4,pants:0x8a5fc0,skirt:0x8a5fc0,hair:0x5a3a22,style:"pigtails",shoe:0xf5f2e6,dot:"#f28bb4"},
  /* סבתא פנינה וסבא דוד צמודים בסוף הרשימה */
  grandma:{name:"סבתא פנינה",emoji:"👵",sub:"אלופת העיר בדימוס",scale:0.95,headScale:0.96,skin:0xe3ac84,shirt:0x4e7a6a,pants:0x3d6355,skirt:0x3d6355,hair:0xd8d8dc,style:"bun",shoe:0x5a4632,dot:"#4e7a6a"},
  trex:{name:"סבא דוד",emoji:"🦖",sub:"דינוזאור טירקס עם משקפיים ועניבת פרפר",scale:1.12,headScale:1.0,skin:0x63a34e,shirt:0x63a34e,pants:0x4e8a3d,hair:0xd8d8dc,style:"trex",shoe:0x4e8a3d,dot:"#4e9e3f"}
};
var VEHICLES={
  bike:{name:"אופניים",emoji:"🚲",sub:"דיווש קלאסי",max:14.5,boost:18.5,accel:6.2,turn:1.55,offroad:6.5,offDrag:0.55,cadence:1.55,pedalLabel:"דוושו"},
  /* חשמליים: max = 75 קמ״ש בדיוק (20.833 מ׳/שנייה); drag נמוך +
     תאוצה חזקה כדי שבאמת יגיעו ל-75 על הכביש, גם במגע בלי Shift */
  ebike:{name:"אופניים חשמליים",emoji:"🚲",sub:"מנוע חשמלי ⚡",max:20.833,boost:22,accel:11,turn:1.45,offroad:8.5,offDrag:1.1,drag:0.45,cadence:1.15,pedalLabel:"גז!",dot:"#ffd166"},
  scooter:{name:"קורקינט",emoji:"🛴",sub:"זריז בסיבובים",max:11.5,boost:14,accel:5.4,turn:1.9,offroad:4.4,offDrag:0.8,cadence:2.2,pedalLabel:"דחפו"},
  escooter:{name:"קורקינט חשמלי",emoji:"🛴",sub:"מנוע חשמלי ⚡",max:20.833,boost:22,accel:10.5,turn:1.8,offroad:6.5,offDrag:1.5,drag:0.45,cadence:1.6,pedalLabel:"גז!",dot:"#ffd166"},
  skateboard:{name:"סקייטבורד",emoji:"🛹",sub:"הכי זריז, הכי איטי",max:10,boost:12.5,accel:4.8,turn:2.15,offroad:3.4,offDrag:1.0,cadence:2.0,pedalLabel:"דחפו"},
  roller:{name:"רולר",emoji:"🛼",sub:"מחליקים בסטייל",max:12.5,boost:15.5,accel:5.8,turn:1.75,offroad:4.0,offDrag:0.9,cadence:2.6,pedalLabel:"החליקו"}
};
var selCharacter="boy";
var selVehicle="bike";
/* set once the player picks a character/vehicle by hand this visit, so a
   late-arriving saved choice never overrides their manual pick */
var prefsTouched=false;
function savePrefsNow(){
  var nick=getNickname();
  if(!nick)return;
  hooks.savePrefs({nickname:nick,character:selCharacter,vehicle:selVehicle})
    .catch(function(){});
}

function tube(a,b,r,mat){
  var A=new THREE.Vector3(a[0],a[1],a[2]),Bp=new THREE.Vector3(b[0],b[1],b[2]);
  var dir=new THREE.Vector3().subVectors(Bp,A),len=dir.length();
  var mesh=new THREE.Mesh(new THREE.CylinderGeometry(r,r,len,14),mat);
  mesh.position.copy(A).addScaledVector(dir,0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),dir.normalize());
  mesh.castShadow=true;
  return mesh;
}
function curveTube(points,r,mat,segments){
  var curve=new THREE.CatmullRomCurve3(points.map(function(pt){
    return new THREE.Vector3(pt[0],pt[1],pt[2]);
  }));
  var mesh=new THREE.Mesh(
    new THREE.TubeGeometry(curve,segments||24,r,8,false),mat);
  mesh.castShadow=true;
  return mesh;
}
var _tubeA=new THREE.Vector3(),_tubeB=new THREE.Vector3(),_tubeDir=new THREE.Vector3(),_tubeUp=new THREE.Vector3(0,1,0);
function setTube(mesh,a,b){
  _tubeA.set(a[0],a[1],a[2]);_tubeB.set(b[0],b[1],b[2]);
  _tubeDir.subVectors(_tubeB,_tubeA);
  var len=_tubeDir.length()||0.001;
  mesh.position.copy(_tubeA).addScaledVector(_tubeDir,0.5);
  mesh.scale.set(1,len,1);
  mesh.quaternion.setFromUnitVectors(_tubeUp,_tubeDir.divideScalar(len));
}
function limb(r,mat){
  /* Smooth organic anatomical limb: full rounded proximal joint
     blending smoothly into muscle belly and natural distal taper
     (no wooden-doll pinch at shoulders, elbows, or knees). */
  var profile=[
    [0.01,-0.51],[0.68,-0.495],[0.94,-0.44],[1.02,-0.26],
    [0.98,-0.04],[0.90,0.18],[0.82,0.38],[0.66,0.485],[0.01,0.505]
  ].map(function(pt){return new THREE.Vector2(pt[0]*r,pt[1])});
  var m=new THREE.Mesh(new THREE.LatheGeometry(profile,20),mat);
  m.castShadow=true;m.receiveShadow=true;return m;
}
/* procedural fabric: woven base + per-character pattern, so clothing
   reads as cloth with stripes / dots / plaid instead of flat colour */
function fabricTexture(base,accent,pattern){
  var ss=texScale(512,512);
  var c=document.createElement("canvas");c.width=c.height=Math.round(512*ss);
  var g=c.getContext("2d");g.scale(ss,ss);
  var bc="#"+new THREE.Color(base).getHexString();
  var ac="#"+new THREE.Color(accent).getHexString();
  var rng=mulberry((base^accent^pattern.length*7919)>>>0);
  g.fillStyle=bc;g.fillRect(0,0,512,512);
  /* soft cloth shading bands */
  for(var band=0;band<7;band++){
    var bx=rng()*512;
    var gr=g.createLinearGradient(bx-46,0,bx+46,0);
    gr.addColorStop(0,"rgba(0,0,0,0)");
    gr.addColorStop(0.5,band%2?"rgba(255,255,255,0.055)":"rgba(0,0,0,0.055)");
    gr.addColorStop(1,"rgba(0,0,0,0)");
    g.fillStyle=gr;g.fillRect(bx-46,0,92,512);
  }
  g.globalAlpha=0.17;g.fillStyle=ac;
  if(pattern==="stripes"){
    for(var y=0;y<512;y+=84)g.fillRect(0,y,512,30);
    g.globalAlpha=0.10;g.fillStyle="#ffffff";
    for(var y2=38;y2<512;y2+=84)g.fillRect(0,y2,512,7);
  }else if(pattern==="dots"){
    for(var yy=36;yy<512;yy+=88)for(var xx=36;xx<512;xx+=88){
      g.beginPath();g.arc(xx+((yy/88)%2)*40,yy,16,0,7);g.fill();
      g.globalAlpha=0.10;g.fillStyle="#ffffff";
      g.beginPath();g.arc(xx+((yy/88)%2)*40-5,yy-5,5,0,7);g.fill();
      g.globalAlpha=0.17;g.fillStyle=ac;
    }
  }else if(pattern==="plaid"){
    for(var i=0;i<512;i+=104){g.fillRect(i,0,34,512);g.fillRect(0,i,512,34)}
    g.globalAlpha=0.10;g.fillStyle="#ffffff";
    for(var i2=44;i2<512;i2+=104){g.fillRect(i2,0,6,512);g.fillRect(0,i2,512,6)}
  }else if(pattern==="denim"){
    g.globalAlpha=0.11;g.strokeStyle="#ffffff";g.lineWidth=2;
    for(var d=-512;d<512;d+=9){
      g.beginPath();g.moveTo(d,0);g.lineTo(d+512,512);g.stroke();
    }
    g.globalAlpha=0.42;g.strokeStyle=ac;g.lineWidth=5;
    g.setLineDash([13,9]);
    g.beginPath();g.moveTo(20,0);g.lineTo(20,512);g.stroke();
    g.beginPath();g.moveTo(492,0);g.lineTo(492,512);g.stroke();
    g.setLineDash([]);
  }
  /* woven threads */
  g.globalAlpha=0.055;
  for(var wy=0;wy<512;wy+=4){
    g.fillStyle=wy%8?"#ffffff":"#000000";g.fillRect(0,wy,512,1.4);
  }
  for(var wx=0;wx<512;wx+=4){
    g.fillStyle=wx%8?"#000000":"#ffffff";g.fillRect(wx,0,1.2,512);
  }
  g.globalAlpha=0.06;
  for(var n=0;n<7000;n++){
    g.fillStyle=n%2?"#ffffff":"#000000";
    g.fillRect(rng()*512,rng()*512,1.7,1.7);
  }
  g.globalAlpha=1;
  var t=new THREE.CanvasTexture(c);
  t.wrapS=t.wrapT=THREE.RepeatWrapping;t.colorSpace=THREE.SRGBColorSpace;
  return sharpTexture(t);
}
function scaleTexture(base){
  var ss=texScale(256,256);
  var c=document.createElement("canvas");c.width=c.height=Math.round(256*ss);
  var g=c.getContext("2d"),rng=mulberry(5150);g.scale(ss,ss);
  g.fillStyle="#"+new THREE.Color(base).getHexString();g.fillRect(0,0,256,256);
  for(var row=0;row<9;row++)for(var colI=-1;colI<8;colI++){
    var x=colI*36+(row%2)*18,y=row*30;
    g.fillStyle=row%2?"rgba(255,255,230,0.10)":"rgba(20,60,20,0.13)";
    g.beginPath();g.arc(x+18,y+8,19,0,Math.PI);g.fill();
    g.strokeStyle="rgba(28,72,28,0.42)";g.lineWidth=2;
    g.beginPath();g.arc(x+18,y+8,19,0,Math.PI);g.stroke();
  }
  speckle(g,256,rng,900,["#2f6d2e","#8fbf62","#e8e0b8"],0.05,0.14,1.6);
  var t=new THREE.CanvasTexture(c);
  t.wrapS=t.wrapT=THREE.RepeatWrapping;t.colorSpace=THREE.SRGBColorSpace;
  return sharpTexture(t);
}

/* ---- pro cycling kit textures: jersey panels, printed back,
   bib shorts, carbon weave, hair strands, skin grain ---- */
function cssCol(hex,dl){
  var c=new THREE.Color(hex);
  if(dl)c.offsetHSL(0,0,dl);
  return "#"+c.getHexString();
}
function kitTexture(draw,w,h){
  w=w||512;h=h||512;
  var ss=texScale(w,h);
  var c=document.createElement("canvas");
  c.width=Math.round(w*ss);c.height=Math.round(h*ss);
  var g=c.getContext("2d");g.scale(ss,ss);
  draw(g,w,h);
  var t=new THREE.CanvasTexture(c);
  t.wrapS=t.wrapT=THREE.RepeatWrapping;t.colorSpace=THREE.SRGBColorSpace;
  return sharpTexture(t);
}
function drawClothFolds(g,w,h,seed){
  var rng=mulberry(seed);
  /* soft realistic fabric drapery creases (shoulder blades, waist tension) */
  for(var i=0;i<16;i++){
    var x0=rng()*w,y0=rng()*h,dx=(rng()-0.5)*w*0.55,dy=h*(0.12+rng()*0.22);
    var gr=g.createLinearGradient(x0,y0,x0+dx*0.3+24,y0+dy*0.3+24);
    gr.addColorStop(0,"rgba(0,0,0,0)");
    gr.addColorStop(0.42,"rgba(10,14,18,0.13)");
    gr.addColorStop(0.58,"rgba(255,255,255,0.09)");
    gr.addColorStop(1,"rgba(0,0,0,0)");
    g.strokeStyle=gr;g.lineWidth=14+rng()*26;g.lineCap="round";
    g.beginPath();g.moveTo(x0,y0);
    g.quadraticCurveTo(x0+dx*0.5,y0+dy*0.35+(rng()-0.5)*36,x0+dx,y0+dy);
    g.stroke();
  }
  /* fine cotton / technical weave micro-grain */
  g.fillStyle="rgba(0,0,0,0.045)";
  for(var y=0;y<h;y+=4)g.fillRect(0,y,w,1.2);
  g.fillStyle="rgba(255,255,255,0.035)";
  for(var x=0;x<w;x+=4)g.fillRect(x,0,1.1,h);
}
function jerseyTexture(base,accent,isCasual){
  return kitTexture(function(g,w,h){
    var gr=g.createLinearGradient(0,0,0,h);
    gr.addColorStop(0,cssCol(base,0.06));gr.addColorStop(0.5,cssCol(base,0));
    gr.addColorStop(1,cssCol(base,-0.10));
    g.fillStyle=gr;g.fillRect(0,0,w,h);
    if(!isCasual){
      /* refined modern cycling jersey cut: dark athletic side mesh & subtle chest band */
      g.fillStyle="rgba(14,20,26,0.22)";
      g.fillRect(0,0,w*0.09,h);g.fillRect(w*0.91,0,w*0.09,h);
      g.fillStyle=cssCol(accent,-0.04);
      g.fillRect(0,h*0.38,w,h*0.09);
      g.fillStyle="rgba(255,255,255,0.78)";
      g.fillRect(0,h*0.37,w,h*0.012);
      g.fillStyle="rgba(14,20,26,0.30)";
      g.fillRect(0,h*0.47,w,h*0.014);
      /* fine flatlock stitching */
      g.strokeStyle="rgba(255,255,255,0.30)";g.lineWidth=2;g.setLineDash([7,6]);
      [0.09,0.91].forEach(function(u){
        g.beginPath();g.moveTo(w*u,0);g.lineTo(w*u,h);g.stroke();
      });
      g.setLineDash([]);
    }else{
      /* subtle tailored shirt seams & soft shadow under yoke */
      g.fillStyle="rgba(0,0,0,0.06)";g.fillRect(0,h*0.18,w,3);
      g.strokeStyle="rgba(0,0,0,0.12)";g.lineWidth=2;
      g.beginPath();g.moveTo(w*0.5,0);g.lineTo(w*0.5,h);g.stroke();
    }
    drawClothFolds(g,w,h,(base^accent^313)>>>0);
  },1024,1024);
}
function sleeveSkinTexture(shirtHex,skinHex,accentHex,longSleeve){
  return kitTexture(function(g,w,h){
    /* LatheGeometry UV.y=0 (canvas bottom) is proximal shoulder;
       UV.y=1 (canvas top) is distal elbow. */
    if(longSleeve){
      var gr=g.createLinearGradient(0,0,0,h);
      gr.addColorStop(0,cssCol(shirtHex,-0.04));gr.addColorStop(1,cssCol(shirtHex,0.05));
      g.fillStyle=gr;g.fillRect(0,0,w,h);
      drawClothFolds(g,w,h,(shirtHex^701)>>>0);
    }else{
      /* realistic skin on lower arm (top of canvas) */
      var sg=g.createLinearGradient(0,0,w,0);
      sg.addColorStop(0,cssCol(skinHex,-0.04));sg.addColorStop(0.5,cssCol(skinHex,0.03));
      sg.addColorStop(1,cssCol(skinHex,-0.04));
      g.fillStyle=sg;g.fillRect(0,0,w,h*0.50);
      /* soft ambient occlusion shadow cast by sleeve cuff onto bicep skin */
      var ao=g.createLinearGradient(0,h*0.41,0,h*0.50);
      ao.addColorStop(0,"rgba(28,16,10,0)");ao.addColorStop(1,"rgba(28,16,10,0.28)");
      g.fillStyle=ao;g.fillRect(0,h*0.41,w,h*0.09);
      /* woven short sleeve on upper arm (bottom of canvas) */
      var fg=g.createLinearGradient(0,h*0.49,0,h);
      fg.addColorStop(0,cssCol(shirtHex,-0.06));fg.addColorStop(1,cssCol(shirtHex,0.05));
      g.fillStyle=fg;g.fillRect(0,h*0.49,w,h*0.51);
      /* sleek athletic cuff band */
      g.fillStyle=cssCol(accentHex,-0.06);g.fillRect(0,h*0.49,w,h*0.055);
      g.fillStyle="rgba(255,255,255,0.45)";g.fillRect(0,h*0.545,w,3);
      g.save();g.beginPath();g.rect(0,h*0.49,w,h*0.51);g.clip();
      drawClothFolds(g,w,h,(shirtHex^919)>>>0);
      g.restore();
    }
  },512,512);
}
function backPanelTexture(name,base,accent,isCasual){
  return kitTexture(function(g,w,h){
    var gr=g.createLinearGradient(0,0,0,h);
    gr.addColorStop(0,cssCol(base,0.06));gr.addColorStop(0.5,cssCol(base,-0.01));
    gr.addColorStop(1,cssCol(base,-0.12));
    g.fillStyle=gr;g.fillRect(0,0,w,h);
    if(!isCasual){
      /* subtle modern athletic stripe & flat-pocket seam shading */
      g.fillStyle=cssCol(accent,-0.05);g.fillRect(0,h*0.44,w,h*0.075);
      g.fillStyle="rgba(255,255,255,0.75)";g.fillRect(0,h*0.432,w,h*0.012);
      /* subtle printed rider name across upper back */
      g.textAlign="center";g.textBaseline="middle";
      g.font="800 "+(name.length>7?44:58)+"px system-ui, Arial, sans-serif";
      g.fillStyle="rgba(12,18,24,0.28)";g.fillText(name,w/2+2,h*0.245+2);
      g.fillStyle="rgba(255,255,255,0.92)";g.fillText(name,w/2,h*0.245);
      g.font="700 28px system-ui, Arial, sans-serif";
      g.fillStyle="rgba(255,255,255,0.78)";
      g.fillText("רוכבים בערד",w/2,h*0.345);
      /* realistic low-profile flush jersey pocket seams */
      g.fillStyle="rgba(10,16,22,0.12)";g.fillRect(w*0.14,h*0.64,w*0.72,h*0.26);
      g.strokeStyle="rgba(10,16,22,0.34)";g.lineWidth=3;
      g.strokeRect(w*0.14,h*0.64,w*0.72,h*0.26);
      [0.38,0.62].forEach(function(u){
        g.beginPath();g.moveTo(w*u,h*0.64);g.lineTo(w*u,h*0.90);g.stroke();
      });
      /* subtle elastic top binding & reflective strip at hem */
      g.fillStyle="rgba(14,20,28,0.52)";g.fillRect(w*0.14,h*0.635,w*0.72,h*0.022);
      g.fillStyle="rgba(235,238,240,0.72)";g.fillRect(w*0.32,h*0.915,w*0.36,h*0.02);
    }else{
      /* realistic back yoke & center pleat for casual/button-up shirts */
      g.fillStyle="rgba(0,0,0,0.08)";g.fillRect(0,h*0.20,w,4);
      g.strokeStyle="rgba(0,0,0,0.12)";g.lineWidth=2.5;
      g.beginPath();g.moveTo(w*0.5,h*0.20);g.lineTo(w*0.5,h*0.92);g.stroke();
    }
    /* anatomical spine hollow + shoulder-blade cloth folds */
    var spine=g.createLinearGradient(w*0.42,0,w*0.58,0);
    spine.addColorStop(0,"rgba(0,0,0,0)");spine.addColorStop(0.5,"rgba(0,0,0,0.12)");
    spine.addColorStop(1,"rgba(0,0,0,0)");
    g.fillStyle=spine;g.fillRect(w*0.42,h*0.12,w*0.16,h*0.76);
    drawClothFolds(g,w,h,(base^accent^577)>>>0);
  },512,512);
}
function shortsTexture(base,accent){
  return kitTexture(function(g,w,h){
    var gr=g.createLinearGradient(0,0,0,h);
    gr.addColorStop(0,cssCol(base,-0.05));gr.addColorStop(1,cssCol(base,0.05));
    g.fillStyle=gr;g.fillRect(0,0,w,h);
    /* accent side stripes running down the thigh */
    g.fillStyle=cssCol(accent,0);
    g.fillRect(w*0.20,0,w*0.075,h);g.fillRect(w*0.725,0,w*0.075,h);
    g.fillStyle="rgba(255,255,255,0.9)";
    g.fillRect(w*0.285,0,5,h);g.fillRect(w*0.71,0,5,h);
    /* gripper hem at the knee end (canvas top = distal end) */
    g.fillStyle=cssCol(accent,-0.04);g.fillRect(0,0,w,h*0.13);
    g.fillStyle="rgba(255,255,255,0.85)";g.fillRect(0,h*0.13,w,6);
    g.fillStyle="rgba(0,0,0,0.28)";
    for(var x=10;x<w;x+=22){g.beginPath();g.arc(x,h*0.065,4,0,7);g.fill()}
    /* panel seams + mesh */
    g.strokeStyle="rgba(255,255,255,0.35)";g.lineWidth=3;g.setLineDash([9,7]);
    [0.16,0.84].forEach(function(u){
      g.beginPath();g.moveTo(w*u,0);g.lineTo(w*u,h);g.stroke();
    });
    g.setLineDash([]);
    g.fillStyle="rgba(255,255,255,0.06)";
    for(var y=10;y<h;y+=15)for(var x2=((y/15)%2)*7+4;x2<w;x2+=15){
      g.beginPath();g.arc(x2,y,2,0,7);g.fill();
    }
  },512,512);
}
function carbonTexture(){
  var t=kitTexture(function(g,w,h){
    g.fillStyle="#191d22";g.fillRect(0,0,w,h);
    var s2=16;
    for(var y=0;y<h/s2;y++)for(var x=0;x<w/s2;x++){
      var odd=(x+y)%2===0;
      var gr=g.createLinearGradient(x*s2,y*s2,odd?(x+1)*s2:x*s2,odd?y*s2:(y+1)*s2);
      gr.addColorStop(0,"#05070a");gr.addColorStop(0.5,"#3d454f");
      gr.addColorStop(1,"#0b0e12");
      g.fillStyle=gr;g.fillRect(x*s2,y*s2,s2-1,s2-1);
    }
  },128,128);
  t.repeat.set(24,2);return t;
}
var hairTexMemo=null,skinBumpMemo=null;
function hairStreakTexture(){
  if(hairTexMemo)return hairTexMemo;
  var t=kitTexture(function(g,w,h){
    g.fillStyle="#dcd8d2";g.fillRect(0,0,w,h);
    var rng=mulberry(9182);
    for(var i=0;i<2400;i++){
      var x=rng()*w,tone=rng();
      g.strokeStyle=tone>0.62?"rgba(255,252,246,0.52)":
        (tone>0.28?"rgba(120,115,108,0.34)":"rgba(24,20,16,0.48)");
      g.lineWidth=0.9+rng()*1.7;
      g.beginPath();g.moveTo(x,-8);
      g.bezierCurveTo(x+7-rng()*14,h*0.33,x-7+rng()*14,h*0.68,x+5-rng()*10,h+8);
      g.stroke();
    }
  },512,512);
  t.repeat.set(3,1);hairTexMemo=t;return t;
}
function skinBumpTexture(){
  if(skinBumpMemo)return skinBumpMemo;
  var t=kitTexture(function(g,w,h){
    g.fillStyle="#808080";g.fillRect(0,0,w,h);
    var rng=mulberry(4411);
    for(var i=0;i<3600;i++){
      var v=112+Math.floor(rng()*32);
      g.fillStyle="rgb("+v+","+v+","+v+")";
      g.beginPath();g.arc(rng()*w,rng()*h,0.7+rng()*1.8,0,7);g.fill();
    }
  },256,256);
  t.colorSpace=THREE.NoColorSpace;
  t.repeat.set(3,3);skinBumpMemo=t;return t;
}
function screenTexture(){
  return kitTexture(function(g,w,h){
    g.fillStyle="#0a1620";g.fillRect(0,0,w,h);
    g.fillStyle="#12303f";g.fillRect(10,10,w-20,h-20);
    g.textAlign="center";
    g.fillStyle="#7fe7ff";g.font="900 74px system-ui, Arial, sans-serif";
    g.fillText("ערד",w/2,h*0.42);
    g.fillStyle="#ffd166";
    [0.22,0.40,0.58,0.76].forEach(function(u,i){
      g.fillRect(w*u,h*(0.78-i*0.07),w*0.11,h*(0.10+i*0.07));
    });
    g.strokeStyle="rgba(127,231,255,0.7)";g.lineWidth=4;
    g.strokeRect(10,10,w-20,h-20);
  },256,192);
}
function chevronTexture(){
  return kitTexture(function(g,w,h){
    g.fillStyle="#f4f1e6";g.fillRect(0,0,w,h);
    g.fillStyle="#d93a2e";
    for(var i=-2;i<6;i++){
      g.beginPath();
      g.moveTo(i*64,h);g.lineTo(i*64+64,0);g.lineTo(i*64+104,0);
      g.lineTo(i*64+40,h);g.closePath();g.fill();
    }
    g.fillStyle="rgba(255,255,255,0.35)";g.fillRect(0,0,w,h*0.22);
  },256,128);
}
function gripTexture(){
  var t=kitTexture(function(g,w,h){
    g.fillStyle="#1d2126";g.fillRect(0,0,w,h);
    for(var y=8;y<h;y+=18)for(var x=((y/18)%2)*9+6;x<w;x+=18){
      g.fillStyle="rgba(255,255,255,0.20)";
      g.beginPath();g.arc(x,y,3.4,0,7);g.fill();
      g.fillStyle="rgba(0,0,0,0.5)";
      g.beginPath();g.arc(x+1.5,y+2,3.4,0,7);g.fill();
    }
  },256,256);
  t.repeat.set(4,2);return t;
}
var SHIRT_PATTERNS={boy:"stripes",kippah:"plaid",teen:"dots",girl:"dots",grandma:"plaid",yoni:"stripes",shay:"dots",trex:"stripes"};
function box(w,h,d,mat,x,y,z){
  var m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat);
  m.position.set(x,y,z);m.castShadow=true;return m;
}
/* Rounded box via a bevelled extrusion: soft manufactured forms
   (delivery case, deck, boot, bag) instead of sharp Lego bricks. */
function roundedBox(w,h,d,r,mat,x,y,z){
  r=Math.min(r,w/2-0.001,h/2-0.001,d/2-0.001);
  var shape=new THREE.Shape(),hw=w/2-r,hh=h/2-r;
  shape.moveTo(-hw,-h/2);
  shape.lineTo(hw,-h/2);shape.quadraticCurveTo(w/2,-h/2,w/2,-hh);
  shape.lineTo(w/2,hh);shape.quadraticCurveTo(w/2,h/2,hw,h/2);
  shape.lineTo(-hw,h/2);shape.quadraticCurveTo(-w/2,h/2,-w/2,hh);
  shape.lineTo(-w/2,-hh);shape.quadraticCurveTo(-w/2,-h/2,-hw,-h/2);
  var geo=new THREE.ExtrudeGeometry(shape,{
    depth:Math.max(0.001,d-2*r),bevelEnabled:true,
    bevelThickness:r,bevelSize:r*0.92,bevelSegments:3,curveSegments:8});
  geo.translate(0,0,-d/2+r);
  var m=new THREE.Mesh(geo,mat);
  m.position.set(x||0,y||0,z||0);m.castShadow=true;m.receiveShadow=true;
  return m;
}

var bike=new THREE.Group(),bikeBody=new THREE.Group();
var wheels=[],crank=null,legL1,legL2,legR1,legR2,armL1,armL2,armR1,armR2,
  handL,handR,kneeL,kneeR,calfL,calfR,elbowL,elbowR,
  riderTorso,riderHead,shoeL,shoeR,riderHip=[-0.3,1.12,0];
function setArm(upper,fore,hand,shoulder,handPos){
  var side=(shoulder[2]+handPos[2])>=0?1:-1;
  /* natural relaxed cycling arm bend */
  var elbow=[(shoulder[0]+handPos[0])/2-0.08,
             (shoulder[1]+handPos[1])/2-0.13,
             (shoulder[2]+handPos[2])/2+side*0.065];
  setTube(upper,shoulder,elbow);
  setTube(fore,elbow,handPos);
  var elbowBall=upper===armL1?elbowL:elbowR;
  if(elbowBall)elbowBall.position.set(elbow[0],elbow[1],elbow[2]);
  if(hand)hand.position.set(handPos[0],handPos[1],handPos[2]);
}

var tireTexMemo=null;
function tireTexture(){
  if(tireTexMemo)return tireTexMemo;
  var ss=texScale(256,64);
  var c=document.createElement("canvas");
  c.width=Math.round(256*ss);c.height=Math.round(64*ss);
  var g=c.getContext("2d");g.scale(ss,ss);
  g.fillStyle="#24272c";g.fillRect(0,0,256,64);
  g.strokeStyle="rgba(210,216,222,0.34)";g.lineWidth=4;
  for(var x=-32;x<288;x+=24){
    g.beginPath();g.moveTo(x,58);g.lineTo(x+18,6);g.stroke();
    g.beginPath();g.moveTo(x+18,58);g.lineTo(x,6);g.stroke();
  }
  g.fillStyle="rgba(255,255,255,0.10)";g.fillRect(0,28,256,5);
  var t=new THREE.CanvasTexture(c);
  t.wrapS=t.wrapT=THREE.RepeatWrapping;t.repeat.set(10,1);
  t.colorSpace=THREE.SRGBColorSpace;
  tireTexMemo=sharpTexture(t);return tireTexMemo;
}

/* Builds one rider (character + vehicle) into the current global
   bikeBody / limb refs and returns those refs. The local player uses
   the globals directly; each remote player gets its own body + refs
   via buildRemoteRider below, which swaps the globals in and out. */
function unregisterDisposedTex(tex){
  if(!tex||tex===tireTexMemo||tex===shadeTexMemo||tex===riderShadeTexMemo||
     tex===hairTexMemo||tex===skinBumpMemo||tex===texMemo.asphRough)return;
  for(var nk in normMemo)if(normMemo[nk]===tex)return;
  tex.dispose();
  var idx=qualityTextures.indexOf(tex);
  if(idx>=0)qualityTextures.splice(idx,1);
}
function disposeModelTree(rootObj){
  if(!rootObj)return;
  rootObj.traverse(function(o){
    if(o.geometry)o.geometry.dispose();
    var mats=Array.isArray(o.material)?o.material:(o.material?[o.material]:[]);
    mats.forEach(function(mat){
      if(mat.map)unregisterDisposedTex(mat.map);
      if(mat.bumpMap&&mat.bumpMap!==mat.map)unregisterDisposedTex(mat.bumpMap);
      if(mat.normalMap&&mat.normalMap!==mat.map)unregisterDisposedTex(mat.normalMap);
      if(mat.roughnessMap&&mat.roughnessMap!==mat.map)unregisterDisposedTex(mat.roughnessMap);
      mat.dispose();
    });
  });
}
function buildRiderInto(charId,vehId,updateHud){
  /* clear previous model */
  while(bikeBody.children.length){
    disposeModelTree(bikeBody.children.pop());
  }
  wheels=[];crank=null;
  var cfg=CHARACTERS[charId]||CHARACTERS.boy,veh=VEHICLES[vehId]||VEHICLES.bike;
  /* electric variants reuse the bike/scooter model + pose, with a
     battery pack, motor hub and lightning marks added below */
  var electric=vehId==="ebike"||vehId==="escooter";
  if(vehId==="ebike")vehId="bike";
  else if(vehId==="escooter")vehId="scooter";
  var isTrexCfg=cfg.style==="trex";
  var frameMat=new THREE.MeshPhysicalMaterial({color:electric?0x1f6fd6:0xf2a81d,
    roughness:0.15,metalness:0.42,clearcoat:1.0,clearcoatRoughness:0.07,
    envMapIntensity:1.45});
  var accentMat=new THREE.MeshPhysicalMaterial({
    color:new THREE.Color(cfg.dot),roughness:0.22,metalness:0.35,
    clearcoat:0.85,clearcoatRoughness:0.14,envMapIntensity:1.15});
  var darkMat=new THREE.MeshStandardMaterial({color:0x22262c,
    roughness:0.55,metalness:0.34,envMapIntensity:0.55});
  var rubberMat=new THREE.MeshStandardMaterial({map:tireTexture(),
    bumpMap:tireTexture(),bumpScale:0.012,roughness:0.90,metalness:0});
  var chromeMat=new THREE.MeshStandardMaterial({color:0xdce2e8,
    roughness:0.11,metalness:0.96,envMapIntensity:1.68});
  var steelMat=new THREE.MeshStandardMaterial({color:0x8a929c,
    roughness:0.28,metalness:0.90,envMapIntensity:1.2});
  var accentHex=new THREE.Color(cfg.dot).getHex();
  var isCasualRider=cfg.style==="kippah"||cfg.style==="bun"||cfg.style==="toddler";
  var skinTex=isTrexCfg?scaleTexture(cfg.skin):null;
  var skinBump=isTrexCfg?skinTex:skinBumpTexture();
  var skinNorm=isTrexCfg?null:normalMapFromTex(skinBump,0.75,256);
  var skinMat=new THREE.MeshPhysicalMaterial({
    color:isTrexCfg?0xffffff:cfg.skin,map:skinTex,
    normalMap:skinNorm,normalScale:new THREE.Vector2(0.24,0.24),
    bumpMap:isTrexCfg?skinBump:null,bumpScale:0.018,
    roughness:isTrexCfg?0.62:0.50,sheen:0.28,sheenRoughness:0.65,
    sheenColor:new THREE.Color(0xffd2b4),envMapIntensity:0.44});
  /* tailored realistic sportswear / casual fabric with cloth-fold normal map */
  var shirtTex=jerseyTexture(cfg.shirt,accentHex,isCasualRider);
  var shirtNorm=normalMapFromTex(shirtTex,0.9,512,true);
  var shirtMat=new THREE.MeshPhysicalMaterial({map:shirtTex,
    normalMap:shirtNorm,normalScale:new THREE.Vector2(0.45,0.45),
    roughness:0.80,sheen:0.35,sheenRoughness:0.75,
    sheenColor:new THREE.Color(0xffffff),envMapIntensity:0.36});
  var sleeveTex=sleeveSkinTexture(cfg.shirt,cfg.skin,accentHex,
    cfg.style==="kippah"||cfg.style==="bun");
  var sleeveMat=new THREE.MeshPhysicalMaterial({map:sleeveTex,
    normalMap:skinNorm,normalScale:new THREE.Vector2(0.20,0.20),
    roughness:0.66,sheen:0.28,sheenColor:new THREE.Color(0xffe6d4),
    envMapIntensity:0.40});
  var shortsTex=shortsTexture(
    cfg.style==="bun"||cfg.skirt?cfg.pants:0x1c242e,accentHex);
  var shortsMat=new THREE.MeshPhysicalMaterial({map:shortsTex,
    normalMap:normalMapFromTex(shortsTex,0.7,512,true),normalScale:new THREE.Vector2(0.35,0.35),
    roughness:0.80,sheen:0.32,
    sheenColor:new THREE.Color(0xffffff),envMapIntensity:0.34});
  var gloveMat=new THREE.MeshPhysicalMaterial({color:0x22262d,
    roughness:0.68,sheen:0.3,sheenColor:new THREE.Color(0xc8d4e0),
    envMapIntensity:0.38});
  var carbonTex=carbonTexture();
  var carbonMat=new THREE.MeshPhysicalMaterial({map:carbonTex,
    bumpMap:carbonTex,bumpScale:0.004,roughness:0.34,metalness:0.22,
    clearcoat:0.8,clearcoatRoughness:0.22,envMapIntensity:0.95});
  var pantsTex=fabricTexture(cfg.pants,0xf2b544,"denim");
  var pantsMat=new THREE.MeshStandardMaterial({map:pantsTex,
    normalMap:normalMapFromTex(pantsTex,1.0,512,true),normalScale:new THREE.Vector2(0.42,0.42),
    roughness:0.86,envMapIntensity:0.28});
  var hairTex=hairStreakTexture();
  var hairMat=new THREE.MeshPhysicalMaterial({color:cfg.hair,map:hairTex,
    normalMap:normalMapFromTex(hairTex,1.3,512),normalScale:new THREE.Vector2(0.45,0.45),
    roughness:0.42,sheen:0.72,sheenRoughness:0.45,sheenColor:new THREE.Color(0xffe8cc),
    envMapIntensity:0.52});
  var shoeMat=new THREE.MeshPhysicalMaterial({color:cfg.shoe,
    roughness:0.54,clearcoat:0.18,clearcoatRoughness:0.55,
    envMapIntensity:0.48});
  var whiteMat=new THREE.MeshStandardMaterial({color:0xf4f1ea,roughness:0.58});
  var accentSoft=new THREE.MeshPhysicalMaterial({
    color:new THREE.Color(cfg.dot),roughness:0.74,sheen:0.32,
    sheenColor:new THREE.Color(0xffffff),envMapIntensity:0.32});

  function bigWheel(x,r){
    var g=new THREE.Group();g.position.set(x,r,0);
    /* slim road tyre with a pale sidewall line, like the reference */
    var tubeR=r>0.25?0.026:0.021;
    var tire=new THREE.Mesh(
      new THREE.TorusGeometry(r-tubeR,tubeR,16,52),rubberMat);
    tire.castShadow=true;g.add(tire);
    [-1,1].forEach(function(sd){
      var wall=new THREE.Mesh(
        new THREE.TorusGeometry(r-tubeR*0.62,0.0026,6,52),
        new THREE.MeshStandardMaterial({color:0xe8e2d2,roughness:0.6}));
      wall.position.z=sd*tubeR*0.80;g.add(wall);
    });
    var rimR=r-tubeR*1.55;
    /* deep-section carbon rim */
    var rim=new THREE.Mesh(
      new THREE.TorusGeometry(rimR,r>0.25?0.021:0.015,12,52),carbonMat);
    rim.scale.z=0.60;rim.castShadow=true;g.add(rim);
    [-0.014,0.014].forEach(function(zo){
      var stripe=new THREE.Mesh(
        new THREE.TorusGeometry(rimR+0.016,0.0032,6,52),
        new THREE.MeshStandardMaterial({color:0xf7f4ea,
          emissive:0x888066,emissiveIntensity:0.30,roughness:0.4}));
      stripe.position.z=zo;g.add(stripe);
    });
    /* valve stem */
    var valve=new THREE.Mesh(new THREE.CylinderGeometry(0.004,0.004,0.045,8),darkMat);
    valve.position.set(rimR*0.30,-rimR*0.94,0);
    valve.rotation.z=0.31;g.add(valve);
    /* disc brake rotor with drilled ring + centre lock */
    var rotorR=r>0.25?0.074:0.052;
    var rotorGeo=new THREE.CylinderGeometry(rotorR,rotorR,0.004,30);
    rotorGeo.rotateX(Math.PI/2);
    var rotor=new THREE.Mesh(rotorGeo,steelMat);
    rotor.position.z=0.050;g.add(rotor);
    var rotorRing=new THREE.Mesh(
      new THREE.TorusGeometry(rotorR*0.72,0.011,8,30),darkMat);
    rotorRing.position.z=0.052;rotorRing.scale.z=0.35;g.add(rotorRing);
    for(var hi=0;hi<6;hi++){
      var ha=hi/6*Math.PI*2;
      var hole=new THREE.Mesh(
        new THREE.CylinderGeometry(0.009,0.009,0.006,10),darkMat);
      hole.rotation.x=Math.PI/2;
      hole.position.set(Math.cos(ha)*rotorR*0.72,
        Math.sin(ha)*rotorR*0.72,0.052);
      g.add(hole);
    }
    /* 32 bladed spokes as one merged mesh, laced with a slight dish */
    var spokeParts=[];
    var diameters=r>0.25?16:10;
    for(var i=0;i<diameters;i++){
      spokeParts.push({
        geo:new THREE.CylinderGeometry(0.0026,0.0026,rimR*1.96,5),
        m:partMatrix(0,0,(i%2?0.013:-0.013),0,0,i*Math.PI/diameters),
        color:0xe2e8ee});
    }
    var spokes=new THREE.Mesh(mergeParts(spokeParts),
      new THREE.MeshStandardMaterial({vertexColors:true,
        roughness:0.28,metalness:0.9,envMapIntensity:0.9}));
    g.add(spokes);
    var hub=new THREE.Mesh(new THREE.CylinderGeometry(0.032,0.032,0.105,14),steelMat);
    hub.rotation.x=Math.PI/2;hub.castShadow=true;g.add(hub);
    [-0.045,0.045].forEach(function(zo){
      var flange=new THREE.Mesh(new THREE.TorusGeometry(0.045,0.008,8,18),chromeMat);
      flange.position.z=zo;g.add(flange);
      var nut=new THREE.Mesh(new THREE.SphereGeometry(0.02,10,8),darkMat);
      nut.position.z=zo*1.45;g.add(nut);
    });
    var reflector=box(0.035,0.11,0.018,
      new THREE.MeshStandardMaterial({color:0xf2a81d,
        emissive:0x8a4a08,emissiveIntensity:0.55,roughness:0.4}),
      rimR*0.72,rimR*0.62,0.026);
    reflector.rotation.z=-0.72;g.add(reflector);
    g.userData.r=r;bikeBody.add(g);wheels.push(g);return g;
  }
  function smallWheel(x,y,z,r,mat){
    var g=new THREE.Group();g.position.set(x,y,z);
    var tireGeo=new THREE.CylinderGeometry(r,r,0.042,20);
    tireGeo.rotateX(Math.PI/2);
    var tire=new THREE.Mesh(tireGeo,mat||rubberMat);
    tire.castShadow=true;g.add(tire);
    [-0.023,0.023].forEach(function(zo){
      var ring=new THREE.Mesh(new THREE.TorusGeometry(r*0.68,0.006,6,20),chromeMat);
      ring.position.z=zo;g.add(ring);
    });
    var hubGeo=new THREE.CylinderGeometry(r*0.34,r*0.34,0.052,14);
    hubGeo.rotateX(Math.PI/2);
    g.add(new THREE.Mesh(hubGeo,steelMat));
    for(var swi=0;swi<5;swi++){
      var spoke=box(r*1.24,r*0.20,0.030,accentMat,0,0,0);
      spoke.rotation.z=swi/5*Math.PI*2;g.add(spoke);
    }
    var bearingGeo=new THREE.CylinderGeometry(r*0.16,r*0.16,0.060,12);
    bearingGeo.rotateX(Math.PI/2);
    g.add(new THREE.Mesh(bearingGeo,darkMat));
    g.userData.r=r;bikeBody.add(g);wheels.push(g);return g;
  }
  function gripBar(cx,cy,half,back){
    var bar=curveTube([
      [cx-back,cy,-half],[cx-back*0.35,cy+0.012,-half*0.62],
      [cx,cy+0.018,0],
      [cx-back*0.35,cy+0.012,half*0.62],[cx-back,cy,half]
    ],0.014,chromeMat,28);
    bikeBody.add(bar);
    [-1,1].forEach(function(sd){
      bikeBody.add(tube([cx-back-0.055,cy,sd*(half-0.015)],
        [cx-back+0.075,cy,sd*(half-0.105)],0.031,rubberMat));
      for(var ri=0;ri<4;ri++){
        var ring=new THREE.Mesh(new THREE.TorusGeometry(0.032,0.004,6,14),accentMat);
        ring.position.set(cx-back-0.035+ri*0.032,cy,
          sd*(half-0.032-ri*0.021));
        ring.rotation.y=Math.PI/2;ring.rotation.x=sd*0.62;
        bikeBody.add(ring);
      }
      /* brake lever under each grip */
      bikeBody.add(curveTube([
        [cx-back+0.05,cy-0.025,sd*(half-0.12)],
        [cx-back+0.11,cy-0.085,sd*(half-0.13)],
        [cx-back+0.16,cy-0.13,sd*(half-0.12)]
      ],0.008,steelMat,12));
    });
    return [cx-back,cy,half];
  }

  /* road drop handlebar: taped tops, rubber hoods the hands rest on,
     curved drops with end plugs, shift/brake levers, stem computer */
  function dropBar(cx,cy,half){
    var tapeMat=new THREE.MeshPhysicalMaterial({map:gripTexture(),
      roughness:0.82,sheen:0.35,envMapIntensity:0.3});
    bikeBody.add(tube([cx,cy,-half*0.78],[cx,cy,half*0.78],0.016,tapeMat));
    [-1,1].forEach(function(sd){
      bikeBody.add(curveTube([
        [cx,cy,sd*half*0.55],[cx+0.015,cy+0.004,sd*half*0.88],
        [cx+0.07,cy-0.004,sd*half],[cx+0.115,cy-0.035,sd*half],
        [cx+0.115,cy-0.115,sd*half],[cx+0.045,cy-0.175,sd*half],
        [cx-0.055,cy-0.165,sd*half]
      ],0.0155,tapeMat,36));
      /* tape wrap rings on the drop */
      for(var ri=0;ri<4;ri++){
        var ring=new THREE.Mesh(new THREE.TorusGeometry(0.0165,0.0035,6,14),accentMat);
        ring.position.set(cx+0.10-ri*0.045,cy-0.085-ri*0.028,sd*half);
        ring.rotation.y=Math.PI/2;ring.rotation.x=0.5;
        bikeBody.add(ring);
      }
      /* hood body + lever blade */
      var hood=roundedBox(0.17,0.055,0.052,0.024,gloveMat,
        cx+0.085,cy+0.012,sd*half);
      hood.rotation.z=-0.16;bikeBody.add(hood);
      bikeBody.add(curveTube([
        [cx+0.155,cy-0.01,sd*half],[cx+0.175,cy-0.09,sd*half],
        [cx+0.15,cy-0.16,sd*half]
      ],0.009,steelMat,14));
      var plug=new THREE.Mesh(new THREE.SphereGeometry(0.019,12,10),accentMat);
      plug.position.set(cx-0.06,cy-0.165,sd*half);bikeBody.add(plug);
    });
    /* stem faceplate + bolts */
    bikeBody.add(roundedBox(0.055,0.075,0.11,0.02,darkMat,cx-0.01,cy,0));
    [-0.035,0.035].forEach(function(zo){
      [-0.022,0.022].forEach(function(yo){
        var bolt=new THREE.Mesh(new THREE.CylinderGeometry(0.008,0.008,0.014,10),chromeMat);
        bolt.rotation.z=Math.PI/2;bolt.position.set(cx+0.02,cy+yo,zo);
        bikeBody.add(bolt);
      });
    });
    /* cycle computer on an out-front mount, lit screen */
    bikeBody.add(tube([cx+0.01,cy-0.01,0],[cx+0.13,cy+0.005,0],0.010,darkMat));
    var comp=roundedBox(0.115,0.028,0.085,0.012,darkMat,cx+0.155,cy+0.022,0);
    comp.rotation.z=-0.22;bikeBody.add(comp);
    var scr=new THREE.Mesh(new THREE.PlaneGeometry(0.098,0.070),
      new THREE.MeshBasicMaterial({map:screenTexture()}));
    scr.position.set(cx+0.158,cy+0.038,0);
    scr.rotation.x=-Math.PI/2;scr.rotation.z=0.22;
    bikeBody.add(scr);
  }

  if(vehId==="bike"){
    bigWheel(0.64,0.355);bigWheel(-0.60,0.355);
    var bb=[-0.04,0.43,0],seatTop=[-0.30,1.00,0],
        headTop=[0.43,1.00,0],headBot=[0.51,0.80,0];
    /* thin glossy frame tubes with character-colour decals */
    bikeBody.add(tube(bb,seatTop,0.028,frameMat));
    bikeBody.add(tube(seatTop,headTop,0.029,frameMat));
    bikeBody.add(tube(bb,headBot,0.036,frameMat));
    bikeBody.add(tube(headTop,headBot,0.033,frameMat));
    bikeBody.add(tube([-0.20,1.012,0.027],[0.28,1.012,0.027],0.007,accentMat));
    bikeBody.add(tube([-0.20,1.012,-0.027],[0.28,1.012,-0.027],0.007,accentMat));
    bikeBody.add(tube([0.08,0.61,0.031],[0.34,0.78,0.031],0.008,accentMat));
    bikeBody.add(tube([0.08,0.61,-0.031],[0.34,0.78,-0.031],0.008,accentMat));
    [-1,1].forEach(function(sd){
      bikeBody.add(tube([headBot[0],headBot[1],sd*0.035],
        [0.64,0.355,sd*0.052],0.016,frameMat)); /* fork blade */
      bikeBody.add(tube([bb[0],bb[1],sd*0.045],
        [-0.60,0.355,sd*0.055],0.013,frameMat)); /* chain stay */
      bikeBody.add(tube([seatTop[0],seatTop[1]-0.04,sd*0.032],
        [-0.60,0.355,sd*0.055],0.011,frameMat)); /* seat stay */
    });
    /* seatpost, clamp, rails and a sculpted saddle */
    bikeBody.add(tube(seatTop,[-0.32,1.10,0],0.018,chromeMat));
    var clamp=new THREE.Mesh(new THREE.TorusGeometry(0.032,0.01,8,16),darkMat);
    clamp.position.set(-0.305,1.015,0);clamp.rotation.x=Math.PI/2;
    clamp.rotation.z=0.24;bikeBody.add(clamp);
    [-1,1].forEach(function(sd){
      bikeBody.add(tube([-0.43,1.095,sd*0.045],[-0.20,1.095,sd*0.025],
        0.007,steelMat));
    });
    var saddle=new THREE.Mesh(new THREE.SphereGeometry(0.115,20,14),darkMat);
    saddle.position.set(-0.335,1.125,0);saddle.scale.set(1.55,0.34,0.78);
    saddle.castShadow=true;bikeBody.add(saddle);
    var saddleNose=new THREE.Mesh(new THREE.SphereGeometry(0.07,16,12),darkMat);
    saddleNose.position.set(-0.17,1.115,0);saddleNose.scale.set(1.5,0.34,0.48);
    bikeBody.add(saddleNose);
    /* stem + swept handlebar; grips land exactly in the hands */
    bikeBody.add(tube(headTop,[0.405,1.135,0],0.021,darkMat));
    dropBar(0.40,1.15,0.335);
    /* brake cables curving to both calipers */
    bikeBody.add(curveTube([
      [0.40,1.12,0.20],[0.50,1.02,0.10],[0.55,0.82,0.045],[0.62,0.62,0.03]
    ],0.006,darkMat,20));
    bikeBody.add(curveTube([
      [0.40,1.12,-0.20],[0.34,0.98,-0.08],[0.02,0.88,-0.035],
      [-0.34,0.82,-0.04],[-0.56,0.62,-0.03]
    ],0.006,darkMat,24));
    /* rear rack + sleek rounded delivery case (low, clear of the rider) */
    [-1,1].forEach(function(sd){
      bikeBody.add(tube([-0.58,0.42,sd*0.14],[-0.82,0.72,sd*0.16],0.012,steelMat));
      bikeBody.add(tube([-0.34,0.86,sd*0.10],[-0.82,0.72,sd*0.16],0.011,steelMat));
    });
    [-0.14,-0.07,0,0.07,0.14].forEach(function(zo){
      bikeBody.add(tube([-0.98,0.72,zo],[-0.64,0.72,zo],0.009,steelMat));
    });
    var caseMat=new THREE.MeshPhysicalMaterial({color:0x2ea39a,
      roughness:0.38,clearcoat:0.55,clearcoatRoughness:0.3,
      envMapIntensity:0.6});
    var caseLidMat=new THREE.MeshPhysicalMaterial({color:0x1f7a8c,
      roughness:0.34,clearcoat:0.65,clearcoatRoughness:0.25,
      envMapIntensity:0.65});
    bikeBody.add(roundedBox(.345,.242,.37,.028,caseMat,-.82,.87,0));
    bikeBody.add(roundedBox(.38,.056,.396,.018,caseLidMat,-.82,1.035,0));
    bikeBody.add(roundedBox(.38,.03,.39,.008,darkMat,-.82,.99,0));
    var reflectMat=new THREE.MeshStandardMaterial({color:0xff493a,emissive:0xff2410,emissiveIntensity:.72});
    [-1,1].forEach(function(sd){
      bikeBody.add(roundedBox(.374,.266,.024,.008,darkMat,-.82,.876,sd*.128));
      bikeBody.add(roundedBox(.012,.036,.061,.004,reflectMat,-1.021,.798,sd*.111));
      bikeBody.add(roundedBox(.013,.042,.034,.004,steelMat,-1.019,.97,sd*.128));
      bikeBody.add(roundedBox(.31,.023,.01,.004,whiteMat,-.82,.812,sd*.187));
    });
    var badgeTex=kitTexture(function(g){
      g.fillStyle="#102439";g.fillRect(0,0,256,160);
      g.fillStyle="#ffba51";g.beginPath();g.arc(159,60,36,0,Math.PI*2);g.fill();
      g.fillStyle="#e5fffa";g.beginPath();g.moveTo(12,118);g.lineTo(98,32);
      g.lineTo(151,90);g.lineTo(174,70);g.lineTo(244,118);g.fill();
      g.fillStyle="#44bfb8";g.fillRect(24,126,208,10);
    },256,160);
    var patch=new THREE.Mesh(new THREE.PlaneGeometry(.184,.115),
      new THREE.MeshBasicMaterial({map:badgeTex,toneMapped:false}));
    patch.position.set(-1.022,.88,0);patch.rotation.y=-Math.PI/2;bikeBody.add(patch);
    /* mudguards as flattened arcs with thin stays */
    [0.64,-0.60].forEach(function(wx,i){
      var fender=new THREE.Mesh(
        new THREE.TorusGeometry(0.405,0.02,8,28,Math.PI*0.82),accentMat);
      fender.position.set(wx,0.355,0);
      fender.rotation.z=i?Math.PI*0.16:Math.PI*0.02;
      fender.scale.set(1,1,1.9);fender.castShadow=true;
      bikeBody.add(fender);
      [-1,1].forEach(function(sd){
        bikeBody.add(tube([wx+(i?-0.34:0.34),0.55,sd*0.045],
          [wx,0.355,sd*0.055],0.006,steelMat));
      });
    });
    var bell=new THREE.Mesh(
      new THREE.SphereGeometry(0.042,16,10,0,Math.PI*2,0,Math.PI/2),
      new THREE.MeshPhysicalMaterial({color:0xf2c14e,roughness:0.18,
        metalness:0.85,clearcoat:0.6,envMapIntensity:1.0}));
    bell.position.set(0.40,1.185,0.10);bikeBody.add(bell);
    var lampHouse=new THREE.Mesh(new THREE.CylinderGeometry(0.045,0.055,0.09,16),darkMat);
    lampHouse.rotation.z=Math.PI/2.25;lampHouse.position.set(0.545,0.94,0);
    bikeBody.add(lampHouse);
    var lamp=new THREE.Mesh(new THREE.SphereGeometry(0.042,16,12),
      new THREE.MeshStandardMaterial({color:0xfff2c0,emissive:0xffdf8a,
        emissiveIntensity:1.0,roughness:0.25}));
    lamp.position.set(0.585,0.955,0);lamp.scale.set(0.65,1,1);bikeBody.add(lamp);
    /* chain, rear cog, derailleur and a partial chain guard */
    var chainMat=new THREE.MeshStandardMaterial({color:0x4a525c,
      roughness:0.38,metalness:0.9,envMapIntensity:0.9});
    bikeBody.add(curveTube([
      [-0.04,0.545,0.075],[-0.32,0.472,0.070],[-0.60,0.415,0.065]
    ],0.010,chainMat,16));
    bikeBody.add(curveTube([
      [-0.04,0.315,0.075],[-0.32,0.278,0.070],[-0.60,0.295,0.065]
    ],0.010,chainMat,16));
    var cog=new THREE.Mesh(new THREE.TorusGeometry(0.062,0.011,8,22),steelMat);
    cog.position.set(-0.60,0.355,0.065);bikeBody.add(cog);
    bikeBody.add(roundedBox(0.07,0.16,0.045,0.018,darkMat,-0.63,0.24,0.07));
    var guard=new THREE.Mesh(
      new THREE.TorusGeometry(0.16,0.018,8,24,Math.PI*0.9),accentMat);
    guard.position.set(bb[0],bb[1],0.085);guard.rotation.z=0.25;
    guard.scale.set(1,1,0.55);bikeBody.add(guard);
    bikeBody.add(roundedBox(0.016,0.024,0.14,0.006,
      new THREE.MeshStandardMaterial({color:0xd93a2e,emissive:0x8a1408,
        emissiveIntensity:0.7,roughness:0.4}),-1.031,1.036,0));
    var chev=new THREE.Mesh(new THREE.PlaneGeometry(0.30,0.026),
      new THREE.MeshStandardMaterial({map:chevronTexture(),roughness:0.45,
        emissive:0x552211,emissiveIntensity:0.35}));
    chev.position.set(-1.018,0.754,0);chev.rotation.y=-Math.PI/2;
    bikeBody.add(chev);
    bikeBody.add(curveTube([
      [-0.92,1.08,0],[-0.82,1.15,0],[-0.72,1.08,0]
    ],0.014,darkMat,14));
    /* bottle in a cage on the down tube */
    var bottleMat2=new THREE.MeshPhysicalMaterial({color:0xf5f2e6,
      roughness:0.28,clearcoat:0.65,envMapIntensity:0.7});
    var bottle2=new THREE.Mesh(
      new THREE.CylinderGeometry(0.042,0.045,0.24,18),bottleMat2);
    bottle2.position.set(0.185,0.685,0);bottle2.rotation.z=-0.98;
    bottle2.castShadow=true;bikeBody.add(bottle2);
    var bottleBand=new THREE.Mesh(
      new THREE.CylinderGeometry(0.046,0.046,0.07,18),accentMat);
    bottleBand.position.set(0.205,0.655,0);bottleBand.rotation.z=-0.98;
    bikeBody.add(bottleBand);
    var bottleCap2=new THREE.Mesh(
      new THREE.CylinderGeometry(0.020,0.028,0.055,14),darkMat);
    bottleCap2.position.set(0.115,0.795,0);bottleCap2.rotation.z=-0.98;
    bikeBody.add(bottleCap2);
    [-0.055,0.055].forEach(function(off){
      var cageRing=new THREE.Mesh(
        new THREE.TorusGeometry(0.049,0.006,8,20),darkMat);
      cageRing.position.set(0.185-Math.sin(0.98)*off*-1,
        0.685+Math.cos(0.98)*off,0);
      cageRing.rotation.x=Math.PI/2;cageRing.rotation.y=0.98;
      bikeBody.add(cageRing);
    });
    /* cassette: stacked cogs at the rear hub */
    for(var ci=0;ci<5;ci++){
      var cogR=0.068-ci*0.009;
      var cog2=new THREE.Mesh(new THREE.TorusGeometry(cogR,0.007,8,26),
        ci%2?steelMat:darkMat);
      cog2.position.set(-0.60,0.355,0.038+ci*0.011);
      bikeBody.add(cog2);
    }
    /* derailleur cage with two pulleys + front derailleur */
    bikeBody.add(tube([-0.63,0.30,0.075],[-0.58,0.16,0.075],0.011,darkMat));
    [[-0.615,0.245],[-0.585,0.165]].forEach(function(pp){
      var pulley=new THREE.Mesh(
        new THREE.CylinderGeometry(0.024,0.024,0.014,16),accentMat);
      pulley.rotation.x=Math.PI/2;pulley.position.set(pp[0],pp[1],0.075);
      bikeBody.add(pulley);
    });
    bikeBody.add(roundedBox(0.05,0.11,0.045,0.016,darkMat,-0.145,0.60,0.045));
    /* disc calipers at fork and seat stay */
    bikeBody.add(roundedBox(0.055,0.085,0.045,0.016,darkMat,0.585,0.475,0.055));
    bikeBody.add(roundedBox(0.055,0.085,0.045,0.016,darkMat,-0.545,0.475,0.055));
    /* rear light under the saddle, glowing red like the reference */
    bikeBody.add(roundedBox(0.045,0.07,0.055,0.016,darkMat,-0.455,1.045,0));
    bikeBody.add(roundedBox(0.02,0.05,0.04,0.009,
      new THREE.MeshStandardMaterial({color:0xff2a1e,emissive:0xd91408,
        emissiveIntensity:1.6,roughness:0.3}),-0.482,1.045,0));
    /* crankset: toothed ring, spider, arms and platform pedals */
    crank=new THREE.Group();crank.position.set(bb[0],bb[1],0);
    var crankParts=[
      {geo:new THREE.TorusGeometry(0.115,0.011,8,28),
       m:partMatrix(0,0,0.075),color:0x3c4650},
      {geo:new THREE.CylinderGeometry(0.032,0.032,0.19,12),
       m:partMatrix(0,0,0,Math.PI/2,0,0),color:0x8a929c}
    ];
    for(var tooth=0;tooth<18;tooth++){
      var ta=tooth/18*Math.PI*2;
      crankParts.push({geo:new THREE.BoxGeometry(0.018,0.026,0.012),
        m:partMatrix(Math.cos(ta)*0.128,Math.sin(ta)*0.128,0.075,0,0,ta),
        color:0x59636c});
    }
    for(var armI=0;armI<5;armI++){
      var aa=armI/5*Math.PI*2;
      crankParts.push({geo:new THREE.BoxGeometry(0.105,0.026,0.014),
        m:partMatrix(Math.cos(aa)*0.055,Math.sin(aa)*0.055,0.075,0,0,aa),
        color:0x46525c});
    }
    crankParts.push(
      {geo:new THREE.BoxGeometry(0.20,0.032,0.026),
       m:partMatrix(0.095,0,0.115),color:0x2c3038},
      {geo:new THREE.BoxGeometry(0.20,0.032,0.026),
       m:partMatrix(-0.095,0,-0.115),color:0x2c3038});
    var crankMesh=new THREE.Mesh(mergeParts(crankParts),
      new THREE.MeshStandardMaterial({vertexColors:true,
        roughness:0.36,metalness:0.82,envMapIntensity:0.8}));
    crankMesh.castShadow=true;crank.add(crankMesh);
    [0.14,-0.14].forEach(function(zo,i){
      var pedal=roundedBox(0.21,0.032,0.105,0.014,darkMat,
        i?-0.19:0.19,0,zo);
      crank.add(pedal);
      var pedalStripe=roundedBox(0.19,0.012,0.03,0.006,accentMat,
        i?-0.19:0.19,0.02,zo);
      crank.add(pedalStripe);
    });
    bikeBody.add(crank);
    bikeBody.add(tube([-0.52,0.38,-0.08],[-0.68,0.02,-0.20],0.011,steelMat));
    riderHip=[-0.30,1.16,0];
  }else if(vehId==="scooter"){
    bigWheel(0.47,0.135);bigWheel(-0.47,0.135);
    var deckS=roundedBox(0.98,0.055,0.19,0.026,accentMat,0,0.175,0);
    bikeBody.add(deckS);
    var deckGrip=new THREE.MeshPhysicalMaterial({map:gripTexture(),
      roughness:0.9,envMapIntensity:0.25});
    bikeBody.add(roundedBox(0.84,0.018,0.155,0.009,deckGrip,-0.02,0.21,0));
    [-1,1].forEach(function(sd){
      bikeBody.add(roundedBox(0.80,0.020,0.014,0.007,
        new THREE.MeshStandardMaterial({color:0x7fe7ff,emissive:0x1e9ec9,
          emissiveIntensity:1.15,roughness:0.35}),-0.02,0.168,sd*0.098));
    });
    bikeBody.add(roundedBox(0.72,0.016,0.045,0.008,whiteMat,0,0.145,0));
    var neckS=new THREE.Mesh(new THREE.SphereGeometry(0.11,16,12),accentMat);
    neckS.position.set(0.43,0.24,0);neckS.scale.set(1.15,0.85,0.9);
    neckS.castShadow=true;bikeBody.add(neckS);
    bikeBody.add(curveTube([
      [0.44,0.20,0],[0.50,0.55,0],[0.535,0.88,0],[0.55,1.10,0]
    ],0.026,chromeMat,20));
    var clampS=new THREE.Mesh(new THREE.CylinderGeometry(0.045,0.045,0.11,14),darkMat);
    clampS.position.set(0.505,0.62,0);clampS.rotation.z=-0.13;bikeBody.add(clampS);
    [-1,1].forEach(function(sd){
      bikeBody.add(tube([0.47,0.30,sd*0.055],[0.47,0.135,sd*0.055],0.015,steelMat));
      bikeBody.add(tube([-0.47,0.28,sd*0.055],[-0.47,0.135,sd*0.055],0.014,steelMat));
    });
    gripBar(0.60,1.12,0.345,0.05);
    /* stem display with lit screen + folding lever */
    var sComp=roundedBox(0.10,0.03,0.13,0.014,darkMat,0.565,1.155,0);
    sComp.rotation.z=-0.28;bikeBody.add(sComp);
    var sScr=new THREE.Mesh(new THREE.PlaneGeometry(0.082,0.108),
      new THREE.MeshBasicMaterial({map:screenTexture()}));
    sScr.position.set(0.568,1.172,0);
    sScr.rotation.x=-Math.PI/2;sScr.rotation.z=0.28;
    bikeBody.add(sScr);
    bikeBody.add(tube([0.52,0.66,0.05],[0.60,0.52,0.09],0.013,accentMat));
    /* front suspension springs + disc caliper */
    [-1,1].forEach(function(sd){
      var helix=[];
      for(var hpi=0;hpi<=28;hpi++){
        var ht=hpi/28,ha2=ht*Math.PI*9;
        helix.push([0.47+Math.cos(ha2)*0.026,0.30-ht*0.15,
          sd*0.055+Math.sin(ha2)*0.026]);
      }
      bikeBody.add(curveTube(helix,0.006,accentMat,64));
    });
    bikeBody.add(roundedBox(0.045,0.07,0.04,0.014,darkMat,0.425,0.21,0.055));
    bikeBody.add(curveTube([
      [0.56,1.10,0.18],[0.52,0.82,0.07],[0.48,0.42,0.045]
    ],0.006,darkMat,18));
    [0.47,-0.47].forEach(function(wx,i){
      var fender=new THREE.Mesh(
        new THREE.TorusGeometry(0.165,0.016,8,22,Math.PI*0.85),accentMat);
      fender.position.set(wx,0.135,0);
      fender.rotation.z=i?Math.PI*0.12:Math.PI*0.03;
      fender.scale.set(1,1,2.1);fender.castShadow=true;bikeBody.add(fender);
    });
    bikeBody.add(roundedBox(0.045,0.07,0.13,0.018,
      new THREE.MeshStandardMaterial({color:0xfff2c0,emissive:0xffdf8a,
        emissiveIntensity:0.95,roughness:0.3}),0.565,0.68,0));
    bikeBody.add(roundedBox(0.035,0.06,0.12,0.015,
      new THREE.MeshStandardMaterial({color:0xd93a2e,emissive:0x8a1408,
        emissiveIntensity:0.75,roughness:0.4}),-0.575,0.30,0));
    bikeBody.add(tube([-0.28,0.16,-0.07],[-0.42,0.02,-0.18],0.01,steelMat));
    riderHip=[-0.08,1.02,0];
  }else if(vehId==="skateboard"){
    var deck=roundedBox(0.88,0.26,0.045,0.02,accentMat,0,0.15,0);
    deck.rotation.x=Math.PI/2;bikeBody.add(deck);
    var gripMat2=new THREE.MeshPhysicalMaterial({map:gripTexture(),
      roughness:0.92,envMapIntensity:0.22});
    var grip=roundedBox(0.84,0.225,0.016,0.008,gripMat2,0,0.178,0);
    grip.rotation.x=Math.PI/2;bikeBody.add(grip);
    var deckArt=new THREE.Mesh(new THREE.PlaneGeometry(0.80,0.22),
      new THREE.MeshPhysicalMaterial({
        map:backPanelTexture("ערד",accentHex,0xf2b544),
        roughness:0.42,clearcoat:0.6,envMapIntensity:0.6}));
    deckArt.position.set(0,0.124,0);deckArt.rotation.x=Math.PI/2;
    bikeBody.add(deckArt);
    [-0.065,0,0.065].forEach(function(zo){
      var stripe=roundedBox(0.78,0.038,0.012,0.006,whiteMat,0,0.124,zo);
      stripe.rotation.x=Math.PI/2;bikeBody.add(stripe);
    });
    var nose=roundedBox(0.20,0.245,0.042,0.02,accentMat,0.50,0.185,0);
    nose.rotation.x=Math.PI/2;nose.rotation.y=-0.34;bikeBody.add(nose);
    var tail=roundedBox(0.20,0.245,0.042,0.02,accentMat,-0.50,0.185,0);
    tail.rotation.x=Math.PI/2;tail.rotation.y=0.34;bikeBody.add(tail);
    [-0.29,0.29].forEach(function(x){
      bikeBody.add(roundedBox(0.11,0.035,0.13,0.014,steelMat,x,0.115,0));
      bikeBody.add(tube([x,0.085,-0.16],[x,0.085,0.16],0.016,chromeMat));
      bikeBody.add(tube([x,0.12,0],[x,0.055,0],0.018,darkMat));
      var kingpin=new THREE.Mesh(new THREE.CylinderGeometry(0.02,0.02,0.03,6),accentMat);
      kingpin.position.set(x,0.045,0);bikeBody.add(kingpin);
      var wheelMat=new THREE.MeshPhysicalMaterial({color:0xf5f2e6,
        roughness:0.38,clearcoat:0.4,envMapIntensity:0.55});
      smallWheel(x,0.052,0.145,0.052,wheelMat);
      smallWheel(x,0.052,-0.145,0.052,wheelMat);
    });
    riderHip=[0,0.96,0];
  }else{ /* roller: boots are the vehicle, built with the feet below */
    riderHip=[0,1.02,0];
  }

  if(electric){
    /* battery pack + yellow lightning bolt + rear motor hub, so the
       electric vehicles read as electric at a glance */
    var boltMat=new THREE.MeshStandardMaterial({color:0xffd166,
      emissive:0xa87408,emissiveIntensity:0.65,roughness:0.35});
    function bolt(x,y,z,tilt,s){
      s=s||1;
      [-1,1].forEach(function(sd){
        var seg1=box(0.034*s,0.15*s,0.012,boltMat,x,y+0.045*s,0);
        seg1.position.z=sd*Math.abs(z);seg1.rotation.z=tilt+0.55;
        bikeBody.add(seg1);
        var seg2=box(0.034*s,0.15*s,0.012,boltMat,x-0.035*s,y-0.055*s,0);
        seg2.position.z=sd*Math.abs(z);seg2.rotation.z=tilt+0.55;
        bikeBody.add(seg2);
      });
    }
    function motorHub(x,y,r){
      var hubGeo=new THREE.CylinderGeometry(r,r,0.11,24);
      hubGeo.rotateX(Math.PI/2);
      var hub=new THREE.Mesh(hubGeo,darkMat);
      hub.position.set(x,y,0);hub.castShadow=true;bikeBody.add(hub);
      [-0.042,-0.014,0.014,0.042].forEach(function(zo){
        var fin=new THREE.Mesh(new THREE.TorusGeometry(r*1.01,0.006,8,26),steelMat);
        fin.position.set(x,y,zo);bikeBody.add(fin);
      });
      [-0.058,0.058].forEach(function(zo){
        var ring=new THREE.Mesh(new THREE.TorusGeometry(r*0.72,0.009,8,22),boltMat);
        ring.position.set(x,y,zo);bikeBody.add(ring);
      });
    }
    function chargeLeds(x,y,z,tilt){
      [-1,1].forEach(function(sd){
        for(var li=0;li<4;li++){
          var led=box(0.028,0.014,0.008,
            new THREE.MeshStandardMaterial({color:0x51ff8a,
              emissive:0x18c94e,emissiveIntensity:1.5,roughness:0.3}),
            x+(li-1.5)*0.045*Math.cos(tilt),
            y+(li-1.5)*0.045*Math.sin(tilt),0);
          led.position.z=sd*Math.abs(z);led.rotation.z=tilt;
          bikeBody.add(led);
        }
      });
    }
    if(vehId==="bike"){
      /* battery slung along the down tube */
      var batt=roundedBox(0.44,0.115,0.095,0.04,darkMat,0.235,0.60,0);
      batt.rotation.z=Math.atan2(0.80-0.43,0.51-(-0.04));
      bikeBody.add(batt);
      var stripe=roundedBox(0.44,0.03,0.1,0.012,boltMat,0.235,0.60,0);
      stripe.rotation.z=batt.rotation.z;bikeBody.add(stripe);
      bolt(0.235,0.60,0.052,batt.rotation.z);
      chargeLeds(0.235,0.665,0.052,batt.rotation.z);
      bikeBody.add(curveTube([
        [0.05,0.47,0.045],[-0.25,0.40,0.055],[-0.55,0.37,0.05]
      ],0.009,darkMat,18));
      motorHub(-0.60,0.355,0.078);
    }else{ /* escooter: fat battery deck */
      bikeBody.add(roundedBox(0.82,0.1,0.175,0.04,darkMat,-0.02,0.105,0));
      bikeBody.add(roundedBox(0.82,0.028,0.18,0.01,boltMat,-0.02,0.105,0));
      bolt(-0.02,0.105,0.092,0,0.55);
      chargeLeds(0.24,0.105,0.092,0);
      motorHub(-0.47,0.135,0.062);
    }
  }

  /* ---------- rider: realistic human anatomy (proportions, face, hair, clothing) ---------- */
  riderTorso=new THREE.Group();
  riderTorso.position.set(riderHip[0],riderHip[1],riderHip[2]);
  var leanZ=vehId==="bike"?-0.58:(vehId==="skateboard"?-0.1:-0.18);
  var hs=cfg.headScale||1,headR=0.118*hs;
  var isFemale=cfg.style==="ponytail"||cfg.style==="pigtails"||cfg.style==="bun";
  function ball(r,mat,x,y,z,sx,sy,sz){
    var m=new THREE.Mesh(new THREE.SphereGeometry(r,24,18),mat);
    m.position.set(x,y,z);m.scale.set(sx||1,sy||1,sz||1);m.castShadow=true;return m;
  }
  var isTrex=cfg.style==="trex";
  if(isTrex){
    /* סבא דוד: a grandpa T-Rex — big toothy head, tiny arms (below),
       long balancing tail, reading glasses, grey brows + moustache,
       and a red bow tie */
    var bellyMat=new THREE.MeshStandardMaterial({color:0xe8e0b8,roughness:0.75});
    var darkGreen=new THREE.MeshStandardMaterial({color:0x3f7a34,roughness:0.7});
    var greyMat=new THREE.MeshStandardMaterial({color:0xd8d8dc,roughness:0.85});
    /* pelvis + forward-leaning body + cream belly */
    riderTorso.add(ball(0.26,skinMat,-0.06,0.04,0,1.2,0.95,0.9));
    var dinoBody=ball(0.29,skinMat,0.04,0.36,0,1.32,1.02,0.86);
    dinoBody.rotation.z=-0.42;riderTorso.add(dinoBody);
    var belly=ball(0.235,bellyMat,0.17,0.2,0,1.2,1.05,0.74);
    belly.rotation.z=-0.42;riderTorso.add(belly);
    for(var segI=0;segI<5;segI++){
      var segArc=new THREE.Mesh(
        new THREE.TorusGeometry(0.19-segI*0.012,0.008,6,22,Math.PI*0.9),
        darkGreen);
      segArc.position.set(0.30-segI*0.075,0.08+segI*0.105,0);
      segArc.rotation.set(0,Math.PI/2,Math.PI*1.05);
      segArc.scale.set(1,1,0.78);riderTorso.add(segArc);
    }
    /* darker spots on the back and flanks */
    [[-0.18,0.52,0.14,0.07],[0.02,0.62,-0.12,0.06],[-0.34,0.3,-0.16,0.055],
     [0.14,0.5,0.19,0.05],[-0.05,0.44,0.2,0.045]].forEach(function(p){
      riderTorso.add(ball(p[3],darkGreen,p[0],p[1],p[2],1,0.55,1));
    });
    /* little dorsal bumps along the spine */
    for(var di=0;di<6;di++){
      var dt=di/5;
      var spike=new THREE.Mesh(new THREE.ConeGeometry(0.045-0.02*dt,0.11,10),darkGreen);
      spike.position.set(0.3-dt*0.66,0.64-dt*0.3,0);
      spike.rotation.z=0.5;spike.castShadow=true;riderTorso.add(spike);
    }
    /* long tail curving up behind (clear of the delivery box) */
    [[-0.3,0.22,0.19],[-0.52,0.28,0.16],[-0.74,0.36,0.13],[-0.94,0.46,0.1],
     [-1.1,0.56,0.075],[-1.22,0.66,0.05],[-1.3,0.75,0.032]].forEach(function(p){
      riderTorso.add(ball(p[2],skinMat,p[0],p[1],0,1.25,0.9,0.85));
    });
    /* thick neck + bow tie at the throat */
    var dinoHeadPos=vehId==="bike"?[0.46,0.74,0]:
      (vehId==="skateboard"?[0.08,0.84,0]:[0.3,0.82,0]);
    riderTorso.add(tube([0.18,0.48,0],
      [dinoHeadPos[0]-0.08,dinoHeadPos[1]-0.1,0],0.15,skinMat));
    var bowMat2=new THREE.MeshStandardMaterial({color:0xc0392b,roughness:0.55});
    [-1,1].forEach(function(sd){
      var wing=new THREE.Mesh(new THREE.ConeGeometry(0.055,0.13,10),bowMat2);
      wing.position.set(0.4,0.46,sd*0.075);wing.rotation.x=sd*Math.PI/2;
      wing.castShadow=true;riderTorso.add(wing);
    });
    riderTorso.add(ball(0.035,bowMat2,0.41,0.46,0));
    /* head: skull, snout, jaw, teeth, glasses, brows, moustache */
    var dinoHead=new THREE.Group();
    dinoHead.position.set(dinoHeadPos[0],dinoHeadPos[1],dinoHeadPos[2]);
    if(vehId==="skateboard")dinoHead.rotation.y=-Math.PI/2;
    riderHead=dinoHead;
    dinoHead.add(ball(0.21,skinMat,-0.02,0.03,0,1.22,1.02,0.86)); /* skull */
    dinoHead.add(ball(0.15,skinMat,0.2,-0.01,0,1.4,0.74,0.82)); /* snout */
    dinoHead.add(ball(0.13,bellyMat,0.16,-0.15,0,1.35,0.5,0.72)); /* lower jaw */
    dinoHead.add(ball(0.12,new THREE.MeshStandardMaterial({color:0x7a2a22,roughness:0.7}),
      0.18,-0.09,0,1.3,0.42,0.8)); /* mouth */
    var toothMat=new THREE.MeshStandardMaterial({color:0xfffaf0,roughness:0.35});
    for(var ti=0;ti<5;ti++){
      [-1,1].forEach(function(sd){
        var tooth=new THREE.Mesh(new THREE.ConeGeometry(0.02,0.075,8),toothMat);
        tooth.position.set(0.06+ti*0.085,-0.13,sd*0.085);
        tooth.rotation.z=Math.PI;tooth.castShadow=true;dinoHead.add(tooth);
        var tooth2=new THREE.Mesh(new THREE.ConeGeometry(0.015,0.055,8),toothMat);
        tooth2.position.set(0.1+ti*0.085,-0.1,sd*0.07);
        tooth2.castShadow=true;dinoHead.add(tooth2);
      });
    }
    [-1,1].forEach(function(sd){
      dinoHead.add(ball(0.022,darkGreen,0.36,0.07,sd*0.055,1,0.7,1)); /* nostril */
      dinoHead.add(ball(0.045,new THREE.MeshStandardMaterial({color:0xf2a0a0,roughness:0.8,transparent:true,opacity:0.5}),
        0.02,-0.06,sd*0.16,0.9,0.7,0.4)); /* rosy cheek */
      var mo=ball(0.055,greyMat,0.34,-0.1,sd*0.07,1.5,0.42,0.75); /* moustache */
      mo.rotation.x=sd*0.45;mo.rotation.z=-0.25;dinoHead.add(mo);
    });
    var glassMat2=new THREE.MeshStandardMaterial({color:0x333a45,roughness:0.35,metalness:0.5});
    [-1,1].forEach(function(sd){
      dinoHead.add(ball(0.075,darkGreen,0.08,0.16,sd*0.13,1.15,0.6,0.8)); /* brow ridge */
      var brow2=ball(0.06,greyMat,0.09,0.2,sd*0.145,1.3,0.45,0.7); /* grey eyebrow */
      brow2.rotation.x=sd*0.3;dinoHead.add(brow2);
      dinoHead.add(ball(0.045,whiteMat,0.1,0.09,sd*0.155,0.9,1.05,0.55)); /* eye */
      dinoHead.add(ball(0.026,new THREE.MeshStandardMaterial({color:0x2a1a0c,roughness:0.2}),
        0.12,0.09,sd*0.185,0.9,1.05,0.5)); /* pupil */
      dinoHead.add(ball(0.009,whiteMat,0.135,0.115,sd*0.2)); /* highlight */
      var lens=new THREE.Mesh(new THREE.TorusGeometry(0.068,0.009,8,22),glassMat2);
      lens.position.set(0.1,0.09,sd*0.19);dinoHead.add(lens); /* reading glasses */
      dinoHead.add(tube([0.08,0.12,sd*0.19],[-0.16,0.14,sd*0.15],0.007,glassMat2));
    });
    dinoHead.add(tube([0.1,0.13,-0.19],[0.1,0.13,0.19],0.008,glassMat2)); /* bridge */
    riderTorso.add(dinoHead);
  }else{
  /* realistic anatomical human torso: slimmer front-to-back (X),
     natural shoulder-to-shoulder width (Z), tapered waist, sloped traps */
  var torsoGroup=new THREE.Group();
  torsoGroup.position.set(vehId==="bike"?0.13:0.04,0.31,0);
  torsoGroup.rotation.z=leanZ;
  var zW=isFemale?1.02:1.14,xD=isFemale?0.64:0.70;
  var torsoProfile=[
    [0.015,-0.32],[0.135,-0.305],[0.158,-0.22],[0.146,-0.08],
    [0.158,0.08],[0.172,0.20],[0.165,0.275],[0.120,0.325],
    [0.068,0.35],[0.015,0.36]
  ].map(function(pt){return new THREE.Vector2(pt[0],pt[1])});
  var torso=new THREE.Mesh(new THREE.LatheGeometry(torsoProfile,28),shirtMat);
  torso.scale.set(xD,1,zW);torso.castShadow=true;torso.receiveShadow=true;
  torsoGroup.add(torso);
  /* smooth anatomical trapezius + shoulder girdle (no floating armor balls) */
  var shoulderBridge=ball(0.145,shirtMat,0,0.245,0,0.68,0.44,isFemale?1.34:1.48);
  shoulderBridge.receiveShadow=true;torsoGroup.add(shoulderBridge);
  /* natural sternum/pectoral & scapula contour */
  torsoGroup.add(ball(0.125,shirtMat,0.036,0.12,0,0.62,0.95,isFemale?1.05:1.14));
  torsoGroup.add(ball(0.120,shirtMat,-0.034,0.14,0,0.58,0.98,isFemale?1.04:1.14));
  /* subtle tailored hem & neck collar */
  var hemRing=new THREE.Mesh(new THREE.TorusGeometry(0.154,0.012,8,28),accentSoft);
  hemRing.position.y=-0.295;hemRing.rotation.x=Math.PI/2;
  hemRing.scale.set(xD,zW,1);torsoGroup.add(hemRing);
  var collar=new THREE.Mesh(new THREE.TorusGeometry(0.070,0.018,10,24),
    isCasualRider?shirtMat:accentSoft);
  collar.position.set(0.005,0.332,0);collar.rotation.x=Math.PI/2;collar.scale.set(0.92,1.02,1);
  torsoGroup.add(collar);
  if(cfg.style==="toddler"){
    /* denim overalls bib + straps + subtle buttons */
    var bib=roundedBox(0.032,0.30,0.22,0.014,pantsMat,0.105,-0.05,0);torsoGroup.add(bib);
    [-1,1].forEach(function(sd){
      torsoGroup.add(tube([0.095,0.09,sd*0.085],[0.03,0.31,sd*0.095],0.022,pantsMat));
      torsoGroup.add(ball(0.016,new THREE.MeshStandardMaterial({color:0xd8a848,roughness:0.35,metalness:0.65}),0.125,0.08,sd*0.085));
    });
  }else if(cfg.style==="kippah"){
    /* crisp dress-shirt placket & subtle folded collar */
    torsoGroup.add(roundedBox(0.008,0.40,0.032,0.003,whiteMat,0.108,0.05,0));
    [0.22,0.10,-0.02,-0.14].forEach(function(by){
      torsoGroup.add(ball(0.007,whiteMat,0.114,by,0));
    });
  }else{
    /* subtle front jersey zipper line */
    torsoGroup.add(tube([0.113,-0.25,0],[0.110,0.30,0],0.004,darkMat));
  }
  riderTorso.add(torsoGroup);
  var hips=ball(0.165,cfg.skirt?new THREE.MeshStandardMaterial({color:cfg.skirt,roughness:0.78}):
    cfg.style==="kippah"||cfg.style==="toddler"?pantsMat:shortsMat,
    0,0.01,0,0.74,0.72,isFemale?1.08:1.0);
  hips.receiveShadow=true;riderTorso.add(hips);
  if(cfg.skirt){
    var skirtMat=new THREE.MeshPhysicalMaterial({
      map:fabricTexture(cfg.skirt,0xffffff,"dots"),roughness:0.80,
      sheen:0.38,sheenColor:new THREE.Color(0xffffff),
      side:THREE.DoubleSide});
    var skirtProfile=[
      [0.165,0.08],[0.190,-0.04],[0.235,-0.18],[0.285,-0.34],[0.305,-0.40]
    ].map(function(pt){return new THREE.Vector2(pt[0],pt[1])});
    var skirtGeo=new THREE.LatheGeometry(skirtProfile,36);
    var skirtPos=skirtGeo.attributes.position;
    for(var svi=0;svi<skirtPos.count;svi++){
      var svx=skirtPos.getX(svi),svz=skirtPos.getZ(svi);
      var pleat=1+Math.sin(Math.atan2(svz,svx)*14)*0.038;
      skirtPos.setX(svi,svx*pleat*0.84);skirtPos.setZ(svi,svz*pleat*1.04);
    }
    skirtGeo.computeVertexNormals();
    var skirt=new THREE.Mesh(skirtGeo,skirtMat);
    skirt.position.set(0,0.02,0);skirt.castShadow=true;riderTorso.add(skirt);
    var hem=new THREE.Mesh(new THREE.TorusGeometry(0.265,0.014,8,28),accentSoft);
    hem.position.y=-0.378;hem.rotation.x=Math.PI/2;hem.scale.set(0.84,1.04,1);riderTorso.add(hem);
  }else if(cfg.style==="kippah"||cfg.style==="toddler"){
    var belt=new THREE.Mesh(new THREE.TorusGeometry(0.155,0.020,10,24),
      new THREE.MeshStandardMaterial({color:0x38281c,roughness:0.55}));
    belt.position.y=0.04;belt.rotation.x=Math.PI/2;belt.scale.set(0.76,1.04,1);
    riderTorso.add(belt);
    riderTorso.add(roundedBox(0.022,0.044,0.072,0.008,
      new THREE.MeshStandardMaterial({color:0xd8b458,roughness:0.28,
        metalness:0.85,envMapIntensity:1.0}),0.125,0.04,0));
  }
  if(cfg.style==="kippah"){
    [-1,1].forEach(function(sd){
      for(var i=0;i<3;i++)
        riderTorso.add(tube([0.05,-0.02,sd*0.155],[0.07,-0.32,sd*(0.145+i*0.022)],0.005,whiteMat));
    });
  }
  /* anatomical neck + sculpted realistic human head & face */
  var headPos=vehId==="bike"?[0.37,0.70,0]:(vehId==="skateboard"?[0.03,0.78,0]:[0.12,0.77,0]);
  var neck=new THREE.Mesh(new THREE.CylinderGeometry(0.046,0.056,0.16,16),skinMat);
  neck.position.set(headPos[0]-0.035,headPos[1]-0.14,0);neck.rotation.z=leanZ*0.55;
  neck.castShadow=true;riderTorso.add(neck);
  var headGroup=new THREE.Group();
  headGroup.position.set(headPos[0],headPos[1],headPos[2]);
  if(vehId==="skateboard")headGroup.rotation.y=-Math.PI/2;
  riderHead=headGroup;
  /* cranium (longer front-to-back than ear-to-ear), sculpted jaw & cheekbones */
  var head=ball(headR,skinMat,-headR*0.04,headR*0.08,0,1.04,1.06,0.85);
  head.receiveShadow=true;headGroup.add(head);
  var jaw=ball(headR*0.64,skinMat,headR*0.24,-headR*0.44,0,0.92,0.78,0.72);
  jaw.receiveShadow=true;headGroup.add(jaw);
  headGroup.add(ball(headR*0.36,skinMat,headR*0.52,-headR*0.72,0,0.82,0.62,0.64)); /* chin */
  headGroup.add(ball(headR*0.58,skinMat,headR*0.38,headR*0.34,0,0.86,0.66,0.86)); /* brow/forehead */
  var irisMat=new THREE.MeshPhysicalMaterial({color:cfg.style==="bun"?0x486882:0x3d2616,
    roughness:0.08,clearcoat:1.0,clearcoatRoughness:0.04,envMapIntensity:1.2});
  var lidSkin=skinMat.clone();lidSkin.color=new THREE.Color(cfg.skin).multiplyScalar(0.86);
  var lipMat=new THREE.MeshPhysicalMaterial({color:new THREE.Color(cfg.skin).lerp(new THREE.Color(0x9c4d44),0.48),
    roughness:0.46,sheen:0.25,sheenColor:new THREE.Color(0xffd0c4)});
  var scleraMat=new THREE.MeshPhysicalMaterial({color:0xf2efe8,roughness:0.18,clearcoat:0.7});
  var pupilMat=new THREE.MeshStandardMaterial({color:0x0e0a08,roughness:0.15});
  [-1,1].forEach(function(sd){
    /* sculpted cheekbones & realistic ears */
    headGroup.add(ball(headR*0.34,skinMat,headR*0.56,-headR*0.14,sd*headR*0.50,0.72,0.76,0.58));
    var ear=ball(headR*0.24,skinMat,-headR*0.04,-headR*0.04,sd*headR*0.84,0.48,0.86,0.34);
    ear.rotation.z=-0.16;headGroup.add(ear);
    headGroup.add(ball(headR*0.13,lidSkin,-headR*0.03,-headR*0.04,sd*headR*0.88,0.36,0.62,0.22));
    var eye=new THREE.Group();
    eye.position.set(headR*.936,.009*hs,sd*.038*hs);
    eye.rotation.y=-sd*.42;
    eye.add(ball(.018*hs,scleraMat,0,0,0,.51,.73,1.08));
    eye.add(ball(.011*hs,irisMat,.008*hs,0,-sd*.002*hs,.45,1,1));
    eye.add(ball(.0075*hs,pupilMat,.012*hs,0,-sd*.002*hs,.44,1,1));
    eye.add(ball(.0032*hs,whiteMat,.015*hs,.004*hs,-.003*hs));
    eye.add(curveTube([[0,.002*hs,-.018*hs],[.006*hs,.012*hs,0],
      [0,.002*hs,.018*hs]],.0024*hs,hairMat,8));
    eye.add(curveTube([[-.002*hs,.022*hs,-sd*.020*hs],[.001*hs,.028*hs,0],
      [-.006*hs,.023*hs,sd*.022*hs]],.004*hs,hairMat,8));
    headGroup.add(eye);
  });
  /* sculpted nasal bridge, tip & subtle alar wings */
  headGroup.add(tube([headR*0.91,0.025*hs,0],[headR*1.03,-0.024*hs,0],0.011*hs,skinMat));
  headGroup.add(ball(0.014*hs,skinMat,headR*1.02,-0.026*hs,0,0.92,0.78,0.88));
  [-1,1].forEach(function(sd){
    headGroup.add(ball(0.009*hs,skinMat,headR*0.96,-0.030*hs,sd*0.013*hs,0.85,0.72,0.85));
  });
  /* natural sculpted lips (warm muted tone, gentle relaxed smile) */
  headGroup.add(curveTube([
    [headR*0.865,-0.049*hs,-0.026*hs],[headR*0.92,-0.054*hs,-0.008*hs],
    [headR*0.925,-0.056*hs,0],[headR*0.92,-0.054*hs,0.008*hs],
    [headR*0.865,-0.049*hs,0.026*hs]
  ],0.0045*hs,lipMat,10));
  headGroup.add(curveTube([
    [headR*0.855,-0.054*hs,-0.024*hs],[headR*0.915,-0.068*hs,0],
    [headR*0.855,-0.054*hs,0.024*hs]
  ],0.0052*hs,lipMat,10));
  /* natural hair base & sculpted nape/sideburns (clear forehead so eyes/brows shine!) */
  if(cfg.style!=="toddler"){
    var hairTheta=(cfg.style==="ponytail"||cfg.style==="pigtails"||cfg.style==="bun")?Math.PI*0.60:Math.PI*0.52;
    var hairCap=new THREE.Mesh(new THREE.SphereGeometry(headR*1.06,28,18,0,Math.PI*2,0,hairTheta),hairMat);
    hairCap.position.set(-headR*0.10,headR*0.14,0);hairCap.rotation.z=0.38;
    hairCap.scale.set(1.03,1.04,0.87);hairCap.castShadow=true;
    headGroup.add(hairCap);
    /* realistic tapered hair at back of neck (crucial from chase camera!) */
    headGroup.add(ball(headR*0.70,hairMat,-headR*0.44,-headR*0.20,0,0.68,0.84,0.80));
  }
  if(cfg.style==="ponytail"||cfg.style==="pigtails"||
     cfg.style==="short"||cfg.style==="kippah"){
    /* high natural hairline fringe above the forehead (never covering eyes/brows) */
    var fringe=ball(headR*0.64,hairMat,headR*0.24,headR*0.78,0,0.68,0.30,0.84);
    fringe.rotation.z=-0.22;headGroup.add(fringe);
    [-0.38,-0.12,0.12,0.38].forEach(function(zo){
      var strand=ball(headR*0.19,hairMat,headR*0.44,headR*0.76,
        zo*headR,0.95,0.26,0.44);
      strand.rotation.x=zo*0.42;strand.rotation.z=-0.28;headGroup.add(strand);
    });
  }
  if(cfg.style!=="toddler"&&cfg.style!=="bun"){
    [-1,1].forEach(function(sd){
      headGroup.add(ball(headR*0.30,hairMat,-headR*0.20,headR*0.04,
        sd*headR*0.81,0.68,0.98,0.32)); /* natural hair behind/above ears */
    });
  }
  if(cfg.style==="ponytail"){
    /* flowing layered ponytail down the back */
    [-0.026,0,0.026].forEach(function(zo,zi){
      headGroup.add(curveTube([
        [-headR*1.05,headR*0.18,zo],[-headR*1.45,-headR*0.35,zo*1.4],
        [-headR*1.55,-headR*1.15,zo*1.1],[-headR*1.32,-headR*1.95,zo*0.6]
      ],(zi===1?0.026:0.019)*hs,hairMat,18));
    });
    headGroup.add(ball(0.048*hs,hairMat,-headR*1.25,-headR*0.20,0,0.75,1.45,0.82));
    var band=new THREE.Mesh(new THREE.TorusGeometry(0.036*hs,0.011,8,18),
      new THREE.MeshStandardMaterial({color:0xd99b2e,roughness:0.55}));
    band.position.set(-headR*1.04,headR*0.20,0);band.rotation.y=Math.PI/2;headGroup.add(band);
  }else if(cfg.style==="pigtails"){
    [-1,1].forEach(function(sd){
      headGroup.add(curveTube([
        [-0.02*hs,headR*0.50,sd*headR*0.92],[-0.04*hs,headR*0.05,sd*headR*1.18],
        [-0.05*hs,-headR*0.65,sd*headR*1.22],[-0.04*hs,-headR*1.25,sd*headR*1.10]
      ],0.032*hs,hairMat,14));
      var bowMat=new THREE.MeshStandardMaterial({color:0xc94862,roughness:0.58});
      [-1,1].forEach(function(bs){
        var wing=new THREE.Mesh(new THREE.ConeGeometry(0.028*hs,0.065*hs,10),bowMat);
        wing.position.set(0.01,headR*0.58,sd*headR*0.96+bs*0.032*hs);
        wing.rotation.x=bs*Math.PI/2.3;wing.castShadow=true;headGroup.add(wing);
      });
      headGroup.add(ball(0.018*hs,bowMat,0.01,headR*0.58,sd*headR*0.96));
    });
  }else if(cfg.style==="toddler"){
    var babyHair=new THREE.Mesh(new THREE.SphereGeometry(headR*1.04,22,14,0,Math.PI*2,0,Math.PI*0.48),hairMat);
    babyHair.position.set(-headR*0.05,headR*0.12,0);babyHair.scale.set(1.02,1.04,0.86);
    headGroup.add(babyHair);
    [[0.05,0.96,0],[0.24,0.88,0.22],[0.24,0.88,-0.22],[-0.24,0.90,0.18],[-0.24,0.90,-0.18]]
      .forEach(function(p){
        headGroup.add(ball(0.026*hs,hairMat,p[0]*headR,p[1]*headR,p[2]*headR,1.1,0.72,0.9));
      });
  }else if(cfg.style==="kippah"){
    var kippahMat=new THREE.MeshPhysicalMaterial({color:0x1f498f,roughness:0.84,sheen:0.4});
    var kippah=new THREE.Mesh(new THREE.SphereGeometry(headR*0.72,22,12,0,Math.PI*2,0,Math.PI*0.36),kippahMat);
    kippah.position.set(-headR*0.26,headR*0.56,0);kippah.rotation.z=0.36;kippah.castShadow=true;
    headGroup.add(kippah);
    var kRim=new THREE.Mesh(new THREE.TorusGeometry(headR*0.64,0.006,8,24),whiteMat);
    kRim.position.set(-headR*0.35,headR*0.86,0);kRim.rotation.x=Math.PI/2;kRim.rotation.y=-0.36;
    headGroup.add(kRim);
    [-1,1].forEach(function(sd){ /* natural peyot */
      headGroup.add(curveTube([
        [0.01,0.01,sd*headR*0.85],[0.015,-0.07*hs,sd*headR*0.87],[0.01,-0.13*hs,sd*headR*0.85]
      ],0.011*hs,hairMat,8));
    });
  }else if(cfg.style==="cap"){
    var capMat=new THREE.MeshPhysicalMaterial({
      map:fabricTexture(0xd86b28,0xffffff,"stripes"),roughness:0.78,
      sheen:0.35,sheenColor:new THREE.Color(0xffffff)});
    var capDome=new THREE.Mesh(new THREE.SphereGeometry(headR*1.10,24,14,0,Math.PI*2,0,Math.PI*0.50),capMat);
    capDome.position.set(-headR*0.04,headR*0.18,0);capDome.scale.set(1.05,1.04,0.89);
    capDome.castShadow=true;headGroup.add(capDome);
    headGroup.add(ball(0.014,capMat,-headR*0.04,headR*1.26,0));
    /* realistic curved backwards bill */
    var brim=ball(headR*0.92,capMat,-headR*1.28,headR*0.24,0,1.22,0.12,0.78);
    brim.rotation.z=0.08;headGroup.add(brim);
    headGroup.add(roundedBox(0.022,0.042,headR*1.12,0.008,
      new THREE.MeshStandardMaterial({color:0x22262c,roughness:0.7}),headR*0.94,headR*0.30,0));
  }else if(cfg.style==="bun"){
    headGroup.add(ball(0.068*hs,hairMat,-headR*1.04,headR*0.36,0,0.88,0.92,0.92));
    var glassMat=new THREE.MeshStandardMaterial({color:0x363b42,roughness:0.22,metalness:0.82});
    [-1,1].forEach(function(sd){
      var lens=new THREE.Mesh(new THREE.TorusGeometry(0.026*hs,0.004,8,20),glassMat);
      lens.position.set(headR*0.96,0.010*hs,sd*0.038*hs);lens.rotation.y=Math.PI/2;headGroup.add(lens);
      headGroup.add(tube([headR*0.94,0.020*hs,sd*0.064*hs],[-0.02,0.016*hs,sd*headR*0.86],0.0035,glassMat));
      headGroup.add(ball(0.009,whiteMat,-headR*0.04,-headR*0.26,sd*headR*0.86)); /* pearl earring */
    });
    headGroup.add(tube([headR*0.97,0.016*hs,-0.014*hs],[headR*0.97,0.016*hs,0.014*hs],0.004,glassMat));
  }else{ /* שלמה: sleek, realistic low-profile road cycling helmet */
    var helmetMat=new THREE.MeshPhysicalMaterial({color:0xf2be42,
      roughness:0.22,metalness:0.10,clearcoat:0.92,
      clearcoatRoughness:0.12,envMapIntensity:1.15});
    var epsMat=new THREE.MeshStandardMaterial({color:0x1b1f24,roughness:0.82});
    /* matte-black EPS inner shell rim */
    var epsShell=new THREE.Mesh(
      new THREE.SphereGeometry(headR*1.12,28,16,0,Math.PI*2,0,Math.PI*0.50),epsMat);
    epsShell.position.set(-headR*0.06,headR*0.20,0);epsShell.rotation.z=-0.08;
    epsShell.scale.set(1.18,0.94,0.93);epsShell.castShadow=true;
    headGroup.add(epsShell);
    /* glossy polycarbonate outer shell */
    var helmet=new THREE.Mesh(
      new THREE.SphereGeometry(headR*1.16,32,20,0,Math.PI*2,0,Math.PI*0.44),
      helmetMat);
    helmet.position.set(-headR*0.06,headR*0.24,0);helmet.rotation.z=-0.08;
    helmet.scale.set(1.22,0.92,0.95);helmet.castShadow=true;
    headGroup.add(helmet);
    /* Follow the curved shell so the vents stay above the surface. */
    var ventParts=[];
    [-.73,-.38,0,.38,.73].forEach(function(z){
      [-1,1].forEach(function(side){
        var pts=[];
        for(var k=0;k<=9;k++){
          var a=side*(.22+k*.104),r=Math.sqrt(1-z*z);
          pts.push(new THREE.Vector3(r*Math.sin(a),r*Math.cos(a),z).multiplyScalar(headR*1.16));
        }
        ventParts.push({geo:new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts),
          12,.009*hs,8,false),m:new THREE.Matrix4(),color:0x172132});
      });
    });
    helmet.add(new THREE.Mesh(mergeParts(ventParts),epsMat));
    /* compact rear retention cradle & dial */
    headGroup.add(curveTube([
      [-headR*0.82,headR*0.20,-headR*0.66],[-headR*1.18,headR*0.06,0],
      [-headR*0.82,headR*0.20,headR*0.66]
    ],0.008*hs,epsMat,14));
    var dial=new THREE.Mesh(new THREE.CylinderGeometry(0.017*hs,0.017*hs,0.016,14),epsMat);
    dial.rotation.z=Math.PI/2;dial.position.set(-headR*1.20,headR*0.06,0);
    headGroup.add(dial);
    /* slim Y-straps under ears to chin */
    [-1,1].forEach(function(sd){
      headGroup.add(curveTube([
        [headR*0.22,headR*0.18,sd*headR*0.90],[0.01,-headR*0.34,sd*headR*0.76],
        [headR*0.12,-headR*0.78,sd*0.03]
      ],0.006,epsMat,10));
      headGroup.add(curveTube([
        [-headR*0.68,headR*0.18,sd*headR*0.84],[-0.08,-headR*0.34,sd*headR*0.76],
        [headR*0.12,-headR*0.78,sd*0.03]
      ],0.006,epsMat,10));
    });
  }
  /* ---------- contoured realistic jersey back panel (exact torso Lathe contour, flush & seamless!) ---- */
  {
    var backTex=backPanelTexture(cfg.name,cfg.shirt,accentHex,isCasualRider);
    var backProfile=[
      [0.156,-0.22],[0.149,-0.08],[0.161,0.08],[0.175,0.20],[0.168,0.272]
    ].map(function(pt){return new THREE.Vector2(pt[0],pt[1])});
    var backPanel=new THREE.Mesh(
      new THREE.LatheGeometry(backProfile,24,Math.PI*1.5-0.96,1.92),
      new THREE.MeshPhysicalMaterial({map:backTex,
        normalMap:normalMapFromTex(backTex,0.85,512,true),normalScale:new THREE.Vector2(0.42,0.42),
        roughness:0.80,sheen:0.35,sheenRoughness:0.75,
        sheenColor:new THREE.Color(0xffffff),envMapIntensity:0.36,
        polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1}));
    backPanel.scale.set(xD*1.015,1,zW*1.015);
    backPanel.castShadow=true;backPanel.receiveShadow=true;torsoGroup.add(backPanel);
  }
  if(cfg.style==="bun"){
    /* knitted scarf + subtle pearls */
    var scarfMat=new THREE.MeshPhysicalMaterial({map:fabricTexture(0xa8485e,0xe8d4a8,"stripes"),roughness:0.88,sheen:0.55});
    var scarf=new THREE.Mesh(new THREE.TorusGeometry(0.088,0.030,12,24),scarfMat);
    scarf.position.set(headPos[0]-0.04,headPos[1]-0.18,0);scarf.rotation.x=Math.PI/2;
    scarf.castShadow=true;riderTorso.add(scarf);
    var tail=box(0.025,0.26,0.09,scarfMat,headPos[0]+0.06,headPos[1]-0.36,0.05);
    tail.rotation.z=0.14;riderTorso.add(tail);
  }
  if(cfg.style==="cap"){
    /* sleek dark sunglasses resting on cap */
    var shadeMat=new THREE.MeshPhysicalMaterial({color:0x141a22,roughness:0.08,clearcoat:1.0,envMapIntensity:1.5});
    [-1,1].forEach(function(sd){
      var lens2=ball(0.032,shadeMat,headR*0.86,headR*0.58,sd*0.042*hs,0.42,0.75,1.05);
      headGroup.add(lens2);
    });
    headGroup.add(tube([headR*0.88,headR*0.60,-0.02],[headR*0.88,headR*0.60,0.02],0.005,shadeMat));
  }
  if(cfg.style==="ponytail"||cfg.style==="pigtails"){
    var goldMat=new THREE.MeshStandardMaterial({color:0xe2b84e,roughness:0.25,metalness:0.85});
    [-1,1].forEach(function(sd){
      headGroup.add(ball(0.010,goldMat,-headR*0.04,-headR*0.24,sd*headR*0.86));
    });
  }
  if(cfg.style==="toddler"){
    var paciMat=new THREE.MeshPhysicalMaterial({color:0x5bb8d9,roughness:0.35,clearcoat:0.6});
    headGroup.add(ball(0.024*hs,paciMat,headR*0.95,-0.056*hs,0,0.55,0.85,1.05));
    var ring2=new THREE.Mesh(new THREE.TorusGeometry(0.022*hs,0.006*hs,8,16),paciMat);
    ring2.position.set(headR*1.04,-0.072*hs,0);ring2.rotation.y=Math.PI/2;headGroup.add(ring2);
  }
  riderTorso.add(headGroup);
  } /* end human rider */
  bikeBody.add(riderTorso);

  /* anatomical tapered arms (short-sleeve fabric -> bare bicep skin -> elbow -> forearm -> slender hands) */
  armL1=limb(isTrex?0.04:0.047,isTrex?skinMat:sleeveMat);
  armR1=limb(isTrex?0.04:0.047,isTrex?skinMat:sleeveMat);
  armL2=limb(isTrex?0.032:0.036,cfg.style==="kippah"||cfg.style==="bun"?shirtMat:skinMat);
  armR2=limb(isTrex?0.032:0.036,cfg.style==="kippah"||cfg.style==="bun"?shirtMat:skinMat);
  var elbowMat=isTrex?skinMat:(cfg.style==="kippah"||cfg.style==="bun"?shirtMat:skinMat);
  elbowL=ball(isTrex?0.04:0.038,elbowMat,0,0,0);
  elbowR=ball(isTrex?0.04:0.038,elbowMat,0,0,0);
  var gripping=vehId==="bike"||vehId==="scooter";
  function makeHand(side){
    var h=new THREE.Group();
    var hMat=isTrex?skinMat:(gripping&&!isCasualRider?gloveMat:skinMat);
    var palm=ball(isTrex?0.042:0.036,hMat,0,0,0,1.08,0.68,1.04);
    h.add(palm);
    if(!isTrex&&gripping&&!isCasualRider){
      var cuff2=new THREE.Mesh(new THREE.TorusGeometry(0.031,0.008,8,16),accentSoft);
      cuff2.position.set(-0.042,-0.006,0);cuff2.rotation.y=Math.PI/2;
      h.add(cuff2);
    }
    if(isTrex){
      [-0.024,0.024].forEach(function(zo){
        var claw=new THREE.Mesh(new THREE.ConeGeometry(0.012,0.048,8),whiteMat);
        claw.position.set(0.048,-0.025,zo);claw.rotation.z=-Math.PI/2.4;
        claw.castShadow=true;h.add(claw);
      });
    }else if(gripping){
      /* slender anatomical fingers curled cleanly around the grip */
      var fingerMat=isCasualRider?skinMat:skinMat;
      [-0.027,-0.009,0.009,0.027].forEach(function(zo){
        var finger=new THREE.Mesh(
          new THREE.TorusGeometry(0.028,0.0082,8,16,Math.PI*1.38),fingerMat);
        finger.position.set(0.006,0,zo);
        finger.rotation.z=Math.PI*0.78;
        finger.castShadow=true;h.add(finger);
      });
      h.add(curveTube([
        [-0.022,-0.022,side*0.036],[0.008,-0.036,side*0.022],
        [0.032,-0.018,side*0.004]
      ],0.009,fingerMat,8));
    }else{
      [-0.026,-0.009,0.009,0.026].forEach(function(zo,i){
        h.add(curveTube([
          [0.024,-0.012,zo],[0.056,-0.030-Math.abs(i-1.5)*0.004,zo*1.06],
          [0.078,-0.048,zo*1.08]
        ],0.008,skinMat,8));
      });
      h.add(curveTube([
        [0.008,-0.014,side*0.034],[0.038,-0.030,side*0.054],
        [0.058,-0.040,side*0.062]
      ],0.009,skinMat,8));
    }
    return h;
  }
  handL=makeHand(1);handR=makeHand(-1);
  var longTrousers=cfg.style==="kippah";
  var thighMat=isTrex||cfg.skirt?skinMat:(longTrousers?pantsMat:
    cfg.style==="toddler"?pantsMat:shortsMat);
  var shinMat=isTrex||cfg.skirt&&cfg.style!=="bun"||cfg.style==="toddler"||
    !longTrousers&&cfg.style!=="bun"?skinMat:pantsMat;
  if(cfg.style==="bun")shinMat=pantsMat; /* leggings under the skirt */
  legL1=limb(isTrex?0.135:0.072,thighMat);
  legL2=limb(isTrex?0.085:0.047,shinMat);
  legR1=limb(isTrex?0.135:0.072,thighMat);
  legR2=limb(isTrex?0.085:0.047,shinMat);
  kneeL=ball(isTrex?0.105:0.054,shinMat,0,0,0);
  kneeR=ball(isTrex?0.105:0.054,shinMat,0,0,0);
  calfL=ball(isTrex?0.085:0.048,shinMat,0,0,0,0.82,1.35,0.84);
  calfR=ball(isTrex?0.085:0.048,shinMat,0,0,0,0.82,1.35,0.84);
  [armL1,armL2,armR1,armR2,handL,handR,legL1,legL2,legR1,legR2,
   kneeL,kneeR,calfL,calfR,elbowL,elbowR]
    .forEach(function(m){bikeBody.add(m)});
  /* seamlessly align deltoid sockets with the anatomical torso shoulders */
  var shZ=isTrex?0.20:(isFemale?0.162:0.178);
  var shoulderX=vehId==="bike"?riderHip[0]+0.27:(vehId==="scooter"?riderHip[0]+0.09:riderHip[0]+0.04);
  var shoulderY=vehId==="bike"?riderHip[1]+0.50:riderHip[1]+0.53;
  [-1,1].forEach(function(sd){
    var deltoid=ball(isTrex?0.064:0.056,isTrex?skinMat:shirtMat,
      shoulderX,shoulderY,sd*shZ,0.95,1.06,0.90);
    deltoid.receiveShadow=true;bikeBody.add(deltoid);
  });
  if(vehId==="bike"){
    setArm(armL1,armL2,handL,[shoulderX,shoulderY,shZ],[0.485,1.165,0.335],elbowL);
    setArm(armR1,armR2,handR,[shoulderX,shoulderY,-shZ],[0.485,1.165,-0.335],elbowR);
  }else if(vehId==="scooter"){
    setArm(armL1,armL2,handL,[shoulderX,shoulderY,shZ],[0.55,1.12,0.325],elbowL);
    setArm(armR1,armR2,handR,[shoulderX,shoulderY,-shZ],[0.55,1.12,-0.325],elbowR);
  }

  /* feet: realistic athletic sneakers, dinosaur feet, or roller boots */
  function makeFoot(){
    var g=new THREE.Group();
    if(vehId==="roller"){
      g.add(roundedBox(0.32,0.050,0.125,0.022,whiteMat,0.02,0.105,0));
      var bootUpper=ball(0.12,accentMat,0.015,0.17,0,1.26,0.60,0.52);
      g.add(bootUpper);
      var bootToe=ball(0.068,whiteMat,0.16,0.15,0,1.05,0.64,0.85);
      g.add(bootToe);
      g.add(roundedBox(0.15,0.22,0.125,0.048,accentMat,-0.065,0.29,0));
      g.add(roundedBox(0.09,0.18,0.105,0.035,whiteMat,0.015,0.29,0));
      [0.20,0.26,0.32,0.37].forEach(function(ly){
        g.add(tube([0.05,ly,-0.048],[0.068,ly+0.016,0.048],0.007,whiteMat));
        g.add(tube([0.05,ly,0.048],[0.068,ly+0.016,-0.048],0.007,whiteMat));
      });
      [0.26,0.37].forEach(function(by){
        g.add(roundedBox(0.18,0.040,0.142,0.016,darkMat,-0.042,by,0));
        g.add(roundedBox(0.048,0.052,0.030,0.010,chromeMat,0.06,by,0.070));
      });
      g.add(roundedBox(0.34,0.028,0.050,0.012,chromeMat,0.02,0.082,0));
      g.add(roundedBox(0.065,0.08,0.08,0.022,rubberMat,-0.19,0.07,0));
      [-0.12,-0.04,0.04,0.12].forEach(function(x){
        var wg=new THREE.Group();wg.position.set(x,0.042,0);
        var geo=new THREE.CylinderGeometry(0.042,0.042,0.036,20);
        geo.rotateX(Math.PI/2);
        var w=new THREE.Mesh(geo,new THREE.MeshPhysicalMaterial({
          color:0xf2b544,roughness:0.34,clearcoat:0.55,
          envMapIntensity:0.65}));
        w.castShadow=true;wg.add(w);
        [-0.020,0.020].forEach(function(zo){
          var ring=new THREE.Mesh(
            new THREE.TorusGeometry(0.026,0.0045,6,18),whiteMat);
          ring.position.z=zo;wg.add(ring);
        });
        var hubGeo=new THREE.CylinderGeometry(0.014,0.014,0.048,12);
        hubGeo.rotateX(Math.PI/2);
        wg.add(new THREE.Mesh(hubGeo,steelMat));
        wg.userData.r=0.042;g.add(wg);wheels.push(wg);
      });
    }else if(isTrex){
      g.add(ball(0.11,skinMat,0.03,0.06,0,1.5,0.55,1.05));
      g.add(ball(0.07,skinMat,-0.1,0.09,0,1,0.9,0.95));
      [-0.075,0,0.075].forEach(function(zo){
        g.add(ball(0.045,skinMat,0.19,0.045,zo,1.25,0.7,0.9));
        var claw2=new THREE.Mesh(new THREE.ConeGeometry(0.02,0.07,8),whiteMat);
        claw2.position.set(0.27,0.04,zo);claw2.rotation.z=-Math.PI/2.2;
        claw2.castShadow=true;g.add(claw2);
      });
    }else{
      /* sleek, true-scale athletic sneaker / cycling shoe */
      g.add(roundedBox(0.255,0.026,0.105,0.012,whiteMat,0.035,0.018,0)); /* EVA midsole */
      g.add(roundedBox(0.250,0.012,0.102,0.005,darkMat,0.035,0.003,0)); /* rubber tread */
      var upper=ball(0.105,shoeMat,0.015,0.068,0,1.22,0.52,0.48);
      g.add(upper);
      var toe=ball(0.054,whiteMat,0.132,0.054,0,1.06,0.56,0.82);
      g.add(toe);
      g.add(roundedBox(0.068,0.095,0.096,0.026,shoeMat,-0.082,0.076,0)); /* heel counter */
      /* low-cut realistic athletic sock */
      var sock=new THREE.Mesh(new THREE.CylinderGeometry(0.040,0.045,0.11,14),whiteMat);
      sock.position.set(-0.060,0.145,0);sock.castShadow=true;g.add(sock);
      for(var li2=0;li2<3;li2++){
        g.add(tube([-0.005+li2*0.036,0.112,-0.034],
          [0.018+li2*0.036,0.112,0.034],0.0055,whiteMat));
        g.add(tube([-0.005+li2*0.036,0.112,0.034],
          [0.018+li2*0.036,0.112,-0.034],0.0055,whiteMat));
      }
    }
    bikeBody.add(g);return g;
  }
  shoeL=makeFoot();shoeR=makeFoot();

  bikeBody.scale.setScalar(cfg.scale);
  /* HUD labels follow the local player's vehicle */
  if(updateHud){
  var pedalBtn=$("tPedal");
  if(pedalBtn)pedalBtn.innerHTML="<span class='ic'>"+veh.emoji+"</span>"+veh.pedalLabel;

  }
  return {body:bikeBody,wheels:wheels,crank:crank,
    legL1:legL1,legL2:legL2,legR1:legR1,legR2:legR2,
    armL1:armL1,armL2:armL2,armR1:armR1,armR2:armR2,
    handL:handL,handR:handR,kneeL:kneeL,kneeR:kneeR,
    calfL:calfL,calfR:calfR,elbowL:elbowL,elbowR:elbowR,
    riderTorso:riderTorso,riderHead:riderHead,
    shoeL:shoeL,shoeR:shoeR,riderHip:riderHip.slice()};
}
var localRiderRefs=null;
function syncHeadlightMount(){
  if(!headlightRig)return;
  var sc=(CHARACTERS[selCharacter]||CHARACTERS.boy).scale||1;
  if(selVehicle==="bike"||selVehicle==="ebike"){
    headlightRig.setMount({x:0.595*sc,y:0.955*sc,z:0,flareScale:0.42*sc,showCone:true});
  }else if(selVehicle==="scooter"||selVehicle==="escooter"){
    headlightRig.setMount({x:0.575*sc,y:0.68*sc,z:0,flareScale:0.36*sc,showCone:true});
  }else if(selVehicle==="skateboard"){
    headlightRig.setMount({x:0.48*sc,y:0.21*sc,z:0,flareScale:0.20*sc,showCone:false});
  }else{
    headlightRig.setMount({x:0.20*sc,y:1.28*sc,z:0,flareScale:0,showCone:false});
  }
}
function buildPlayer(){
  localRiderRefs=buildRiderInto(selCharacter,selVehicle,true);
  syncHeadlightMount();
  return localRiderRefs;
}
function swapRiderGlobals(refs,body){
  var saved={bikeBody:bikeBody,wheels:wheels,crank:crank,
    legL1:legL1,legL2:legL2,legR1:legR1,legR2:legR2,
    armL1:armL1,armL2:armL2,armR1:armR1,armR2:armR2,
    handL:handL,handR:handR,kneeL:kneeL,kneeR:kneeR,
    calfL:calfL,calfR:calfR,elbowL:elbowL,elbowR:elbowR,
    riderTorso:riderTorso,riderHead:riderHead,
    shoeL:shoeL,shoeR:shoeR,riderHip:riderHip};
  if(refs){
    bikeBody=body||refs.body;wheels=refs.wheels;crank=refs.crank;
    legL1=refs.legL1;legL2=refs.legL2;legR1=refs.legR1;legR2=refs.legR2;
    armL1=refs.armL1;armL2=refs.armL2;armR1=refs.armR1;armR2=refs.armR2;
    handL=refs.handL;handR=refs.handR;kneeL=refs.kneeL;kneeR=refs.kneeR;
    calfL=refs.calfL;calfR=refs.calfR;elbowL=refs.elbowL;elbowR=refs.elbowR;
    riderTorso=refs.riderTorso;riderHead=refs.riderHead;
    shoeL=refs.shoeL;shoeR=refs.shoeR;riderHip=refs.riderHip;
  }else if(body){bikeBody=body}
  return saved;
}
function restoreRiderGlobals(saved){
  bikeBody=saved.bikeBody;wheels=saved.wheels;crank=saved.crank;
  legL1=saved.legL1;legL2=saved.legL2;legR1=saved.legR1;legR2=saved.legR2;
  armL1=saved.armL1;armL2=saved.armL2;armR1=saved.armR1;armR2=saved.armR2;
  handL=saved.handL;handR=saved.handR;kneeL=saved.kneeL;kneeR=saved.kneeR;
  calfL=saved.calfL;calfR=saved.calfR;elbowL=saved.elbowL;elbowR=saved.elbowR;
  riderTorso=saved.riderTorso;riderHead=saved.riderHead;
  shoeL=saved.shoeL;shoeR=saved.shoeR;riderHip=saved.riderHip;
}
function buildRemoteRider(charId,vehId){
  var group=new THREE.Group(),body=new THREE.Group();
  group.add(body);
  var saved=swapRiderGlobals(null,body);
  var refs;
  try{refs=buildRiderInto(charId,vehId,false)}
  finally{restoreRiderGlobals(saved)}
  group.add(riderShade());
  refs.group=group;
  return refs;
}
function disposeRiderRefs(refs){
  if(!refs)return;
  disposeModelTree(refs.group||refs.body);
  if(refs.group&&refs.group.parent)refs.group.parent.remove(refs.group);
}
bike.add(bikeBody);
headlightRig=createHeadlightRig();
bike.add(headlightRig.group);
scene.add(bike);
selectStage=createSelectStage();
var showroom=createShowroom(root.querySelector(".heroImg"));
showroom.scene.add(selectStage.group);
var reducedMotion=window.matchMedia("(prefers-reduced-motion: reduce)");
particleFX=createParticleSystem();
scene.add(particleFX.group);
buildPlayer();

function animateRiderInner(pedalAngle,speed,lean,vehId,airY,airVy,dt){
  if(vehId==="ebike")vehId="bike"; /* pedals like a bike; escooter has its own branch */
  var wdt=dt>0?dt:0.016;
  wheels.forEach(function(w){w.rotation.z-=speed*wdt/(w.userData.r||0.36)});
  if(crank)crank.rotation.z=-pedalAngle;
  var hip=riderHip,now=performance.now();
  var bob=Math.abs(Math.sin(pedalAngle))*0.03*Math.min(1,Math.abs(speed)/6);
  riderTorso.position.y=hip[1]+bob;
  function leg(thigh,shin,foot,hx,hz,kneeLift,kneeSide){
    var mx=(hx+foot[0])/2+(kneeLift||0.16),my=(hip[1]+foot[1])/2+0.08;
    var mz=(hz+foot[2])/2+(kneeSide||0);
    setTube(thigh,[hx,hip[1]-0.02,hz],[mx,my,mz]);
    setTube(shin,[mx,my,mz],foot);
    var knee=thigh===legL1?kneeL:kneeR;
    if(knee)knee.position.set(mx,my,mz);
    var calf=thigh===legL1?calfL:calfR;
    if(calf){
      calf.position.set(mx+(foot[0]-mx)*0.30-0.035,
        my+(foot[1]-my)*0.30,mz+(foot[2]-mz)*0.30);
      calf.rotation.z=Math.atan2(foot[0]-mx,my-foot[1]);
    }
  }
  if(vehId==="bike"){
    var bb=[-0.04,0.43];
    [0.13,-0.13].forEach(function(side,i){
      var phase=pedalAngle+(i?Math.PI:0);
      var foot=[bb[0]+Math.cos(phase)*0.19,bb[1]+Math.sin(phase)*0.19,
        side>0?0.15:-0.15];
      leg(i?legR1:legL1,i?legR2:legL2,foot,-0.3,side,0.16,0);
      var shoe=i?shoeR:shoeL;
      shoe.position.set(foot[0]-0.03,foot[1]+0.015,foot[2]);
      shoe.rotation.y=0;
      shoe.rotation.z=-0.10+Math.sin(phase)*0.16;
    });
  }else if(vehId==="escooter"){
    /* electric: both feet planted on the deck, no pushing */
    var eFootL=[0.14,0.23,0.045],eFootR=[-0.20,0.23,-0.045];
    leg(legL1,legL2,eFootL,hip[0],0.09,0.14,0);
    leg(legR1,legR2,eFootR,hip[0],-0.09,0.1,0);
    shoeL.position.set(eFootL[0],eFootL[1]-0.03,eFootL[2]);shoeL.rotation.y=0;
    shoeR.position.set(eFootR[0],eFootR[1]-0.03,eFootR[2]);shoeR.rotation.y=0;
  }else if(vehId==="scooter"){
    var footL=[0.0,0.23,0.05];
    leg(legL1,legL2,footL,hip[0],0.09,0.14,0);
    shoeL.position.set(footL[0],footL[1]-0.03,footL[2]);shoeL.rotation.y=0;
    var push=0.5+0.5*Math.sin(pedalAngle);
    var footR=[-0.05-push*0.55,0.1+Math.max(0,Math.cos(pedalAngle))*0.34,-0.22];
    leg(legR1,legR2,footR,hip[0],-0.09,0.1,0);
    shoeR.position.set(footR[0],footR[1]-0.03,footR[2]);shoeR.rotation.y=0;
  }else if(vehId==="skateboard"){
    var footA=[-0.27,0.2,0.02],footB=[0.27,0.2,-0.02];
    var pulse=Math.max(0,Math.sin(pedalAngle)-0.45)/0.55; /* push stroke */
    footB=[footB[0]-pulse*0.55,footB[1]-pulse*0.13,footB[2]-pulse*0.34];
    leg(legL1,legL2,footA,hip[0]-0.09,0,0.02,0.17);
    leg(legR1,legR2,footB,hip[0]+0.09,0,0.02,0.17);
    shoeL.position.set(footA[0],footA[1]-0.03,footA[2]);shoeL.rotation.y=Math.PI/2;
    shoeR.position.set(footB[0],footB[1]-0.03,footB[2]);shoeR.rotation.y=pulse>0.3?0:Math.PI/2;
    var sway=Math.sin(now*0.004)*0.1*Math.min(1,Math.abs(speed)/5+0.3);
    setArm(armL1,armL2,handL,[-0.2,hip[1]+0.52,0],[-0.62,hip[1]+0.34+sway,0.1],elbowL);
    setArm(armR1,armR2,handR,[0.2,hip[1]+0.52,0],[0.62,hip[1]+0.34-sway,0.1],elbowR);
  }else{ /* roller */
    [0.15,-0.15].forEach(function(side,i){
      var phase=pedalAngle+(i?Math.PI:0);
      var foot=[Math.sin(phase)*0.44,0.02+Math.max(0,Math.cos(phase))*0.09,side];
      leg(i?legR1:legL1,i?legR2:legL2,[foot[0],foot[1]+0.3,foot[2]],hip[0],side*0.7,0.18,0);
      var shoe=i?shoeR:shoeL;
      shoe.position.set(foot[0],foot[1],foot[2]);
      shoe.rotation.y=Math.cos(phase)*0.18*(i?-1:1);
      var swing=-Math.sin(phase)*0.38;
      setArm(i?armR1:armL1,i?armR2:armL2,i?handR:handL,
        [0.05,hip[1]+0.54,side*1.35],[0.05+swing,hip[1]-0.02,side*2.2],
        i?elbowR:elbowL);
    });
  }
  bikeBody.rotation.x=lean;
  /* life: torso sway + head bob with the pedalling, pitch in the air */
  var effort=Math.min(1,Math.abs(speed)/7);
  riderTorso.rotation.x=lean*0.35;
  riderTorso.rotation.z=Math.sin(pedalAngle*2)*0.035*effort;
  if(riderHead){
    riderHead.rotation.z=Math.sin(pedalAngle*2+0.6)*0.05*effort;
    riderHead.rotation.x=lean*0.3;
  }
  var airPitch=(airY>0.12)?clamp(airVy*0.022,-0.2,0.28):0;
  bikeBody.rotation.z=lerp(bikeBody.rotation.z||0,airPitch,0.35);
}



function animateRider(pedalAngle,speed,lean,dt){
  animateRiderInner(pedalAngle,speed,lean,selVehicle,
    typeof player!=="undefined"?player.y-player.ground:0,
    typeof player!=="undefined"?player.vy:0,dt);
}
function animateRemoteRider(refs,vehId,pedalAngle,speed,lean,airY,dt){
  var saved=swapRiderGlobals(refs);
  try{animateRiderInner(pedalAngle,speed,lean,vehId,airY||0,0,dt)}
  finally{restoreRiderGlobals(saved)}
}

/* ================= living city: pedestrians & traffic =================
   Pedestrians walk the sidewalks and paths, cars drive the roads, all
   following the real OSM street graph: agents travel along street
   segments, keep a lateral offset (sidewalk edge for people, right-hand
   lane for cars), choose a turn at every intersection, and spawn /
   despawn in a ring around the player so the city feels alive anywhere
   without simulating all of Arad. Models are merged-geometry builds
   (one mesh per body part) with shared materials, so dozens of detailed
   characters stay cheap on a phone.
   Remote players (live presence, see presenceSnapshot) are rider
   models driven by server snapshots instead of this graph. */
function PartBuilder(){this.geos=[];this.cols=[]}
PartBuilder.prototype.add=function(geo,color,x,y,z,rx,ry,rz,sx,sy,sz){
  var m=new THREE.Matrix4().compose(
    new THREE.Vector3(x||0,y||0,z||0),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx||0,ry||0,rz||0)),
    new THREE.Vector3(sx==null?1:sx,sy==null?1:sy,sz==null?1:sz));
  geo.applyMatrix4(m);
  this.geos.push(geo);this.cols.push(new THREE.Color(color));
  return this;
};
PartBuilder.prototype.ball=function(r,color,x,y,z,sx,sy,sz){
  return this.add(new THREE.SphereGeometry(r,18,14),color,x,y,z,0,0,0,sx,sy,sz);
};
PartBuilder.prototype.box=function(w,h,d,color,x,y,z,rx,ry,rz){
  return this.add(new THREE.BoxGeometry(w,h,d),color,x,y,z,rx,ry,rz);
};
PartBuilder.prototype.cyl=function(r1,r2,h,color,x,y,z,rx,ry,rz,sx,sy,sz){
  return this.add(new THREE.CylinderGeometry(r1,r2,h,18),color,x,y,z,rx,ry,rz,sx,sy,sz);
};
PartBuilder.prototype.capsule=function(r,len,color,x,y,z,rx,ry,rz){
  return this.add(new THREE.CapsuleGeometry(r,len,5,14),color,x,y,z,rx,ry,rz);
};
PartBuilder.prototype.torus=function(r,tube,color,x,y,z,rx,ry,rz){
  return this.add(new THREE.TorusGeometry(r,tube,10,24),color,x,y,z,rx,ry,rz);
};
PartBuilder.prototype.tube=function(a,b,r,color){
  var A=new THREE.Vector3(a[0],a[1],a[2]),Bp=new THREE.Vector3(b[0],b[1],b[2]);
  var dir=new THREE.Vector3().subVectors(Bp,A),len=dir.length()||0.001;
  var geo=new THREE.CylinderGeometry(r,r,len,10);
  var m=new THREE.Matrix4().compose(
    A.clone().addScaledVector(dir,0.5),
    new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),dir.normalize()),
    new THREE.Vector3(1,1,1));
  geo.applyMatrix4(m);
  this.geos.push(geo);this.cols.push(new THREE.Color(color));
  return this;
};
PartBuilder.prototype.build=function(mat){
  var total=0,parts=[];
  for(var i=0;i<this.geos.length;i++){
    var g=this.geos[i].index?this.geos[i].toNonIndexed():this.geos[i];
    parts.push(g);total+=g.attributes.position.count;
  }
  var pos=new Float32Array(total*3),nor=new Float32Array(total*3),
      col=new Float32Array(total*3),uv=new Float32Array(total*2);
  var off=0;
  for(var j=0;j<parts.length;j++){
    var p=parts[j],n=p.attributes.position.count,c=this.cols[j];
    pos.set(p.attributes.position.array,off*3);
    nor.set(p.attributes.normal.array,off*3);
    if(p.attributes.uv)uv.set(p.attributes.uv.array,off*2);
    for(var k=0;k<n;k++){col[(off+k)*3]=c.r;col[(off+k)*3+1]=c.g;col[(off+k)*3+2]=c.b}
    off+=n;p.dispose();
  }
  var geo=new THREE.BufferGeometry();
  geo.setAttribute("position",new THREE.BufferAttribute(pos,3));
  geo.setAttribute("normal",new THREE.BufferAttribute(nor,3));
  geo.setAttribute("color",new THREE.BufferAttribute(col,3));
  geo.setAttribute("uv",new THREE.BufferAttribute(uv,2));
  var mesh=new THREE.Mesh(geo,mat);
  mesh.castShadow=true;mesh.receiveShadow=true;
  return mesh;
};
var pedClothTex=kitTexture(function(g,w,h){
  g.fillStyle="#ededeb";g.fillRect(0,0,w,h);
  drawClothFolds(g,w,h,6133);
},512,512);
var pedClothMat=new THREE.MeshPhysicalMaterial({vertexColors:true,map:pedClothTex,
  normalMap:normalMapFromTex(pedClothTex,1.0,512),normalScale:new THREE.Vector2(0.42,0.42),
  roughness:0.86,metalness:0,sheen:0.30,sheenRoughness:0.78,
  sheenColor:new THREE.Color(0xffffff),envMapIntensity:0.34});
var pedSkinMat=new THREE.MeshPhysicalMaterial({vertexColors:true,
  normalMap:normalMapFromTex(skinBumpTexture(),0.7,256),normalScale:new THREE.Vector2(0.22,0.22),
  roughness:0.50,metalness:0,sheen:0.26,sheenRoughness:0.65,
  sheenColor:new THREE.Color(0xffd2b4),envMapIntensity:0.44});
var pedHairMat=new THREE.MeshPhysicalMaterial({vertexColors:true,map:hairStreakTexture(),
  normalMap:normalMapFromTex(hairStreakTexture(),1.2,512),normalScale:new THREE.Vector2(0.38,0.38),
  roughness:0.44,metalness:0.03,sheen:0.62,sheenRoughness:0.48,
  sheenColor:new THREE.Color(0xffe8cc),envMapIntensity:0.48});
var agentMat=pedClothMat;
var carMat=new THREE.MeshPhysicalMaterial({vertexColors:true,roughness:0.20,metalness:0.24,clearcoat:0.95,clearcoatRoughness:0.08,envMapIntensity:1.15});
var carGlassMat=new THREE.MeshPhysicalMaterial({vertexColors:true,roughness:0.05,metalness:0.12,clearcoat:1.0,clearcoatRoughness:0.04,envMapIntensity:1.65});
var carTrimMat=new THREE.MeshStandardMaterial({vertexColors:true,roughness:0.78,metalness:0.10,envMapIntensity:0.45});
var carChromeMat=new THREE.MeshStandardMaterial({vertexColors:true,roughness:0.14,metalness:0.90,envMapIntensity:1.35});
var lightMat=new THREE.MeshBasicMaterial({vertexColors:true,color:new THREE.Color(1.38,1.34,1.18),toneMapped:false});
var shadeTexMemo=null;
function shadeTexture(){
  if(shadeTexMemo)return shadeTexMemo;
  var c=document.createElement("canvas");c.width=c.height=512;
  var g=c.getContext("2d");g.scale(2,2);
  var gr=g.createRadialGradient(128,128,10,128,128,126);
  gr.addColorStop(0,"rgba(24,18,10,0.85)");
  gr.addColorStop(0.55,"rgba(24,18,10,0.45)");
  gr.addColorStop(1,"rgba(24,18,10,0)");
  g.fillStyle=gr;g.fillRect(0,0,256,256);
  var st=new THREE.CanvasTexture(c);st.colorSpace=THREE.SRGBColorSpace;
  shadeTexMemo=sharpTexture(st);
  return shadeTexMemo;
}
var shadeMat=new THREE.MeshBasicMaterial({map:shadeTexture(),
  transparent:true,opacity:0.42,depthWrite:false});
function shadeDisc(r,sx,sz){
  var m=new THREE.Mesh(new THREE.PlaneGeometry(r*2,r*2),shadeMat);
  m.rotation.x=-Math.PI/2;m.position.y=0.148;m.renderOrder=2;
  m.scale.set(sx||1,sz||1,1);m.visible=false;
  return m;
}
/* rider-shaped soft contact shade: two wheel lines, frame, body and
   head ovals, blurred like the reference photo's ground shadow */
var riderShadeTexMemo=null;
function riderShadeTexture(){
  if(riderShadeTexMemo)return riderShadeTexMemo;
  var c=document.createElement("canvas");c.width=1024;c.height=576;
  var g=c.getContext("2d");g.scale(2,2);
  g.fillStyle="rgba(18,14,8,0.96)";
  g.shadowColor="rgba(18,14,8,0.96)";g.shadowBlur=20;
  function softOval(x,y,rx,ry,rot){
    for(var i=0;i<3;i++){
      g.beginPath();g.ellipse(x,y,rx,ry,rot||0,0,7);g.fill();
    }
  }
  softOval(120,152,112,22,0);          /* rear wheel */
  softOval(392,152,112,22,0);          /* front wheel */
  softOval(256,150,160,17,0);          /* frame line */
  softOval(215,126,98,54,-0.25);       /* torso + hips */
  softOval(302,110,64,36,-0.5);        /* arms to the bar */
  softOval(270,82,40,36,0);            /* head */
  softOval(190,172,60,28,0.5);         /* pedalling legs */
  softOval(118,126,74,42,0);           /* delivery case */
  var rt=new THREE.CanvasTexture(c);rt.colorSpace=THREE.SRGBColorSpace;
  riderShadeTexMemo=sharpTexture(rt);
  return riderShadeTexMemo;
}
function riderShade(){
  var geo=new THREE.PlaneGeometry(3.55,1.95);
  geo.rotateX(-Math.PI/2);
  var m=new THREE.Mesh(geo,new THREE.MeshBasicMaterial({
    map:riderShadeTexture(),transparent:true,opacity:0.72,
    depthWrite:false}));
  m.position.y=0.152;m.renderOrder=3;
  return m;
}
function pickOf(arr){return arr[Math.floor(rnd()*arr.length)]}
var SKIN_TONES=[0xefc29d,0xe4b08a,0xd49b74,0xc4875e,0xb27650,0x996544,0x7c5035];
var HAIR_COLS=[0x18130f,0x261b14,0x3c2b1e,0x583c26,0x7d5f3e,0xa8a8ae,0xd0d0d4];
var SHIRT_COLS=[0xeeebe2,0x9ea3a8,0x283a52,0x556248,0xb5664c,0x4e6c88,0x2f343a,0xd4c5aa,0x7d3642,0x688272,0x566474,0xc69648];
var PANTS_COLS=[0x2a384c,0x4c627c,0x25282e,0x9b8c72,0x495240,0x5e6268,0x483c32];
var DRESS_COLS=[0xb85e6c,0x2e646e,0x786c92,0x263854,0x5a6c4e,0xe4dcc8,0xb05e48,0x4e7092];

/* ---- realistic pedestrian builder. kind: man|woman|haredi|boy|girl|teen|elderly
   Forward is +x, width is +/-z. True 7.5-head human proportions, sculpted
   anatomical torsos/limbs/faces, and split PBR cloth/skin/hair materials. */
function makeTaperedGeo(rTop,rMid,rBot,len){
  var h=len/2;
  var pts=[
    [0.006,h],[rTop*0.82,h*0.92],[rTop,h*0.65],[rMid,0],
    [rBot*1.04,-h*0.65],[rBot*0.82,-h*0.92],[0.006,-h]
  ].map(function(p){return new THREE.Vector2(p[0],p[1])});
  return new THREE.LatheGeometry(pts,14);
}
function makeTorsoGeo(woman){
  var pts=woman?[
    [0.01,-0.04],[0.145,0.0],[0.132,0.12],[0.118,0.22],
    [0.142,0.36],[0.148,0.47],[0.115,0.54],[0.056,0.58],[0.01,0.59]
  ]:[
    [0.01,-0.04],[0.142,0.0],[0.138,0.14],[0.146,0.26],
    [0.162,0.40],[0.164,0.50],[0.122,0.56],[0.062,0.60],[0.01,0.61]
  ];
  return new THREE.LatheGeometry(pts.map(function(p){return new THREE.Vector2(p[0],p[1])}),20);
}
function buildPedestrian(kind){
  var child=(kind==="boy"||kind==="girl");
  var scale=child?0.68+rnd()*0.12:(kind==="teen"?0.92+rnd()*0.07:0.95+rnd()*0.09);
  var headF=child?1.12:1.0,headR=0.106*headF;
  var skin=pickOf(SKIN_TONES),hair=pickOf(HAIR_COLS);
  var shirt=pickOf(SHIRT_COLS),accent=pickOf(SHIRT_COLS),pants=pickOf(PANTS_COLS);
  var dress=pickOf(DRESS_COLS);
  var haredi=kind==="haredi",woman=kind==="woman"||kind==="elderly"||kind==="girl";
  var skirted=(kind==="woman"&&rnd()<0.52)||kind==="elderly"||(kind==="girl"&&rnd()<0.55);
  var longSleeve=haredi||kind==="elderly"||rnd()<0.38;
  var shoeC=haredi?0x181a1f:pickOf([0xece9e2,0x2e333c,0x584638,0x3a4a5e,0x8a483c,0x22262c]);
  var legSkin=skirted||child;
  var hipH=0.92;
  var xD=woman?0.62:0.68,zW=woman?0.98:1.12;
  var shZ=woman?0.165:0.190;
  var group=new THREE.Group();
  var hips=new THREE.Group();hips.position.y=hipH;group.add(hips);

  /* anatomical sculpted torso (cloth + skin neck/collar) */
  var tb=new PartBuilder(),tbAcc=new PartBuilder();
  var torsoC=haredi?0x181a20:(skirted?dress:shirt);
  tb.ball(0.155,haredi?0x181a20:(skirted?dress:pants),0,-0.01,0,xD*1.08,0.68,zW*0.96);
  if(haredi){
    /* tailored black wool coat over crisp white dress shirt */
    tb.add(makeTorsoGeo(false),0x181a20,0,-0.02,0,0,0,0,xD*1.06,1.02,zW*1.04);
    tb.cyl(0.155,0.205,0.44,0x14161b,0,-0.22,0,0,0,0,xD*1.12,1,zW*1.02); /* tailored coat tail */
    tb.box(0.025,0.28,0.10,0xf4f1e8,0.102,0.42,0); /* white shirt V */
    [-1,1].forEach(function(sd){ /* structured jacket lapels */
      tb.box(0.022,0.26,0.048,0x1f222a,0.106,0.41,sd*0.056,0,0,sd*0.18);
    });
    tb.ball(0.12,0x181a20,0,0.52,0,0.68,0.44,1.52); /* structured shoulders */
    [-1,1].forEach(function(sd){ /* delicate tzitzit */
      for(var i=0;i<3;i++)
        tb.tube([0.05,-0.08,sd*0.155],[0.06,-0.34,sd*(0.145+i*0.018)],0.0045,0xf4f1e8);
    });
  }else{
    tb.add(makeTorsoGeo(woman),torsoC,0,-0.02,0,0,0,0,xD,1,zW);
    tb.ball(0.115,torsoC,0,0.51,0,xD*0.95,0.42,zW*1.36); /* natural shoulder girdle */
    tb.torus(0.062,0.015,torsoC,0.006,0.575,0,Math.PI/2,0,0); /* clean crewneck collar */
    if(skirted){
      var skirtLen=kind==="elderly"?0.76:0.56;
      tb.cyl(0.148,0.245,skirtLen,dress,0,-skirtLen/2+0.04,0,0,0,0,xD*1.12,1,zW*1.04);
    }else{
      tbAcc.torus(0.146,0.016,0x36281e,0,0.02,0,Math.PI/2,0,0); /* leather belt */
      tbAcc.box(0.018,0.032,0.046,0xc8a44e,0.102,0.02,0); /* buckle */
    }
    if(kind==="teen"){
      tb.ball(0.09,torsoC,-0.10,0.52,0,0.68,0.72,1.15); /* relaxed hoodie hood */
      [-1,1].forEach(function(sd){tb.tube([0.10,0.50,sd*0.032],[0.115,0.36,sd*0.038],0.006,0xf0ede6)});
    }
    if(child){ /* slim, realistic school backpack */
      var packC=pickOf(SHIRT_COLS);
      tbAcc.box(0.12,0.34,0.25,packC,-0.155,0.26,0);
      tbAcc.box(0.04,0.16,0.21,accent,-0.225,0.18,0);
      [-1,1].forEach(function(sd){
        tbAcc.tube([-0.10,0.46,sd*0.10],[0.07,0.48,sd*0.11],0.018,packC);
        tbAcc.tube([0.07,0.48,sd*0.11],[0.09,0.12,sd*0.105],0.016,packC);
      });
    }
    if(kind==="elderly")tb.ball(0.145,accent,-0.02,0.48,0,xD*1.08,0.48,zW*1.32); /* soft cardigan shawl */
  }
  hips.add(tb.build(pedClothMat));
  if(tbAcc.geos.length)hips.add(tbAcc.build(pedHairMat));

  /* realistic sculpted head (skin + hair/accessories split by PBR material) */
  var head=new THREE.Group();head.position.set(0.015,0.66,0);hips.add(head);
  var hbs=new PartBuilder(),hbh=new PartBuilder();
  hbs.cyl(0.042,0.052,0.13,skin,-0.006,-0.11,0); /* slender anatomical neck */
  hbs.ball(headR,skin,-headR*0.04,headR*0.08,0,1.04,1.06,0.85); /* cranium */
  hbs.ball(headR*0.64,skin,headR*0.24,-headR*0.44,0,0.92,0.78,0.72); /* jaw */
  hbs.ball(headR*0.35,skin,headR*0.50,-headR*0.70,0,0.82,0.62,0.64); /* chin */
  hbs.ball(headR*0.56,skin,headR*0.36,headR*0.34,0,0.86,0.66,0.86); /* brow */
  var iris=pickOf([0x3d2616,0x2a1a10,0x466680,0x3a5438]);
  var skinDark=new THREE.Color(skin).multiplyScalar(0.84).getHex();
  var lipC=new THREE.Color(skin).lerp(new THREE.Color(0x984c44),0.46).getHex();
  var browC=haredi?0x261d16:hair;
  [-1,1].forEach(function(sd){
    hbs.ball(headR*0.22,skin,-headR*0.04,-headR*0.04,sd*headR*0.84,0.46,0.84,0.32); /* ear */
    hbs.ball(0.018*headF,skinDark,headR*0.82,0.012*headF,sd*0.034*headF,0.45,0.76,1.02); /* eye socket */
    hbh.ball(0.013*headF,0xf0ede6,headR*0.885,0.010*headF,sd*0.034*headF,0.52,0.74,1.02); /* sclera */
    hbh.ball(0.008*headF,iris,headR*0.935,0.010*headF,sd*0.034*headF,0.48,0.92,0.96); /* iris */
    hbh.ball(0.004*headF,0x100c08,headR*0.955,0.010*headF,sd*0.034*headF,0.50,0.92,0.95); /* pupil */
    hbh.box(0.010,0.008,0.034*headF,browC,headR*0.89,0.038*headF,sd*0.035*headF,sd*0.14,0,0); /* brow */
  });
  hbs.tube([headR*0.90,0.022*headF,0],[headR*1.02,-0.022*headF,0],0.010*headF,skin); /* nose bridge */
  hbs.ball(0.013*headF,skin,headR*1.01,-0.024*headF,0,0.90,0.76,0.86); /* nose tip */
  hbs.box(0.012,0.009,0.042*headF,lipC,headR*0.90,-0.056*headF,0); /* natural lips */
  /* hair / headwear by kind */
  if(haredi){
    var beardC=rnd()<0.38?0x8a8a90:0x221912;
    hbh.capsule(0.058,0.22,beardC,0.065,-0.22,0,0,0,0.08);
    hbh.ball(0.072,beardC,0.055,-0.10,0,0.90,0.95,0.86);
    hbh.ball(0.032,beardC,headR*0.86,-0.052,0,0.65,0.45,1.4);
    [-1,1].forEach(function(sd){
      hbh.tube([0.01,0.01,sd*headR*0.85],[0.02,-0.19,sd*headR*0.88],0.012,beardC);
    });
    /* tailored black felt borsalino/fedora */
    hbh.cyl(0.168,0.174,0.018,0x101218,0,headR*0.76,0);
    hbh.cyl(0.100,0.114,0.135,0x14171e,-0.004,headR*0.76+0.072,0,0,0,0,1.06,1,0.90);
    hbh.torus(0.112,0.010,0x222630,-0.004,headR*0.76+0.02,0,Math.PI/2,0,0);
    hbh.ball(headR*0.98,beardC,-headR*0.18,headR*0.26,0,0.92,0.84,0.86);
    if(rnd()<0.5){
      [-1,1].forEach(function(sd){
        var lens=new THREE.TorusGeometry(0.024,0.004,8,18);lens.rotateY(Math.PI/2);
        hbh.add(lens,0x22262c,headR*0.95,0.010,sd*0.035);
      });
    }
  }else if(kind==="elderly"){
    var scarfC=pickOf(DRESS_COLS);
    var capGeo=new THREE.SphereGeometry(headR*1.12,22,16,0,Math.PI*2,0,Math.PI*0.68);
    hbh.add(capGeo,scarfC,-headR*0.06,headR*0.10,0,0,0,0.28,1.04,1.06,0.88);
    hbh.ball(0.085,scarfC,-headR*0.95,-headR*0.45,0,0.68,1.45,0.92);
    if(rnd()<0.6){
      [-1,1].forEach(function(sd){
        var lens2=new THREE.TorusGeometry(0.024,0.004,8,18);lens2.rotateY(Math.PI/2);
        hbh.add(lens2,0x4a3a2a,headR*0.95,0.010,sd*0.035);
      });
    }
  }else{
    var theta=woman?Math.PI*0.66:Math.PI*0.58;
    var hairGeo=new THREE.SphereGeometry(headR*1.07,24,16,0,Math.PI*2,0,theta);
    hbh.add(hairGeo,hair,-headR*0.06,headR*0.10,0,0,0,0.30,1.04,1.06,0.87);
    hbh.ball(headR*0.68,hair,-headR*0.42,-headR*0.20,0,0.68,0.84,0.82); /* nape hair */
    if(woman){
      hbh.ball(headR*0.86,hair,headR*0.28,headR*0.62,0,0.74,0.42,0.86);
      var hv=rnd();
      if(kind==="girl"&&hv<0.52){
        [-1,1].forEach(function(sd){
          hbh.capsule(0.032,0.16,hair,-0.02,-0.02,sd*(headR+0.04));
          hbh.ball(0.016,0xc94862,0.01,headR*0.55,sd*headR*0.94);
        });
      }else if(hv<0.42){ /* flowing shoulder-length hair */
        hbh.ball(0.115,hair,-headR*0.82,-headR*1.15,0,0.62,1.95,0.94);
        hbh.ball(0.095,hair,-headR*0.72,-headR*2.40,0,0.56,1.35,0.86);
      }else if(hv<0.72){ /* sleek ponytail */
        hbh.capsule(0.034,0.22,hair,-headR*1.32,-headR*0.72,0,0,0,0.18);
        hbh.torus(0.032,0.010,accent,-headR*1.05,headR*0.18,0,0,Math.PI/2,0);
      }else{ /* refined bun */
        hbh.ball(0.062,hair,-headR*1.04,headR*0.34,0,0.88,0.92,0.92);
      }
    }else if(kind==="man"||kind==="teen"||kind==="boy"){
      var mv=rnd();
      if(mv<0.28){ /* structured baseball cap */
        var capC=pickOf(SHIRT_COLS);
        var dome=new THREE.SphereGeometry(headR*1.10,22,14,0,Math.PI*2,0,Math.PI*0.5);
        hbh.add(dome,capC,-headR*0.04,headR*0.18,0,0,0,0,1.05,1.04,0.89);
        var brimDir=kind==="teen"?-1:1;
        hbh.ball(headR*0.92,capC,brimDir*headR*1.25,headR*0.24,0,1.20,0.12,0.78);
      }else if(mv<0.46&&kind!=="boy"){ /* knitted kippah */
        var kipC=pickOf([0x1f498f,0x16181d,0xeeebe2,0x584672]);
        hbh.add(new THREE.SphereGeometry(headR*0.70,20,10,0,Math.PI*2,0,Math.PI*0.35),
          kipC,-headR*0.26,headR*0.56,0,0,0,0.36);
      }
      if(kind==="man"&&rnd()<0.42){ /* trimmed short beard */
        hbh.ball(headR*0.66,hair,headR*0.28,-headR*0.52,0,0.90,0.78,0.74);
      }
    }
  }
  head.add(hbs.build(pedSkinMat));
  if(hbh.geos.length)head.add(hbh.build(pedHairMat));

  /* realistic tapered arms: shoulder -> sleeve/bicep -> elbow -> forearm + slender hand */
  function makeArm(side){
    var shoulder=new THREE.Group();
    shoulder.position.set(0.005,0.50,side*shZ);hips.add(shoulder);
    var uc=new PartBuilder(),us=new PartBuilder();
    var armC=haredi?0x181a20:torsoC;
    uc.ball(0.050,armC,0,0,0,0.92,1.02,0.86); /* compact deltoid */
    if(longSleeve){
      uc.add(makeTaperedGeo(0.047,0.042,0.036,0.30),armC,0,-0.15,0);
    }else{
      uc.add(makeTaperedGeo(0.048,0.045,0.042,0.16),armC,0,-0.08,0);
      us.add(makeTaperedGeo(0.039,0.036,0.032,0.16),skin,0,-0.23,0);
    }
    shoulder.add(uc.build(pedClothMat));
    if(us.geos.length)shoulder.add(us.build(pedSkinMat));
    var elbow=new THREE.Group();elbow.position.y=-0.30;shoulder.add(elbow);
    var fc=new PartBuilder(),fs=new PartBuilder(),fa=new PartBuilder();
    if(longSleeve)fc.add(makeTaperedGeo(0.037,0.033,0.027,0.28),armC,0,-0.13,0);
    else fs.add(makeTaperedGeo(0.035,0.031,0.024,0.28),skin,0,-0.13,0);
    fs.ball(0.032,skin,0,-0.28,0,0.85,1.15,0.58); /* slender anatomical hand */
    if(side>0&&woman&&rnd()<0.72){ /* slim leather handbag */
      var bagC=pickOf([0x6e2e24,0x22262c,0xa88a5c,0x344658,0x4a382c]);
      fa.torus(0.065,0.008,bagC,0,-0.33,0.025,0,0,0);
      fa.box(0.075,0.21,0.27,bagC,0,-0.49,0.025);
      fa.box(0.080,0.022,0.055,0xc8a44e,0,-0.42,0.025);
    }else if(side<0&&haredi&&rnd()<0.65){ /* sefer under arm */
      fa.box(0.048,0.25,0.17,pickOf([0x521d1d,0x1d3450,0x284228]),0.02,-0.30,0,0,0,0.14);
      fa.box(0.052,0.22,0.14,0xede4d0,0.02,-0.30,0,0,0,0.14);
    }else if(side>0&&kind==="man"&&rnd()<0.32){ /* tote bag */
      fa.torus(0.055,0.008,0xe8e2d6,0,-0.32,0.02);
      fa.box(0.11,0.27,0.22,pickOf(SHIRT_COLS),0,-0.49,0.02);
    }
    if(fc.geos.length)elbow.add(fc.build(pedClothMat));
    if(fs.geos.length)elbow.add(fs.build(pedSkinMat));
    if(fa.geos.length)elbow.add(fa.build(pedHairMat));
    return {shoulder:shoulder,elbow:elbow};
  }
  var armL=makeArm(1),armR=makeArm(-1);

  /* realistic tapered legs: hip -> anatomical thigh -> knee -> calf + sleek shoe */
  function makeLeg(side){
    var hip=new THREE.Group();
    hip.position.set(0,0,side*(woman?0.086:0.095));hips.add(hip);
    var thc=new PartBuilder(),ths=new PartBuilder();
    var thighC=haredi?0x181a20:(legSkin?skin:pants);
    if(child&&!skirted){
      thc.add(makeTaperedGeo(0.072,0.066,0.060,0.22),pants,0,-0.11,0);
      ths.add(makeTaperedGeo(0.056,0.050,0.044,0.24),skin,0,-0.31,0);
    }else if(legSkin){
      ths.add(makeTaperedGeo(0.068,0.058,0.046,0.44),skin,0,-0.21,0);
    }else{
      thc.add(makeTaperedGeo(0.074,0.064,0.054,0.44),thighC,0,-0.21,0);
    }
    if(thc.geos.length)hip.add(thc.build(pedClothMat));
    if(ths.geos.length)hip.add(ths.build(pedSkinMat));
    var knee=new THREE.Group();knee.position.y=-0.43;hip.add(knee);
    var shc=new PartBuilder(),shs=new PartBuilder(),shf=new PartBuilder();
    var shinC=haredi?0x181a20:(legSkin?skin:pants);
    if(legSkin){
      shs.add(makeTaperedGeo(0.046,0.048,0.032,0.42),skin,0,-0.21,0);
      if(child||kind==="teen")shc.cyl(0.036,0.038,0.08,0xf2efe8,0,-0.39,0);
    }else{
      shc.add(makeTaperedGeo(0.054,0.050,0.040,0.43),shinC,0,-0.21,0);
    }
    /* sleek realistic sneaker / dress shoe */
    shf.box(0.24,0.024,0.098,haredi?0x14161a:0xf0ede6,0.04,-0.468,0); /* sole */
    shf.ball(0.098,shoeC,0.02,-0.436,0,1.22,0.48,0.46); /* upper */
    shf.ball(0.050,haredi?shoeC:0xf0ede6,0.128,-0.448,0,1.05,0.52,0.82); /* toe */
    shf.box(0.060,0.078,0.092,shoeC,-0.075,-0.425,0); /* heel */
    if(shc.geos.length)knee.add(shc.build(pedClothMat));
    if(shs.geos.length)knee.add(shs.build(pedSkinMat));
    knee.add(shf.build(pedHairMat));
    return {hip:hip,knee:knee};
  }
  var legL=makeLeg(1),legR=makeLeg(-1);

  group.scale.setScalar(scale);
  var shade=shadeDisc(0.46,1,0.85);group.add(shade);
  return {group:group,hips:hips,head:head,armL:armL,armR:armR,legL:legL,legR:legR,
    hipH:hipH,scale:scale,kind:kind,shade:shade};
}

/* ---- one detailed dog, trotting beside its owner on a leash.
   Forward is +x. Legs swing in diagonal pairs, tail wags, ears flop. */
var DOG_COATS=[0xc9a86a,0x8a5a34,0x3a2e26,0xf2ead8,0x6a7078,0xd8b48c,0x22262c];
function buildDog(){
  var coat=pickOf(DOG_COATS),belly=0xf2ead8;
  var s=0.82+rnd()*0.42; /* small street dog to big labrador */
  var group=new THREE.Group();
  var bodyG=new THREE.Group();bodyG.position.y=0.52;group.add(bodyG);
  var bb=new PartBuilder();
  bb.capsule(0.17,0.42,coat,0,0,0,0,0,Math.PI/2); /* barrel body */
  bb.ball(0.165,belly,0.02,-0.07,0,1.55,0.82,0.9); /* pale belly */
  bb.ball(0.17,coat,0.3,0.03,0,1,0.95,0.92); /* chest */
  bb.ball(0.155,coat,-0.32,0.02,0,1,0.95,0.9); /* rump */
  bb.torus(0.145,0.028,pickOf(SHIRT_COLS),0.38,0.14,0,0,Math.PI/2.4,0); /* collar */
  bodyG.add(bb.build(agentMat));
  var head=new THREE.Group();head.position.set(0.46,0.2,0);bodyG.add(head);
  var hb=new PartBuilder();
  hb.ball(0.145,coat,0,0,0,1.05,0.95,0.9);
  hb.ball(0.095,belly,0.13,-0.045,0,1.25,0.72,0.78); /* muzzle */
  hb.ball(0.038,0x1c1410,0.245,-0.02,0); /* nose */
  hb.ball(0.045,0xd94f6a,0.17,-0.13,0,1.3,0.35,0.7); /* tongue */
  [-1,1].forEach(function(sd){
    hb.ball(0.032,0x1c1410,0.105,0.045,sd*0.082); /* eye */
    hb.ball(0.011,0xffffff,0.128,0.062,sd*0.09);
    hb.capsule(0.05,0.13,coat,-0.05,-0.1,sd*0.13,sd*0.35,0,0.25); /* floppy ear */
  });
  head.add(hb.build(agentMat));
  var tail=new THREE.Group();tail.position.set(-0.46,0.1,0);bodyG.add(tail);
  var tb=new PartBuilder();
  tb.capsule(0.038,0.24,coat,-0.14,0.09,0,0,0,1.05);
  tb.ball(0.045,belly,-0.27,0.2,0);
  tail.add(tb.build(agentMat));
  function makeDogLeg(x,z){
    var hip=new THREE.Group();hip.position.set(x,-0.1,z);bodyG.add(hip);
    var lb=new PartBuilder();
    lb.capsule(0.045,0.24,coat,0,-0.16,0);
    lb.ball(0.05,belly,0.035,-0.36,0,1.35,0.55,0.9); /* paw */
    hip.add(lb.build(agentMat));
    return hip;
  }
  var legs=[makeDogLeg(0.3,0.11),makeDogLeg(0.3,-0.11),
            makeDogLeg(-0.32,0.11),makeDogLeg(-0.32,-0.11)];
  group.scale.setScalar(s);
  var shade=shadeDisc(0.5,1.25,0.75);group.add(shade);
  return {group:group,bodyG:bodyG,head:head,tail:tail,legs:legs,
    shade:shade,scale:s,phase:rnd()*6.28};
}
/* ---- one street cat. Sits, strolls, tail up, ears pricked. */
var CAT_COATS=[0xe8762c,0x8a929c,0x2c2c30,0xf2ead8,0xc9a86a,0x6a4a34];
function buildCat(){
  var coat=pickOf(CAT_COATS),belly=0xf7f2e6;
  var group=new THREE.Group();
  var bodyG=new THREE.Group();bodyG.position.y=0.3;group.add(bodyG);
  var bb=new PartBuilder();
  bb.capsule(0.105,0.3,coat,0,0,0,0,0,Math.PI/2);
  bb.ball(0.1,belly,0.02,-0.045,0,1.6,0.75,0.85);
  [-0.14,-0.02,0.1].forEach(function(x){ /* tabby stripes */
    bb.torus(0.104,0.016,0x3a2e26,x,0.01,0,0,Math.PI/2,0);
  });
  bodyG.add(bb.build(agentMat));
  var head=new THREE.Group();head.position.set(0.3,0.11,0);bodyG.add(head);
  var hb=new PartBuilder();
  hb.ball(0.105,coat,0,0,0,0.98,0.92,0.95);
  hb.ball(0.06,belly,0.07,-0.045,0,1,0.7,0.9); /* muzzle */
  hb.ball(0.018,0xd94f6a,0.125,-0.025,0); /* nose */
  [-1,1].forEach(function(sd){
    hb.ball(0.026,0x3a6a3a,0.082,0.025,sd*0.05); /* green eye */
    hb.ball(0.01,0x100c08,0.1,0.025,sd*0.05);
    var ear=new THREE.ConeGeometry(0.045,0.11,8);
    hb.add(ear,coat,-0.02,0.13,sd*0.062,sd*0.28,0,-0.12);
    var inner=new THREE.ConeGeometry(0.024,0.06,8);
    hb.add(inner,0xf2a0a0,-0.005,0.125,sd*0.062,sd*0.28,0,-0.12);
    for(var wi=0;wi<3;wi++) /* whiskers */
      hb.tube([0.11,-0.04,sd*0.04],[0.2,-0.03+wi*0.022,sd*0.15],0.0028,0xffffff);
  });
  head.add(hb.build(agentMat));
  var tail=new THREE.Group();tail.position.set(-0.28,0.05,0);bodyG.add(tail);
  var tb=new PartBuilder();
  tb.capsule(0.026,0.22,coat,-0.08,0.12,0,0,0,0.75);
  tb.capsule(0.023,0.16,coat,-0.17,0.3,0,0,0,0.25);
  tb.ball(0.032,belly,-0.2,0.44,0);
  tail.add(tb.build(agentMat));
  function makeCatLeg(x,z){
    var hip=new THREE.Group();hip.position.set(x,-0.06,z);bodyG.add(hip);
    var lb=new PartBuilder();
    lb.capsule(0.028,0.15,coat,0,-0.1,0);
    lb.ball(0.032,belly,0.025,-0.22,0,1.3,0.5,0.9);
    hip.add(lb.build(agentMat));
    return hip;
  }
  var legs=[makeCatLeg(0.19,0.07),makeCatLeg(0.19,-0.07),
            makeCatLeg(-0.2,0.07),makeCatLeg(-0.2,-0.07)];
  var shade=shadeDisc(0.36,1.3,0.75);group.add(shade);
  return {group:group,bodyG:bodyG,head:head,tail:tail,legs:legs,
    shade:shade,phase:rnd()*6.28,sit:0};
}

/* ---- one detailed car. Extruded side profile = real silhouette with
   sloped bonnet/windscreen, glass cabin, mirrors, lights, wheels.
   The body sits on its own group so it can pitch under braking,
   roll into turns and bounce on its suspension; front wheels steer;
   brake lights flare and indicators blink. */
var CAR_TYPES=[
  {id:"hatch",L:3.95,W:1.78,bodyTop:0.92,cabTop:1.5,cabF:0.6,cabB:-1.3},
  {id:"sedan",L:4.55,W:1.82,bodyTop:0.95,cabTop:1.46,cabF:0.8,cabB:-1.15},
  {id:"suv",L:4.6,W:1.9,bodyTop:1.14,cabTop:1.8,cabF:0.95,cabB:-1.6},
  {id:"pickup",L:4.9,W:1.92,bodyTop:1.06,cabTop:1.74,cabF:0.95,cabB:-0.3},
  {id:"van",L:4.85,W:1.95,bodyTop:1.16,cabTop:1.98,cabF:1.3,cabB:-2.05},
  {id:"taxi",L:4.55,W:1.82,bodyTop:0.95,cabTop:1.46,cabF:0.8,cabB:-1.15}
];
var CAR_COLS=[0xf0f0ee,0xc8ccd0,0x8a929c,0x3c4a5c,0x7a2e2e,0x2e5a7a,0xd8d2c4,0x22262c,0xb8a888,0x5a7a4a,0xc25e1e,0x7a2e4a];
function extrudeProfile(pts,depth){
  var shape=new THREE.Shape();
  pts.forEach(function(p,i){i?shape.lineTo(p[0],p[1]):shape.moveTo(p[0],p[1])});
  shape.closePath();
  var geo=new THREE.ExtrudeGeometry(shape,{
    depth:depth,bevelEnabled:true,bevelThickness:0.07,bevelSize:0.07,bevelSegments:3,steps:1});
  geo.translate(0,0,-depth/2);
  return geo;
}
function buildCar(typeIdx){
  var T=CAR_TYPES[typeIdx%CAR_TYPES.length];
  var color=T.id==="taxi"?0xf7f4ea:pickOf(CAR_COLS);
  var L=T.L,W=T.W,bt=T.bodyTop;
  var group=new THREE.Group();
  var bodyG=new THREE.Group();group.add(bodyG);
  var bb=new PartBuilder(),gb=new PartBuilder(),tb=new PartBuilder(),cb=new PartBuilder();
  /* lower body silhouette: rounded nose, rising waistline, short tail */
  bb.add(extrudeProfile([
    [-L/2+0.06,0.3],[-L/2,0.58],[-L/2+0.05,bt-0.14],[-L/2+0.34,bt],
    [-0.2,bt+0.015],[L/2-0.85,bt-0.03],[L/2-0.34,bt-0.2],
    [L/2-0.08,0.58],[L/2-0.03,0.36],[L/2-0.22,0.28],[-L/2+0.3,0.27]
  ],W-0.16),color,0,0,0);
  /* deep tinted mirror-reflective glass cabin */
  var cabLen=T.cabF-T.cabB;
  gb.add(extrudeProfile([
    [T.cabB,bt-0.04],[T.cabB+0.12,T.cabTop-0.3],[T.cabB+0.42,T.cabTop-0.05],
    [T.cabB+0.85,T.cabTop+0.015],[T.cabF-0.55,T.cabTop+0.015],
    [T.cabF-0.18,T.cabTop-0.16],[T.cabF+0.16,bt+0.16],[T.cabF+0.34,bt-0.04]
  ],W-0.38),0x142432,0,0,0);
  /* roof panel + pillars (A, B, C) so the glass reads as windows */
  bb.ball(0.5,color,(T.cabF+T.cabB)/2+0.04,T.cabTop+0.015,0,cabLen*0.9,0.15,W-0.38);
  [-1,1].forEach(function(sd){
    bb.tube([T.cabF+0.28,bt,sd*(W/2-0.21)],[T.cabF-0.34,T.cabTop-0.03,sd*(W/2-0.21)],0.045,color);
    bb.tube([(T.cabF+T.cabB)/2,bt,sd*(W/2-0.2)],[(T.cabF+T.cabB)/2-0.03,T.cabTop-0.02,sd*(W/2-0.2)],0.038,color);
    bb.tube([T.cabB+0.05,bt,sd*(W/2-0.21)],[T.cabB+0.44,T.cabTop-0.03,sd*(W/2-0.21)],0.055,color);
    /* mirrors on little stalks */
    tb.tube([T.cabF+0.2,bt+0.18,sd*(W/2-0.16)],[T.cabF+0.22,bt+0.24,sd*(W/2+0.02)],0.022,0x2c3038);
    bb.ball(0.09,color,T.cabF+0.2,bt+0.26,sd*(W/2+0.07),0.55,0.85,1.15);
    gb.box(0.03,0.11,0.15,0x8cb8d0,T.cabF+0.15,bt+0.26,sd*(W/2+0.07));
    /* door seams, handles, side crease */
    tb.box(0.025,0.52,0.02,0x22262c,0.62,bt-0.34,sd*(W/2+0.002));
    tb.box(0.025,0.52,0.02,0x22262c,-0.55,bt-0.34,sd*(W/2+0.002));
    cb.box(0.2,0.035,0.03,0x9aa2aa,0.3,bt-0.2,sd*(W/2+0.005));
    cb.box(0.2,0.035,0.03,0x9aa2aa,-0.72,bt-0.2,sd*(W/2+0.005));
    tb.box(L*0.74,0.055,0.025,T.id==="taxi"?0x22262c:0x2c3038,-0.08,0.5,sd*(W/2+0.005));
    if(T.id==="taxi")for(var ci=0;ci<9;ci++)
      tb.box(0.14,0.09,0.03,ci%2?0xf7f4ea:0x22262c,-1.5+ci*0.32,0.66,sd*(W/2+0.008));
    if(T.id==="van"){
      gb.box(1.7,0.52,0.03,0x142432,-0.9,bt+0.42,sd*(W/2-0.06));
      tb.box(2.2,0.04,0.03,0x2c3038,-0.6,bt-0.12,sd*(W/2+0.005));
    }
    if(T.id==="suv") /* chrome roof rails */
      cb.tube([T.cabB+0.5,T.cabTop+0.12,sd*(W/2-0.34)],
              [T.cabF-0.5,T.cabTop+0.12,sd*(W/2-0.34)],0.03,0xbac2ca);
    /* wheel-arch trim + dark inner arch */
    [L/2-0.82,-(L/2-0.82)].forEach(function(wx){
      tb.cyl(0.44,0.44,0.06,0x14161a,wx,0.37,sd*(W/2-0.06),Math.PI/2,0,0);
      var arch=new THREE.TorusGeometry(0.43,0.035,8,20,Math.PI);
      tb.add(arch,0x2c3038,wx,0.37,sd*(W/2+0.01));
    });
  });
  if(T.id==="hatch") /* little roof spoiler */
    bb.box(0.34,0.05,W-0.5,color,T.cabB+0.28,T.cabTop+0.09,0,0,0,0.18);
  if(T.id==="pickup"){
    [-1,1].forEach(function(sd){
      bb.box(1.85,0.42,0.08,color,-1.42,bt+0.12,sd*(W/2-0.1));
    });
    bb.box(0.08,0.42,W-0.16,color,-2.36,bt+0.12,0);
    tb.box(1.85,0.06,W-0.24,0x2c3038,-1.42,bt-0.06,0);
  }
  /* bumpers, grille, plates, chrome exhaust, antenna */
  tb.ball(0.5,0x262a32,L/2-0.04,0.42,0,0.34,0.5,W*0.9);
  tb.ball(0.5,0x262a32,-L/2+0.04,0.42,0,0.34,0.5,W*0.9);
  tb.box(0.06,0.18,W*0.5,0x1a1c20,L/2+0.02,0.63,0);
  [-0.28,-0.14,0,0.14,0.28].forEach(function(gz){
    cb.box(0.03,0.16,0.04,0xd6dce2,L/2+0.055,0.63,gz);
  });
  tb.box(0.04,0.16,0.52,0xf7f4ea,L/2+0.05,0.42,0);
  tb.box(0.04,0.16,0.52,0xf2d13c,-L/2-0.05,0.52,0);
  cb.cyl(0.045,0.045,0.22,0xc8d0d8,-L/2-0.05,0.24,W/2-0.35,0,0,Math.PI/2);
  tb.tube([T.cabB+0.55,T.cabTop+0.06,0],[T.cabB+0.42,T.cabTop+0.34,0],0.012,0x2c3038);
  var bMesh=bb.build(carMat);bMesh.receiveShadow=true;bodyG.add(bMesh);
  var gMesh=gb.build(carGlassMat);gMesh.receiveShadow=true;bodyG.add(gMesh);
  var tMesh=tb.build(carTrimMat);tMesh.receiveShadow=true;bodyG.add(tMesh);
  var cMesh=cb.build(carChromeMat);cMesh.receiveShadow=true;bodyG.add(cMesh);
  /* headlights / DRL (always on, subtle HDR glow for bloom) */
  var lb=new PartBuilder();
  [-1,1].forEach(function(sd){
    lb.ball(0.105,0xfff3c4,L/2-0.06,0.71,sd*(W/2-0.35),0.55,0.72,1.3);
    lb.box(0.04,0.045,0.36,0xfff8dd,L/2,0.57,sd*(W/2-0.35));
  });
  if(T.id==="taxi")lb.box(0.42,0.17,0.24,0xf2d13c,-0.15,T.cabTop+0.17,0);
  var lights=lb.build(lightMat);lights.castShadow=false;bodyG.add(lights);
  /* brake lights + indicators: own materials so they can flare/blink */
  var brakeMat=new THREE.MeshBasicMaterial({color:0x8a2018});
  var indMatL=new THREE.MeshBasicMaterial({color:0x7a4a14});
  var indMatR=new THREE.MeshBasicMaterial({color:0x7a4a14});
  [-1,1].forEach(function(sd){
    var tail=new THREE.Mesh(new THREE.BoxGeometry(0.05,0.14,0.42),brakeMat);
    tail.position.set(-L/2-0.03,0.73,sd*(W/2-0.37));bodyG.add(tail);
    var indF=new THREE.Mesh(new THREE.BoxGeometry(0.04,0.08,0.16),
      sd>0?indMatL:indMatR);
    indF.position.set(L/2,0.71,sd*(W/2-0.1));bodyG.add(indF);
    var indR=new THREE.Mesh(new THREE.BoxGeometry(0.04,0.08,0.16),
      sd>0?indMatL:indMatR);
    indR.position.set(-L/2-0.03,0.73,sd*(W/2-0.08));bodyG.add(indR);
  });
  /* wheels: matte rubber tyre + shiny chrome alloy rim + spokes; front pair steer */
  var wtb=new PartBuilder(),wcb=new PartBuilder();
  wtb.cyl(0.345,0.345,0.24,0x1a1c20,0,0,0,Math.PI/2,0,0);
  wcb.cyl(0.205,0.205,0.255,0xdce2e8,0,0,0,Math.PI/2,0,0);
  for(var si=0;si<5;si++)
    wcb.box(0.082,0.365,0.265,0xbac2ca,0,0,0,0,0,si*Math.PI/5);
  wcb.cyl(0.06,0.06,0.27,0x666c74,0,0,0,Math.PI/2,0,0);
  var wheelProto=new THREE.Group();
  wheelProto.add(wtb.build(carTrimMat));
  wheelProto.add(wcb.build(carChromeMat));
  var wheels=[],frontPivots=[];
  [[L/2-0.82,W/2-0.13,1],[L/2-0.82,-(W/2-0.13),1],
   [-(L/2-0.82),W/2-0.13,0],[-(L/2-0.82),-(W/2-0.13),0]]
    .forEach(function(p){
      var pivot=new THREE.Group();
      pivot.position.set(p[0],0.345,p[1]);
      var w=wheelProto.clone();
      pivot.add(w);group.add(pivot);
      wheels.push(w);
      if(p[2])frontPivots.push(pivot);
    });
  var shade=shadeDisc(1,2.35,1.05);group.add(shade);
  return {group:group,bodyG:bodyG,wheels:wheels,frontPivots:frontPivots,
    brakeMat:brakeMat,indMatL:indMatL,indMatR:indMatR,L:L,W:W,shade:shade};
}

/* ---- street graph from the baked OSM polylines ---- */
var agentEdges=[],agentAdj={},pedEdgeGrid={},carEdgeGrid={};
(function buildAgentGraph(){
  function nodeKey(x,z){return Math.round(x*2)+","+Math.round(z*2)}
  D.r.forEach(function(r){
    var w=r[0],cls=r[1],pts=polyPts(r,2);
    for(var i=0;i<pts.length-1;i++){
      var ax=pts[i][0],az=pts[i][1],bx=pts[i+1][0],bz=pts[i+1][1];
      var len=Math.hypot(bx-ax,bz-az);
      if(len<3)continue;
      var e={ax:ax,az:az,bx:bx,bz:bz,len:len,cls:cls,w:w,
        ka:nodeKey(ax,az),kb:nodeKey(bx,bz),
        canCar:cls<=2,canPed:cls<=2||cls===4||cls===5,
        /* single-lane roundabout ring segment / Yehuda parking-bay
           carriageway: traffic and pedestrians treat both
           specially (see ROUNDABOUTS / YEHUDA_BAY_PTS) */
        ring:cls<=2?ringSegment(ax,az,bx,bz):null,
        yehudaBay:cls<=2&&yehudaBaySegment(ax,az,bx,bz)};
      /* cls3 service roads stay in the graph as junction arms (they
         shape the corner routing), but pedestrians never walk along
         them and they get no zebra: no sidewalk pair to cross between */
      if(cls>5)continue;
      var idx=agentEdges.length;agentEdges.push(e);
      (agentAdj[e.ka]=agentAdj[e.ka]||[]).push({e:idx,dir:1});
      (agentAdj[e.kb]=agentAdj[e.kb]||[]).push({e:idx,dir:-1});
      var steps=Math.max(1,Math.floor(len/45));
      for(var s2=0;s2<=steps;s2++){
        var gx=Math.floor((ax+(bx-ax)*s2/steps)/90),gz=Math.floor((az+(bz-az)*s2/steps)/90);
        var key=gx+","+gz;
        if(e.canPed)(pedEdgeGrid[key]=pedEdgeGrid[key]||[]).push(idx);
        if(e.canCar)(carEdgeGrid[key]=carEdgeGrid[key]||[]).push(idx);
      }
    }
  });
})();

/* ================= crosswalks & pedestrian corner routing =================
   Pedestrians walk ONLY on sidewalks (the paved strip beside a road)
   and on pedestrian paths. The only place they ever step on asphalt is
   a marked crosswalk at a junction, and a pedestrian who wants the
   other side of a street routes through the junction's corner graph —
   walk along the sidewalk to the corner, cross perpendicular on the
   zebra, walk the next sidewalk. Never along the road, never
   diagonally across a junction, never mid-block. (The baked OSM data
   has no crossing nodes, so crosswalks are placed at intersections,
   set back from the junction centre.)
   Which arms get a zebra is deliberately strict — sidewalk to
   sidewalk only:
   - real street arms (cls<=2, the ones drawn with sidewalks) at real
     street junctions; no zebra on service roads, driveways or paths;
   - never across a roundabout's circulating ring (island to
     sidewalk): the crossing at a roundabout is across each entering
     street, sidewalk to sidewalk. Roundabouts are detected from the
     street graph geometry (small near-circular cycles);
   - never on a short connector that would spill into the next
     junction, and duplicates are removed: where split junctions /
     dual carriageways would draw two zebras on top of each other,
     only one is kept. Pedestrian routing uses exactly the kept
     zebras, so people only ever cross where stripes are drawn. */
var CROSSWALK_SETBACK=6.2; /* metres from junction centre to zebra centre */
function pedOffsetMag(e,side){
  /* sidewalk centre distance from road centreline. On the Yehuda
     parking-bay carriageway the building-side sidewalk sits
     behind the bay, 9.35m from the centreline (side*nz>0 is the
     south/building side of an arm); the other side is unchanged. */
  if(e.yehudaBay&&side&&e.nz!==undefined&&side*e.nz>0)return 9.35;
  if(e.cls<=3)return e.w/2+0.85;
  if(e.cls===4)return 1.1;
  return 0.35;
}
function clampPedOffset(e,off,dir){
  /* keep a pedestrian on the sidewalk strip: never on the asphalt
     (magnitude below w/2), never past the back of the sidewalk.
     Behind the Yehuda parking bay the strip is 8.2-10.4m out. */
  var side=off<0?-1:1,mag=Math.abs(off);
  if(e.yehudaBay&&dir){
    var ux=(e.bx-e.ax)/e.len*dir; /* nz of the travel normal */
    if(off*ux>0)return side*clamp(mag,8.2,10.4);
  }
  if(e.cls<=3)mag=clamp(mag,e.w/2+0.38,e.w/2+1.38);
  else if(e.cls===4)mag=clamp(mag,0,1.7);
  else mag=clamp(mag,0,0.65);
  return side*mag;
}
var nodeArms={}; /* nodeKey -> {x,z,arms:[...],cornerEdges:[...],junction:bool} */
/* Roundabouts are detected once, early (ROUNDABOUTS above), so
   road drawing, crosswalks and traffic all agree on the rings. */
function detectRoundabouts(){return ROUNDABOUTS}
/* Is this arm part of a roundabout's circulating ring? Both segment
   ends lie on the ring circle and the arm runs tangentially (an
   entering street runs radially, and keeps its zebra). */
function isRingArm(node,arm,roundabouts){
  for(var i=0;i<roundabouts.length;i++){
    var c=roundabouts[i];
    var dn=Math.hypot(node.x-c.x,node.z-c.z);
    if(Math.abs(dn-c.r)>5.5)continue;
    var e=agentEdges[arm.edge];
    var fx=arm.dirAway>0?e.bx:e.ax,fz=arm.dirAway>0?e.bz:e.az;
    if(Math.abs(Math.hypot(fx-c.x,fz-c.z)-c.r)>5.5)continue;
    var rx=(node.x-c.x)/dn,rz=(node.z-c.z)/dn;
    if(Math.abs(arm.ux*rx+arm.uz*rz)>0.62)continue;
    return true;
  }
  return false;
}
/* How far this arm runs before the next street junction (following
   the straightest continuation through plain vertices). A zebra on
   an arm that reaches another junction almost immediately would
   spill into that junction and overlap its zebras. */
function armRunLength(arm){
  var acc=arm.len,edge=arm.edge,dir=arm.dirAway,ux=arm.ux,uz=arm.uz;
  for(var step=0;step<24&&acc<45;step++){
    var e=agentEdges[edge];
    var node=nodeArms[dir>0?e.kb:e.ka];
    if(!node)return acc;
    if(node.junction&&node.streetArms>=2)return acc;
    var best=null,bestDot=-2;
    node.arms.forEach(function(a){
      if(a.edge===edge)return;
      var d=a.ux*ux+a.uz*uz;
      if(d>bestDot){bestDot=d;best=a}
    });
    if(!best||bestDot<0.35)return acc;
    acc+=best.len;edge=best.edge;dir=best.dirAway;ux=best.ux;uz=best.uz;
  }
  return acc;
}
function zebraRect(c){
  var hl=1.78,hw=c.w/2-0.3;
  return [[1,1],[1,-1],[-1,-1],[-1,1]].map(function(s){
    return [c.x+c.ux*hl*s[0]+c.nx*hw*s[1],c.z+c.uz*hl*s[0]+c.nz*hw*s[1]]});
}
function rectOverlapArea(poly,clip){
  var out=poly;
  for(var i=0;i<clip.length;i++){
    var A=clip[i],B=clip[(i+1)%clip.length],inp=out;
    out=[];
    for(var j=0;j<inp.length;j++){
      var P=inp[j],Q=inp[(j+1)%inp.length];
      var pin=((B[0]-A[0])*(P[1]-A[1])-(B[1]-A[1])*(P[0]-A[0]))<=0;
      var qin=((B[0]-A[0])*(Q[1]-A[1])-(B[1]-A[1])*(Q[0]-A[0]))<=0;
      if(pin)out.push(P);
      if(pin!==qin){
        var dx=Q[0]-P[0],dz=Q[1]-P[1];
        var den=(B[0]-A[0])*dz-(B[1]-A[1])*dx;
        var t=den?((B[0]-A[0])*(A[1]-P[1])-(B[1]-A[1])*(A[0]-P[0]))/den:0;
        out.push([P[0]+dx*t,P[1]+dz*t]);
      }
    }
    if(!out.length)break;
  }
  var area=0;
  for(var k=0;k<out.length;k++){
    var P2=out[k],Q2=out[(k+1)%out.length];
    area+=P2[0]*Q2[1]-Q2[0]*P2[1];
  }
  return Math.abs(area/2);
}
/* Decide which arms get a zebra (arm.crosswalk), per the rules in
   the section header: street arms at street junctions, not on a
   roundabout ring, not spilling into the next junction, and with
   overlapping duplicates removed (bigger streets and properly
   set-back zebras win). */
function chooseCrosswalks(){
  var roundabouts=detectRoundabouts();
  var cands=[];
  Object.keys(nodeArms).forEach(function(key){
    var node=nodeArms[key];
    if(!node.junction||node.streetArms<2)return;
    node.arms.forEach(function(arm){
      if(arm.cls>2)return; /* service roads/paths: no sidewalk pair */
      if(isRingArm(node,arm,roundabouts))return;
      var run=armRunLength(arm);
      if(run<arm.cw+3.0)return; /* connector into the next junction */
      cands.push({arm:arm,nodeKey:key,
        x:node.x+arm.ux*arm.cw,z:node.z+arm.uz*arm.cw,
        cls:arm.cls,w:arm.w,cw:arm.cw,run:run,
        ux:arm.ux,uz:arm.uz,nx:arm.nx,nz:arm.nz});
    });
  });
  cands.sort(function(a,b){
    return a.cls-b.cls||b.cw-a.cw||b.run-a.run});
  var kept=[];
  cands.forEach(function(c){
    var reject=false;
    for(var i=0;i<kept.length&&!reject;i++){
      var k=kept[i],dx=c.x-k.x,dz=c.z-k.z,d=Math.hypot(dx,dz);
      if(d>16)continue;
      if(d<5.5){reject=true;break}
      var dot=Math.abs(c.ux*k.ux+c.uz*k.uz);
      var lat=Math.abs(dx*k.nx+dz*k.nz);
      /* the same crossing drawn twice by a split junction */
      if(dot>0.9&&lat<3.2&&(d<7.5||(d<11&&c.nodeKey!==k.nodeKey))){
        reject=true;break;
      }
      var ov=rectOverlapArea(zebraRect(c),zebraRect(k));
      var minArea=Math.min(2*1.78*(c.w-0.6),2*1.78*(k.w-0.6));
      if(ov/minArea>0.22)reject=true;
    }
    if(!reject){c.arm.crosswalk=true;kept.push(c)}
  });
}
(function buildNodeArms(){
  agentEdges.forEach(function(e,idx){
    [[e.ka,e.ax,e.az,1],[e.kb,e.bx,e.bz,-1]].forEach(function(end){
      var node=nodeArms[end[0]]||(nodeArms[end[0]]={x:end[1],z:end[2],arms:[]});
      var ux=(e.bx-e.ax)/e.len*end[3],uz=(e.bz-e.az)/e.len*end[3];
      node.arms.push({edge:idx,dirAway:end[3],ux:ux,uz:uz,nx:-uz,nz:ux,
        cls:e.cls,w:e.w,len:e.len,canPed:e.canPed,canCar:e.canCar,
        ring:e.ring,yehudaBay:e.yehudaBay,
        cw:clamp(e.len*0.45,2.8,CROSSWALK_SETBACK),crosswalk:false,
        angle:Math.atan2(uz,ux)});
    });
  });
  Object.keys(nodeArms).forEach(function(key){
    var node=nodeArms[key];
    node.junction=node.arms.length>=3;
    node.streetArms=node.arms.filter(function(a){return a.cls<=2}).length;
    node.arms.sort(function(a,b){return a.angle-b.angle});
    node.arms.forEach(function(arm,i){arm.idx=i});
    function cornerId(armIdx,side){return armIdx*2+(side>0?0:1)}
    node.cornerId=cornerId;
    /* The corner / zebra setback must clear the asphalt of every
       street crossing this arm: on a wide or acute junction a fixed
       6.2m put the waiting pedestrian (and the zebra) inside the
       crossing road, which read as people standing in the road. */
    node.arms.forEach(function(arm){
      if(arm.cls>2)return;
      var need=CROSSWALK_SETBACK;
      node.arms.forEach(function(other){
        if(other===arm||other.cls>2)return;
        var sin=Math.abs(arm.ux*other.uz-arm.uz*other.ux);
        if(sin<0.3)return;
        need=Math.max(need,(other.w/2+1.1)/sin);
      });
      arm.cw=Math.min(clamp(Math.max(arm.cw,need),2.8,10.5),Math.max(1.2,arm.len*0.48));
    });
  });
  chooseCrosswalks();
  Object.keys(nodeArms).forEach(function(key){
    var node=nodeArms[key];
    /* corner graph: two sidewalk corners per arm (side +1 = CCW side
       of the arm direction away from the node, -1 = CW side) */
    node.cornerEdges=[];
    var cornerId=node.cornerId;
    if(node.junction){
      node.arms.forEach(function(arm){
        /* cross this arm only where a zebra is actually drawn */
        if(!arm.crosswalk)return;
        node.cornerEdges.push({a:cornerId(arm.idx,1),b:cornerId(arm.idx,-1),
          type:"cross",arm:arm.idx,cost:2*pedOffsetMag(arm)});
      });
    }
    var n=node.arms.length;
    for(var i=0;i<n;i++){
      var armA=node.arms[i],armB=node.arms[(i+1)%n];
      if(n<2)break;
      /* quadrant between armA (CCW side) and armB (CW side): walk the
         two sidewalk offset lines to their intersection corner Q */
      var sideA=1,sideB=-1;
      var p1x=node.x+armA.nx*sideA*pedOffsetMag(armA,sideA),
          p1z=node.z+armA.nz*sideA*pedOffsetMag(armA,sideA);
      var p2x=node.x+armB.nx*sideB*pedOffsetMag(armB,sideB),
          p2z=node.z+armB.nz*sideB*pedOffsetMag(armB,sideB);
      var den=armA.ux*armB.uz-armA.uz*armB.ux;
      var ca=cornerPoint(node,armA,sideA),cb=cornerPoint(node,armB,sideB);
      if(Math.abs(den)<0.08){
        /* Straight continuation through a plain polyline vertex: the
           same physical sidewalk runs through, so connect the corners
           directly. Without this, pedestrians reaching a straight
           vertex found no legal route and turned back the way they
           came instead of walking on down the street. */
        if(armA.ux*armB.ux+armA.uz*armB.uz<-0.85){
          var qx0=node.x+armA.nx*sideA*pedOffsetMag(armA,sideA);
          var qz0=node.z+armA.nz*sideA*pedOffsetMag(armA,sideA);
          node.cornerEdges.push({a:cornerId(armA.idx,sideA),
            b:cornerId(armB.idx,sideB),type:"walk",qx:qx0,qz:qz0,
            cost:Math.hypot(qx0-ca[0],qz0-ca[1])+
                 Math.hypot(cb[0]-qx0,cb[1]-qz0)});
        }
        continue;
      }
      var t=((p2x-p1x)*armB.uz-(p2z-p1z)*armB.ux)/den;
      var qx=p1x+armA.ux*t,qz=p1z+armA.uz*t;
      var maxQ=Math.max(pedOffsetMag(armA,sideA),
        pedOffsetMag(armB,sideB))*1.9+3.5;
      if(Math.hypot(qx-node.x,qz-node.z)>Math.min(19,maxQ))continue;
      /* The corner walk must stay off asphalt the whole way: at acute
         junctions the offset-line intersection can sit across a
         neighbouring carriageway, and the straight walk to it would
         cut through the road. Sample the path; if it dips onto
         asphalt, drop this corner link (routing then uses a zebra). */
      var onAsphalt=false;
      if(n>=3)[[ca,[qx,qz]],[[qx,qz],cb]].forEach(function(seg){
        for(var si=1;si<6&&!onAsphalt;si++){
          var px=seg[0][0]+(seg[1][0]-seg[0][0])*si/6;
          var pz=seg[0][1]+(seg[1][1]-seg[0][1])*si/6;
          if(roadClearance(px,pz).c<-0.22)onAsphalt=true;
        }
      });
      if(onAsphalt)continue;
      var cost=Math.hypot(qx-ca[0],qz-ca[1])+Math.hypot(cb[0]-qx,cb[1]-qz);
      node.cornerEdges.push({a:cornerId(armA.idx,sideA),
        b:cornerId(armB.idx,sideB),type:"walk",qx:qx,qz:qz,cost:cost});
    }
  });
})();
function cornerPoint(node,arm,side){
  var off=pedOffsetMag(arm,side);
  return [node.x+arm.ux*arm.cw+arm.nx*side*off,
          node.z+arm.uz*arm.cw+arm.nz*side*off];
}
/* zebra stripes on the chosen arms only (see chooseCrosswalks) */
(function buildCrosswalks(){
  var gb=new GeoBuilder(),col=new THREE.Color(0xfaf6ea);
  Object.keys(nodeArms).forEach(function(key){
    var node=nodeArms[key];
    if(!node.junction)return;
    node.arms.forEach(function(arm){
      if(!arm.crosswalk)return;
      var cx=node.x+arm.ux*arm.cw,cz=node.z+arm.uz*arm.cw;
      /* stop line on the approach side of the zebra */
      var sx=cx+arm.ux*2.7,sz=cz+arm.uz*2.7,shw=arm.w/2-0.45;
      gb.quad(
        [sx-arm.nx*shw-arm.ux*0.24,0.142,sz-arm.nz*shw-arm.uz*0.24],
        [sx+arm.nx*shw-arm.ux*0.24,0.142,sz+arm.nz*shw-arm.uz*0.24],
        [sx+arm.nx*shw+arm.ux*0.24,0.142,sz+arm.nz*shw+arm.uz*0.24],
        [sx-arm.nx*shw+arm.ux*0.24,0.142,sz-arm.nz*shw+arm.uz*0.24],col);
      for(var lat=-arm.w/2+0.72;lat<arm.w/2-0.5;lat+=1.32){
        var bx=cx+arm.nx*lat,bz=cz+arm.nz*lat;
        var hl=1.78,hw=0.37; /* half length along road, half bar width */
        gb.quad(
          [bx-arm.ux*hl-arm.nx*hw,0.145,bz-arm.uz*hl-arm.nz*hw],
          [bx+arm.ux*hl-arm.nx*hw,0.145,bz+arm.uz*hl-arm.nz*hw],
          [bx+arm.ux*hl+arm.nx*hw,0.145,bz+arm.uz*hl+arm.nz*hw],
          [bx-arm.ux*hl+arm.nx*hw,0.145,bz-arm.uz*hl+arm.nz*hw],col);
      }
    });
  });
  var m=gb.build(new THREE.MeshLambertMaterial({vertexColors:true,side:THREE.DoubleSide}));
  m.receiveShadow=true;scene.add(m);
})();
/* shortest legal route through a junction's corners (Dijkstra, tiny) */
function cornerRoute(node,fromId,toId){
  var dist={},prev={},done={};
  dist[fromId]=0;
  for(var iter=0;iter<40;iter++){
    var cur=-1,best=1e18;
    Object.keys(dist).forEach(function(k){
      var id=+k;
      if(!done[id]&&dist[id]<best){best=dist[id];cur=id}
    });
    if(cur<0)break;
    if(cur===toId)break;
    done[cur]=true;
    node.cornerEdges.forEach(function(ce){
      var nb=ce.a===cur?ce.b:(ce.b===cur?ce.a:-1);
      if(nb<0||done[nb])return;
      var nd=dist[cur]+ce.cost;
      if(dist[nb]===undefined||nd<dist[nb]){dist[nb]=nd;prev[nb]={from:cur,edge:ce}}
    });
  }
  if(dist[toId]===undefined)return null;
  var path=[],cur2=toId;
  while(cur2!==fromId){
    var pr=prev[cur2];
    if(!pr)return null;
    path.unshift({from:pr.from,to:cur2,edge:pr.edge});
    cur2=pr.from;
  }
  return {cost:dist[toId],steps:path};
}
function startPedTransition(a,nodeKey,now){
  var node=nodeArms[nodeKey];
  if(!node||node.arms.length<2)return false;
  var inArm=null;
  node.arms.forEach(function(arm){
    if(arm.edge===a.edge&&arm.dirAway===-a.dir)inArm=arm;
  });
  if(!inArm)return false;
  var f=agentFrame(a);
  var startSide=-Math.sign(a.baseOffset||1); /* side rel. to arm-away dir */
  var fromId=node.cornerId(inArm.idx,startSide);
  /* choose the exit arm: prefer straight-ish, like paths, rarely
     U-turn — and only arms reachable by a legal corner route (acute
     junctions can leave some exits without one) */
  var exitArm=null,bestScore=-1e9,routesByArm={};
  node.arms.forEach(function(arm){
    if(!arm.canPed)return;
    var rts={};
    [1,-1].forEach(function(side){
      rts[side]=cornerRoute(node,fromId,node.cornerId(arm.idx,side));
    });
    if(!rts[1]&&!rts[-1])return;
    routesByArm[arm.idx]=rts;
    var cont=arm.ux*f.ux+arm.uz*f.uz;
    var score=cont*1.25+rnd()*1.15+(arm.cls>=4?0.55:0);
    if(arm===inArm)score-=1.7; /* turning back the way they came */
    if(score>bestScore){bestScore=score;exitArm=arm}
  });
  if(!exitArm)return false;
  /* choose which sidewalk of the exit arm: usually the side needing no
     crossing, sometimes the other side — via the zebra, of course */
  var routes=routesByArm[exitArm.idx];
  var cheapSide=(routes[1]&&(!routes[-1]||routes[1].cost<=routes[-1].cost))?1:-1;
  var exitSide=cheapSide;
  if(routes[-cheapSide]&&exitArm.cls<=3&&rnd()<0.32)exitSide=-cheapSide;
  var route=routes[exitSide]||routes[cheapSide];
  if(!route)return false;
  if(!routes[exitSide])exitSide=cheapSide;
  /* build the waypoint polyline: sidewalk -> corner -> zebra -> sidewalk */
  var pts=[[a.x,a.z,"walk"]];
  var startCorner=cornerPoint(node,inArm,startSide);
  var distFromNode=(a.x-node.x)*inArm.ux+(a.z-node.z)*inArm.uz;
  var pastCorner=distFromNode<inArm.cw-0.35;
  if(!pastCorner&&Math.hypot(startCorner[0]-a.x,startCorner[1]-a.z)>0.25)
    pts.push([startCorner[0],startCorner[1],"walk"]);
  route.steps.forEach(function(step){
    var toArm=node.arms[Math.floor(step.to/2)];
    var toSide=step.to%2===0?1:-1;
    var cp=cornerPoint(node,toArm,toSide);
    if(step.edge.type==="walk"&&step.edge.qx!==undefined)
      pts.push([step.edge.qx,step.edge.qz,"walk"]);
    pts.push([cp[0],cp[1],step.edge.type]);
  });
  var segs=[],total=0;
  for(var i=0;i<pts.length-1;i++){
    var x1=pts[i][0],z1=pts[i][1],x2=pts[i+1][0],z2=pts[i+1][1];
    var len=Math.hypot(x2-x1,z2-z1);
    if(len<0.05)continue;
    segs.push({x1:x1,z1:z1,x2:x2,z2:z2,len:len,start:total,
      type:pts[i+1][2],ux:(x2-x1)/len,uz:(z2-z1)/len,
      mx:(x1+x2)/2,mz:(z1+z2)/2});
    total+=len;
  }
  if(!segs.length||total<0.1)return false;
  a.trans={segs:segs,total:total,dist:0,waitSince:0,
    next:{edge:exitArm.edge,dir:exitArm.dirAway,s:exitArm.cw,
      baseOffset:exitSide*pedOffsetMag(exitArm,exitSide)}};
  a.crossing=false;
  return true;
}
function transPointAt(trans,dist){
  dist=clamp(dist,0,trans.total);
  for(var i=0;i<trans.segs.length;i++){
    var seg=trans.segs[i];
    if(dist<=seg.start+seg.len||i===trans.segs.length-1){
      var t=seg.len?clamp((dist-seg.start)/seg.len,0,1):0;
      return {x:seg.x1+(seg.x2-seg.x1)*t,z:seg.z1+(seg.z2-seg.z1)*t,
        ux:seg.ux,uz:seg.uz,seg:seg,segIdx:i};
    }
  }
  var last=trans.segs[trans.segs.length-1];
  return {x:last.x2,z:last.z2,ux:last.ux,uz:last.uz,seg:last,segIdx:trans.segs.length-1};
}
function kerbWait(a,seg,now){
  /* wait on the kerb while a car is approaching the crosswalk; cars
     yield to a waiting/crossing pedestrian, so this resolves quickly */
  if(!a.trans.waitSince)a.trans.waitSince=now;
  if(now-a.trans.waitSince>3800)return false;
  for(var i=0;i<cars.length;i++){
    var c=cars[i];
    if(!c.active||c.speed<2.6)continue;
    var dx=seg.mx-c.x,dz=seg.mz-c.z,d=Math.hypot(dx,dz);
    if(d>16||d<0.1)continue;
    var dot=(Math.cos(c.heading)*dx+Math.sin(c.heading)*dz)/d;
    if(dot>0.62)return true;
  }
  return false;
}
function advancePedestrian(a,dt,now){
  var target=a.baseSpeed;
  if(now<a.pauseUntil&&!a.crossing)target=0;
  var seg=null,nextSeg=null;
  if(a.trans){
    var at=transPointAt(a.trans,a.trans.dist);
    seg=at.seg;
    nextSeg=a.trans.segs[at.segIdx+1]||null;
    var crossSeg=seg.type==="cross"?seg:
      (nextSeg&&nextSeg.type==="cross"&&
       a.trans.dist>seg.start+seg.len-1.5?nextSeg:null);
    a.crossing=!!crossSeg;
    if(crossSeg){a.crossX=crossSeg.mx;a.crossZ=crossSeg.mz}
    if(seg.type==="cross"){
      target*=1.18; /* brisk across the road */
      if(a.trans.dist<seg.start+0.35&&kerbWait(a,seg,now))target=0;
      else if(a.trans.dist>=seg.start+0.35)a.trans.waitSince=0;
    }
  }else{
    /* step aside for the approaching rider — but stay on the sidewalk */
    var e0=agentEdges[a.edge];
    var f0=agentFrame(a);
    var dx=player.x-a.x,dz=player.z-a.z;
    var pd=Math.hypot(dx,dz);
    if(pd<3.4&&mode!=="menu"&&mode!=="select"){
      var lat=(dx*f0.nx+dz*f0.nz);
      a.dodge=clamp(a.dodge+((lat>0?-1:1)*dt*2.2),-1.1,1.1);
      if(pd<2&&Math.abs(player.speed)>3)target=0;
    }else a.dodge=lerp(a.dodge,0,1-Math.exp(-dt*1.4));
    var want=clampPedOffset(e0,a.baseOffset+a.dodge+
      (a.isCat?Math.sign(a.baseOffset||1)*0.42:0),a.dir);
    a.offset=lerp(a.offset,want,1-Math.exp(-dt*2.4));
    a.offset=clampPedOffset(e0,a.offset,a.dir);
  }
  a.speed+=clamp(target-a.speed,-3.2*dt,3.2*dt);
  if(a.trans){
    a.trans.dist+=a.speed*dt;
    if(a.trans.dist>=a.trans.total){
      var nx=a.trans.next;
      a.edge=nx.edge;a.dir=nx.dir;a.s=nx.s;
      a.baseOffset=nx.baseOffset;a.offset=nx.baseOffset;a.dodge=0;
      a.trans=null;a.crossing=false;
      var f1=agentFrame(a);
      a.x=f1.x;a.z=f1.z;
      if(a.isCat){if(rnd()<0.3)a.pauseUntil=now+2600+rnd()*5200}
      else if(rnd()<0.06)a.pauseUntil=now+1200+rnd()*2200;
    }else{
      var at2=transPointAt(a.trans,a.trans.dist);
      a.x=at2.x;a.z=at2.z;
      var th=Math.atan2(at2.uz,at2.ux);
      var dh=Math.atan2(Math.sin(th-a.heading),Math.cos(th-a.heading));
      a.heading+=dh*(1-Math.exp(-dt*5));
    }
  }else{
    a.s+=a.speed*dt;
    var e=agentEdges[a.edge];
    var remaining=e.len-a.s;
    var nodeKey=a.dir>0?e.kb:e.ka;
    var node=nodeArms[nodeKey];
    var inCw=CROSSWALK_SETBACK;
    if(node)node.arms.forEach(function(arm){
      if(arm.edge===a.edge&&arm.dirAway===-a.dir)inCw=arm.cw;
    });
    if(node&&node.arms.length>=2&&remaining<=inCw+0.01){
      if(!startPedTransition(a,nodeKey,now)&&remaining<=0.05){
        /* no legal route (shouldn't happen): turn back on same sidewalk */
        a.dir=-a.dir;a.s=0.05;a.baseOffset=-a.baseOffset;a.offset=-a.offset;
      }
    }else if(remaining<=0.05){
      /* dead end: turn around on the same sidewalk, never cross here */
      a.dir=-a.dir;a.s=0.05;a.baseOffset=-a.baseOffset;a.offset=-a.offset;a.dodge=0;
    }
    var f2=agentFrame(a);
    a.x=f2.x;a.z=f2.z;
    var th2=Math.atan2(f2.uz,f2.ux);
    var dh2=Math.atan2(Math.sin(th2-a.heading),Math.cos(th2-a.heading));
    a.heading+=dh2*(1-Math.exp(-dt*5));
  }
  a.model.group.position.set(a.x,0,a.z);
  a.model.group.rotation.y=-a.heading;
}

function agentFrame(a){
  var e=agentEdges[a.edge];
  var ux=(e.bx-e.ax)/e.len*a.dir,uz=(e.bz-e.az)/e.len*a.dir;
  var sx=a.dir>0?e.ax:e.bx,sz=a.dir>0?e.az:e.bz;
  return {e:e,ux:ux,uz:uz,nx:-uz,nz:ux,
    x:sx+ux*a.s-uz*a.offset,z:sz+uz*a.s+ux*a.offset};
}
function agentBaseOffset(a,e,dir,prevNx,prevNz,prevOff){
  var ux=(e.bx-e.ax)/e.len*dir,uz=(e.bz-e.az)/e.len*dir;
  var nx=-uz,nz=ux;
  if(a.kind==="car"){
    /* roundabout ring: the middle of the single circulating lane
       — island on the left when circulating counter-clockwise, so
       the offset is toward the island */
    if(e.ring){
      var shift=ringLaneShift(e.w);
      var ccw=ringCcwDot(e.ring,(e.ax+e.bx)/2,(e.az+e.bz)/2,ux,uz);
      return ccw>0?-shift:shift;
    }
    /* right-hand lane centre by street class — narrow residential
       streets keep cars nearer the centre so they clear the cars
       parked tight to the kerb instead of driving through them.
       On the Yehuda bay carriageway the lane centre (2.0) already
       clears the bay and its parked cars. */
    return e.cls===0?2.4:e.cls===1?2.0:1.55;
  }
  var side=1;
  if(prevNx!==undefined&&(prevNx*prevOff*nx+prevNz*prevOff*nz)<0)side=-1;
  /* Yehuda bay: building-side pedestrians walk on the sidewalk
     behind the parking bay, not through the parked cars */
  if(e.yehudaBay&&side*nz>0)return side*9.35;
  if(e.cls<=2)return side*(e.w/2+0.85); /* middle of the sidewalk */
  if(e.cls===4)return side*1.1;
  return side*0.35; /* path */
}
function pointInsideBuilding(x,z){
  var gx=Math.floor(x/60),gz=Math.floor(z/60);
  for(var i=-1;i<=1;i++)for(var j=-1;j<=1;j++){
    var cell=buildingGrid[(gx+i)+","+(gz+j)];if(!cell)continue;
    for(var k=0;k<cell.length;k++){
      var b=cell[k];
      if(x<b.minx||x>b.maxx||z<b.minz||z>b.maxz)continue;
      if(pointInPoly(x,z,b.pts))return true;
    }
  }
  return false;
}
function pickAgentSpawn(kind){
  var grid=kind==="car"?carEdgeGrid:pedEdgeGrid;
  var camDir=new THREE.Vector3();camera.getWorldDirection(camDir);
  /* bias toward the rider's heading (the menu camera orbits, so its
     direction is meaningless for where life should appear) */
  var camAng=player.heading;
  for(var attempt=0;attempt<60;attempt++){
    /* bias spawns toward where the player is looking, so the street
       ahead is alive; the rest fill in behind and to the sides */
    var ang=rnd()<0.62?camAng+(rnd()-0.5)*3.4:rnd()*Math.PI*2;
    var dist=26+Math.pow(rnd(),1.35)*108;
    var tx=player.x+Math.cos(ang)*dist,tz=player.z+Math.sin(ang)*dist;
    var cell=grid[Math.floor(tx/90)+","+Math.floor(tz/90)];
    if(!cell||!cell.length)continue;
    var ei=cell[Math.floor(rnd()*cell.length)],e=agentEdges[ei];
    var dir=rnd()<0.5?1:-1;
    /* a car spawning on a roundabout ring faces the circulation */
    if(kind==="car"&&e.ring){
      var rux=(e.bx-e.ax)/e.len,ruz=(e.bz-e.az)/e.len;
      dir=ringCcwDot(e.ring,(e.ax+e.bx)/2,(e.az+e.bz)/2,rux,ruz)>0?1:-1;
    }
    /* place the agent near the target ring point, not anywhere on the
       segment — otherwise most spawns land 100m+ away and streets
       near the player look empty */
    var ex=e.bx-e.ax,ez=e.bz-e.az;
    var proj=clamp(((tx-e.ax)*ex+(tz-e.az)*ez)/(e.len*e.len),0,1)*e.len;
    var sAlong=dir>0?proj:e.len-proj;
    sAlong=clamp(sAlong+(rnd()-0.5)*26,0,e.len);
    var probe={kind:kind,edge:ei,dir:dir,s:sAlong,offset:0};
    probe.offset=agentBaseOffset(probe,e,dir);
    var f=agentFrame(probe);
    var d=Math.hypot(f.x-player.x,f.z-player.z);
    if(d<20||d>150)continue;
    /* avoid pop-in right in front of the camera */
    var dot=((f.x-player.x)*camDir.x+(f.z-player.z)*camDir.z)/(d||1);
    if(dot>0.78&&d<36)continue;
    if(kind==="ped"&&pointInsideBuilding(f.x,f.z))continue;
    /* never spawn a pedestrian or cat on asphalt (a sidewalk
       pinched by a neighbouring carriageway, a path that runs over
       a service road or crosses a street) */
    if(kind==="ped"&&roadClearance(f.x,f.z).c<0.05)continue;
    /* never spawn a car inside another car (or on top of a person):
       overlapping spawns were a big source of cars swallowing
       each other */
    if(kind==="car"){
      var blocked=false;
      for(var ci=0;ci<cars.length&&!blocked;ci++){
        var oc=cars[ci];
        if(oc.active&&Math.hypot(oc.x-f.x,oc.z-f.z)<10)blocked=true;
      }
      for(var pi=0;pi<peds.length&&!blocked;pi++){
        var op=peds[pi];
        if(op.active&&Math.hypot(op.x-f.x,op.z-f.z)<4)blocked=true;
      }
      if(blocked)continue;
    }
    return probe;
  }
  return null;
}

var PED_KINDS=["man","woman","haredi","girl","woman","man","teen","haredi","boy","elderly","woman","man","haredi","girl","teen","woman"];
var PED_SPEED={man:[1.15,1.6],woman:[1.05,1.5],haredi:[1.0,1.45],boy:[1.2,1.9],girl:[1.15,1.8],teen:[1.3,1.85],elderly:[0.65,0.95]};
var COMPANION={man:"woman",woman:"boy",haredi:"haredi",elderly:"woman",boy:"woman",girl:"woman",teen:"teen"};
var peds=[],cars=[],cats=[],pedTarget=28,carTarget=14,catTarget=7;
var agentRespawnTimer=0,agentCheckTimer=0,lastHornAt=0,lastPedToastAt=0,lastCarToastAt=0;
var playerShade=riderShade();scene.add(playerShade);

function makeAgent(kind,model,baseSpeed){
  var a={kind:kind,model:model,edge:0,dir:1,s:0,offset:0,baseOffset:0,dodge:0,
    speed:0,baseSpeed:baseSpeed,heading:0,x:player.x,z:player.z,
    vx:player.x,vz:player.z,prevSpeed:0,steer:0,braking:false,
    turnSignal:0,travel:0,
    phase:rnd()*6.28,amp:0,pauseUntil:0,lookYaw:0,follow:null,coolUntil:0,
    trans:null,crossing:false,crossX:0,crossZ:0,
    active:false,seed:rnd()*100};
  model.group.visible=false;
  scene.add(model.group);
  return a;
}
function placeAgent(a,spawn){
  a.edge=spawn.edge;a.dir=spawn.dir;a.s=spawn.s;
  a.baseOffset=spawn.offset;a.offset=spawn.offset;a.dodge=0;
  var f=agentFrame(a);
  a.x=f.x;a.z=f.z;a.vx=f.x;a.vz=f.z;a.heading=Math.atan2(f.uz,f.ux);
  a.speed=a.baseSpeed*(0.7+rnd()*0.3);a.prevSpeed=a.speed;a.steer=0;
  a.pauseUntil=0;a.trans=null;a.crossing=false;
  a.model.group.position.set(a.x,0,a.z);
  a.model.group.rotation.y=-a.heading;
}
function respawnAgent(a){
  var spawn=pickAgentSpawn(a.kind)||pickAgentSpawn(a.kind)||
    pickAgentSpawn(a.kind);
  if(spawn){
    placeAgent(a,spawn);
    if(a.dog)a.dog.px=undefined; /* dog reappears beside its owner */
    if(a.isCat){ /* cats hug the wall side of the sidewalk */
      var e=agentEdges[a.edge];
      a.baseOffset=clampPedOffset(e,
        a.baseOffset+Math.sign(a.baseOffset||1)*0.42,a.dir);
      a.offset=a.baseOffset;
      var f=agentFrame(a);a.x=f.x;a.z=f.z;
      a.model.group.position.set(a.x,0,a.z);
    }
  }
}
function ensureAgents(forceRespawn){
  while(peds.length<pedTarget){
    var kind=PED_KINDS[peds.length%PED_KINDS.length];
    var sp=PED_SPEED[kind];
    var ped=makeAgent("ped",buildPedestrian(kind),sp[0]+rnd()*(sp[1]-sp[0]));
    ped.pedKind=kind;
    /* about one in four grown-ups is out walking the dog */
    if((kind==="man"||kind==="woman"||kind==="elderly"||kind==="teen")&&
       rnd()<0.3){
      ped.dog=buildDog();
      ped.dogSide=rnd()<0.5?1:-1;
      ped.dog.group.visible=false;
      scene.add(ped.dog.group);
      var leashMat=new THREE.MeshBasicMaterial({color:0x8a3324});
      ped.leash=new THREE.Mesh(
        new THREE.CylinderGeometry(0.014,0.014,1,6),leashMat);
      ped.leash.visible=false;
      scene.add(ped.leash);
    }
    peds.push(ped);
    /* some walk in pairs: couples, parent + child, two friends */
    if(peds.length<pedTarget&&rnd()<0.34){
      var ck=COMPANION[kind],csp=PED_SPEED[ck];
      var comp=makeAgent("ped",buildPedestrian(ck),csp[0]+rnd()*(csp[1]-csp[0]));
      comp.pedKind=ck;comp.follow=ped;comp.followSide=rnd()<0.5?1:-1;
      peds.push(comp);
    }
  }
  while(cars.length<carTarget){
    var car=makeAgent("car",buildCar(cars.length),7+rnd()*3.5);
    cars.push(car);
  }
  while(cats.length<catTarget){
    var cat=makeAgent("ped",buildCat(),0.85+rnd()*0.55);
    cat.isCat=true;cat.pedKind="cat";
    cats.push(cat);
  }
  peds.forEach(function(a,i){
    var on=i<pedTarget;
    if(on&&(!a.active||forceRespawn)&&!a.follow)respawnAgent(a);
    a.active=on;a.model.group.visible=on;
    if(a.dog){a.dog.group.visible=on;a.leash.visible=on}
  });
  cars.forEach(function(a,i){
    var on=i<carTarget;
    if(on&&(!a.active||forceRespawn))respawnAgent(a);
    a.active=on;a.model.group.visible=on;
  });
  cats.forEach(function(a,i){
    var on=i<catTarget;
    if(on&&(!a.active||forceRespawn))respawnAgent(a);
    a.active=on;a.model.group.visible=on;
  });
}
function setAgentQuality(q){
  pedTarget=q==="high"?40:q==="med"?28:16;
  carTarget=q==="high"?20:q==="med"?14:8;
  catTarget=q==="high"?10:q==="med"?7:4;
  ensureAgents(false);
  var shadeOn=q==="low"; /* soft contact shadows when real shadows are off */
  peds.forEach(function(a){
    a.model.shade.visible=a.active; /* grounded foot contact AO */
    if(a.dog)a.dog.shade.visible=a.active;
  });
  cars.forEach(function(a){a.model.shade.visible=a.active}); /* grounded under-chassis AO */
  cats.forEach(function(a){a.model.shade.visible=shadeOn&&a.active});
  playerShade.visible=true; /* soft contact shade at every quality */
}
function chooseNextEdge(a,nodeKey,prevUx,prevUz){
  var options=agentAdj[nodeKey]||[];
  var best=null,bestScore=-1e9,fallback=null;
  for(var i=0;i<options.length;i++){
    var o=options[i],e=agentEdges[o.e];
    if(a.kind==="car"?!e.canCar:!e.canPed)continue;
    if(o.e===a.edge){fallback=o;continue}
    var ux=(e.bx-e.ax)/e.len*o.dir,uz=(e.bz-e.az)/e.len*o.dir;
    /* single-lane roundabouts circulate counter-clockwise only:
       a car never enters (or continues on) a ring clockwise */
    if(a.kind==="car"&&e.ring&&
       ringCcwDot(e.ring,(e.ax+e.bx)/2,(e.az+e.bz)/2,ux,uz)<=0)
      continue;
    var cont=ux*prevUx+uz*prevUz; /* prefer going straight-ish */
    var score=cont*1.25+rnd()*1.15;
    if(a.kind==="car")score+=(2-e.cls)*0.4; /* cars favour bigger roads */
    else score+=e.cls>=4?0.55:0; /* people like paths and promenades */
    if(score>bestScore){bestScore=score;best=o}
  }
  return best||fallback;
}
function advanceAgent(a,dt,now){
  if(a.kind==="ped"){advancePedestrian(a,dt,now);return}
  var f=agentFrame(a);
  var cls=f.e.cls;
  var target=Math.min(a.baseSpeed,cls===0?11.5:cls===1?9.5:7.5);
  if(f.e.ring)target=Math.min(target,5.6); /* one lane: slow round */
  /* Brake for whatever is ahead in the lane. Distances are centre to
     centre, so the stopping gap is built from both cars' real
     lengths plus a bumper gap — the old fixed 4.6m gap was shorter
     than the cars themselves, so queued cars overlapped. */
  var ahead=function(ox,oz,range,latMax){
    var rx=ox-a.x,rz=oz-a.z;
    var fwd=rx*f.ux+rz*f.uz,lat=Math.abs(rx*f.nx+rz*f.nz);
    return fwd>0&&fwd<range&&lat<latMax?fwd:-1;
  };
  var hardStop=false;
  for(var i=0;i<cars.length;i++){
    var o=cars[i];if(o===a||!o.active)continue;
    var ddx=o.x-a.x,ddz=o.z-a.z,dd=Math.hypot(ddx,ddz);
    if(dd>19)continue;
    var sameDir=Math.cos(o.heading)*f.ux+Math.sin(o.heading)*f.uz;
    var gap=(a.model.L+o.model.L)/2+1.15;
    if(sameDir>0.45){
      var dCar=ahead(o.x,o.z,18,1.85);
      if(dCar>0){
        target=Math.min(target,
          Math.max(0,(dCar-gap))*0.85+Math.min(o.speed,2.5),
          o.speed+Math.max(0,(dCar-gap-1.5))*0.7);
        if(dCar<gap+0.25)hardStop=true;
      }
    }else if(sameDir>-0.45){
      /* crossing traffic at a junction / roundabout entry: yield
         instead of driving through the other car's flank */
      var dCross2=ahead(o.x,o.z,10.5,2.3);
      if(dCross2>0){
        target=Math.min(target,Math.max(0,(dCross2-4.4))*0.8);
        if(dCross2<4.7)hardStop=true;
      }
    }
    /* last-resort separation: if bodies ever do touch (a spawn, a
       tight corner), the rear car simply stops until it clears */
    var fwdO=ddx*f.ux+ddz*f.uz;
    if(dd<gap-0.55&&sameDir>-0.2&&fwdO>0)hardStop=true;
  }
  for(var j=0;j<peds.length;j++){
    var p=peds[j];if(!p.active)continue;
    if(p.crossing){
      /* yield at the crosswalk: brake to a stop before the zebra
         while a pedestrian is waiting on the kerb or crossing */
      var dCross=ahead(p.x,p.z,17,6.8);
      if(dCross>0)target=Math.min(target,Math.max(0,(dCross-3.6))*0.75);
    }else{
      var dPed=ahead(p.x,p.z,9,1.7);
      if(dPed>0)target=Math.min(target,Math.max(0,(dPed-3.2))*0.9);
    }
  }
  for(var cj=0;cj<cats.length;cj++){
    var cp2=cats[cj];if(!cp2.active)continue;
    var dCat=ahead(cp2.x,cp2.z,10,1.8);
    if(dCat>0)target=Math.min(target,Math.max(0,(dCat-3.4))*0.9);
  }
  var dPlayer=ahead(player.x,player.z,11,1.8);
  if(dPlayer>0&&mode!=="menu"&&mode!=="select"){
    target=Math.min(target,Math.max(0,(dPlayer-3.4))*0.9);
    if(dPlayer<6.5&&a.speed<2.2&&now-lastHornAt>4500&&mode!=="done"){
      lastHornAt=now;
      tone(370,0.22,0,"square",0.045);tone(466,0.22,0,"square",0.045);
    }
  }
  /* slow into turns, and signal the turn we are about to make */
  var segHeading=Math.atan2(f.uz,f.ux);
  var headDiff=Math.atan2(Math.sin(segHeading-a.heading),Math.cos(segHeading-a.heading));
  if(Math.abs(headDiff)>0.45)target=Math.min(target,3.4);
  a.turnSignal=Math.abs(headDiff)>0.34?(headDiff>0?1:-1):0;
  if(hardStop)target=0;
  a.braking=target<a.speed-0.35;
  var accel=target>a.speed?2.4:6.5;
  a.prevSpeed=a.speed;
  a.speed+=clamp(target-a.speed,-accel*dt,accel*dt);
  if(hardStop&&a.speed<0.4)a.speed=0;
  a.s+=a.speed*dt;
  a.travel+=a.speed*dt;
  /* reached the end of the segment: turn at the intersection */
  var guard=0;
  while(a.s>=f.e.len&&guard++<4){
    var overflow=a.s-f.e.len;
    var nodeKey=a.dir>0?f.e.kb:f.e.ka;
    var next=chooseNextEdge(a,nodeKey,f.ux,f.uz);
    if(!next){a.s=f.e.len-0.1;a.speed=0;break}
    var ne=agentEdges[next.e];
    a.baseOffset=agentBaseOffset(a,ne,next.dir,f.nx,f.nz,a.baseOffset);
    a.edge=next.e;a.dir=next.dir;a.s=overflow;
    f=agentFrame(a);
  }
  a.offset=lerp(a.offset,a.baseOffset,1-Math.exp(-dt*2.0));
  f=agentFrame(a);
  /* Visual position chases the path point with a critically-damped
     feel (plus speed feed-forward so it does not lag behind on
     straights). Switching segments at a corner used to teleport the
     car sideways by up to a lane width in one frame — through
     kerbs, islands and other cars. Now it arcs through the turn. */
  var lead=a.speed*0.16;
  var tx=f.x+f.ux*lead,tz=f.z+f.uz*lead;
  var k=1-Math.exp(-dt*4.6);
  var pvx=a.vx,pvz=a.vz;
  a.vx+=(tx-a.vx)*k;
  a.vz+=(tz-a.vz)*k;
  a.x=a.vx;a.z=a.vz;
  var mvx=a.vx-pvx,mvz=a.vz-pvz;
  var targetHeading=Math.atan2(f.uz,f.ux);
  if(mvx*mvx+mvz*mvz>0.000004&&a.speed>0.4)
    targetHeading=Math.atan2(mvz,mvx);
  var diff=Math.atan2(Math.sin(targetHeading-a.heading),Math.cos(targetHeading-a.heading));
  var turnRate=dt>0?diff*(1-Math.exp(-dt*4.2))/dt:0;
  a.heading+=diff*(1-Math.exp(-dt*4.2));
  a.heading=Math.atan2(Math.sin(a.heading),Math.cos(a.heading));
  a.steer=lerp(a.steer,clamp(turnRate*0.32,-0.55,0.55),
    1-Math.exp(-dt*7));
  a.model.group.position.set(a.x,0,a.z);
  a.model.group.rotation.y=-a.heading;
}
function animatePedestrian(a,dt,now){
  var m=a.model;
  var speedNorm=clamp(a.speed/1.45,0,1.2);
  a.amp=lerp(a.amp,speedNorm,1-Math.exp(-dt*6));
  a.phase+=dt*(4.2+a.speed*2.4)*Math.max(0.15,a.amp);
  var swing=Math.sin(a.phase)*0.46*a.amp;
  var childish=(a.pedKind==="boy"||a.pedKind==="girl")?1.25:1;
  m.legL.hip.rotation.z=swing;
  m.legR.hip.rotation.z=-swing;
  m.legL.knee.rotation.z=-(0.05+0.72*Math.max(0,Math.cos(a.phase-0.45)))*a.amp;
  m.legR.knee.rotation.z=-(0.05+0.72*Math.max(0,Math.cos(a.phase+Math.PI-0.45)))*a.amp;
  m.armL.shoulder.rotation.z=-swing*0.66*childish;
  m.armR.shoulder.rotation.z=swing*0.66*childish;
  m.armL.elbow.rotation.z=0.16+0.26*Math.max(0,Math.sin(a.phase))*a.amp;
  m.armR.elbow.rotation.z=0.16+0.26*Math.max(0,-Math.sin(a.phase))*a.amp;
  m.hips.position.y=m.hipH+Math.abs(Math.sin(a.phase))*0.024*a.amp*childish;
  m.hips.rotation.x=Math.sin(a.phase)*0.032*a.amp;
  m.hips.rotation.y=Math.sin(a.phase)*0.055*a.amp;
  /* look around while paused; glance naturally at the rider when passing */
  var look=0;
  if(now<a.pauseUntil)look=Math.sin(now*0.0011+a.seed)*0.55;
  else{
    var dx=player.x-a.x,dz=player.z-a.z;
    if(dx*dx+dz*dz<36){
      var rel=((Math.atan2(dz,dx)-a.heading+Math.PI*3)%(Math.PI*2))-Math.PI;
      if(Math.abs(rel)<1.2)look=clamp(rel,-0.65,0.65);
    }
  }
  a.lookYaw=lerp(a.lookYaw,look,1-Math.exp(-dt*4));
  m.head.rotation.y=-a.lookYaw;
  m.head.rotation.z=Math.sin(a.phase*2)*0.018*a.amp;
  if(a.dog){ /* the leash hand stays forward, holding the lead */
    var holdArm=a.dogSide>0?m.armL:m.armR;
    holdArm.shoulder.rotation.z=0.52+Math.sin(a.phase)*0.04*a.amp;
    holdArm.elbow.rotation.z=0.30;
  }
}
function animateCar(a,dt,now){
  var m=a.model;
  m.wheels.forEach(function(w){w.rotation.z-=a.speed*dt/0.345});
  m.frontPivots.forEach(function(p){p.rotation.y=-a.steer});
  /* suspension: pitch under braking/acceleration, roll into turns,
     a gentle bounce over the road surface, idle tremble at a stop */
  var accelNow=dt>0?(a.speed-a.prevSpeed)/dt:0;
  var pitch=clamp(accelNow*0.011,-0.045,0.035);
  var roll=clamp(-a.steer*a.speed*0.011,-0.05,0.05);
  var bounce=Math.sin(a.travel*2.3+a.seed)*0.011*clamp(a.speed/7,0,1)+
    (a.speed<0.2?Math.sin(now*0.085+a.seed)*0.0035:0);
  m.bodyG.rotation.z=lerp(m.bodyG.rotation.z,pitch,1-Math.exp(-dt*7));
  m.bodyG.rotation.x=lerp(m.bodyG.rotation.x,roll,1-Math.exp(-dt*6));
  m.bodyG.position.y=bounce;
  m.brakeMat.color.setHex(a.braking?0xff2a1a:0x8a2018);
  var blink=(now/330+a.seed)%2<1;
  /* local +z is the car's right side; turnSignal>0 is a right turn */
  m.indMatL.color.setHex(a.turnSignal>0&&blink?0xffa018:0x7a4a14);
  m.indMatR.color.setHex(a.turnSignal<0&&blink?0xffa018:0x7a4a14);
}
var _leashDir=new THREE.Vector3(),_leashUp=new THREE.Vector3(0,1,0);
function updateDog(a,dt,now){
  var dog=a.dog;if(!dog)return;
  var on=a.active;
  dog.group.visible=on;a.leash.visible=on;
  if(!on)return;
  var fx=Math.cos(a.heading),fz=Math.sin(a.heading);
  var nx=-fz,nz=fx; /* owner's right-hand side */
  /* keep the dog on the pavement: pick the side with more clearance
     from asphalt, and let the dog drift across behind the owner if
     that side ever flips (crossing a street, turning a corner) */
  var side=a.dogSide;
  var clearPlus=roadClearance(a.x+nx*0.78,a.z+nz*0.78).c;
  var clearMinus=roadClearance(a.x-nx*0.78,a.z-nz*0.78).c;
  if(clearPlus>clearMinus+0.55)side=1;
  else if(clearMinus>clearPlus+0.55)side=-1;
  a.dogSide=side;
  var tx=a.x+fx*0.78+nx*side*0.74;
  var tz=a.z+fz*0.78+nz*side*0.74;
  if(dog.px===undefined){dog.px=tx;dog.pz=tz;dog.heading=a.heading}
  var k=1-Math.exp(-dt*3.4);
  dog.px+=(tx-dog.px)*k;
  dog.pz+=(tz-dog.pz)*k;
  var dh=((a.heading-dog.heading+Math.PI*3)%(Math.PI*2))-Math.PI;
  dog.heading+=dh*(1-Math.exp(-dt*4.5));
  dog.group.position.set(dog.px,0,dog.pz);
  dog.group.rotation.y=-dog.heading;
  /* trot: diagonal leg pairs, body bob, wagging tail, floppy ears */
  var sp=clamp(a.speed/1.4,0,1.2);
  dog.phase+=dt*(3.2+a.speed*4.6)*Math.max(0.12,sp);
  var swing=Math.sin(dog.phase)*0.62*sp;
  dog.legs[0].rotation.z=swing;dog.legs[3].rotation.z=swing;
  dog.legs[1].rotation.z=-swing;dog.legs[2].rotation.z=-swing;
  dog.bodyG.position.y=0.52+Math.abs(Math.sin(dog.phase))*0.028*sp;
  dog.bodyG.rotation.z=Math.sin(dog.phase)*0.03*sp;
  dog.tail.rotation.y=Math.sin(now*0.012+dog.phase)*0.55;
  dog.tail.rotation.z=0.12+Math.sin(now*0.006+a.seed)*0.12;
  /* sniff the ground while the owner is stopped to chat */
  var sniff=(now<a.pauseUntil)?0.62:Math.sin(now*0.0016+a.seed)*0.09;
  dog.head.rotation.z=lerp(dog.head.rotation.z,-sniff,1-Math.exp(-dt*3.5));
  dog.head.rotation.y=Math.sin(now*0.0011+a.seed*2)*0.24*(1-sp*0.6);
  /* leash from the owner's hand to the collar */
  var handY=1.02*(a.model.scale||1);
  var hx=a.x+fx*0.24+nx*side*0.24,hz=a.z+fz*0.24+nz*side*0.24;
  var cx=dog.px+Math.cos(dog.heading)*0.42*dog.scale;
  var cz=dog.pz+Math.sin(dog.heading)*0.42*dog.scale;
  var cy=0.74*dog.scale;
  _leashDir.set(cx-hx,cy-handY,cz-hz);
  var len=_leashDir.length()||0.001;
  a.leash.position.set((hx+cx)/2,(handY+cy)/2,(hz+cz)/2);
  a.leash.scale.set(1,len,1);
  a.leash.quaternion.setFromUnitVectors(_leashUp,_leashDir.normalize());
}
function animateCat(a,dt,now){
  var m=a.model;
  var sitting=now<a.pauseUntil&&!a.crossing;
  m.sit=lerp(m.sit,sitting?1:0,1-Math.exp(-dt*4));
  var sp=clamp(a.speed/1.1,0,1.2)*(1-m.sit);
  m.phase+=dt*(4.2+a.speed*5.2)*Math.max(0.1,sp);
  var swing=Math.sin(m.phase)*0.55*sp;
  m.legs[0].rotation.z=swing-m.sit*0.12;
  m.legs[3].rotation.z=swing+m.sit*1.15;
  m.legs[1].rotation.z=-swing-m.sit*0.12;
  m.legs[2].rotation.z=-swing+m.sit*1.15;
  m.bodyG.position.y=0.3-m.sit*0.085+Math.abs(Math.sin(m.phase))*0.014*sp;
  m.bodyG.rotation.z=m.sit*0.52+Math.sin(m.phase)*0.025*sp;
  m.tail.rotation.y=Math.sin(now*0.0022+a.seed)*0.4;
  m.tail.rotation.z=0.1+m.sit*0.55+Math.sin(now*0.003+a.seed)*0.1;
  m.head.rotation.z=-m.sit*0.42;
  m.head.rotation.y=Math.sin(now*0.0009+a.seed*3)*0.55*m.sit+
    Math.sin(now*0.0017+a.seed)*0.12;
}
function updateAgents(dt,now){
  /* soft shade thrown away from the sun, turning with the rider */
  var airH=Math.max(0,player.y-player.ground);
  var reach=0.18+airH*.11;
  playerShade.position.set(player.x-activeSunDir.x*reach,
    player.ground+0.152,player.z-activeSunDir.z*reach);
  playerShade.rotation.y=-player.heading;
  var shadeScale=clamp(1.02+airH*0.10,1.02,1.45);
  playerShade.scale.set(shadeScale,1,shadeScale);
  var baseShadeOp=quality==="low"?0.41:0.20;
  playerShade.material.opacity=clamp(baseShadeOp-airH*0.04,0.08,baseShadeOp);
  agentCheckTimer-=dt;
  var doCheck=agentCheckTimer<=0;
  if(doCheck)agentCheckTimer=0.5;
  peds.forEach(function(a){
    if(!a.active)return;
    if(a.follow){
      var lead=a.follow;
      if(!lead.active){a.model.group.visible=false;return}
      a.model.group.visible=true;
      a.speed=lead.speed;a.pauseUntil=lead.pauseUntil;
      a.crossing=lead.crossing;a.crossX=lead.crossX;a.crossZ=lead.crossZ;
      if(lead.trans){
        /* follow through the junction/crosswalk, just behind the lead */
        var at=transPointAt(lead.trans,Math.max(0,lead.trans.dist-0.85));
        a.x=at.x;a.z=at.z;
        a.edge=lead.edge;a.dir=lead.dir;
      }else{
        a.edge=lead.edge;a.dir=lead.dir;
        a.s=Math.max(0,lead.s-0.28);
        var le=agentEdges[lead.edge];
        a.baseOffset=clampPedOffset(le,
          lead.baseOffset+a.followSide*0.65,lead.dir);
        a.offset=lerp(a.offset,a.baseOffset,1-Math.exp(-dt*3));
        a.offset=clampPedOffset(le,a.offset,lead.dir);
        var f=agentFrame(a);
        a.x=f.x;a.z=f.z;
      }
      var diff=((lead.heading-a.heading+Math.PI*3)%(Math.PI*2))-Math.PI;
      a.heading+=diff*(1-Math.exp(-dt*5));
      a.model.group.position.set(a.x,0,a.z);
      a.model.group.rotation.y=-a.heading;
    }else{
      advanceAgent(a,dt,now);
      if(doCheck){
        var d=Math.hypot(a.x-player.x,a.z-player.z);
        if(d>185)respawnAgent(a);
        else if(!a.crossing&&d>35&&roadClearance(a.x,a.z).c<-0.3){
          /* somehow well onto asphalt away from any zebra (a path
             crossing a street, a pinched corner): quietly relocate
             far from the player rather than stroll down the road */
          respawnAgent(a);
        }
        else if(!a.trans&&pointInsideBuilding(a.x,a.z)){
          /* sidewalk pinched by a building: hug the kerb side of the
             sidewalk; if even that is inside, respawn elsewhere —
             never flip across the road to the other sidewalk */
          var e=agentEdges[a.edge];
          a.baseOffset=Math.sign(a.baseOffset||1)*
            (e.cls<=3?e.w/2+0.42:Math.abs(a.baseOffset)*0.6);
          var f2=agentFrame(a);
          if(pointInsideBuilding(f2.x,f2.z))respawnAgent(a);
        }
      }
    }
    animatePedestrian(a,dt,now);
    updateDog(a,dt,now);
  });
  cats.forEach(function(a){
    if(!a.active)return;
    advanceAgent(a,dt,now);
    if(doCheck){
      var d=Math.hypot(a.x-player.x,a.z-player.z);
      if(d>175)respawnAgent(a);
      else if(!a.crossing&&d>35&&roadClearance(a.x,a.z).c<-0.3)
        respawnAgent(a);
    }
    animateCat(a,dt,now);
  });
  cars.forEach(function(a){
    if(!a.active)return;
    advanceAgent(a,dt,now);
    animateCar(a,dt,now);
    if(doCheck&&Math.hypot(a.x-player.x,a.z-player.z)>195)respawnAgent(a);
  });
}
/* soft, friendly collisions: nobody gets hurt, everybody slows down */
function collideAgents(){
  if(mode!=="free"&&mode!=="mission")return;
  var now=performance.now();
  if(player.y-player.ground<1.15){
    for(var i=0;i<peds.length;i++){
      var a=peds[i];if(!a.active)continue;
      var dx=player.x-a.x,dz=player.z-a.z,d2=dx*dx+dz*dz;
      if(d2>0.85*0.85)continue;
      var d=Math.sqrt(d2)||0.001,nx=dx/d,nz=dz/d;
      player.x=a.x+nx*0.85;player.z=a.z+nz*0.85;
      if(now>a.coolUntil){
        a.coolUntil=now+1200;
        player.speed*=0.45;
        var pFrame=agentFrame(a),pLat=dx*pFrame.nx+dz*pFrame.nz;
        a.dodge=clamp(a.dodge+(pLat>0?-0.8:0.8),-1.2,1.2);
        tone(520,0.14,0,"sine",0.07);
        if(now-lastPedToastAt>7000){
          lastPedToastAt=now;
          toast("סליחה! 🙏","עובר האורח זז הצידה — סעו בזהירות במדרכה");
        }
      }
    }
  }
  if(player.y-player.ground<1.6){
    for(var j=0;j<cars.length;j++){
      var c=cars[j];if(!c.active)continue;
      var rx=player.x-c.x,rz=player.z-c.z;
      if(rx*rx+rz*rz>16)continue;
      var fx=Math.cos(c.heading),fz=Math.sin(c.heading);
      var fwd=rx*fx+rz*fz,lat=rx*(-fz)+rz*fx;
      var halfL=c.model.L/2+0.42,halfW=c.model.W/2+0.42;
      if(Math.abs(fwd)>=halfL||Math.abs(lat)>=halfW)continue;
      var penL=halfL-Math.abs(fwd),penW=halfW-Math.abs(lat);
      if(penW<penL){
        var sgn=lat>=0?1:-1;
        player.x+=(-fz)*(sgn*halfW-lat);
        player.z+=fx*(sgn*halfW-lat);
      }else{
        var sgn2=fwd>=0?1:-1;
        player.x+=fx*(sgn2*halfL-fwd);
        player.z+=fz*(sgn2*halfL-fwd);
      }
      if(now>c.coolUntil){
        c.coolUntil=now+1500;
        player.speed*=0.35;
        playThud();
        tone(370,0.28,0,"square",0.05);tone(466,0.28,0,"square",0.05);
        if(now-lastCarToastAt>9000){
          lastCarToastAt=now;
          toast("💥 נגעתם במכונית","הנהג צפר — היזהרו בכביש");
        }
      }
    }
  }
}

/* ================= game state ================= */
var player={x:-320,z:430,heading:0,speed:0,vy:0,y:0,ground:0,prevGround:0,air:false,pedal:0,lean:0};
/* ================= live presence =================
   Every connected rider broadcasts position, heading, speed, character,
   vehicle and nickname to the server a few times a second (batched
   heartbeat, never per-frame) and receives the other riders currently
   in Arad. Remote riders are rendered with their own character+vehicle
   model and nickname label, interpolated (with a little dead reckoning)
   between heartbeats, and removed when they stop broadcasting. Works
   for public-link visitors too — the server action is open like the
   leaderboard. A random session id per page load means the same
   nickname on two devices is simply two riders. */
function randomPresenceId(){
  try{
    if(window.crypto&&crypto.randomUUID)return crypto.randomUUID();
  }catch(e){}
  return "s-"+Math.random().toString(36).slice(2,10)+"-"+Date.now().toString(36);
}
/* private id authorizing this client's play/leave; never shown to
   other players (they only receive the separate public id) */
var presenceSessionId=randomPresenceId();
var presencePublicId=randomPresenceId();
function presenceNickname(){
  return getNickname()||("רוכב "+presencePublicId.replace(/-/g,"").slice(0,4));
}
function presenceSnapshot(){
  return {nickname:presenceNickname(),character:selCharacter,vehicle:selVehicle,
    x:player.x,z:player.z,y:player.y,heading:player.heading,
    speed:player.speed,pedal:player.pedal,lean:player.lean,ts:Date.now()};
}
var remotePlayers={}; /* sessionId -> remote rider state */
var presenceOnline=null,presenceOthers=null,presenceInFlight=false,presenceTimer=null;
var presenceLastSent=0,presenceWasPlaying=false,lastJoinToastAt=0;
var REMOTE_RENDER_DIST=240,REMOTE_RENDER_MAX=24;
function updateOnlineUI(){
  var n=presenceOnline;
  var hud=$("onlineHud"),line=$("onlineLine");
  if(hud)hud.textContent=n===null?"👥 …":"👥 "+n+" מחוברים";
  var others=presenceOthers;
  if(line)line.textContent=others===null?"👥 בודק מי רוכב עכשיו בערד…":
    others<=0?"👥 כרגע אף אחד אחר לא רוכב בעיר — שתפו את הקישור וחברים יופיעו לידכם בזמן אמת":
    others===1?"👥 שחקן אחד רוכב עכשיו בערד — תראו אותו בעיר עם הכינוי מעל הראש":
    "👥 "+others+" שחקנים רוכבים עכשיו בערד — תראו אותם בעיר עם הכינוי מעל הראש";
}
function makeNicknameLabel(nickname,charId){
  var tt=textTexture(nickname,{bg:"rgba(14,28,38,0.88)",fg:"#ffffff",
    fontSize:46,border:"rgba(255,154,61,0.95)"});
  var spr=new THREE.Sprite(new THREE.SpriteMaterial({
    map:tt.tex,depthWrite:false,transparent:true}));
  var h=0.54,w=Math.min(3.4,h*tt.aspect);
  spr.scale.set(w,h,1);
  var scale=(CHARACTERS[charId]||CHARACTERS.boy).scale;
  spr.position.set(0,2.18*scale+0.5,0);
  return spr;
}
function upsertRemotePlayer(sp,now){
  var rp=remotePlayers[sp.sessionId];
  if(!rp){
    rp={sessionId:sp.sessionId,nickname:sp.nickname,
      character:sp.character,vehicle:sp.vehicle,
      x:sp.x,z:sp.z,y:sp.y,heading:sp.heading,speed:sp.speed,
      pedal:sp.pedal,lean:sp.lean,refs:null,label:null,ring:null,
      snap:sp,snapAt:now,lastSeen:now,visible:false};
    remotePlayers[sp.sessionId]=rp;
    /* friendly heads-up when someone joins nearby */
    var d=Math.hypot(sp.x-player.x,sp.z-player.z);
    if((mode==="free"||mode==="mission")&&d<420&&now-lastJoinToastAt>9000){
      lastJoinToastAt=now;
      toast("🚲 "+escHtml(sp.nickname)+" נכנס/ה לעיר",
        (CHARACTERS[sp.character]||CHARACTERS.boy).name+" על "+
        (VEHICLES[sp.vehicle]||VEHICLES.bike).name+
        " · "+Math.round(d)+" מ׳ מכם");
    }
  }
  rp.snap=sp;rp.snapAt=now;rp.lastSeen=now;
  if(rp.nickname!==sp.nickname||rp.character!==sp.character||
     rp.vehicle!==sp.vehicle){
    rp.nickname=sp.nickname;rp.character=sp.character;rp.vehicle=sp.vehicle;
    if(rp.refs){
      if(rp.label){unregisterDisposedTex(rp.label.material.map);rp.label.material.dispose()}
      if(rp.ring){rp.ring.geometry.dispose();rp.ring.material.dispose()}
      disposeRiderRefs(rp.refs);
      rp.refs=null;rp.label=null;rp.ring=null;
    }
  }
  return rp;
}
function ensureRemoteModel(rp){
  if(rp.refs)return;
  rp.refs=buildRemoteRider(rp.character,rp.vehicle);
  rp.label=makeNicknameLabel(rp.nickname,rp.character);
  rp.refs.group.add(rp.label);
  var ring=new THREE.Mesh(new THREE.TorusGeometry(0.95,0.07,8,28),
    new THREE.MeshBasicMaterial({color:0x2e9be6,transparent:true,opacity:0.85}));
  ring.rotation.x=Math.PI/2;ring.position.y=0.06;
  rp.ring=ring;rp.refs.group.add(ring);
  rp.refs.group.position.set(rp.x,rp.y,rp.z);
  rp.refs.group.rotation.y=-rp.heading;
  scene.add(rp.refs.group);
}
function removeRemotePlayer(id){
  var rp=remotePlayers[id];
  if(!rp)return;
  if(rp.label){unregisterDisposedTex(rp.label.material.map);rp.label.material.dispose()}
  if(rp.ring){rp.ring.geometry.dispose();rp.ring.material.dispose()}
  disposeRiderRefs(rp.refs);
  delete remotePlayers[id];
}
function applyPresenceData(data,sentMode){
  presenceOnline=data.online;
  presenceOthers=Math.max(0,data.online-(sentMode==="play"?1:0));
  updateOnlineUI();
  var now=performance.now(),seen={};
  data.players.forEach(function(sp){
    if(sp.sessionId===presencePublicId)return;
    seen[sp.sessionId]=true;
    upsertRemotePlayer(sp,now);
  });
  Object.keys(remotePlayers).forEach(function(id){
    if(!seen[id])removeRemotePlayer(id);
  });
}
function syncPresenceNow(forceMode){
  if(presenceInFlight&&!forceMode)return;
  var playing=!document.hidden&&(mode==="free"||mode==="mission"||mode==="done");
  var m=forceMode||(playing?"play":"watch");
  var snap=presenceSnapshot();
  var wrappedHeading=Math.atan2(Math.sin(snap.heading),Math.cos(snap.heading));
  presenceInFlight=true;presenceLastSent=Date.now();
  hooks.syncPresence({
    sessionId:presenceSessionId,publicId:presencePublicId,mode:m,
    nickname:snap.nickname,character:snap.character,vehicle:snap.vehicle,
    x:clamp(snap.x,-3200,3800),z:clamp(snap.z,-3400,3400),
    y:clamp(snap.y,-4,6),heading:wrappedHeading,
    speed:clamp(snap.speed,-35,35),
    pedal:((snap.pedal%(Math.PI*2))+Math.PI*2)%(Math.PI*2),
    lean:clamp(snap.lean,-1.5,1.5)
  }).then(function(data){
    presenceInFlight=false;
    if(m!=="leave")applyPresenceData(data,m);
  }).catch(function(){
    presenceInFlight=false; /* offline / transient: next heartbeat retries */
  });
}
function presenceTick(){
  if(destroyed)return;
  var playing=!document.hidden&&(mode==="free"||mode==="mission"||mode==="done");
  if(playing&&!presenceWasPlaying)syncPresenceNow("play");
  else if(!playing&&presenceWasPlaying)syncPresenceNow("leave");
  else if(playing){
    /* ~3 heartbeats/sec while moving, slower when standing still */
    var interval=Math.abs(player.speed)>0.6?340:1100;
    if(Date.now()-presenceLastSent>=interval)syncPresenceNow();
  }else if(!document.hidden){
    /* menu/select: just keep the online count + nearby riders fresh */
    if(Date.now()-presenceLastSent>=3000)syncPresenceNow();
  }
  presenceWasPlaying=playing;
}
function startPresence(){
  updateOnlineUI();
  syncPresenceNow();
  presenceTimer=setInterval(presenceTick,160);
  on(window,"pagehide",function(){syncPresenceNow("leave")});
  on(document,"visibilitychange",function(){
    if(document.hidden){
      clearInputs();
      if(presenceWasPlaying)syncPresenceNow("leave");
    }else syncPresenceNow();
  });
}
function updateRemotePlayers(dt,now){
  var list=Object.keys(remotePlayers).map(function(id){return remotePlayers[id]});
  /* render only the nearest riders; everyone is counted regardless */
  list.sort(function(a,b){
    return dist2(a.x,a.z,player.x,player.z)-dist2(b.x,b.z,player.x,player.z);
  });
  list.forEach(function(rp,rank){
    if(now-rp.lastSeen>14000){removeRemotePlayer(rp.sessionId);return}
    var sp=rp.snap;
    /* dead reckoning: extrapolate the last snapshot a little, then
       smooth toward it — no judder between heartbeats */
    var age=Math.min(0.55,(sp.ageMs+(now-rp.snapAt))/1000);
    var tx=sp.x+Math.cos(sp.heading)*sp.speed*age;
    var tz=sp.z+Math.sin(sp.heading)*sp.speed*age;
    if(Math.hypot(tx-rp.x,tz-rp.z)>28){rp.x=tx;rp.z=tz;rp.heading=sp.heading}
    var k=1-Math.exp(-dt*7);
    rp.x=lerp(rp.x,tx,k);rp.z=lerp(rp.z,tz,k);
    rp.y=lerp(rp.y,sp.y,1-Math.exp(-dt*10));
    var dh=Math.atan2(Math.sin(sp.heading-rp.heading),Math.cos(sp.heading-rp.heading));
    rp.heading+=dh*(1-Math.exp(-dt*8));
    rp.speed=lerp(rp.speed,sp.speed,k);
    rp.lean=lerp(rp.lean,sp.lean,k);
    rp.pedal+=rp.speed*dt*(VEHICLES[rp.vehicle]||VEHICLES.bike).cadence;
    var d=Math.hypot(rp.x-player.x,rp.z-player.z);
    var show=rank<REMOTE_RENDER_MAX&&d<REMOTE_RENDER_DIST;
    if(show)ensureRemoteModel(rp);
    if(rp.refs){
      rp.refs.group.visible=show;
      if(show){
        rp.refs.group.position.set(rp.x,rp.y,rp.z);
        rp.refs.group.rotation.y=-rp.heading;
        animateRemoteRider(rp.refs,rp.vehicle,rp.pedal,rp.speed,rp.lean,rp.y,dt);
        if(rp.ring){
          var pulse=1+Math.sin(now*0.005+rp.x)*0.08;
          rp.ring.scale.set(pulse,pulse,1);
        }
      }
    }
    rp.visible=show;
  });
}
var mode="menu"; /* menu | free | mission */
var score=0,camMode=0,camYawOff=0,menuAngle=0,menuPedal=0;
/* POV distances, cycled by the 🎥 button or the C key. "wide" matches
   the reference screenshot: rider smaller in frame, long view ahead. */
var CAM_MODES=[
  {name:"מצלמת רדיפה 🎥",dist:4.7,h:2.2,ahead:7.5,lookH:1.22,fov:55},
  {name:"מבט רחב 📷",dist:7.6,h:3.1,ahead:12,lookH:1.35,fov:60},
  {name:"מצלמה רחוקה 🔭",dist:20,h:10.5,ahead:12,lookH:2.0,fov:55},
  {name:"מבט מלמעלה 🗺",dist:9.5,h:27,ahead:5,lookH:0.6,fov:55}
];
var camCur={dist:4.7,h:2.2,ahead:7.5,lookH:1.22,fov:55}; /* smoothed */
var mission=null,missionTime=0,discovered={},discoverCount=0;
var keys={},touch={pedal:false,brake:false,left:false,right:false};
var lastStreet="",streetTimer=0,visTimer=0,surface="road";

function poiByName(name){
  for(var i=0;i<D.poi.length;i++)if(D.poi[i][0]===name)return D.poi[i];
  return null;
}
var MISSION_DEFS=[
  ["קניון ערד","שוק עירוני","מהקניון לשוק העירוני"],
  ["ספריה עירונית","איצטדיון עירוני","מהספרייה לאיצטדיון"],
  ["עיריית ערד","פארק יהושפט","מהעירייה לפארק יהושפט"],
  ["תחנה מרכזית ערד","קאנטרי קלאב ערד","מהתחנה המרכזית לקאנטרי"],
  ["מוזיאון ערד","מצפה חסד","מהמוזיאון למצפה חסד"],
  ["בית ספר חלמיש","מרכז מסחרי צים סנטר","מחלמיש לצים סנטר"],
  ["פארק הנשרים","היכל הספורט ערד","מפארק הנשרים להיכל הספורט"],
  ["פארק צפוני","מצפה מואב","מהפארק הצפוני למצפה מואב"]
];
var missions=MISSION_DEFS.map(function(def){
  var a=poiByName(def[0]),b=poiByName(def[1]);
  var ra=nearestRoad(a[2],a[3],3),rb=nearestRoad(b[2],b[3],3);
  /* the stadium mission finishes on the pitch itself, down in the bowl */
  var to=def[1]==="איצטדיון עירוני"?{x:ST.cx,z:ST.cz}
    :def[1]==="שוק עירוני"?{x:-562,z:716} /* market south plaza */
    :def[1]==="מצפה מואב"?{x:2552,z:-66} /* observation plaza */
    :{x:rb.x,z:rb.z};
  /* the bus-station mission starts on Yehuda st in front of the
     terminal facade (the nearest mapped road is a service lane behind
     the building, which put the camera inside the terminal) */
  var from=def[0]==="תחנה מרכזית ערד"
    ?{x:-336.2,z:405,ang:-0.464}
    :def[0]==="קניון ערד"?{x:-500,z:92,ang:1.95} /* mall forecourt */
    :def[0]==="פארק הנשרים"?{x:-1617,z:1109,ang:-1.15} /* park path */
    :{x:ra.x,z:ra.z,ang:ra.ang};
  var straight=Math.hypot(to.x-from.x,to.z-from.z);
  return {fromName:def[0],toName:def[1],title:def[2],
    from:from,to:to,
    dist:straight,par:Math.max(35,straight*1.32/8.6),best:null,bestStars:0};
});
function spawnAt(x,z,ang){
  player.x=x;player.z=z;player.speed=0;player.vy=0;player.air=false;
  player.ground=stadiumGroundY(x,z);
  player.prevGround=player.ground;
  player.y=player.ground;
  prevPlayerX=x;prevPlayerZ=z;
  player.heading=ang!==undefined?ang:0;
  camYawOff=0;
}
function startFree(){
  mode="free";mission=null;beacon.visible=false;
  var c=poiByName("עיריית ערד"),r=nearestRoad(c[2],c[3],2);
  spawnAt(r.x,r.z,r.ang);
  showGame();
  toast("רכיבה חופשית בערד","גלו את העיר — שכונות, פארקים ומצפים");
}
function startMission(idx){
  var m=missions[idx];
  mode="mission";mission=m;mission.idx=idx;missionTime=0;
  spawnAt(m.from.x,m.from.z,m.from.ang);
  /* face roughly toward target if road direction is opposite */
  var toAng=Math.atan2(m.to.z-m.from.z,m.to.x-m.from.x);
  var diff=Math.abs(((toAng-player.heading+Math.PI*3)%(Math.PI*2))-Math.PI);
  if(diff>Math.PI/2)player.heading+=Math.PI;
  beacon.position.set(m.to.x,stadiumGroundY(m.to.x,m.to.z),m.to.z);beacon.visible=true;
  showGame();
  toast("שליחות: "+m.title,"הגיעו ל"+m.toName+" · זמן יעד "+fmtTime(m.par));
}
function showGame(){
  ensureAgents(true); /* fresh ring of pedestrians & traffic around the start */
  $("start").classList.add("hidden");
  $("selectScreen").classList.add("hidden");
  $("finishOverlay").classList.add("hidden");
  $("hud").classList.remove("hidden");
  var inMission=mode==="mission";
  $("missionBox").classList.toggle("hidden",!inMission);
  $("navArrow").classList.toggle("hidden",!inMission);
  $("discoverHud").classList.toggle("hidden",inMission);
  updateDiscoverHud();
  if(inMission){
    $("missionTitle").textContent=VEHICLES[selVehicle].emoji+" "+mission.title;
    $("missionProgFill").style.width="0%";
  }
  $("speed").textContent="0";
  var ringInit=$("speedRing");
  if(ringInit){
    ringInit.setAttribute("value","0");
    ringInit.style.setProperty("--value","0");
    ringInit.setAttribute("aria-valuetext","0 קמ״ש");
    ringInit.classList.remove("boost");
  }
  var stagInit=$("surfaceTag");
  if(stagInit){
    stagInit.textContent=(typeof SURFACE_LABELS!=="undefined"&&SURFACE_LABELS[surface])||"כביש";
    stagInit.classList.remove("boost");
  }
  var bVigInit=$("boostVignette");
  if(bVigInit)bVigInit.classList.remove("on");
  speedFxSmooth=0;speedFovSmooth=0;
  if(gradePass)gradePass.uniforms.uSpeedFx.value=0;
  /* snap chase camera directly behind the spawn position so transitions
     never fly through buildings or pass through the rider's face */
  if(camPos){
    var cm0=CAM_MODES[camMode]||CAM_MODES[0];
    camCur.dist=cm0.dist;camCur.h=cm0.h;camCur.ahead=cm0.ahead;
    camCur.lookH=cm0.lookH;camCur.fov=cm0.fov;
    camPos.set(
      player.x-Math.cos(player.heading)*cm0.dist,
      cm0.h+Math.max(player.y,-1.4),
      player.z-Math.sin(player.heading)*cm0.dist);
    camera.position.copy(camPos);
  }
  if(headlightRig){
    var mp0=TIME_MOODS[timeMood]||TIME_MOODS.golden;
    headlightRig.setPower(mp0.headlightPower,quality,false);
  }
  updateScore();
}
function updateDiscoverHud(){
  var el=$("discoverHud");
  if(el)el.textContent="📍 "+discoverCount+"/"+D.poi.length;
}
function showMenu(){
  mode="menu";beacon.visible=false;
  $("hud").classList.add("hidden");
  $("finishOverlay").classList.add("hidden");
  $("selectScreen").classList.add("hidden");
  $("start").classList.remove("hidden");
  if(headlightRig){
    var mpM=TIME_MOODS[timeMood]||TIME_MOODS.golden;
    headlightRig.setPower(mpM.headlightPower,quality,false);
  }
  renderMissionList();
  loadBoardUI();
}
function updateScore(){$("score").textContent=score.toLocaleString("he-IL")}
var toastTimer=null;
function toast(main,sub){
  var t=$("toast");
  t.innerHTML=main+(sub?"<small>"+sub+"</small>":"");
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer=setTimeout(function(){t.classList.remove("show")},3400);
}
function finishMission(){
  var m=mission,t=missionTime;
  var stars=t<=m.par?3:(t<=m.par*1.45?2:1);
  var pts=Math.round(400+stars*300+Math.max(0,(m.par*1.6-t))*4);
  score+=pts;updateScore();
  var isBest=!m.best||t<m.best;
  if(isBest)m.best=t;
  m.bestStars=Math.max(m.bestStars,stars);
  beacon.visible=false;
  $("finishTitle").textContent="השליחות הושלמה! 🎉";
  $("finishStars").textContent="★★★".slice(0,stars)+"☆☆☆".slice(0,3-stars);
  $("finishStats").innerHTML=
    m.title+"<br>זמן: <b>"+fmtTime(t)+"</b> · זמן יעד: "+fmtTime(m.par)+
    (isBest?"<br>🏆 שיא חדש!":"<br>השיא שלכם: "+fmtTime(m.best))+
    "<br>+"+pts.toLocaleString("he-IL")+" נקודות";
  $("finishOverlay").classList.remove("hidden");
  mode="done";
  player.speed=0;player.lean=0;
  clearInputs();
  var bVigDone=$("boostVignette");if(bVigDone)bVigDone.classList.remove("on");
  var ringDone=$("speedRing");
  if(ringDone){
    ringDone.setAttribute("value","0");
    ringDone.style.setProperty("--value","0");
    ringDone.setAttribute("aria-valuetext","0 קמ״ש");
    ringDone.classList.remove("boost");
  }
  var stagDone=$("surfaceTag");
  if(stagDone){
    stagDone.textContent=(typeof SURFACE_LABELS!=="undefined"&&SURFACE_LABELS[surface])||"כביש";
    stagDone.classList.remove("boost");
  }
  $("speed").textContent="0";
  playSuccess();
  if(particleFX)particleFX.emitCelebration(player.x,player.y,player.z,64);
  onMissionFinished(pts,m);
}

/* ================= audio ================= */
var audioCtx=null,masterGain=null,windGain=null,motorGain=null,motorOsc=null,soundMuted=false,lastBrakeSound=0;
function initAudio(){
  if(audioCtx){if(audioCtx.state==="suspended")audioCtx.resume();return}
  try{
    audioCtx=new (window.AudioContext||window.webkitAudioContext)();
    masterGain=audioCtx.createGain();
    masterGain.gain.value=soundMuted?0:1;
    masterGain.connect(audioCtx.destination);
    var len=audioCtx.sampleRate*2,buf=audioCtx.createBuffer(1,len,audioCtx.sampleRate);
    var data=buf.getChannelData(0);
    for(var i=0;i<len;i++)data[i]=Math.random()*2-1;
    var src=audioCtx.createBufferSource();src.buffer=buf;src.loop=true;
    var filt=audioCtx.createBiquadFilter();filt.type="lowpass";filt.frequency.value=420;
    windGain=audioCtx.createGain();windGain.gain.value=0;
    src.connect(filt);filt.connect(windGain);windGain.connect(masterGain);
    src.start();
    /* subtle electric drive hum for e-bike / e-scooter */
    motorOsc=audioCtx.createOscillator();motorOsc.type="triangle";motorOsc.frequency.value=78;
    var mFilt=audioCtx.createBiquadFilter();mFilt.type="lowpass";mFilt.frequency.value=260;
    motorGain=audioCtx.createGain();motorGain.gain.value=0;
    motorOsc.connect(mFilt);mFilt.connect(motorGain);motorGain.connect(masterGain);
    motorOsc.start();
  }catch(e){}
}
function closeAudio(){
  if(!audioCtx)return;
  try{if(motorOsc)motorOsc.stop()}catch(e){}
  try{audioCtx.close()}catch(e){}
  audioCtx=null;masterGain=null;windGain=null;motorGain=null;motorOsc=null;
}
function toggleMute(){
  soundMuted=!soundMuted;
  if(masterGain&&audioCtx)masterGain.gain.setTargetAtTime(soundMuted?0:1,audioCtx.currentTime,0.03);
  var btn=$("muteBtn");
  if(btn){
    btn.innerHTML=icon(soundMuted?"muted":"sound");
    btn.setAttribute("aria-pressed",soundMuted?"true":"false");
    btn.setAttribute("aria-label",soundMuted?"הפעלת שמע":"השתקת שמע");
  }
  toast(soundMuted?"🔇 השמע הושתק":"🔊 השמע הופעל","כפתור 🔊 או מקש N");
}
function tone(freq,dur,delay,type,vol){
  if(!audioCtx||soundMuted)return;
  var t0=audioCtx.currentTime+(delay||0);
  var o=audioCtx.createOscillator(),g=audioCtx.createGain();
  o.type=type||"sine";o.frequency.value=freq;
  g.gain.setValueAtTime(vol||0.16,t0);
  g.gain.exponentialRampToValueAtTime(0.001,t0+dur);
  o.connect(g);g.connect(masterGain||audioCtx.destination);
  o.start(t0);o.stop(t0+dur+0.05);
}
function playBell(){initAudio();tone(1568,0.7,0,"sine",0.2);tone(2093,0.55,0.02,"sine",0.1);tone(1568,0.7,0.22,"sine",0.16)}
function playSuccess(){[523,659,784,1047].forEach(function(f,i){tone(f,0.5,i*0.13,"triangle",0.18)})}
function playDiscovery(){tone(659,0.22,0,"triangle",0.11);tone(988,0.34,0.09,"triangle",0.12)}
function playJumpSound(){
  if(!audioCtx||soundMuted)return;
  var t0=audioCtx.currentTime,o=audioCtx.createOscillator(),g=audioCtx.createGain();
  o.type="triangle";o.frequency.setValueAtTime(220,t0);
  o.frequency.exponentialRampToValueAtTime(420,t0+0.15);
  g.gain.setValueAtTime(0.08,t0);g.gain.exponentialRampToValueAtTime(0.001,t0+0.18);
  o.connect(g);g.connect(masterGain||audioCtx.destination);
  o.start(t0);o.stop(t0+0.2);
}
function playBrakeSound(){
  var now=performance.now();
  if(!audioCtx||soundMuted||now-lastBrakeSound<900)return;
  lastBrakeSound=now;
  tone(920,0.09,0,"sawtooth",0.022);
}
function playThud(){tone(72,0.22,0,"sine",0.3)}

/* ================= input ================= */
function clearInputs(){
  keys={};
  touch.pedal=false;touch.brake=false;touch.left=false;touch.right=false;
  ["tPedal","tBrake","tLeft","tRight"].forEach(function(id){
    var el=$(id);if(el)el.classList.remove("on");
  });
}
var _canTransitionDisplay;
function canTransitionDisplay(){
  if(_canTransitionDisplay!==undefined)return _canTransitionDisplay;
  if(!window.CSS||!window.CSS.supports||!window.CSS.supports("transition-behavior","allow-discrete")||!document.body)
    return false;
  var probe=document.createElement("div");
  probe.style.cssText="transition: display 1s allow-discrete !important; display: block;";
  document.body.appendChild(probe);
  getComputedStyle(probe).display;
  probe.style.display="none";
  _canTransitionDisplay=getComputedStyle(probe).display==="block";
  probe.remove();
  return _canTransitionDisplay;
}
function supportsTopLayerExit(){
  return Boolean(window.CSS&&window.CSS.supports&&window.CSS.supports("overlay","auto")&&canTransitionDisplay());
}
function closeHelpDialog(){
  var dlg=$("helpDialog");
  if(!dlg||!dlg.open)return;
  if(!supportsTopLayerExit()){
    if(dlg.hasAttribute("data-closing"))return;
    dlg.setAttribute("data-closing","");
    var anims=typeof dlg.getAnimations==="function"?dlg.getAnimations({subtree:true}):[];
    var finish=function(){
      if(!dlg.hasAttribute("data-closing"))return;
      dlg.removeAttribute("data-closing");
      if(dlg.open){
        if(typeof dlg.close==="function")dlg.close();
        else dlg.removeAttribute("open");
      }
    };
    if(anims.length>0){
      Promise.race([
        Promise.allSettled(anims.map(function(a){return a.finished})),
        new Promise(function(r){setTimeout(r,380)})
      ]).then(finish);
      return;
    }
    dlg.removeAttribute("data-closing");
  }
  if(typeof dlg.close==="function")dlg.close();
  else dlg.removeAttribute("open");
}
function openHelpDialog(){
  var dlg=$("helpDialog");
  if(!dlg)return;
  dlg.removeAttribute("data-closing");
  clearInputs();
  if(typeof dlg.showModal==="function"){if(!dlg.open)dlg.showModal()}
  else dlg.setAttribute("open","");
}
on(window,"blur",clearInputs);
on(window,"keydown",function(e){
  if(e.target&&(e.target.tagName==="INPUT"||e.target.tagName==="TEXTAREA"))return;
  var helpDlg=$("helpDialog");
  if(helpDlg&&helpDlg.open){
    if(e.code==="KeyH"){e.preventDefault();closeHelpDialog()}
    return;
  }
  keys[e.code]=true;initAudio();
  if(["ArrowUp","ArrowDown","ArrowLeft","ArrowRight","Space"].indexOf(e.code)>=0)e.preventDefault();
  if(mapOpen){
    if(e.code==="Escape"||e.code==="KeyM"){e.preventDefault();hideBigMap();return}
    if(e.code==="Equal"||e.code==="NumpadAdd"){e.preventDefault();zoomMapAt(1.35);return}
    if(e.code==="Minus"||e.code==="NumpadSubtract"){e.preventDefault();zoomMapAt(1/1.35);return}
    if(e.code==="Digit0"||e.code==="Numpad0"){e.preventDefault();resetMapView();return}
    return;
  }
  if(e.code==="Space"&&mode!=="menu"&&mode!=="select")jump();
  if(e.code==="KeyC"||e.code==="KeyV")cycleCam();
  if(e.code==="KeyT")applyTimeMood(nextTimeMood(timeMood),true);
  if(e.code==="KeyB")playBell();
  if(e.code==="KeyM")toggleBigMap();
  if(e.code==="KeyN")toggleMute();
  if(e.code==="KeyH"||e.key==="?"){e.preventDefault();openHelpDialog();return}
  if(e.code==="KeyR")flip180();
  if(mode==="select"){
    if(e.code==="ArrowLeft"){e.preventDefault();stepSelect(-1)}
    if(e.code==="ArrowRight"){e.preventDefault();stepSelect(1)}
    if(e.code==="Enter")confirmSelect();
    if(e.code==="Escape")backSelect();
    return;
  }
  if(e.code==="Escape"){if(mode!=="menu")showMenu()}
});
on(window,"keyup",function(e){keys[e.code]=false});
function bindTouch(id,prop,action){
  var el=$(id);
  function press(e){e.preventDefault();initAudio();el.classList.add("on");if(prop)touch[prop]=true;if(action)action()}
  function release(e){e.preventDefault();el.classList.remove("on");if(prop)touch[prop]=false}
  on(el,"pointerdown",press);
  on(el,"pointerup",release);
  on(el,"pointerleave",release);
  on(el,"pointercancel",release);
  on(el,"contextmenu",function(e){e.preventDefault()});
}
bindTouch("tPedal","pedal");bindTouch("tBrake","brake");
bindTouch("tLeft","left");bindTouch("tRight","right");
bindTouch("tJump",null,function(){jump()});
function jump(){
  if(!player.air&&mode!=="menu"&&mode!=="done"&&mode!=="select"){
    player.vy=6.3;player.air=true;playJumpSound();
  }
}
function cycleCam(){
  if(mode==="menu"||mode==="select")return;
  camMode=(camMode+1)%CAM_MODES.length;
  toast(CAM_MODES[camMode].name,"כפתור 🎥 או מקש C למרחק מצלמה אחר");
}
/* drag to look around */
var dragging=false,dragPointerId=null,lastPX=0;
on(renderer.domElement,"pointerdown",function(e){dragging=true;dragPointerId=e.pointerId;lastPX=e.clientX;initAudio()});
on(window,"pointermove",function(e){
  if(!dragging||e.pointerId!==dragPointerId)return;
  camYawOff=clamp(camYawOff-(e.clientX-lastPX)*0.005,-2.4,2.4);
  lastPX=e.clientX;
});
function endCameraDrag(e){
  if(!dragging||(e&&e.pointerId!==undefined&&e.pointerId!==dragPointerId))return;
  dragging=false;dragPointerId=null;
}
on(window,"pointerup",endCameraDrag);
on(window,"pointercancel",endCameraDrag);

/* ================= physics ================= */
function collideBuildings(){
  var gx=Math.floor(player.x/60),gz=Math.floor(player.z/60);
  for(var i=-1;i<=1;i++)for(var j=-1;j<=1;j++){
    var cell=buildingGrid[(gx+i)+","+(gz+j)];if(!cell)continue;
    for(var k=0;k<cell.length;k++){
      var b=cell[k];
      if(player.x<b.minx-1||player.x>b.maxx+1||player.z<b.minz-1||player.z>b.maxz+1)continue;
      var pts=b.pts;
      /* closest point on polygon boundary */
      var bestD=1e9,bx=0,bz=0;
      for(var e=0;e<pts.length;e++){
        var A=pts[e],Bp=pts[(e+1)%pts.length];
        var dx=Bp[0]-A[0],dz=Bp[1]-A[1],L2=dx*dx+dz*dz||1;
        var t=clamp(((player.x-A[0])*dx+(player.z-A[1])*dz)/L2,0,1);
        var cx=A[0]+dx*t,cz=A[1]+dz*t;
        var d=Math.hypot(player.x-cx,player.z-cz);
        if(d<bestD){bestD=d;bx=cx;bz=cz}
      }
      var inside=pointInPoly(player.x,player.z,pts);
      var R=0.75;
      if(inside||bestD<R){
        var nx=player.x-bx,nz=player.z-bz,nl=Math.hypot(nx,nz);
        if(nl<0.001){nx=Math.cos(player.heading+Math.PI);nz=Math.sin(player.heading+Math.PI);nl=1}
        nx/=nl;nz/=nl;
        if(inside){nx=-nx;nz=-nz}
        player.x=bx+nx*R;player.z=bz+nz*R;
        /* slide along the wall: keep the tangential part of the velocity
           and steer the heading toward the wall direction, instead of
           sticking dead. Head-on hits still stop you (use the 180° flip). */
        var vx=Math.cos(player.heading)*player.speed;
        var vz=Math.sin(player.heading)*player.speed;
        var vn=vx*nx+vz*nz;
        if(vn<0){
          if(-vn>4.5)playThud();
          var tx=vx-vn*nx,tz=vz-vn*nz;
          var tSpeed=Math.hypot(tx,tz);
          if(tSpeed>0.6&&player.speed>0.6){
            var target=Math.atan2(tz,tx);
            var diff=Math.atan2(Math.sin(target-player.heading),Math.cos(target-player.heading));
            player.heading+=diff*0.6;
            player.speed=Math.max(tSpeed*0.92,player.speed*0.3);
          }else{
            player.speed*=0.2;
          }
        }
      }
    }
  }
}

var roadCheckTimer=0;
function stepPlayer(dt){
  var pedal=touch.pedal||keys.ArrowUp||keys.KeyW;
  var brake=touch.brake||keys.ArrowDown||keys.KeyS;
  var left=touch.left||keys.ArrowLeft||keys.KeyA;
  var right=touch.right||keys.ArrowRight||keys.KeyD;
  var boost=keys.ShiftLeft||keys.ShiftRight;
  roadCheckTimer-=dt;
  if(roadCheckTimer<=0){roadCheckTimer=0.15;surface=surfaceAt(player.x,player.z)}
  var V=VEHICLES[selVehicle];
  /* road fastest · sidewalk nearly as fast · path slower · grass/off-road slowest */
  var maxSpeed,accelFactor,dragFactor;
  if(surface==="road"){maxSpeed=boost?V.boost:V.max;accelFactor=1;dragFactor=0.16}
  else if(surface==="sidewalk"){maxSpeed=(boost?V.boost:V.max)*0.92;accelFactor=0.95;dragFactor=0.2}
  else if(surface==="path"){maxSpeed=V.max*0.78;accelFactor=0.8;dragFactor=0.35}
  else if(surface==="grass"){maxSpeed=V.offroad;accelFactor=0.62;dragFactor=V.offDrag}
  else{maxSpeed=V.offroad*0.9;accelFactor=0.55;dragFactor=V.offDrag*1.15}
  dragFactor*=V.drag||1; /* electric motors shrug off drag: 75 קמ״ש on road */
  if(pedal){
    player.speed+=V.accel*accelFactor*dt*(1-Math.max(0,player.speed)/(maxSpeed*1.25));
  }
  if(brake){
    if(player.speed>7.5)playBrakeSound();
    if(player.speed>0.4)player.speed-=11*dt;
    else player.speed=Math.max(-3.2,player.speed-3.5*dt);
  }
  /* drag + rolling resistance */
  player.speed-=player.speed*dragFactor*dt;
  if(!pedal&&!brake)player.speed-=Math.sign(player.speed)*Math.min(Math.abs(player.speed),0.55*dt);
  player.speed=clamp(player.speed,-3.2,75/3.6); /* hard cap: 75 קמ״ש */
  var steer=(right?1:0)-(left?1:0); /* heading grows east->south = right turn */
  var steerRate=V.turn*clamp(Math.abs(player.speed)/5,0,1)/(1+Math.abs(player.speed)*0.045);
  if(player.speed<0)steer=-steer;
  player.heading+=steer*steerRate*dt;
  player.heading=Math.atan2(Math.sin(player.heading),Math.cos(player.heading));
  var targetLean=steer*clamp(Math.abs(player.speed)/14,0,1)*0.42;
  player.lean=lerp(player.lean,targetLean,1-Math.exp(-dt*7));
  prevPlayerX=player.x;prevPlayerZ=player.z;
  player.x+=Math.cos(player.heading)*player.speed*dt;
  player.z+=Math.sin(player.heading)*player.speed*dt;
  /* world bounds: keep inside the mapped city + desert fringe */
  player.x=clamp(player.x,B[0]-420,B[2]+520);
  player.z=clamp(player.z,B[1]-420,B[3]+420);
  /* ground height: street level everywhere, sunken inside the stadium */
  var groundY=stadiumGroundY(player.x,player.z);
  if(player.air){
    player.vy-=16*dt;player.y+=player.vy*dt;
    if(player.y<=groundY){
      if(player.vy<-5.5)playThud();
      if(particleFX&&player.vy<-2.4)particleFX.emitLanding(player.x,groundY,player.z,surface);
      player.y=groundY;player.vy=0;player.air=false;
    }
  }else if(groundY<player.y-0.72){
    player.air=true;player.vy=0; /* rode off a ledge / bank edge */
  }else{
    /* follow stairs, ramps and banks; slopes cost/gain a little speed */
    var dh=groundY-player.prevGround;
    if(Math.abs(dh)>0.001&&Math.abs(player.speed)>0.5)
      player.speed-=clamp(dh,-0.6,0.6)*0.45*Math.sign(player.speed);
    player.y=lerp(player.y,groundY,1-Math.exp(-dt*16));
    if(Math.abs(player.y-groundY)<0.02)player.y=groundY;
  }
  player.prevGround=groundY;
  player.ground=groundY;
  collideBuildings();
  collideStadium();
  collideTerminal();
  collideLandmarks();
  collideTrees();
  collideObstacles();
  collideAgents();
  updateStadiumBall(dt);
  player.pedal+=player.speed*dt*VEHICLES[selVehicle].cadence;
  if(mode==="mission"){
    missionTime+=dt;
    var d=Math.hypot(mission.to.x-player.x,mission.to.z-player.z);
    if(d<20)finishMission();
  }
  /* discover places in free ride */
  if(mode==="free"){
    for(var i=0;i<D.poi.length;i++){
      var p=D.poi[i];
      if(discovered[i])continue;
      if(dist2(player.x,player.z,p[2],p[3])<55*55){
        discovered[i]=true;discoverCount++;
        score+=25;updateScore();updateDiscoverHud();queueDiscovery(25);
        toast("📍 "+p[0],p[1]==="איצטדיון"
          ?"המגרש שקוע 3 מטרים מתחת לרחוב — רדו במדרגות ובעטו לשער! · +25"
          :p[1]==="תחנה מרכזית"
          ?"הטרמינל והכיכר שלידו, כמו במציאות — רכבו ברחבה המרוצפת! · +25"
          :p[0]==="קניון ערד"
          ?"בניין האבן הענק עם שלט שופרסל והפרגולה בכניסה · +25"
          :p[0]==="שוק עירוני"
          ?"אוהל הבד הלבן עם הפסגות — רכבו פנימה בין הדוכנים! · +25"
          :p[0]==="מצפה מואב"
          ?"רחבת התצפית והמטוס הלבן של תומרקין מעל ים המלח · +25"
          :p[0]==="פארק הנשרים"
          ?"עמודי העץ עם הנשרים המגולפים והנחש ביניהם · +25"
          :p[0]==="פסל הבולבוסים"
          ?"גן החמישה — עמוד האבנים, הדגלים ואנדרטת הבטון הלבנה · +25"
          :p[0]==="ענבר"
          ?"מלון ענבר וכיכר הבנים עם שלוש הקשתות הלבנות · +25"
          :p[0]==="Roxon Desert"
          ?"איזור המלונות במואב — יפה נוף ומרגוע, קירות אבן ודקלים · +25"
          :p[0]==="בית הלחם"
          ?"כיכר ירושלים עם פסלי היעלים הזהובים, ומדרחוב אבישור ליד · +25"
          :p[1]+" · גיליתם "+discoverCount+" מקומות · +25");
        playDiscovery();
        if(particleFX)particleFX.emitCelebration(player.x,player.y,player.z,32);
        break;
      }
    }
  }
}

/* ================= minimap & big map ================= */
var miniBase=document.createElement("canvas");
var MAP_W=B[2]-B[0]+300,MAP_H=B[3]-B[1]+300;
function mapXY(x,z,w,h){return [(x-(B[0]-150))/MAP_W*w,(z-(B[1]-150))/MAP_H*h]}
function drawMapBase(ctx,w,h,labels){
  ctx.fillStyle="#e6d5ac";ctx.fillRect(0,0,w,h);
  var areaCols=["#74a75c","#8fbc6a","#5d9450","#b7a888","#4e7a43","#a9b06b","#e0c491","#4d9db8","#8d9a7a","#c7b299","#6da05e","rgba(220,201,163,0.5)"];
  D.a.forEach(function(a){
    var pts=polyPts(a,1);
    ctx.fillStyle=areaCols[a[0]];ctx.beginPath();
    pts.forEach(function(p,i){var m=mapXY(p[0],p[1],w,h);i?ctx.lineTo(m[0],m[1]):ctx.moveTo(m[0],m[1])});
    ctx.closePath();ctx.fill();
  });
  D.r.forEach(function(r){
    if(r[1]>5)return;
    var pts=polyPts(r,2);
    ctx.strokeStyle=r[1]<=1?"#55565c":r[1]<=3?"#7a7a80":"#c9b98f";
    ctx.lineWidth=Math.max(1,r[0]/MAP_W*w*(r[1]<=1?1.4:1));
    ctx.beginPath();
    pts.forEach(function(p,i){var m=mapXY(p[0],p[1],w,h);i?ctx.lineTo(m[0],m[1]):ctx.moveTo(m[0],m[1])});
    ctx.stroke();
  });
  ctx.fillStyle="#8a7a5c";
  D.b.forEach(function(b){
    var pts=polyPts(b,2);ctx.beginPath();
    pts.forEach(function(p,i){var m=mapXY(p[0],p[1],w,h);i?ctx.lineTo(m[0],m[1]):ctx.moveTo(m[0],m[1])});
    ctx.closePath();ctx.fill();
  });
  /* the sunken municipal stadium: green pitch + white markings */
  (function(){
    function mp(u,s){var p=stadiumWorld(u,s);return mapXY(p[0],p[1],w,h)}
    var corners=[mp(-48,36),mp(48,36),mp(48,-36),mp(-48,-36)];
    ctx.fillStyle="#5d9c46";ctx.beginPath();
    corners.forEach(function(m,i){i?ctx.lineTo(m[0],m[1]):ctx.moveTo(m[0],m[1])});
    ctx.closePath();ctx.fill();
    ctx.strokeStyle="#f7f4e8";ctx.lineWidth=Math.max(1.2,w/700);
    var field=[mp(-42,27),mp(42,27),mp(42,-27),mp(-42,-27)];
    ctx.beginPath();
    field.forEach(function(m,i){i?ctx.lineTo(m[0],m[1]):ctx.moveTo(m[0],m[1])});
    ctx.closePath();ctx.stroke();
    var h1=mp(0,27),h2=mp(0,-27);
    ctx.beginPath();ctx.moveTo(h1[0],h1[1]);ctx.lineTo(h2[0],h2[1]);ctx.stroke();
    var cc=mp(0,0);
    ctx.beginPath();ctx.arc(cc[0],cc[1],9.15/MAP_W*w,0,7);ctx.stroke();
  })();
  /* the bus-station roundabout island: light diamond paving + mulch ring */
  (function(){
    var c=mapXY(-301,372,w,h),r=15/MAP_W*w;
    ctx.fillStyle="#ddd3ba";ctx.beginPath();ctx.arc(c[0],c[1],r,0,7);ctx.fill();
    ctx.strokeStyle="#6b4a33";ctx.lineWidth=Math.max(1.5,r*0.22);
    ctx.beginPath();ctx.arc(c[0],c[1],r*0.88,0,7);ctx.stroke();
    ctx.strokeStyle="#f5f2e6";ctx.lineWidth=Math.max(1,r*0.1);
    ctx.beginPath();
    ctx.moveTo(c[0],c[1]-r*0.62);ctx.lineTo(c[0]+r*0.62,c[1]);
    ctx.lineTo(c[0],c[1]+r*0.62);ctx.lineTo(c[0]-r*0.62,c[1]);
    ctx.closePath();ctx.stroke();
    ctx.fillStyle="#6d8f4e";ctx.beginPath();ctx.arc(c[0],c[1],r*0.3,0,7);ctx.fill();
  })();
  /* hand-modelled landmarks: mall, market tent, Moav plane,
     Gan HaHamisha column, Eagles Park poles */
  (function(){
    function rect(cx,cz,ww,hh,ang,fill){
      var c=mapXY(cx,cz,w,h),sx=ww/MAP_W*w,sy=hh/MAP_H*h;
      ctx.save();ctx.translate(c[0],c[1]);ctx.rotate(ang);
      ctx.fillStyle=fill;ctx.fillRect(-sx/2,-sy/2,sx,sy);
      ctx.restore();
    }
    rect(-566,7,120,110,0.55,"#c9b48c"); /* mall stone box */
    rect(-562,678,122,56,0.087,"#f2eee2"); /* market tent */
    ctx.strokeStyle="#b8ac90";ctx.lineWidth=Math.max(1,w/900);
    [-42,-14,14,42].forEach(function(u){
      var m=mapXY(-562+u,678,w,h);
      ctx.beginPath();ctx.arc(m[0],m[1],Math.max(1.6,7/MAP_W*w),0,7);
      ctx.stroke();
    });
    var moav=mapXY(2642,-75,w,h);
    ctx.fillStyle="#f7f5ee";
    ctx.beginPath();
    ctx.moveTo(moav[0]+9/MAP_W*w,moav[1]);
    ctx.lineTo(moav[0]-6/MAP_W*w,moav[1]-5/MAP_H*h);
    ctx.lineTo(moav[0]-3/MAP_W*w,moav[1]);
    ctx.lineTo(moav[0]-6/MAP_W*w,moav[1]+5/MAP_H*h);
    ctx.closePath();ctx.fill();
    var ham=mapXY(-591,558,w,h);
    ctx.fillStyle="#5d9450";
    ctx.beginPath();ctx.arc(ham[0],ham[1],Math.max(2,16/MAP_W*w),0,7);
    ctx.fill();
    ctx.fillStyle="#8a6a42";
    ctx.beginPath();ctx.arc(ham[0],ham[1],Math.max(1.2,4/MAP_W*w),0,7);
    ctx.fill();
    var nesh=mapXY(-1602,1082,w,h);
    ctx.fillStyle="#6d9a4e";
    ctx.beginPath();ctx.arc(nesh[0],nesh[1],Math.max(2,26/MAP_W*w),0,7);
    ctx.fill();
    ctx.fillStyle="#5a4632";
    [[-17,11],[-4,-3],[14,7],[24,3],[35,-5]].forEach(function(e){
      var m=mapXY(-1602+e[0]*0.96-e[1]*0.3,1082+e[0]*0.3+e[1]*0.96,w,h);
      ctx.beginPath();ctx.arc(m[0],m[1],Math.max(1.1,3/MAP_W*w),0,7);
      ctx.fill();
    });
    /* batch 2: roundabout islands, Inbar + Moav hotels, plaza */
    function island(cx,cz,r,fill,dot){
      var c=mapXY(cx,cz,w,h),rr=Math.max(2,r/MAP_W*w);
      ctx.fillStyle=fill;ctx.beginPath();ctx.arc(c[0],c[1],rr,0,7);ctx.fill();
      ctx.fillStyle=dot;ctx.beginPath();
      ctx.arc(c[0],c[1],Math.max(1.2,rr*0.32),0,7);ctx.fill();
    }
    island(-483,469,13,"#74a75c","#f4efe2");   /* Kikar HaBanim arches */
    island(34,-127,12.5,"#d3bd94","#8a4a2c");  /* corten sculpture */
    island(-434,155,15.5,"#74a75c","#c9973f"); /* golden ibexes */
    rect(-457,425,54,32,0.35,"#e8dcc2");       /* Inbar hotel */
    rect(-440,325,95,150,0.55,"#cbbba2");      /* commercial plaza */
    rect(1832,-92,118,42,0,"#e8dfca");         /* Yefe Nof */
    rect(1838,-8,105,48,0,"#dcc39c");          /* Margua */
    [[-845,652],[-890,666],[-933,670],[-981,664],[-1022,649],
     [-1059,626]].forEach(function(tp){
      rect(tp[0],tp[1],24,26,0.3,"#e6dcc4");   /* Yehuda towers */
    });
  })();
  if(labels){
    var ls=w/1200; /* label scale vs the original map canvas */
    ctx.textAlign="center";
    D.hood.forEach(function(hd){
      var m=mapXY(hd[1],hd[2],w,h);
      ctx.font="800 "+(25*ls)+"px Heebo, Arial";ctx.fillStyle="rgba(90,55,20,0.92)";
      ctx.strokeStyle="rgba(246,238,218,0.9)";ctx.lineWidth=5*ls;
      var label=hd[0].replace(/"/g,"");
      ctx.strokeText(label,m[0],m[1]);ctx.fillText(label,m[0],m[1]);
    });
    ctx.font="700 "+(17*ls)+"px Heebo, Arial";
    var shown=0;
    D.poi.forEach(function(p){
      if(shown>=26)return;
      if(["עירייה","מרכז מסחרי","שוק","תחנה מרכזית","פארק","מצפה","מוזיאון","איצטדיון","מרכז ספורט"].indexOf(p[1])<0)return;
      shown++;
      var m=mapXY(p[2],p[3],w,h);
      ctx.fillStyle="#c2501e";ctx.beginPath();ctx.arc(m[0],m[1],5*ls,0,7);ctx.fill();
      ctx.fillStyle="#23303c";ctx.strokeStyle="rgba(246,238,218,0.9)";ctx.lineWidth=4*ls;
      ctx.strokeText(p[0],m[0],m[1]-10*ls);ctx.fillText(p[0],m[0],m[1]-10*ls);
    });
    var hamM=mapXY(-591,558,w,h);
    ctx.fillStyle="#c2501e";ctx.beginPath();ctx.arc(hamM[0],hamM[1],5*ls,0,7);ctx.fill();
    ctx.fillStyle="#23303c";ctx.strokeStyle="rgba(246,238,218,0.9)";ctx.lineWidth=4*ls;
    ctx.strokeText("גן החמישה",hamM[0],hamM[1]-10*ls);
    ctx.fillText("גן החמישה",hamM[0],hamM[1]-10*ls);
    ctx.font="800 "+(21*ls)+"px Heebo, Arial";ctx.fillStyle="#23303c";ctx.textAlign="left";
    ctx.fillText("צפון ↑",16*ls,32*ls);
  }
}
miniBase.width=2800;miniBase.height=Math.round(2800*MAP_H/MAP_W);
drawMapBase(miniBase.getContext("2d"),miniBase.width,miniBase.height,false);
function drawMinimap(){
  var cv=$("minimap"),ctx=cv.getContext("2d");
  var ms=cv.width/264; /* marker scale vs the original canvas */
  var view=760; /* metres across */
  var sx=(player.x-view/2-(B[0]-150))/MAP_W*miniBase.width;
  var sy=(player.z-view/2-(B[1]-150))/MAP_H*miniBase.height;
  var sw=view/MAP_W*miniBase.width,sh=view/MAP_H*miniBase.height;
  ctx.fillStyle="#e6d5ac";ctx.fillRect(0,0,cv.width,cv.height);
  ctx.drawImage(miniBase,sx,sy,sw,sh,0,0,cv.width,cv.height);
  if(mode==="mission"&&mission){
    /* Clip along the bearing, keeping off-screen targets in the right direction. */
    var dx=mission.to.x-player.x,dz=mission.to.z-player.z;
    var k=Math.min(cv.width/view,(cv.width/2-17*ms)/Math.max(1,Math.abs(dx),Math.abs(dz)));
    var tx=cv.width/2+dx*k,tz=cv.height/2+dz*k;
    ctx.save();
    ctx.strokeStyle="rgba(53,208,127,0.72)";ctx.lineWidth=3*ms;ctx.setLineDash([7*ms,6*ms]);
    ctx.beginPath();ctx.moveTo(cv.width/2,cv.height/2);ctx.lineTo(tx,tz);ctx.stroke();
    ctx.restore();
    ctx.fillStyle="#35d07f";ctx.strokeStyle="#fff";ctx.lineWidth=3*ms;
    ctx.beginPath();ctx.arc(tx,tz,(10+Math.sin(performance.now()*0.008)*2.5)*ms,0,7);ctx.fill();ctx.stroke();
  }
  /* other connected riders as blue dots */
  Object.keys(remotePlayers).forEach(function(id){
    var rp=remotePlayers[id];
    var rx=(rp.x-(player.x-view/2))/view*cv.width;
    var rz=(rp.z-(player.z-view/2))/view*cv.height;
    if(rx<-8*ms||rz<-8*ms||rx>cv.width+8*ms||rz>cv.height+8*ms)return;
    ctx.fillStyle="#2e9be6";ctx.strokeStyle="#fff";ctx.lineWidth=2.5*ms;
    ctx.beginPath();ctx.arc(rx,rz,7*ms,0,7);ctx.fill();ctx.stroke();
  });
  ctx.save();
  ctx.translate(cv.width/2,cv.height/2);
  ctx.rotate(player.heading+Math.PI/2);
  var cone=ctx.createLinearGradient(0,0,0,-94*ms);
  cone.addColorStop(0,"rgba(6,65,104,.62)");cone.addColorStop(1,"rgba(6,65,104,0)");
  ctx.fillStyle=cone;ctx.beginPath();ctx.moveTo(0,0);
  ctx.arc(0,0,98*ms,-2.12,-1.02);ctx.fill();
  ctx.fillStyle="#0b2b42";ctx.strokeStyle="#fff";ctx.lineWidth=3*ms;
  ctx.beginPath();ctx.arc(0,0,22*ms,0,Math.PI*2);ctx.fill();ctx.stroke();
  ctx.fillStyle="#ffb453";ctx.beginPath();ctx.moveTo(0,-16*ms);
  ctx.lineTo(12*ms,12*ms);ctx.lineTo(0,6*ms);ctx.lineTo(-12*ms,12*ms);ctx.fill();
  ctx.restore();
}
/* enlarged map: fullscreen overlay with pan + pinch/button/wheel zoom */
var bigBase=document.createElement("canvas");
var mapZoom=1,mapPanX=0,mapPanY=0,mapOpen=false;
function clampMapPan(){
  var cv=$("bigmap");
  if(mapZoom<=1){mapZoom=1;mapPanX=0;mapPanY=0;return}
  mapPanX=clamp(mapPanX,cv.width-cv.width*mapZoom,0);
  mapPanY=clamp(mapPanY,cv.height-cv.height*mapZoom,0);
}
function drawBigMap(){
  var cv=$("bigmap");
  var targetH=Math.round(cv.width*MAP_H/MAP_W);
  if(cv.height!==targetH)cv.height=targetH;
  if(bigBase.width!==cv.width||bigBase.height!==cv.height){
    bigBase.width=cv.width;bigBase.height=cv.height;
    drawMapBase(bigBase.getContext("2d"),bigBase.width,bigBase.height,true);
  }
  clampMapPan();
  var ctx=cv.getContext("2d");
  ctx.setTransform(1,0,0,1,0,0);
  ctx.fillStyle="#e6d5ac";ctx.fillRect(0,0,cv.width,cv.height);
  ctx.setTransform(mapZoom,0,0,mapZoom,mapPanX,mapPanY);
  ctx.drawImage(bigBase,0,0);
  var bs=cv.width/1200; /* marker scale vs the original canvas */
  var m=mapXY(player.x,player.z,cv.width,cv.height);
  if(mode==="mission"&&mission){
    var tLine=mapXY(mission.to.x,mission.to.z,cv.width,cv.height);
    ctx.save();
    ctx.strokeStyle="rgba(34,176,104,0.85)";ctx.lineWidth=5*bs/mapZoom;
    ctx.setLineDash([12*bs/mapZoom,8*bs/mapZoom]);
    ctx.beginPath();ctx.moveTo(m[0],m[1]);ctx.lineTo(tLine[0],tLine[1]);ctx.stroke();
    ctx.restore();
  }
  ctx.fillStyle="#e8762c";ctx.strokeStyle="#fff";ctx.lineWidth=4*bs/mapZoom;
  ctx.beginPath();ctx.arc(m[0],m[1],13*bs/mapZoom,0,7);ctx.fill();ctx.stroke();
  /* heading tick */
  ctx.strokeStyle="#e8762c";ctx.lineWidth=5*bs/mapZoom;
  ctx.beginPath();ctx.moveTo(m[0],m[1]);
  ctx.lineTo(m[0]+Math.cos(player.heading)*30*bs/mapZoom,m[1]+Math.sin(player.heading)*30*bs/mapZoom);
  ctx.stroke();
  Object.keys(remotePlayers).forEach(function(id){
    var rp=remotePlayers[id];
    var rm=mapXY(rp.x,rp.z,cv.width,cv.height);
    ctx.fillStyle="#2e9be6";ctx.strokeStyle="#fff";ctx.lineWidth=4*bs/mapZoom;
    ctx.beginPath();ctx.arc(rm[0],rm[1],12*bs/mapZoom,0,7);ctx.fill();ctx.stroke();
    ctx.font="800 "+(19*bs/mapZoom)+"px Heebo, Arial";ctx.textAlign="center";
    ctx.fillStyle="#14507a";ctx.strokeStyle="rgba(246,238,218,0.95)";
    ctx.lineWidth=4*bs/mapZoom;
    ctx.strokeText(rp.nickname,rm[0],rm[1]-18*bs/mapZoom);
    ctx.fillText(rp.nickname,rm[0],rm[1]-18*bs/mapZoom);
  });
  if(mode==="mission"&&mission){
    var t=mapXY(mission.to.x,mission.to.z,cv.width,cv.height);
    ctx.fillStyle="#35d07f";ctx.strokeStyle="#fff";ctx.lineWidth=4*bs/mapZoom;
    ctx.beginPath();ctx.arc(t[0],t[1],13*bs/mapZoom,0,7);ctx.fill();ctx.stroke();
  }
  ctx.setTransform(1,0,0,1,0,0);
}
function zoomMapAt(factor,cx,cy){
  var cv=$("bigmap");
  if(cx===undefined){cx=cv.width/2;cy=cv.height/2}
  var next=clamp(mapZoom*factor,1,7);
  mapPanX=cx-(cx-mapPanX)*(next/mapZoom);
  mapPanY=cy-(cy-mapPanY)*(next/mapZoom);
  mapZoom=next;drawBigMap();
}
function centerMapOnPlayer(){
  var cv=$("bigmap");
  var targetH=Math.round(cv.width*MAP_H/MAP_W);
  if(cv.height!==targetH)cv.height=targetH;
  mapZoom=Math.max(mapZoom,2.4);
  var m=mapXY(player.x,player.z,cv.width,cv.height);
  mapPanX=cv.width/2-m[0]*mapZoom;
  mapPanY=cv.height/2-m[1]*mapZoom;
  drawBigMap();
}
function resetMapView(){mapZoom=1;mapPanX=0;mapPanY=0;drawBigMap()}
function toggleBigMap(){
  var o=$("mapOverlay");
  if(o.classList.contains("hidden")){
    clearInputs();
    o.classList.remove("hidden");mapOpen=true;
    if(mode==="free"||mode==="mission")centerMapOnPlayer();
    else resetMapView();
    $("mapClose").focus();
  }else hideBigMap();
}
function hideBigMap(){$("mapOverlay").classList.add("hidden");mapOpen=false}
function initMapControls(){
  var cv=$("bigmap"),pointers={},lastPinch=0,moved=0;
  function toCanvas(e){
    var r=cv.getBoundingClientRect();
    return [(e.clientX-r.left)/r.width*cv.width,(e.clientY-r.top)/r.height*cv.height];
  }
  on(cv,"pointerdown",function(e){
    cv.setPointerCapture(e.pointerId);
    pointers[e.pointerId]=toCanvas(e);moved=0;lastPinch=0;
  });
  on(cv,"pointermove",function(e){
    if(!pointers[e.pointerId])return;
    var prev=pointers[e.pointerId],now=toCanvas(e);
    pointers[e.pointerId]=now;
    var ids=Object.keys(pointers);
    if(ids.length===2){
      var a=pointers[ids[0]],b=pointers[ids[1]];
      var d=Math.hypot(a[0]-b[0],a[1]-b[1]);
      if(lastPinch>0&&d>0)zoomMapAt(d/lastPinch,(a[0]+b[0])/2,(a[1]+b[1])/2);
      lastPinch=d;moved+=10;
    }else if(ids.length===1){
      var dx=now[0]-prev[0],dy=now[1]-prev[1];
      moved+=Math.abs(dx)+Math.abs(dy);
      if(mapZoom>1){mapPanX+=dx;mapPanY+=dy;drawBigMap()}
    }
  });
  function endPointer(e){delete pointers[e.pointerId];lastPinch=0}
  on(cv,"pointerup",endPointer);
  on(cv,"pointercancel",endPointer);
  on(cv,"wheel",function(e){
    e.preventDefault();
    var c=toCanvas(e);
    zoomMapAt(Math.exp(-e.deltaY*0.0016),c[0],c[1]);
  },{passive:false});
  on(cv,"dblclick",function(e){
    var c=toCanvas(e);
    if(mapZoom>1.4)resetMapView();else zoomMapAt(2.6,c[0],c[1]);
  });
  on($("mapZoomIn"),"click",function(){zoomMapAt(1.45)});
  on($("mapZoomOut"),"click",function(){zoomMapAt(1/1.45)});
  on($("mapCenterBtn"),"click",centerMapOnPlayer);
  on($("mapResetBtn"),"click",resetMapView);
}

/* ================= UI wiring ================= */
function renderMissionList(){
  var list=$("missionList");list.replaceChildren();
  missions.forEach(function(m,i){
    var btn=document.createElement("button");
    btn.type="button";
    btn.className="mission";
    var stars=m.bestStars?("★★★".slice(0,m.bestStars)+"☆☆☆".slice(0,3-m.bestStars)):"☆☆☆";
    btn.innerHTML="<div class='route'>"+m.fromName+" <span class='arr'>←</span> "+m.toName+"</div>"+
      "<div class='meta'>"+(m.dist/1000).toFixed(1)+" ק״מ · זמן יעד "+fmtTime(m.par)+
      (m.best?" · שיא "+fmtTime(m.best):"")+"</div>"+
      "<div class='stars'>"+stars+"</div>";
    on(btn,"click",function(){initAudio();chooseGame({type:"mission",idx:i})});
    list.appendChild(btn);
  });
}
(function initUI(){
  renderMissionList();
  on($("freeBtn"),"click",function(){initAudio();chooseGame({type:"free"})});
  on($("menuBtn"),"click",showMenu);
  on($("camBtn"),"click",cycleCam);
  on($("moodBtn"),"click",function(){applyTimeMood(nextTimeMood(timeMood),true)});
  on($("bellBtn"),"click",playBell);
  on($("mapBtn"),"click",toggleBigMap);
  on($("muteBtn"),"click",toggleMute);
  on($("helpBtn"),"click",openHelpDialog);
  on($("startMapBtn"),"click",toggleBigMap);
  on($("minimap"),"click",toggleBigMap);
  on($("mapZoomBtn"),"click",toggleBigMap);
  initMapControls();
  on($("mapClose"),"click",hideBigMap);
  on($("mapOverlay"),"click",function(e){if(e.target===$("mapOverlay"))hideBigMap()});
  /* top-layer exit animation + light-dismiss fallback for <dialog closedby="any"> */
  var helpDlg=$("helpDialog");
  if(helpDlg){
    on(helpDlg,"cancel",function(ev){
      if(!supportsTopLayerExit()){ev.preventDefault();closeHelpDialog()}
    });
    var helpForm=helpDlg.querySelector("form[method='dialog']");
    if(helpForm){
      on(helpForm,"submit",function(ev){
        if(!supportsTopLayerExit()){ev.preventDefault();closeHelpDialog()}
      });
    }
    if(!("closedBy" in HTMLDialogElement.prototype)){
      var pressedOut=false;
      var isOutside=function(ev){
        var r=helpDlg.getBoundingClientRect();
        return ev.clientX<r.left||ev.clientX>r.right||ev.clientY<r.top||ev.clientY>r.bottom;
      };
      on(helpDlg,"pointerdown",function(ev){pressedOut=isOutside(ev)});
      on(helpDlg,"pointerup",function(ev){if(pressedOut&&isOutside(ev))closeHelpDialog()});
    }
  }
  on($("againBtn"),"click",function(){if(mission)chooseGame({type:"mission",idx:mission.idx})});
  on($("finishFreeBtn"),"click",function(){chooseGame({type:"free"})});
  on($("finishMenuBtn"),"click",showMenu);
  root.querySelectorAll("#qualityRow .qbtn").forEach(function(b){
    on(b,"click",function(){applyQuality(b.getAttribute("data-q"))});
  });
  root.querySelectorAll("#moodRow .mbtn").forEach(function(b){
    on(b,"click",function(){applyTimeMood(b.getAttribute("data-m"),false)});
  });
})();
function applyAtmosphere(preset){
  /* Compensate for the missing environment light in the lightweight tier. */
  hemi.intensity=preset.hemiIntensity+(quality==="low" ? (preset.id==="night" ? .16 : .55) : 0);
  scene.fog.near=24*preset.fogNearScale;
  scene.fog.far=(quality==="low"?720:980)*preset.fogFarScale;
}
function applyTimeMood(moodId,announce){
  var preset=TIME_MOODS[moodId]||TIME_MOODS.golden;
  timeMood=preset.id;
  root.querySelectorAll("#moodRow .mbtn").forEach(function(b){
    var active=b.getAttribute("data-m")===timeMood;
    b.classList.toggle("on",active);
    b.setAttribute("aria-pressed",active?"true":"false");
  });
  var mb=$("moodBtn");
  if(mb){
    mb.innerHTML=icon(preset.id);
    mb.setAttribute("aria-label","שעת היום: "+preset.label+" (לחצו להחלפה)");
  }
  activeSunDir.set(preset.sunDir[0],preset.sunDir[1],preset.sunDir[2]).normalize();
  sun.color.setHex(preset.sunColor);
  sun.intensity=preset.sunIntensity;
  hemi.color.setHex(preset.hemiSky);
  hemi.groundColor.setHex(preset.hemiGround);
  applyAtmosphere(preset);
  rim.color.setHex(preset.rimColor);
  rim.intensity=preset.rimIntensity;
  scene.fog.color.setHex(preset.fogColor);
  horizon.mood(timeMood,scene.fog.color);
  renderer.toneMappingExposure=preset.exposure;
  var sk=preset.sky;
  skyUniforms.sunDir.value.copy(activeSunDir);
  skyUniforms.uZenith.value.set(sk.zenith[0],sk.zenith[1],sk.zenith[2]);
  skyUniforms.uMid.value.set(sk.mid[0],sk.mid[1],sk.mid[2]);
  skyUniforms.uLow.value.set(sk.low[0],sk.low[1],sk.low[2]);
  skyUniforms.uHorizon.value.set(sk.horizon[0],sk.horizon[1],sk.horizon[2]);
  skyUniforms.uSunColor.value.set(sk.sunColor[0],sk.sunColor[1],sk.sunColor[2]);
  skyUniforms.uCloudDark.value.set(sk.cloudDark[0],sk.cloudDark[1],sk.cloudDark[2]);
  skyUniforms.uCloudBright.value.set(sk.cloudBright[0],sk.cloudBright[1],sk.cloudBright[2]);
  skyUniforms.uSunGlow.value=sk.sunGlow;
  skyUniforms.uStarVis.value=sk.starVis;
  if(gradePass){
    var gr=preset.grade;
    gradePass.uniforms.uShadowTint.value.set(gr.shadowTint[0],gr.shadowTint[1],gr.shadowTint[2]);
    gradePass.uniforms.uHighlightTint.value.set(gr.highlightTint[0],gr.highlightTint[1],gr.highlightTint[2]);
    gradePass.uniforms.uSaturation.value=gr.saturation;
    gradePass.uniforms.uContrast.value=gr.contrast;
    gradePass.uniforms.uVignette.value=gr.vignette;
  }
  if(bloomPass){
    bloomPass.strength=quality==="high"?preset.bloomHigh:preset.bloomMed;
    bloomPass.threshold=preset.bloomThreshold;
  }
  if("environmentIntensity" in scene){
    scene.environmentIntensity=quality==="high"?preset.envIntensityHigh:preset.envIntensityMed;
  }
  if(wallMaterial)wallMaterial.emissiveIntensity=preset.windowGlow;
  if(lampLensMat)lampLensMat.emissiveIntensity=preset.lampEmissive;
  if(headlightRig)headlightRig.setPower(preset.headlightPower,quality,mode==="select");
  if(quality!=="low"&&(envBakedMood!==timeMood||!envRt))bakeSkyEnvironment(timeMood);
  if(announce)toast(preset.emoji+" "+preset.label,"כפתור "+preset.emoji+" או מקש T להחלפת שעת היום");
}
function applyQuality(q){
  quality=q;
  root.querySelectorAll("#qualityRow .qbtn").forEach(function(b){
    var active=b.getAttribute("data-q")===q;
    b.classList.toggle("on",active);
    b.setAttribute("aria-pressed",active?"true":"false");
  });
  /* a manual quality change starts again from full sharpness for
     that tier; the dynamic guard re-engages only on frame drops */
  renderScaleIdx=0;renderScale=1;resetRenderScaleGuard();
  sun.castShadow=q!=="low";
  var shadowSize=q==="high"?4096:q==="med"?2048:1024;
  if(sun.shadow.mapSize.x!==shadowSize){
    sun.shadow.mapSize.set(shadowSize,shadowSize);
    if(sun.shadow.map){sun.shadow.map.dispose();sun.shadow.map=null}
  }
  extraTreeMeshes.forEach(function(g){g.visible=q!=="low"});
  greeneryGroup.visible=q!=="low"; /* street bushes */
  carGroup.visible=q!=="low";
  setAgentQuality(q); /* pedestrian / traffic density follows quality */
  lampGroup.visible=q!=="low";
  /* deep-graphics detail: facade/furniture groups on med+high,
     ground planting on high only; tree variants swap on low */
  qualityDetailGroups.forEach(function(g){
    g.visible=g.userData.minQuality==="high"?q==="high":q!=="low";
  });
  qualityVariantGroups.forEach(function(pair){
    if(pair.detailed)pair.detailed.visible=q!=="low";
    if(pair.simple)pair.simple.visible=q==="low";
  });
  if(q!=="low"&&(envBakedMood!==timeMood||!envRt))bakeSkyEnvironment(timeMood);
  scene.environment=q==="low"?null:envTex;
  var moodPreset=TIME_MOODS[timeMood]||TIME_MOODS.golden;
  applyAtmosphere(moodPreset);
  if("environmentIntensity" in scene)
    scene.environmentIntensity=q==="high"?moodPreset.envIntensityHigh:moodPreset.envIntensityMed;
  var aniso=q==="high"?maxAniso:q==="med"?Math.min(maxAniso,8):2;
  qualityTextures.forEach(function(t){
    if(t.anisotropy!==aniso){t.anisotropy=aniso;t.needsUpdate=true}
  });
  if(bloomPass){
    bloomPass.strength=q==="high"?moodPreset.bloomHigh:moodPreset.bloomMed;
    bloomPass.threshold=moodPreset.bloomThreshold;
  }
  if(gradePass)gradePass.uniforms.uSharp.value=q==="high"?0.26:0.18;
  if(headlightRig)headlightRig.setPower(moodPreset.headlightPower,q,mode==="select");
  var shadowExt=q==="high"?156:q==="med"?138:116;
  sun.shadow.camera.left=-shadowExt;sun.shadow.camera.right=shadowExt;
  sun.shadow.camera.top=shadowExt;sun.shadow.camera.bottom=-shadowExt;
  sun.shadow.camera.updateProjectionMatrix();
  onResize();
}
function onResize(){
  var w=Math.max(1,root.clientWidth||window.innerWidth);
  var h=Math.max(1,root.clientHeight||window.innerHeight);
  var pr=basePixelRatio()*renderScale;
  if(Math.abs(renderer.getPixelRatio()-pr)>0.001)renderer.setPixelRatio(pr);
  renderer.setSize(w,h);
  if(composer){
    composer.setPixelRatio(pr);
    composer.setSize(w,h);
    if(bloomPass)bloomPass.resolution.set(w*pr,h*pr);
    if(gradePass)gradePass.uniforms.uTexel.value.set(1/(w*pr),1/(h*pr));
  }
  camera.aspect=w/h;camera.updateProjectionMatrix();
}
on(window,"resize",onResize);

/* Dynamic render-scale guard: full sharpness is the default. Only a
   sustained frame-rate drop (below ~45fps for over a second and a
   half) steps the render resolution down one notch; sustained
   headroom (above ~57fps for four seconds) steps it back up toward
   full. Brief hitches, loading and tab switches never trigger it. */
var frameEma=0,frameBadT=0,frameGoodT=0,frameGraceUntil=0;
function resetRenderScaleGuard(){
  frameEma=0;frameBadT=0;frameGoodT=0;
  frameGraceUntil=performance.now()+2500;
}
function adaptRenderScale(rawDt,now){
  if(now<frameGraceUntil||rawDt<=0.002||rawDt>0.1)return;
  frameEma=frameEma?frameEma+(rawDt-frameEma)*0.06:rawDt;
  var fps=1/Math.max(frameEma,0.001);
  if(fps<45){
    frameBadT+=rawDt;frameGoodT=0;
    if(frameBadT>1.6&&renderScaleIdx<RENDER_SCALE_STEPS.length-1){
      renderScaleIdx++;
      renderScale=RENDER_SCALE_STEPS[renderScaleIdx];
      frameBadT=0;frameEma=0;
      frameGraceUntil=now+900;
      onResize();
    }
  }else if(fps>57){
    frameGoodT+=rawDt;frameBadT=0;
    if(frameGoodT>4&&renderScaleIdx>0){
      renderScaleIdx--;
      renderScale=RENDER_SCALE_STEPS[renderScaleIdx];
      frameGoodT=0;frameEma=0;
      frameGraceUntil=now+900;
      onResize();
    }
  }else{
    frameBadT=Math.max(0,frameBadT-rawDt);
    frameGoodT=Math.max(0,frameGoodT-rawDt);
  }
}

/* current street name from nearest sign */
function updateStreetName(){
  var best=null,bd=110*110;
  for(var i=0;i<D.sign.length;i++){
    var s=D.sign[i],d=dist2(player.x,player.z,s[1],s[2]);
    if(d<bd){bd=d;best=s[0]}
  }
  var el=$("streetNow");
  if(best&&mode!=="menu"){
    if(best!==lastStreet){lastStreet=best;el.textContent="רחוב "+best}
    el.classList.remove("hidden");
  }else el.classList.add("hidden");
}

/* ================= selection, leaderboard, 180° flip ================= */
function escHtml(s){
  return String(s).replace(/[&<>"']/g,function(c){
    return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c];
  });
}
function getNickname(){
  var v=($("nickInput").value||"").trim().replace(/\s+/g," ");
  return v.length>=2?v:"";
}
/* ===== character / vehicle carousel (after choosing a game) =====
   Flow: start screen (game + nickname) -> character carousel ->
   vehicle carousel (chosen character previewed on the vehicle) -> play.
   The 3D player model is the large center preview; swipe/drag, the
   side arrows, the scrollable card strip, or keyboard arrows move
   between options, and the confirm button locks the choice in. */
var pendingGame=null,selectKind="character",selectSpin=0,selectScrollGuardUntil=0;
var SEL_CARD_STEP=152; /* card width + gap, matches theme.css */
function selectItems(){
  return selectKind==="character"
    ? Object.keys(CHARACTERS).map(function(id){var c=CHARACTERS[id];
        return {id:id,name:c.name,emoji:c.emoji,sub:c.sub,dot:c.dot}})
    : Object.keys(VEHICLES).map(function(id){var v=VEHICLES[id];
        var topKmh=Math.min(75,Math.round(Math.max(v.max,v.boost)*3.6));
        return {id:id,name:v.name,emoji:v.emoji,dot:v.dot||"#e8762c",
          sub:v.sub+" · עד "+topKmh+" קמ״ש"}});
}
function selectIndex(){
  var items=selectItems(),cur=selectKind==="character"?selCharacter:selVehicle;
  for(var i=0;i<items.length;i++)if(items[i].id===cur)return i;
  return 0;
}
function chooseGame(game){
  pendingGame=game;
  openSelect("character");
}
function openSelect(kind){
  selectKind=kind;mode="select";beacon.visible=false;selectSpin=0;
  $("start").classList.add("hidden");
  $("hud").classList.add("hidden");
  $("finishOverlay").classList.add("hidden");
  $("selectScreen").classList.remove("hidden");
  var isChar=kind==="character";
  $("selectKicker").textContent=isChar?"שלב 1 מתוך 2":"שלב 2 מתוך 2";
  $("selectTitle").textContent=isChar?"בחרו דמות":"בחרו כלי רכיבה";
  $("selectGame").textContent=pendingGame&&pendingGame.type==="mission"
    ? "שליחות: "+missions[pendingGame.idx].title : "רכיבה חופשית בערד";
  $("selectStep").innerHTML="<span class='"+(isChar?"on":"")+"'></span><span class='"+(isChar?"":"on")+"'></span>";
  $("selectTrack").setAttribute("aria-label",isChar?"בחירת דמות":"בחירת כלי רכיבה");
  buildPlayer();
  if(headlightRig){
    var mpSel=TIME_MOODS[timeMood]||TIME_MOODS.golden;
    headlightRig.setPower(mpSel.headlightPower,quality,true);
  }
  renderSelectTrack();
  updateSelectUI(false);
  /* jump the strip to the current choice without triggering scroll-snap reselect */
  clearTimeout(selectScrollTimer);
  selectScrollGuardUntil=Date.now()+260;
  var track=$("selectTrack");
  track.scrollLeft=selectIndex()*SEL_CARD_STEP;
}
function renderSelectTrack(){
  var track=$("selectTrack");track.replaceChildren();
  selectItems().forEach(function(item,i){
    var b=document.createElement("button");
    b.type="button";
    b.className="selCard";b.setAttribute("role","option");
    b.setAttribute("aria-label",(selectKind==="character"?"דמות: ":"כלי רכיבה: ")+item.name);
    b.innerHTML="<span class='dot' style='background:"+item.dot+"'></span>"+
      "<span class='pic'>"+(selectKind==="vehicle"?vehicleMark(item.id):item.emoji)+"</span><div class='pname'>"+item.name+"</div>";
    on(b,"click",function(){setSelectIndex(i,true)});
    track.appendChild(b);
  });
  var dots=$("selectDots");dots.replaceChildren();
  selectItems().forEach(function(){dots.appendChild(document.createElement("span"))});
}
function updateSelectUI(announce){
  var items=selectItems(),idx=selectIndex(),item=items[idx];
  $("selectName").textContent=item.name;
  $("selectSub").textContent=selectKind==="vehicle"
    ? CHARACTERS[selCharacter].name+" על "+item.name+" · "+item.sub.split(" · ")[1] : item.sub;
  $("selectConfirm").textContent=selectKind==="character"
    ? "בחרתי את "+item.name+" · לכלי הרכיבה ←"
    : "יאללה, מתחילים! "+item.emoji;
  var statsEl=$("selectStats");
  if(statsEl){
    if(selectKind==="vehicle"){
      var vStats=getVehicleStats(VEHICLES[item.id]);
      if(statsEl.children.length!==vStats.length){
        statsEl.replaceChildren();
        vStats.forEach(function(){
          var row=document.createElement("div");
          row.className="vstat";
          var lbl=document.createElement("span");
          lbl.className="vstatLbl";
          var bar=document.createElement("div");
          bar.className="vstatBar";
          bar.setAttribute("aria-hidden","true");
          var fill=document.createElement("div");
          fill.className="vstatFill";
          bar.appendChild(fill);
          var val=document.createElement("span");
          val.className="vstatVal";
          row.appendChild(lbl);row.appendChild(bar);row.appendChild(val);
          statsEl.appendChild(row);
        });
      }
      for(var si=0;si<vStats.length;si++){
        var s=vStats[si],rowEl=statsEl.children[si];
        if(!rowEl)continue;
        var lblEl=rowEl.querySelector(".vstatLbl");
        var fillEl=rowEl.querySelector(".vstatFill");
        var valEl=rowEl.querySelector(".vstatVal");
        if(lblEl)lblEl.textContent=s.label;
        if(fillEl)fillEl.style.width=s.value+"%";
        if(valEl)valEl.textContent=s.text;
      }
      statsEl.classList.remove("hidden");
    }else{
      statsEl.classList.add("hidden");
      statsEl.replaceChildren();
    }
  }
  var cards=$("selectTrack").children;
  for(var i=0;i<cards.length;i++){
    cards[i].classList.toggle("on",i===idx);
    cards[i].setAttribute("aria-selected",i===idx?"true":"false");
  }
  var dots=$("selectDots").children;
  for(var j=0;j<dots.length;j++)dots[j].classList.toggle("on",j===idx);
  if(announce)tone(660,0.15,0,"triangle",0.1);
}
function setSelectIndex(i,scroll){
  var items=selectItems();
  i=clamp(i,0,items.length-1);
  var id=items[i].id,changed=false;
  if(selectKind==="character"&&id!==selCharacter){
    selCharacter=id;prefsTouched=true;changed=true;
  }
  if(selectKind==="vehicle"&&id!==selVehicle){
    selVehicle=id;prefsTouched=true;changed=true;
  }
  if(changed)savePrefsNow();
  if(changed)buildPlayer();
  updateSelectUI(changed);
  if(scroll){
    /* ignore scroll events from this programmatic scroll, so the strip
       cannot re-select a different card while it is still gliding */
    selectScrollGuardUntil=Date.now()+900;
    $("selectTrack").scrollTo({left:i*SEL_CARD_STEP,behavior:"smooth"});
  }
}
function stepSelect(dir){setSelectIndex(selectIndex()+dir,true)}
function confirmSelect(){
  initAudio();tone(880,0.2,0,"triangle",0.12);
  savePrefsNow();
  if(selectKind==="character"){openSelect("vehicle");return}
  if(pendingGame&&pendingGame.type==="mission")startMission(pendingGame.idx);
  else startFree();
}
function backSelect(){
  if(selectKind==="vehicle")openSelect("character");
  else showMenu();
}
function initSelectControls(){
  on($("selectConfirm"),"click",confirmSelect);
  on($("selectBack"),"click",backSelect);
  on($("selectPrev"),"click",function(){initAudio();stepSelect(-1)});
  on($("selectNext"),"click",function(){initAudio();stepSelect(1)});
  /* scrolling the card strip selects the centered card (debounced) */
  on($("selectTrack"),"scroll",function(){
    if(mode!=="select"||Date.now()<selectScrollGuardUntil)return;
    clearTimeout(selectScrollTimer);
    selectScrollTimer=setTimeout(function(){
      var idx=Math.round($("selectTrack").scrollLeft/SEL_CARD_STEP);
      if(idx!==selectIndex())setSelectIndex(idx,false);
    },110);
  });
  /* swipe / drag on the 3D preview area */
  var swipe=$("selectSwipe"),sx=null,sy=null;
  on(swipe,"pointerdown",function(e){sx=e.clientX;sy=e.clientY;initAudio()});
  on(swipe,"pointermove",function(e){
    if(sx===null)return;
    selectSpin=clamp((e.clientX-sx)*0.008,-1.1,1.1);
  });
  function endSwipe(e){
    if(sx===null)return;
    var dx=e.clientX-sx,dy=e.clientY-sy;sx=null;selectSpin=0;
    if(Math.abs(dx)>42&&Math.abs(dx)>Math.abs(dy))stepSelect(dx<0?1:-1);
  }
  on(swipe,"pointerup",endSwipe);
  on(swipe,"pointercancel",function(){sx=null;selectSpin=0});
}

var boardData=null,boardLoading=false;
function boardTableHtml(data,highlight){
  if(!data||!data.entries.length)
    return "<div class='boardEmpty'>עדיין אין ניקוד היום — היו הראשונים על הלוח! 🏆</div>";
  var medals=["🥇","🥈","🥉"];
  var rows=data.entries.slice(0,10).map(function(e){
    var ch=CHARACTERS[e.character],vh=VEHICLES[e.vehicle];
    var me=highlight&&e.nickname.toLowerCase()===highlight.toLowerCase();
    return "<tr"+(me?" class='me'":"")+"><td class='rk'>"+(medals[e.rank-1]||e.rank)+"</td>"+
      "<td>"+escHtml(e.nickname)+" <span style='opacity:.75'>"+(ch?ch.emoji:"")+(vh?vh.emoji:"")+"</span></td>"+
      "<td>"+e.missions+" שליחויות</td>"+
      "<td class='pts'>"+e.points.toLocaleString("he-IL")+"</td></tr>";
  }).join("");
  return "<table class='board'><thead><tr><th scope='col'>דירוג</th><th scope='col'>שחקן</th><th scope='col'>שליחויות</th><th scope='col' style='text-align:left'>נקודות</th></tr></thead><tbody>"+rows+"</tbody></table>";
}
function renderBoard(highlight){
  var nick=highlight||getNickname();
  $("boardList").innerHTML=boardTableHtml(boardData,nick);
  if(boardData){
    var d=new Date(boardData.day+"T12:00:00");
    $("boardDate").textContent="היום · "+d.toLocaleDateString("he-IL",{weekday:"long",day:"numeric",month:"long"});
  }
  var fb=$("finishBoard");
  if(fb&&boardData)fb.innerHTML="<div class='boardBox'>"+boardTableHtml(boardData,nick)+"</div>";
}
function loadBoardUI(){
  if(boardLoading)return;
  boardLoading=true;
  hooks.loadLeaderboard().then(function(data){
    boardData=data;renderBoard();
  }).catch(function(){
    if(!boardData)$("boardList").innerHTML=
      "<div class='boardEmpty'>לא הצלחנו לטעון את טבלת הניקוד כרגע.<br>נסו לרענן בעוד רגע.</div>";
  }).then(function(){boardLoading=false});
}
function submitPoints(points,kind,missionId){
  var nick=getNickname();
  if(!nick||points<=0)return Promise.resolve(null);
  var args={nickname:nick,points:points,kind:kind,character:selCharacter,vehicle:selVehicle};
  if(kind==="mission")args.missionId=missionId;
  return hooks.submitScore(args).then(function(res){
    boardData={day:res.day,entries:res.entries};
    renderBoard(res.nickname);
    return res;
  });
}
/* discovery points are batched and sent a few seconds after earning */
var pendingDiscovery=0,discoveryTimer=null,discoveryRetries=0;
function queueDiscovery(pts){
  if(!getNickname())return;
  pendingDiscovery+=pts;
  discoveryRetries=0;
  clearTimeout(discoveryTimer);
  discoveryTimer=setTimeout(flushDiscovery,2500);
}
function flushDiscovery(){
  if(pendingDiscovery<=0||destroyed)return;
  var pts=Math.min(pendingDiscovery,250);
  pendingDiscovery-=pts;
  submitPoints(pts,"discovery").then(function(){
    discoveryRetries=0;
    if(pendingDiscovery>0)discoveryTimer=setTimeout(flushDiscovery,800);
  }).catch(function(){
    pendingDiscovery+=pts;
    if(discoveryRetries<3){
      discoveryRetries++;
      discoveryTimer=setTimeout(flushDiscovery,3000*discoveryRetries);
    }
  });
}
var pendingMission=null;
function onMissionFinished(pts,m){
  pendingMission={pts:pts,idx:m.idx};
  var save=$("finishSave"),row=$("finishNickRow");
  $("finishBoard").innerHTML=boardData?"<div class='boardBox'>"+boardTableHtml(boardData,getNickname())+"</div>":"";
  if(getNickname()){
    row.classList.add("hidden");
    save.textContent="שומר את הניקוד לטבלת היום…";
    submitPoints(pts,"mission",m.idx).then(function(res){
      if(res){
        pendingMission=null;
        save.textContent="🏆 "+res.nickname+" · מקום "+res.rank+" היום · סה״כ "+
          res.total.toLocaleString("he-IL")+" נקודות";
      }
    }).catch(function(){
      save.textContent="השמירה נכשלה — הניקוד לא אבד, נסו שוב:";
      $("finishSaveBtn").textContent="שמרו ניקוד";
      row.classList.remove("hidden");
    });
  }else{
    save.textContent="רוצים להופיע בטבלת הניקוד של היום? בחרו כינוי:";
    $("finishSaveBtn").textContent="שמרו ניקוד";
    row.classList.remove("hidden");
  }
  loadBoardUI();
}

/* instant 180° turn — for when you're stuck against a wall */
var flipStart=0;
function flip180(){
  if(mode==="menu"||mode==="done"||mode==="select")return;
  player.heading+=Math.PI;
  player.speed=Math.abs(player.speed)<2.2?2.2:player.speed*0.55;
  camYawOff=0;
  flipStart=performance.now();
  tone(520,0.16,0,"triangle",0.12);tone(780,0.2,0.08,"triangle",0.1);
}
function flipVisual(now){
  if(!flipStart)return 0;
  var t=(now-flipStart)/220;
  if(t>=1){flipStart=0;return 0}
  var ease=1-(1-t)*(1-t);
  return (1-ease)*Math.PI;
}

function initSelectionAndBoard(){
  var nick=$("nickInput");
  /* The nickname is typed each visit; once typed, that nickname's saved
     character/vehicle choice is loaded. */
  var prefsLoadedFor="";
  on(nick,"input",function(){
    clearTimeout(prefsTimer);
    prefsTimer=setTimeout(function(){
      var name=getNickname();
      if(!name||name.toLowerCase()===prefsLoadedFor)return;
      prefsLoadedFor=name.toLowerCase();
      hooks.loadPrefs({nickname:name}).then(function(p){
        if(!p||!p.found||prefsTouched)return;
        if(getNickname().toLowerCase()!==name.toLowerCase())return;
        var changed=false;
        if(p.character&&CHARACTERS[p.character]&&p.character!==selCharacter){
          selCharacter=p.character;changed=true;
        }
        if(p.vehicle&&VEHICLES[p.vehicle]&&p.vehicle!==selVehicle){
          selVehicle=p.vehicle;changed=true;
        }
        if(changed)buildPlayer();
      }).catch(function(){});
    },600);
  });
  on($("finishNick"),"keydown",function(e){
    if(e.key==="Enter"){e.preventDefault();$("finishSaveBtn").click()}
  });
  initSelectControls();
  on($("boardRefresh"),"click",function(){loadBoardUI()});
  on($("finishSaveBtn"),"click",function(){
    var fn=$("finishNick").value.trim();
    if(fn.length>=2){nick.value=fn;savePrefsNow()}
    if(!getNickname()){
      $("finishSave").textContent="בחרו כינוי של לפחות 2 תווים:";
      $("finishNick").focus();
      return;
    }
    if(!pendingMission){$("finishNickRow").classList.add("hidden");return}
    var pm=pendingMission;
    $("finishSave").textContent="שומר את הניקוד לטבלת היום…";
    submitPoints(pm.pts,"mission",pm.idx).then(function(res){
      if(res){
        pendingMission=null;
        $("finishNickRow").classList.add("hidden");
        $("finishSave").textContent="🏆 "+res.nickname+" · מקום "+res.rank+" היום · סה״כ "+
          res.total.toLocaleString("he-IL")+" נקודות";
      }
    }).catch(function(){
      $("finishSave").textContent="השמירה נכשלה — נסו שוב:";
    });
  });
  bindTouch("tFlip",null,function(){flip180()});
  loadBoardUI();
}


initSelectionAndBoard();
startPresence();

/* ================= main loop ================= */
var camPos=new THREE.Vector3(-900,340,900),camTarget=new THREE.Vector3(),_camDesired=new THREE.Vector3();
var SURFACE_LABELS={road:"כביש",sidewalk:"מדרכה",path:"שביל",grass:"דשא",dirt:"שטח"};
var lastT=performance.now(),hudTimer=0,shadowTick=0,speedFxSmooth=0,speedFovSmooth=0;
renderer.shadowMap.autoUpdate=false;
(function initSpawn(){
  var c=poiByName("עיריית ערד"),r=nearestRoad(c[2],c[3],2);
  spawnAt(r.x,r.z,r.ang);
  updateVisibility(player.x,player.z);
  ensureAgents(true); /* the city is alive from the first frame */
})();
applyQuality(quality);
applyTimeMood(timeMood,false);
function frame(now){
  if(destroyed)return;
  rafId=requestAnimationFrame(frame);
  try{
    var rawDt=(now-lastT)/1000;
    var dt=Math.min(0.05,rawDt);lastT=now;
    adaptRenderScale(rawDt,now);
    var helpDlg=$("helpDialog");
    var paused=mapOpen||Boolean(helpDlg&&helpDlg.open);
    var boostNow=false,brakingNow=false,groundBaseY=0;
    if(mode==="menu"||mode==="select"){
      groundBaseY=stadiumGroundY(player.x,player.z);
      speedFxSmooth=lerp(speedFxSmooth,0,1-Math.exp(-dt*6));
      speedFovSmooth=lerp(speedFovSmooth,0,1-Math.exp(-dt*6));
      if(gradePass)gradePass.uniforms.uSpeedFx.value=speedFxSmooth;
      var bVig0=$("boostVignette");if(bVig0)bVig0.classList.remove("on");
      var choosing=mode==="select";
      if(!reducedMotion.matches){menuPedal+=dt*2.4;menuAngle+=dt*0.52}
      var swing=reducedMotion.matches?0:Math.sin(menuAngle)*0.32;
      bike.position.set(player.x,groundBaseY+0.14,player.z);
      bike.rotation.y=(choosing?(selectKind==="character"?-0.86:-0.42):-0.65)
        +swing+(choosing?selectSpin:0);
      if(bike.parent!==showroom.scene)showroom.scene.add(bike);
      var previewScale=CHARACTERS[selCharacter].scale;
      var sidebar=choosing?0:$("panel").offsetWidth;
      if(sidebar<root.clientWidth && root.clientHeight>0)showroom.frame(root.clientWidth,root.clientHeight,sidebar,
        choosing?$("selectTop").offsetHeight:0,choosing?$("selectBottom").offsetHeight:0,
        bike,previewScale,bike.rotation.y);
      selectStage.group.scale.set(previewScale*.79,1,previewScale*.79);
      animateRider(menuPedal,reducedMotion.matches?0:3.2,reducedMotion.matches?0:Math.sin(now*0.0012)*0.07,dt);
      if(headlightRig){
        headlightRig.group.rotation.x=bikeBody.rotation.x;
        headlightRig.group.rotation.z=bikeBody.rotation.z;
      }
      if(windGain)windGain.gain.value=0;
      if(motorGain)motorGain.gain.value=0;
      visTimer-=dt;
      if(visTimer<=0){visTimer=0.6;updateVisibility(player.x,player.z)}
    }else{
      if(bike.parent!==scene)scene.add(bike);
      var frozen=paused||mode==="done";
      if(!frozen){
        var steps=Math.max(1,Math.round(dt/0.0167));
        for(var s=0;s<steps;s++)stepPlayer(dt/steps);
      }
      bike.position.set(player.x,player.y,player.z);
      bike.rotation.y=-player.heading+flipVisual(now);
      animateRider(player.pedal,frozen?0:player.speed,frozen?0:player.lean,dt);
      if(headlightRig){
        headlightRig.group.rotation.x=bikeBody.rotation.x;
        headlightRig.group.rotation.z=bikeBody.rotation.z;
      }
      if(!dragging)camYawOff=lerp(camYawOff,0,1-Math.exp(-dt*1.6));
      /* smooth POV transition + speed-reactive dynamic FOV surge */
      var absSpdNow=frozen?0:Math.abs(player.speed);
      boostNow=!frozen&&Boolean((keys.ShiftLeft||keys.ShiftRight)&&(surface==="road"||surface==="sidewalk")&&absSpdNow>2.2);
      brakingNow=!frozen&&Boolean(touch.brake||keys.ArrowDown||keys.KeyS);
      var targetSpeedFx=frozen?0:clamp((absSpdNow-11.5)/8.5+(boostNow?0.42:0),0,1);
      speedFxSmooth=lerp(speedFxSmooth,targetSpeedFx,1-Math.exp(-dt*5.5));
      speedFovSmooth=lerp(speedFovSmooth,targetSpeedFx*5.5,1-Math.exp(-dt*4.5));
      if(gradePass)gradePass.uniforms.uSpeedFx.value=speedFxSmooth;
      var bVig=$("boostVignette");
      if(bVig)bVig.classList.toggle("on",!frozen&&speedFxSmooth>0.32);
      var cm=CAM_MODES[camMode],ck=1-Math.exp(-dt*3.1);
      camCur.dist=lerp(camCur.dist,cm.dist,ck);
      camCur.h=lerp(camCur.h,cm.h,ck);
      camCur.ahead=lerp(camCur.ahead,cm.ahead,ck);
      camCur.lookH=lerp(camCur.lookH,cm.lookH,ck);
      camCur.fov=lerp(camCur.fov,cm.fov,ck);
      var effFov=camCur.fov+speedFovSmooth;
      if(Math.abs(camera.fov-effFov)>0.01){
        camera.fov=effFov;camera.updateProjectionMatrix();
      }
      var viewAng=player.heading+camYawOff;
      _camDesired.set(
        player.x-Math.cos(viewAng)*camCur.dist,
        /* descend into the stadium bowl, but stay above the terraces */
        camCur.h+Math.max(player.y,-1.4),
        player.z-Math.sin(viewAng)*camCur.dist);
      camPos.lerp(_camDesired,1-Math.exp(-dt*4.2));
      camera.position.copy(camPos);
      camTarget.set(player.x+Math.cos(player.heading)*camCur.ahead,
        camCur.lookH+player.y-(camera.aspect<.85 && camMode===0 ? .77 : 0),
        player.z+Math.sin(player.heading)*camCur.ahead);
      camera.lookAt(camTarget);
      /* upgraded volumetric mission beacon pulse */
      if(beacon.visible)upgradedBeacon.update(now,dt);
      visTimer-=dt;
      if(visTimer<=0){visTimer=0.45;updateVisibility(player.x,player.z);updateStreetName()}
      hudTimer-=dt;
      if(hudTimer<=0){
        hudTimer=0.12;
        var kmh=frozen?0:Math.round(Math.abs(player.speed)*3.6);
        $("speed").textContent=kmh;
        var vMax=Math.max(10,Math.round(VEHICLES[selVehicle].boost*3.6));
        var boostOn=!frozen&&Boolean((keys.ShiftLeft||keys.ShiftRight)&&(surface==="road"||surface==="sidewalk")&&kmh>6);
        var pct=Math.min(100,Math.round((kmh/vMax)*100));
        var ringEl=$("speedRing");
        if(ringEl){
          ringEl.setAttribute("value",String(pct));
          ringEl.style.setProperty("--value",String(pct));
          ringEl.setAttribute("aria-valuetext",kmh+" קמ״ש");
          ringEl.classList.toggle("boost",boostOn);
        }
        var stag=$("surfaceTag");
        if(stag){
          stag.textContent=boostOn?"⚡ בוסט":(SURFACE_LABELS[surface]||"שטח");
          stag.classList.toggle("boost",boostOn);
        }
        drawMinimap();
        if(mode==="mission"&&mission){
          var d=Math.hypot(mission.to.x-player.x,mission.to.z-player.z);
          $("missionMeta").textContent="⏱ "+fmtTime(missionTime)+" / יעד "+fmtTime(mission.par)+" · נשארו "+Math.round(d)+" מ׳";
          var prog=clamp(1-d/Math.max(1,mission.dist),0,1);
          $("missionProgFill").style.width=Math.round(prog*100)+"%";
          var toAng=Math.atan2(mission.to.z-player.z,mission.to.x-player.x);
          var rel=toAng-player.heading;
          root.querySelector("#navArrow svg").style.transform="rotate("+(rel*180/Math.PI)+"deg)";
        }
      }
      var absSpeed=frozen?0:Math.abs(player.speed);
      if(windGain)windGain.gain.value=frozen?0:clamp(absSpeed/16,0,1)*0.05;
      if(motorGain&&motorOsc){
        var isElec=selVehicle==="ebike"||selVehicle==="escooter";
        var motorTarget=(!frozen&&isElec&&absSpeed>0.5)?clamp(absSpeed/20,0,1)*0.028:0;
        motorGain.gain.value=lerp(motorGain.gain.value,motorTarget,0.18);
        motorOsc.frequency.value=76+absSpeed*7.5;
      }
    }
    if(mode==="select"||mode==="menu"){
      if(selectStage)selectStage.update(player.x,player.z,groundBaseY,now,mode==="select");
      if(sidebar<root.clientWidth && root.clientHeight>0){
        showroom.scene.environment=scene.environment;
        renderer.render(showroom.scene,showroom.camera);
      }
      return;
    }
    if(!paused)updateAgents(dt,now);
    updateRemotePlayers(dt,now);
    /* showcase stage, street lamp halos & real-time particle VFX */
    var moodNow=TIME_MOODS[timeMood]||TIME_MOODS.golden;
    if(lampHaloPool)lampHaloPool.update(player.x,player.z,moodNow.lampHaloOpacity,quality,dt);
    if(particleFX&&!paused){
      particleFX.update(dt,{
        x:player.x,y:player.y,z:player.z,
        heading:player.heading,
        speed:mode==="menu"||mode==="select"||mode==="done"?0:player.speed,
        surface:surface,
        boosting:mode==="done"?false:boostNow,
        braking:mode==="done"?false:brakingNow,
        air:player.air,
        camX:camera.position.x,camY:camera.position.y,camZ:camera.position.z,
        quality:quality,
        moteColor:moodNow.ambientMoteColor
      });
    }
    skyDome.position.copy(camera.position);
    horizon.mesh.position.set(camera.position.x,0,camera.position.z);
    /* sky clouds + foliage wind clock */
    skyUniforms.uTime.value=now*0.001;
    windUniforms.uWindTime.value=now*0.001;
    /* sun shadow follows the action + active time-of-day sun angle */
    var fx=player.x,fz=player.z;
    var sx=Math.round(fx/12)*12,sz=Math.round(fz/12)*12;
    sun.position.set(sx+activeSunDir.x*980,Math.max(140,activeSunDir.y*980),sz+activeSunDir.z*980);
    sun.target.position.set(sx,0,sz);
    shadowTick++;
    renderer.shadowMap.needsUpdate=quality!=="low"&&(shadowTick%2===1);
    if(composer&&quality!=="low")composer.render();
    else renderer.render(scene,camera);
  }catch(err){
    var b=$("errorBox");b.classList.remove("hidden");
    b.textContent="Error: "+err.message;
    throw err;
  }
}
rafId=requestAnimationFrame(frame);

return function destroy(){
  destroyed=true;
  if(presenceTimer)clearInterval(presenceTimer);
  clearTimeout(toastTimer);
  clearTimeout(discoveryTimer);
  clearTimeout(prefsTimer);
  clearTimeout(selectScrollTimer);
  closeAudio();
  try{syncPresenceNow("leave")}catch(e){}
  Object.keys(remotePlayers).forEach(removeRemotePlayer);
  cancelAnimationFrame(rafId);
  listeners.forEach(function(l){l[0].removeEventListener(l[1],l[2],l[3])});
  try{
    if(upgradedBeacon)upgradedBeacon.dispose();
    if(bike.parent!==scene)scene.add(bike);
    showroom.dispose();
    if(selectStage)selectStage.dispose();
    if(headlightRig)headlightRig.dispose();
    if(lampHaloPool)lampHaloPool.dispose();
    if(particleFX)particleFX.dispose();
    scene.traverse(function(o){
      if(o.geometry)o.geometry.dispose();
      var mats=Array.isArray(o.material)?o.material:(o.material?[o.material]:[]);
      mats.forEach(function(m){if(m&&m.dispose)m.dispose()});
    });
    qualityTextures.forEach(function(t){if(t&&t.dispose)t.dispose()});
    qualityTextures.length=0;
    scene.environment=null;
    if(envRt){envRt.dispose();envRt=null;envTex=null}
    else if(envTex){envTex.dispose();envTex=null}
    if(sun.shadow.map)sun.shadow.map.dispose();
    if(msaaRt)msaaRt.dispose();
    if(composer)composer.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  }catch(e){}
  root.replaceChildren();
};
}
