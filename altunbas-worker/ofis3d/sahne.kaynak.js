/* ALTUNBAŞ AI OFFICE — 3D OFİS SAHNESİ (three.js r187)
 * Ana panelin 3D Ofis sayfasına GÖMÜLÜ çalışır. Ayrı sayfa, ayrı menü,
 * iframe veya ikinci panel DEĞİLDİR: panelin kendi #sahne tuvalini kullanır,
 * panelin personel kartını (panelAc) açar, panelin durum verisini okur.
 *
 * Dışa açtığı arayüz, eski r128 sahnesiyle BİREBİR AYNIDIR:
 *   durumTazele() · sifirla() · ustGorunum() · perspektif()
 *   odaklanOda(ad) · odaklanKisi(id) · gece(bool)
 * Böylece paneldeki tüm düğmeler, görev verme ve departman odağı
 * hiçbir değişiklik olmadan çalışmaya devam eder.
 */

import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const durumKutu = document.getElementById("durum");
function durum(baslik, metin, kucuk){
  /* Panele gomuludur: kendi durum kutusu YOKTUR. */
  try{ console.warn("[3D ofis]", baslik, metin || "", kucuk || ""); }catch(e){}
  if(!durumKutu) return;
  durumKutu.className = "";
  durumKutu.innerHTML = "<b>" + baslik + "</b>" + (metin || "") +
    (kucuk ? '<div class="kucuk">' + kucuk + "</div>" : "");
}
function durumKapat(){ if(durumKutu) durumKutu.className = "gizli"; }

/* WebGL yoksa dürüstçe söyle, sahte bir şey gösterme */
(function(){
  try{
    const t = document.createElement("canvas");
    if(!(t.getContext("webgl2") || t.getContext("webgl"))) throw new Error("yok");
  }catch(e){
    durum("Bu tarayıcıda WebGL çalışmıyor",
      "3D ofis çizilemiyor. Donanım hızlandırması kapalı olabilir.",
      "Bu bir tasarım hatası değil, görüntüleme engelidir.");
    throw new Error("WebGL yok");
  }
})();

/* ================= ÖLÇÜLER =================
   Referans 02'deki yerleşim: merkezde üç pazaryeri merkezi, arkada operasyon
   duvarı, solda yönetim ve analiz, sağda stüdyolar, önde ışıklı giriş. */
const KAT_G = 44, KAT_D = 32;          /* metre */
const CEPHE_Y = 3.4;                    /* cam cephe yüksekliği */
const BOLME_Y = 2.55;                   /* iç cam bölme yüksekliği */

const tuval = document.getElementById("sahne");
const sahne = new THREE.Scene();
const dar = window.innerWidth < 760;

const motor = new THREE.WebGLRenderer({canvas:tuval, antialias:!dar, alpha:false,
                                       powerPreference:"high-performance"});
motor.setPixelRatio(Math.min(window.devicePixelRatio || 1, dar ? 1.5 : 2));
motor.shadowMap.enabled = true;
motor.shadowMap.autoUpdate = false; motor.shadowMap.needsUpdate = true;
motor.shadowMap.type = THREE.PCFSoftShadowMap;
/* fotoğrafik ton eşleme: parlak yüzeyler patlamasın, gölgeler tıkanmasın */
motor.toneMapping = THREE.ACESFilmicToneMapping;
motor.toneMappingExposure = 1.06;

/* ---- ortam aydınlatması (IBL) ----
   RoomEnvironment kodla üretilir; harici HDRI dosyası GEREKMEZ. Cam, metal ve
   cilalı yüzeylerin yansıması buradan gelir. r128'de bu yoktu, yüzeyler düz
   görünüyordu — görünüşteki en büyük sıçrama bu. */
const pmrem = new THREE.PMREMGenerator(motor);
pmrem.compileEquirectangularShader();
const ortam = pmrem.fromScene(new RoomEnvironment(), 0.04);
sahne.environment = ortam.texture;
sahne.environmentIntensity = 0.55;

/* ================= KAMERA ================= */
const sarmal = document.getElementById("sahnesarmal");
const ilkK = (sarmal || tuval.parentElement || document.body).getBoundingClientRect();
const kamera = new THREE.PerspectiveCamera(30, Math.max(0.4, ilkK.width/Math.max(1,ilkK.height)), 2, 400);
const gez = new OrbitControls(kamera, motor.domElement);
gez.enableDamping = true;
gez.dampingFactor = 0.075;
gez.minDistance = 6;
gez.maxDistance = 190;
/* yere gömülmesin, tepeye takla atmasın */
gez.minPolarAngle = 0.12;
gez.maxPolarAngle = Math.PI/2 - 0.06;
gez.screenSpacePanning = false;
/* ofisten çok uzağa kaydırmayı engelle: "ekran dışına taşan ofis" olmasın */
gez.addEventListener("change", function(){
  const h = gez.target;
  h.x = Math.max(-KAT_G/2, Math.min(KAT_G/2, h.x));
  h.z = Math.max(-KAT_D/2, Math.min(KAT_D/2, h.z));
  h.y = Math.max(0, Math.min(10, h.y));
});

/* Kadraj: kat planinin kose noktalari her en-boy oraninda ekrana sigana
   kadar uzaklasilir. yaw=yatay aci, egim=yerden aci (derece). */
const _ACI = {
  sifirla:{yaw:0, egim:42}, capraz:{yaw:-30, egim:42}, ust:{yaw:0, egim:82}, giris:{yaw:0, egim:18}
};
function _kadraj(a){
  const k = (sarmal || tuval.parentElement || document.body).getBoundingClientRect();
  const oran = (k.width || 1) / Math.max(1, k.height || 1);
  const dikey = oran < 0.8;
  const egim = (dikey && a.egim < 60 ? 60 : a.egim) * Math.PI/180;
  const yaw = (dikey && a === _ACI.sifirla ? -90 : a.yaw)*Math.PI/180;
  const h = new THREE.Vector3(0, 0, 0.6);
  const yon = new THREE.Vector3(Math.sin(yaw)*Math.cos(egim), Math.sin(egim), Math.cos(yaw)*Math.cos(egim));
  const c = new THREE.PerspectiveCamera(30, oran, 0.4, 500), v = new THREE.Vector3();
  const kose = [];
  for(const x of [-KAT_G/2 - 0.3, KAT_G/2 + 0.3]) for(const z of [-KAT_D/2, KAT_D/2 + 1])
    for(const y of [0, 3]) kose.push([x, y, z]);
  let az = 20, cok = 400;
  for(let i = 0; i < 22; i++){
    const orta = (az + cok)/2;
    c.position.copy(yon).multiplyScalar(orta).add(h); c.lookAt(h); c.updateMatrixWorld();
    const sigar = kose.every((p) => { v.set(p[0], p[1], p[2]).project(c);
      return Math.abs(v.x) < 0.98 && v.y < 0.94 && v.y > -0.94; });
    if(sigar) cok = orta; else az = orta;
  }
  /* dikey dengeleme: ust ve alt bosluk esitlensin */
  c.position.copy(yon).multiplyScalar(cok).add(h); c.lookAt(h); c.updateMatrixWorld();
  const ys = kose.map((p) => v.set(p[0], p[1], p[2]).project(c).y);
  const kayma = ((Math.max(...ys) + Math.min(...ys))/2 + (dikey ? 0 : 0.035)) * Math.tan(15*Math.PI/180) * cok;
  h.addScaledVector(new THREE.Vector3(0, 1, 0).applyQuaternion(c.quaternion), kayma);
  return {k: yon.multiplyScalar(cok).add(h), h};
}
function gorunum(ad, sure){
  const a = _ACI[ad]; if(!a) return;
  const g = _kadraj(a);
  ucur(g.k, g.h, sure);
}

/* yumuşak kamera geçişi — ani zıplama olmasın */
let ucus = null;
function ucur(kHedef, hHedef, sure){
  ucus = {k0:kamera.position.clone(), h0:gez.target.clone(),
          k1:kHedef.clone(), h1:hHedef.clone(),
          t0:performance.now(), sure:(sure === 0 ? 1 : (sure || 820))};
}
const yumusat = x => x < 0.5 ? 4*x*x*x : 1 - Math.pow(-2*x + 2, 3)/2;

/* ================= MALZEMELER ================= */
function dokuTuval(g, y, ciz){
  const c = document.createElement("canvas"); c.width = g; c.height = y;
  ciz(c.getContext("2d"), g, y);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = motor.capabilities.getMaxAnisotropy();
  return t;
}
const rnd = (a, b) => a + Math.random()*(b - a);

/* parlak, sicak gri tas zemin */
const dokuTas = dokuTuval(512, 512, (x, g, y) => {
  x.fillStyle = "#a89f93"; x.fillRect(0, 0, g, y);
  for(let i = 0; i < 2600; i++){
    const v = rnd(130, 190)|0;
    x.fillStyle = "rgba(" + v + "," + (v-7) + "," + (v-17) + ",.28)";
    x.beginPath(); x.arc(rnd(0,g), rnd(0,y), rnd(1,7), 0, 7); x.fill();
  }
  x.strokeStyle = "rgba(80,72,62,.45)"; x.lineWidth = 2;
  x.strokeRect(0, 0, g/2, y/2); x.strokeRect(g/2, y/2, g/2, y/2);
  x.beginPath(); x.moveTo(g/2,0); x.lineTo(g/2,y); x.moveTo(0,y/2); x.lineTo(g,y/2); x.stroke();
});
dokuTas.wrapS = dokuTas.wrapT = THREE.RepeatWrapping; dokuTas.repeat.set(9, 7);
const dokuDis = dokuTas.clone(); dokuDis.repeat.set(40, 40);

function lamelDoku(tekrar){
  const t = dokuTuval(512, 256, (x, g, y) => {
    const n = 32, w = g/n;
    for(let i = 0; i < n; i++){
      const k = rnd(0.85, 1.12);
      x.fillStyle = "rgb(" + (176*k|0) + "," + (122*k|0) + "," + (74*k|0) + ")";
      x.fillRect(i*w, 0, w, y);
      x.fillStyle = "rgba(45,26,12,.75)"; x.fillRect(i*w + w - 4, 0, 4, y);
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(tekrar || 1, 1); return t;
}
const std = (o) => new THREE.MeshStandardMaterial(o);
function ahsapDoku(r, g0, b0){
  const t = dokuTuval(256, 256, (x, g, y) => {
    x.fillStyle = "rgb(" + r + "," + g0 + "," + b0 + ")"; x.fillRect(0, 0, g, y);
    for(let i = 0; i < 90; i++){
      const k = rnd(0.72, 1.18); x.strokeStyle = "rgba(" + (r*k|0) + "," + (g0*k|0) + "," + (b0*k|0) + ",.55)";
      x.lineWidth = rnd(0.6, 3.2); const h = rnd(0, y);
      x.beginPath(); x.moveTo(0, h); x.bezierCurveTo(g*0.3, h + rnd(-7,7), g*0.7, h + rnd(-7,7), g, h); x.stroke();
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
const _bellek = new Map();
/* ayni renkteki malzeme tek ornek: cizim cagrisi birlestirilebilsin */
function renk(c, r, m){
  const a = c + "/" + r + "/" + m;
  if(!_bellek.has(a)) _bellek.set(a, std({color:c, roughness:r ?? 0.8, metalness:m || 0}));
  return _bellek.get(a);
}
const mZemin = std({map:dokuTas, color:0xd9d4cc, roughness:0.16, metalness:0.06, envMapIntensity:0.95});
const mLamel = std({map:lamelDoku(2), roughness:0.6});
const mDuvar = renk(0x857d73, 0.88), mKasa = renk(0xd8d0c4, 0.7), mAntrasit = renk(0x2b2e33, 0.55, 0.2);
const mProfil = renk(0x17191d, 0.4, 0.7), mMese = std({map:ahsapDoku(199,154,99), roughness:0.32, envMapIntensity:0.9}), mCeviz = std({map:ahsapDoku(112,70,42), roughness:0.3, envMapIntensity:0.9});
const mMetal = renk(0xc3c8cf, 0.18, 0.95), mKoltuk = renk(0x25282e, 0.8), mKumas = renk(0xb9a488, 0.95);
const mDeri = renk(0x9a6337, 0.55), mSaksi = renk(0x8f8a84, 0.7), mMermer = renk(0xece7df, 0.18);
const mYaprak = renk(0x3f7a3a, 0.65), mYaprak2 = renk(0x2c5e2f, 0.7), mKagit = renk(0xf1ede4, 0.9);
const dokuCam = dokuTuval(256, 256, (x, g, y) => {
  const gr = x.createLinearGradient(0, 0, 0, y); gr.addColorStop(0, "rgba(225,242,250,.95)"); gr.addColorStop(1, "rgba(170,205,222,.55)");
  x.fillStyle = gr; x.fillRect(0, 0, g, y);
  x.fillStyle = "rgba(255,255,255,.85)";
  for(const [a, w] of [[40, 22], [78, 8], [186, 14]]){ x.beginPath(); x.moveTo(a, y); x.lineTo(a + w, y); x.lineTo(a + w + 70, 0); x.lineTo(a + 70, 0); x.fill(); }
});
const mRay = renk(0x8a7a62, 0.28, 0.85);
const mCam = std({map:dokuCam, color:0xdceef6, roughness:0.04, metalness:0.35, transparent:true, opacity:0.2,
  depthWrite:false, side:THREE.DoubleSide, envMapIntensity:1.8});
const mLed = std({color:0xfff1d8, emissive:0xffc476, emissiveIntensity:2.2, roughness:0.6});

/* ================= IŞIK ================= */
const gunIsik = new THREE.DirectionalLight(0xffdcb0, 2.15);
gunIsik.position.set(-30, 27, 17); gunIsik.castShadow = true;
gunIsik.shadow.mapSize.set(dar ? 1024 : 2048, dar ? 1024 : 2048);
Object.assign(gunIsik.shadow.camera, {left:-30, right:30, top:28, bottom:-28, far:100});
gunIsik.shadow.bias = -0.0006; gunIsik.shadow.normalBias = 0.03;
sahne.add(gunIsik);
const gokIsik = new THREE.HemisphereLight(0xfdf6ee, 0x7d6a58, 0.6);
sahne.add(gokIsik);
const tavanIsiklari = [];

/* sicak isik havuzu: gercek isik yerine doku (telefonda ucuz) */
const dokuHale = dokuTuval(128, 128, (x) => {
  const gr = x.createRadialGradient(64,64,0,64,64,64);
  gr.addColorStop(0, "rgba(255,200,130,1)"); gr.addColorStop(1, "rgba(255,200,130,0)");
  x.fillStyle = gr; x.fillRect(0,0,128,128);
});
const _hale = new Map();
function haleMat(o){
  if(!_hale.has(o)) _hale.set(o, new THREE.MeshBasicMaterial({map:dokuHale, transparent:true,
    opacity:o*1.25, depthWrite:false, blending:THREE.AdditiveBlending}));
  return _hale.get(o);
}
function hale(x, z, g, d, o){
  const m = new THREE.Mesh(new THREE.PlaneGeometry(g, d), haleMat(o || 0.22));
  m.rotation.x = -Math.PI/2; m.position.set(x, 0.065, z); sahne.add(m);
}
function duvarHale(x, y, z, g, h, yon, o){
  const m = new THREE.Mesh(new THREE.PlaneGeometry(g, h), haleMat(o || 0.35));
  m.position.set(x, y, z); m.rotation.y = yon || 0; sahne.add(m);
}

/* ================= YAPI ================= */
function kutu(g, h, d, mat, x, y, z, ust, donus){
  const m = new THREE.Mesh(new THREE.BoxGeometry(g, h, d), mat);
  m.position.set(x, y, z); if(donus) m.rotation.y = donus;
  m.castShadow = m.receiveShadow = true; (ust || sahne).add(m); return m;
}
function silindir(r1, r2, h, mat, x, y, z, ust, n){
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, n || 14), mat);
  m.position.set(x, y, z); m.castShadow = true; (ust || sahne).add(m); return m;
}
function duzlem(g, d, mat, x, y, z){
  const m = new THREE.Mesh(new THREE.PlaneGeometry(g, d), mat);
  m.rotation.x = -Math.PI/2; m.position.set(x, y, z); m.receiveShadow = true; sahne.add(m); return m;
}
duzlem(220, 220, std({map:dokuDis, color:0x8b857d, roughness:0.62}), 0, -0.42, 0);
kutu(KAT_G + 0.8, 0.42, KAT_D + 0.8, mAntrasit, 0, -0.215, 0);
duzlem(KAT_G, KAT_D, mZemin, 0, 0.02, 0);

/* dis duvar: arka ve yanlar dolu (acik kenar kapakli), on cephe cam */
function duvar(x, z, uzun, yon, h){
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = yon;
  kutu(uzun, h, 0.4, mDuvar, 0, h/2, 0, g);
  kutu(uzun + 0.1, 0.14, 0.52, mKasa, 0, h + 0.07, 0, g);
  sahne.add(g);
}
duvar(0, -KAT_D/2, KAT_G, 0, 3.6);
duvar(-KAT_G/2, -3, KAT_D - 6, Math.PI/2, 2.9);
duvar( KAT_G/2, -3, KAT_D - 6, Math.PI/2, 2.9);
for(let z = -13; z <= 7; z += 5){
  [[-KAT_G/2 + 0.22, Math.PI/2], [KAT_G/2 - 0.22, -Math.PI/2]].forEach(([x, y]) => {
    kutu(0.06, 1.0, 0.1, mLed, x, 1.5, z); duvarHale(x, 1.5, z, 1.4, 2.4, y);
  });
}
function cam(x, z, uzun, yon, h){
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = yon;
  kutu(uzun, 0.1, 0.12, mProfil, 0, 0.05, 0, g);
  kutu(uzun, 0.07, 0.12, mRay, 0, h, 0, g);
  const c = new THREE.Mesh(new THREE.PlaneGeometry(uzun, h - 0.1), mCam);
  c.position.y = h/2; g.add(c);
  const n = Math.max(1, Math.round(uzun/1.9));
  for(let i = 0; i <= n; i++) kutu(0.045, h, 0.08, mRay, -uzun/2 + i*uzun/n, h/2, 0, g);
  sahne.add(g);
}
/* on cephe ve yanlarin on kismi: cam */
cam(-13.25, KAT_D/2, 17.5, 0, 2.0);
cam( 13.75, KAT_D/2, 16.5, 0, 2.0);
cam(-KAT_G/2, 13, 6, Math.PI/2, 2.0);
cam( KAT_G/2, 13, 6, Math.PI/2, 2.0);

function tabelaDoku(satirlar, zeminRenk, yaziRenk, g, y){
  return dokuTuval(g, y, (x) => {
    x.fillStyle = zeminRenk; x.fillRect(0, 0, g, y);
    x.fillStyle = yaziRenk; x.textAlign = "center"; x.textBaseline = "middle";
    let p = y/(satirlar.length + 0.7);
    x.font = "600 " + (p|0) + "px system-ui, 'Segoe UI', Roboto, sans-serif";
    const en = Math.max(...satirlar.map((s) => x.measureText(s).width));
    if(en > g*0.9){ p = p*g*0.9/en; x.font = "600 " + (p|0) + "px system-ui, 'Segoe UI', Roboto, sans-serif"; }
    satirlar.forEach((s, i) => x.fillText(s, g/2, y/2 + (i - (satirlar.length-1)/2)*p*1.12));
  });
}
function tabela(yazi, x, y, z, g, h, zeminRenk, yaziRenk, yon){
  const t = tabelaDoku([].concat(yazi), zeminRenk || "#2b2e33", yaziRenk || "#ffffff", 512, Math.round(512*h/g));
  const m = new THREE.Mesh(new THREE.PlaneGeometry(g, h),
    std({map:t, emissiveMap:t, emissive:0xffffff, emissiveIntensity:0.22, roughness:0.85}));
  m.position.set(x, y, z); m.rotation.y = yon || 0; sahne.add(m); return m;
}
/* bolum panosu: koyu duvar parcasi + buyuk yazi (referanstaki tabelalar) */
function pano(yazi, x, z, g){
  golge(x, z, g + 0.8, 1.2);
  kutu(g, 2.7, 0.22, mAntrasit, x, 1.35, z);
  kutu(g + 0.08, 0.1, 0.3, mKasa, x, 2.75, z);
  tabela(yazi, x, 2.02, z + 0.13, g*0.97, 1.35, "#1f2937", "#ffffff");
}

/* temas golgesi: esyalar ve insanlar zemine otursun (tek doku, ucuz) */
const dokuGolge = dokuTuval(128, 128, (x) => {
  const gr = x.createRadialGradient(64,64,6,64,64,64);
  gr.addColorStop(0, "rgba(20,14,10,.55)"); gr.addColorStop(1, "rgba(20,14,10,0)");
  x.fillStyle = gr; x.fillRect(0,0,128,128);
});
const mGolge = new THREE.MeshBasicMaterial({map:dokuGolge, transparent:true, depthWrite:false});
function golge(x, z, g, d){
  const m = new THREE.Mesh(new THREE.PlaneGeometry(g, d), mGolge);
  m.rotation.x = -Math.PI/2; m.position.set(x, 0.045, z); sahne.add(m);
}
/* ================= MOBİLYA ================= */
/* yapraklar: tek geometri, cok ornek */
const _yaprakGeo = new THREE.SphereGeometry(0.17, 6, 4); _yaprakGeo.scale(0.55, 0.14, 1.25);
function saksi(x, z, o){
  const g = new THREE.Group(); g.position.set(x, 0, z); g.scale.setScalar(o || 1);
  silindir(0.3, 0.22, 0.6, mSaksi, 0, 0.3, 0, g);
  silindir(0.035, 0.05, 0.6, mCeviz, 0, 0.85, 0, g, 6);
  for(let i = 0; i < 34; i++){
    const a = i*2.4, t = i/34, r = 0.14 + Math.sin(t*Math.PI)*0.34;
    const y = new THREE.Mesh(_yaprakGeo, i%3 ? mYaprak : mYaprak2);
    y.position.set(Math.cos(a)*r, 0.85 + t*0.95, Math.sin(a)*r);
    y.rotation.set(rnd(-0.7, 0.4), -a + Math.PI/2, rnd(-0.4, 0.4));
    y.castShadow = true; g.add(y);
  }
  sahne.add(g);
}
const EKRANLAR = [0x2f6fb5, 0x1f8f7f, 0x6a5aa8].map((c, n) => {
  const t = dokuTuval(256, 160, (x, g, y) => {
    const r = "#" + c.toString(16).padStart(6,"0");
    x.fillStyle = "#f4f7fa"; x.fillRect(0,0,g,y);
    x.fillStyle = r; x.fillRect(0,0,g,18); x.fillRect(0,18,34,y);
    x.fillStyle = "rgba(255,255,255,.7)"; for(let i = 0; i < 5; i++) x.fillRect(7, 30 + i*20, 20, 7);
    for(let i = 0; i < 3; i++){ x.fillStyle = "#fff"; x.fillRect(42 + i*70, 26, 62, 30);
      x.fillStyle = "#9aa7b5"; x.fillRect(48 + i*70, 31, 30, 5); x.fillStyle = r; x.fillRect(48 + i*70, 41, 44, 9); }
    if(n === 1){ for(let i = 0; i < 10; i++){ x.fillStyle = r; const h = 14 + (i*23)%58; x.fillRect(46 + i*20, 144 - h, 12, h); } }
    else { for(let i = 0; i < 7; i++){ x.fillStyle = i%2 ? "#e6ecf2" : "#fff"; x.fillRect(42, 64 + i*13, 206, 12);
      x.fillStyle = "#7d8b9a"; x.fillRect(48, 68 + i*13, 60 + (i*31+n*17)%50, 4); x.fillStyle = r; x.fillRect(200, 68 + i*13, 30, 4); } }
  });
  { const x = t.image.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(42, 4, 90, 8); x.beginPath(); x.arc(238, 9, 5, 0, 7); x.fill();
    if(n === 2){ x.fillStyle = "#fff"; x.fillRect(158, 62, 90, 90); x.lineWidth = 14; let a = 0;
      for(const [c2, o] of [["#6a5aa8", .52], ["#1f8f7f", .3], ["#e0a13a", .18]]){ x.strokeStyle = c2; x.beginPath(); x.arc(203, 107, 30, a, a + o*6.283); x.stroke(); a += o*6.283; } } }
  return std({map:t, emissiveMap:t, emissive:0xffffff, emissiveIntensity:0.45, roughness:0.25});
});
let _ekranSira = 0;
function monitor(g, x, z){
  silindir(0.12, 0.14, 0.02, mProfil, x, 0.785, z, g);
  kutu(0.04, 0.2, 0.04, mProfil, x, 0.89, z, g);
  kutu(0.72, 0.44, 0.035, mProfil, x, 1.16, z, g);
  const e = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 0.4), EKRANLAR[_ekranSira++ % 3]);
  e.position.set(x, 1.16, z + 0.02); g.add(e);
}
const _yastik = (g, h, d) => { const k = new THREE.CylinderGeometry(0.5, 0.5, h, 18); k.scale(g, 1, d); return k; };
function parca(geo, mat, x, y, z, ust){
  const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; ust.add(m); return m;
}
function koltuk(ust, x, z, yon, mat){
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = yon || 0;
  const m = mat || mKoltuk;
  parca(_yastik(0.56, 0.09, 0.52), m, 0, 0.45, 0, g);
  const s = new THREE.CylinderGeometry(0.34, 0.31, 0.46, 18, 1, true, -0.85, 1.7);
  const arka = parca(s, m, 0, 0.8, -0.04, g); arka.material.side = THREE.DoubleSide;
  kutu(0.06, 0.34, 0.04, mMetal, 0, 0.58, 0.29, g);
  [-0.3, 0.3].forEach((a) => { kutu(0.05, 0.035, 0.3, mProfil, a, 0.66, 0.03, g); kutu(0.035, 0.18, 0.035, mMetal, a, 0.56, 0.08, g); });
  silindir(0.035, 0.035, 0.36, mMetal, 0, 0.23, 0, g, 8);
  for(let i = 0; i < 5; i++){
    const a = i*1.2566;
    kutu(0.3, 0.03, 0.045, mMetal, Math.cos(a)*0.15, 0.07, Math.sin(a)*0.15, g, -a);
    silindir(0.035, 0.035, 0.04, mProfil, Math.cos(a)*0.29, 0.035, Math.sin(a)*0.29, g, 8);
  }
  ust.add(g);
}
/* calisma istasyonu: masa + ekran + koltuk; donen deger oturma noktasi.
   yon=0: oturan arkaya (-z) bakar. */
const OLCEK = 1.45;
const YAN = 1.15;   /* masalar capraz: oturan kisi yandan okunur */
function istasyon(x, z, yon){
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = yon || 0; g.scale.setScalar(OLCEK);
  kutu(1.75, 0.06, 0.82, mMese, 0, 0.74, 0, g);
  [-0.8, 0.8].forEach((s) => { [-0.34, 0.34].forEach((z2) => kutu(0.045, 0.71, 0.045, mMetal, s, 0.355, z2, g)); kutu(0.045, 0.04, 0.72, mMetal, s, 0.69, 0, g); });
  kutu(0.42, 0.6, 0.6, mMese, 0.55, 0.3, 0, g);
  kutu(1.56, 0.28, 0.03, mMese, 0, 0.55, -0.38, g);
  monitor(g, -0.28, -0.2); monitor(g, 0.46, -0.22);
  kutu(0.5, 0.025, 0.17, mAntrasit, -0.05, 0.783, 0.18, g);
  kutu(0.24, 0.012, 0.32, mKagit, 0.58, 0.776, 0.14, g);
  silindir(0.07, 0.055, 0.11, mKasa, -0.72, 0.83, -0.18, g, 10);
  for(let i = 0; i < 7; i++){
    const y = new THREE.Mesh(_yaprakGeo, mYaprak); y.scale.setScalar(0.5);
    y.position.set(-0.72 + Math.cos(i*0.9)*0.05, 0.93 + (i%3)*0.03, -0.18 + Math.sin(i*0.9)*0.05);
    y.rotation.set(-0.5, -i*0.9, 0); g.add(y);
  }
  koltuk(g, 0, 0.78, 0);
  kutu(0.78, 0.006, 0.36, mKoltuk, 0.04, 0.773, 0.18, g);
  silindir(0.045, 0.038, 0.1, mKasa, -0.5, 0.825, 0.02, g, 12);
  silindir(0.034, 0.034, 0.008, mCeviz, -0.5, 0.874, 0.02, g, 12);
  { const t = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.014, 8, 18, Math.PI), mAntrasit); t.position.set(-0.68, 0.79, 0.12); t.rotation.x = -Math.PI/2; g.add(t); }
  /* fare, telefon, masa lambasi, dosya, cekmece kulplari */
  parca(_yastik(0.09, 0.035, 0.14), mProfil, 0.34, 0.785, 0.2, g);
  kutu(0.11, 0.015, 0.21, mProfil, -0.58, 0.778, 0.2, g);
  silindir(0.09, 0.1, 0.025, mProfil, 0.74, 0.783, -0.22, g, 12);
  silindir(0.012, 0.012, 0.36, mMetal, 0.74, 0.96, -0.22, g, 6);
  silindir(0.05, 0.1, 0.1, mAntrasit, 0.68, 1.15, -0.16, g, 12).rotation.z = -0.5;
  [0.42, 0.22].forEach((y) => kutu(0.014, 0.025, 0.2, mMetal, 0.765, y, 0.02, g));
  sahne.add(g);
  const gd = 0.3*OLCEK, ga = yon || 0;
  golge(x + Math.sin(ga)*gd, z + Math.cos(ga)*gd, Math.abs(Math.cos(ga))*3.2 + Math.abs(Math.sin(ga))*3.0, 3.1);
  const d = 0.66*OLCEK, a = yon || 0;
  return {x: x + Math.sin(a)*d, z: z + Math.cos(a)*d, y: a + Math.PI};
}

/* ================= BÖLÜMLER ================= */
const BOLGELER = [];
const MASA_NOKTA = {};
function bolge(ad, x, z, g, d, kisa){ BOLGELER.push({ad, x, z, g, d, kisa: kisa || ad}); }
const oturt = (b, ...n) => { MASA_NOKTA[b] = n; };

/* ---- MERKEZ: Trendyol · Hepsiburada · Akakçe ---- */
[{ad:"Trendyol", x:-7.4, r:"#f27a1a"}, {ad:"Hepsiburada", x:0.4, r:"#ff6000"},
 {ad:"Akakçe", x:8.2, r:"#0f8b8d"}].forEach((p) => {
  const G = 7.4, z0 = -7.6, z1 = 2.8;
  bolge(p.ad, p.x, (z0+z1)/2, G, z1 - z0);
  kutu(G, 2.9, 0.22, mLamel, p.x, 1.45, z0);
  kutu(G, 0.1, 0.3, mLed, p.x, 2.95, z0);
  duvarHale(p.x, 1.6, z0 + 0.13, G, 3.0, 0, 0.3);
  tabela(p.ad, p.x, 2.35, z0 + 0.15, 4.6, 0.95, p.r);
  cam(p.x - G/2, (z0+z1)/2, z1 - z0, Math.PI/2, 2.3);
  cam(p.x + G/2, (z0+z1)/2, z1 - z0, Math.PI/2, 2.3);
  const a = istasyon(p.x - 1.5, -5.0, -YAN), b = istasyon(p.x + 1.5, -5.0, YAN);
  const c = istasyon(p.x - 1.5, -1.0, -YAN), e = istasyon(p.x + 1.5, -1.0, YAN);
  oturt(p.ad, c, e, a, b);
  saksi(p.x - G/2 + 0.55, z1 - 0.55, 0.85); saksi(p.x + G/2 - 0.55, z0 + 0.75, 0.9);
  hale(p.x, -4.2, 7, 6); hale(p.x, 0.6, 7, 5);
});

/* ---- ARKA ORTA: E-ticaret Operasyon ---- */
bolge("E-ticaret Operasyon", 1.5, -13, 16, 5, "Operasyon");
kutu(9, 3.1, 0.4, mLamel, -1.8, 1.55, -14.6);
tabela(["E-ticaret Operasyon"], -1.8, 1.05, -14.38, 4.6, 0.7, "#3a2a1c", "#fff3dc");
/* Altunbaş özgün logosu (yeniden çizilmedi, yalnız küçültüldü) */
const _logoDoku = new THREE.TextureLoader().load("data:image/png;base64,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", () => ciz(2));
_logoDoku.colorSpace = THREE.SRGBColorSpace; _logoDoku.anisotropy = motor.capabilities.getMaxAnisotropy();
const mLogo = new THREE.MeshBasicMaterial({map:_logoDoku, transparent:true, depthWrite:false});
const mLogoZemin = renk(0x171b23, 0.5, 0.2);
function logoPano(x, y, z, g){
  const h = g/3.758;
  kutu(g + 0.3, h + 0.22, 0.08, mLogoZemin, x, y, z);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(g, h), mLogo); m.position.set(x, y, z + 0.05); sahne.add(m);
}
logoPano(-1.8, 2.25, -14.3, 5.2);
logoPano(-15.4, 2.3, 7.8, 2.4);
kutu(7.6, 3.1, 0.3, mCeviz, 6.6, 1.55, -14.7);
for(let r = 0; r < 4; r++){
  kutu(7.4, 0.06, 0.6, mMese, 6.6, 0.55 + r*0.66, -14.35);
  kutu(7.4, 0.035, 0.04, mLed, 6.6, 0.5 + r*0.66, -14.08);
  for(let k = 0; k < 8; k++){
    if((k + r)%3 === 0) saksi(3.5 + k*0.88, -14.35, 0.001);
    kutu(0.6, 0.36, 0.4, (k+r)%2 ? mKagit : mKumas, 3.5 + k*0.88, 0.76 + r*0.66, -14.35);
  }
}
duvarHale(6.6, 1.6, -14.0, 8, 3.2, 0, 0.22);
for(let x = -5.6; x <= 2; x += 1.9){ kutu(0.12, 0.05, 0.12, mLed, x, 3.12, -14.35); duvarHale(x, 2.4, -14.37, 1.2, 1.8); }
saksi(-7.2, -13.6, 1.3); saksi(11, -13.6, 1.3); hale(1, -12.6, 18, 5);

/* ---- SOL BLOK ---- */
bolge("Teknoloji / Kalite", -15, -12.6, 13, 6.4, "Teknoloji");
pano(["Teknoloji", "Kalite Kontrol"], -19.3, -14.9, 4.6);
cam(-11.8, -15.3, 9.6, 0, 2.7);
oturt("Teknoloji / Kalite", istasyon(-18.2, -11.6, -YAN), istasyon(-14.8, -11.6, YAN), istasyon(-11.0, -12.8, YAN));
cam(-8.6, -12.6, 6.4, Math.PI/2, 2.3); hale(-14.6, -12, 12, 6);

bolge("Müşteri Destek", -17.4, -5.6, 8.6, 6, "Destek");
pano(["Müşteri", "Destek"], -19.6, -8.4, 4.0);
oturt("Müşteri Destek", istasyon(-18.3, -5.4, -YAN), istasyon(-15.6, -5.4, YAN));
cam(-13, -5.6, 6, Math.PI/2, 2.3); hale(-17.2, -5, 9, 5.5);

bolge("Envanter · Finans · Raporlama", -17.4, 1.8, 8.6, 7.6, "Finans");
pano(["Envanter · Finans", "Raporlama"], -19.4, -1.9, 4.4);
oturt("Envanter · Finans · Raporlama",
  istasyon(-18.3, 1.0, -YAN), istasyon(-15.6, 1.0, YAN), istasyon(-18.3, 4.4, -YAN), istasyon(-15.6, 4.4, YAN));
cam(-13, 2, 7.6, Math.PI/2, 2.3); hale(-17.2, 2.8, 9, 7);
saksi(-21, 5.4, 1.1); saksi(-21, -2.6, 0.9);

/* ---- ÖN SOL: Yönetim + Toplantı ---- */
bolge("Genel Müdürlük", -17.4, 11.6, 9, 8.6, "Yönetim");
bolge("Toplantı Salonu", -8.6, 11.6, 8.4, 8.6, "Toplantı");
const mAltin = renk(0xc9a45a, 0.25, 0.9);
kutu(8.6, 2.6, 0.24, mLamel, -17.4, 1.3, 7.12); kutu(8.7, 0.09, 0.34, mAltin, -17.4, 2.65, 7.12);
kutu(8.4, 0.05, 0.05, mLed, -17.4, 2.55, 7.29); duvarHale(-17.4, 1.5, 7.26, 8.4, 2.6, 0, 0.3);
tabela("GENEL MÜDÜR", -19.2, 2.02, 7.27, 3.9, 0.62, "#1d222b", "#f3d999");
kutu(3.9, 2.0, 0.45, mCeviz, -15.6, 1.0, 7.5);
for(let r = 0; r < 3; r++) for(let k = 0; k < 17; k++)
  kutu(0.13, rnd(0.34, 0.44), 0.08, renk([0x2f3b52, 0x6e3b30, 0x35563e, 0xd9d2c4][(k+r*2)%4], 0.8), -17.35 + k*0.22, 0.48 + r*0.58, 7.75);
duvarHale(-15.6, 1.3, 7.8, 4.4, 2.4, 0, 0.18);
cam(-17.4, 6.9, 9, 0, 2.5); cam(-8.6, 6.9, 8.4, 0, 2.5);
cam(-12.9, 11.45, 9.1, Math.PI/2, 2.5); kutu(0.14, 0.09, 9.1, mAltin, -12.9, 2.57, 11.45); cam(-4.4, 11.45, 9.1, Math.PI/2, 2.5);
duzlem(8.6, 7.6, renk(0x4b3a30, 0.98), -17.4, 0.031, 11.3); duzlem(7.6, 6.6, renk(0x8c7358, 0.98), -17.4, 0.036, 11.3);
(function(){
  /* GM makam masasi */
  const g = new THREE.Group(); g.position.set(-17.4, 0, 10.6); g.scale.setScalar(OLCEK);
  kutu(2.6, 0.1, 1.15, mCeviz, 0, 0.76, 0, g); kutu(2.62, 0.025, 1.17, mAltin, 0, 0.705, 0, g); kutu(0.34, 0.09, 0.07, mAltin, -0.05, 0.855, 0.5, g);
  kutu(2.1, 0.68, 0.06, mCeviz, 0, 0.38, 0.45, g);
  [-1.08, 1.08].forEach((s) => kutu(0.1, 0.74, 0.95, mCeviz, s, 0.37, 0, g));
  kutu(0.55, 0.02, 0.38, mMetal, 0.25, 0.815, -0.1, g);
  kutu(0.55, 0.36, 0.02, mProfil, 0.25, 0.99, 0.09, g);
  kutu(0.26, 0.012, 0.34, mKagit, -0.55, 0.81, -0.05, g);
  koltuk(g, 0, -0.9, Math.PI, mDeri);
  koltuk(g, -0.8, 1.45, 0.25, mDeri); koltuk(g, 0.8, 1.45, -0.25, mDeri);
  sahne.add(g);
})();
oturt("Genel Müdürlük", {x:-17.4, z:10.6 - 0.9*OLCEK + 0.14, y:0});
golge(-17.4, 10.8, 5.5, 4.5);
silindir(0.04, 0.04, 1.5, mProfil, -20.9, 0.75, 8.6); silindir(0.18, 0.32, 0.36, mLed, -20.9, 1.62, 8.6); hale(-20.9, 8.6, 3, 3, 0.4);
saksi(-21, 13.6, 1.4); saksi(-14, 14.8, 0.9); hale(-17, 11, 9, 8);

duzlem(6.6, 6, renk(0x8d8478, 0.98), -8.6, 0.033, 11.4);
kutu(3.0, 0.1, 4.0, mMermer, -8.6, 0.95, 11.3);
kutu(0.5, 0.92, 2.2, mProfil, -8.6, 0.46, 11.3);
for(let i = 0; i < 3; i++){
  const z = 9.9 + i*1.4;
  [[-10.55, -Math.PI/2], [-6.65, Math.PI/2]].forEach(([x, y]) => {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.scale.setScalar(OLCEK*0.95); koltuk(g, 0, 0, y, mDeri); sahne.add(g);
  });
  kutu(0.45, 0.03, 0.32, mAntrasit, -8.6 + (i%2 ? 0.8 : -0.8), 1.015, z);
}
silindir(0.2, 0.14, 0.34, mKasa, -8.6, 1.17, 11.3); saksi(-8.6, 11.3, 0.001);
for(let i = 0; i < 9; i++){ const m = new THREE.Mesh(_yaprakGeo, mYaprak); m.position.set(-8.6 + Math.cos(i*0.7)*0.18, 1.45 + (i%3)*0.08, 11.3 + Math.sin(i*0.7)*0.18); m.rotation.set(-0.6, -i*0.7, 0); sahne.add(m); }
(function(){ const h = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.05, 8, 44), mLed);
  h.rotation.x = Math.PI/2; h.position.set(-8.6, 2.7, 11.3); sahne.add(h); })();
kutu(3.0, 1.5, 0.08, mAntrasit, -8.6, 1.9, 7.05); kutu(2.85, 1.36, 0.02, mProfil, -8.6, 1.9, 7.11);
saksi(-11.9, 8, 1.3); saksi(-5.3, 14.8, 1.0); hale(-8.6, 11.3, 8, 8, 0.3);

/* ---- SAĞ BLOK: stüdyolar ---- */
bolge("Video Prodüksiyon", 17, -11.5, 10, 8.6, "Video");
cam(12.2, -11.4, 8.8, Math.PI/2, 2.7);
pano(["Video", "Prodüksiyon"], 19.6, -14.9, 4.2);
(function(){
  /* sonsuz fon + softbox + kamera */
  kutu(4.4, 0.16, 0.16, mProfil, 14.8, 3.0, -15.3);
  kutu(4.2, 2.9, 0.06, mKagit, 14.8, 1.5, -15.35); duzlem(4.2, 2.6, mKagit, 14.8, 0.02, -14.1);
  silindir(0.04, 0.04, 2.3, mProfil, 13.1, 1.15, -13.2);
  kutu(1.1, 1.1, 0.4, mProfil, 13.1, 2.4, -13.2, sahne, 0.7);
  const y = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 1.0), mLed);
  y.position.set(13.1, 2.4, -13.2); y.rotation.y = 0.7; y.translateZ(0.21); sahne.add(y);
  duvarHale(14.8, 1.8, -15.3, 4.4, 3, 0, 0.22); hale(14.6, -13.4, 5, 4, 0.3);
  for(let i = 0; i < 3; i++){ const a = i*2.094;
    const b = silindir(0.03, 0.02, 1.55, mProfil, 14.9 + Math.cos(a)*0.3, 0.75, -11.8 + Math.sin(a)*0.3);
    b.rotation.z = Math.cos(a)*0.24; b.rotation.x = -Math.sin(a)*0.24; }
  kutu(0.42, 0.34, 0.66, mAntrasit, 14.9, 1.66, -11.8);
  const l = silindir(0.13, 0.15, 0.3, mProfil, 14.9, 1.66, -12.25); l.rotation.x = Math.PI/2;
})();
oturt("Video Prodüksiyon", istasyon(19.2, -12.2, YAN), istasyon(19.2, -9.0, YAN));
saksi(21, -7.8, 1.0); hale(18.5, -10, 7, 8);

function studyo(ad, satir, z0, z1, pz){
  const zm = (z0+z1)/2;
  cam(12.6, zm, z1 - z0, Math.PI/2, 2.3);
  kutu(9.4, 2.6, 0.22, mAntrasit, 17.3, 1.3, z0);
  kutu(9.5, 0.1, 0.3, mKasa, 17.3, 2.65, z0);
  tabela(satir, 14.9, 2.05, z0 + 0.13, 4.0, 1.1);
  for(let r = 0; r < 2; r++) for(let k = 0; k < 5; k++)
    kutu(0.56, 0.72, 0.04, renk([0xd9a05b, 0xb36a5e, 0x5e7fb3, 0x6fa37a, 0xe7dfd0][(k+r*3)%5], 0.8), 17.8 + k*0.72, 1.3 + r*0.82, z0 + 0.14);
  duvarHale(19.2, 1.7, z0 + 0.18, 5, 2.6, 0, 0.2);
  hale(17.3, zm + 0.5, 9, z1 - z0);
}
bolge("Grafik Stüdyo", 17.3, -2.5, 9.4, 7, "Grafik");
studyo("Grafik Stüdyo", ["Grafik", "Stüdyo"], -6.2, 1.0);
oturt("Grafik Stüdyo", istasyon(15.6, -3.0, -YAN), istasyon(19.0, -3.0, YAN));
saksi(21, -0.6, 1.0); saksi(13.4, -4.6, 1.0);
bolge("Sosyal Medya", 17.3, 5, 9.4, 7.6, "Sosyal Medya");
studyo(["Sosyal Medya", "Stüdyo"], ["Sosyal Medya", "Stüdyo"], 1.4, 9.2);
duzlem(8, 4.4, renk(0x776b6a, 0.98), 17.3, 0.033, 6.2);
oturt("Sosyal Medya", istasyon(15.6, 5.0, -YAN), istasyon(19.0, 5.0, YAN));
saksi(13.4, 8.2, 1.2); saksi(21, 8.4, 0.9);

/* ---- ÖN SAĞ: dinlenme ---- */
bolge("Dinlenme", 16, 12.6, 11, 6.4);
cam(9.2, 12.7, 6.6, Math.PI/2, 2.0);
duzlem(7, 4.6, renk(0x8d8478, 0.98), 15.6, 0.033, 12.6);
[[13.6, 12.6, Math.PI/2], [17.6, 12.6, -Math.PI/2], [15.6, 11.0, 0]].forEach(([x, z, y]) => {
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = y;
  kutu(1.5, 0.42, 1.0, mKumas, 0, 0.3, 0, g); kutu(1.5, 0.62, 0.26, mKumas, 0, 0.7, -0.42, g);
  [-0.72, 0.72].forEach((s) => kutu(0.24, 0.34, 1.0, mKumas, s, 0.62, 0, g));
  sahne.add(g);
});
silindir(0.6, 0.55, 0.45, mMese, 15.6, 0.23, 12.8); silindir(0.1, 0.07, 0.22, mKagit, 15.6, 0.56, 12.8);
saksi(10.4, 14.8, 1.5); saksi(21, 14.6, 1.6); saksi(20.8, 10.4, 1.0); saksi(10.4, 10.4, 0.9); hale(15.6, 12.5, 10, 7, 0.28);

/* ---- ÖN: giriş ---- */
(function(){
  const z = KAT_D/2;
  kutu(1.7, 3.6, 0.9, mAntrasit, -3.65, 1.8, z); kutu(1.7, 3.6, 0.9, mAntrasit, 4.65, 1.8, z);
  kutu(10.0, 1.25, 0.95, mAntrasit, 0.5, 3.35, z); kutu(10.2, 0.12, 1.05, mKasa, 0.5, 4.04, z);
  tabela("ALTUNBAŞ AI OFFICE", 0.5, 3.35, z + 0.485, 8.6, 0.95, "#2b2e33", "#fff0cf");
  [-3.65, 4.65].forEach((x) => { kutu(0.14, 1.5, 0.08, mLed, x, 1.6, z + 0.48); duvarHale(x, 1.6, z + 0.47, 1.6, 3); });
  cam(0.5, z - 0.1, 6.6, 0, 2.7);
  logoPano(0.5, 4.62, z + 0.3, 4.2);
  [0.2, 0.8].forEach((x) => silindir(0.035, 0.035, 1.3, mMetal, x, 1.3, z + 0.02));
  saksi(-1.9, z + 1.1, 1.3); saksi(2.9, z + 1.1, 1.3); hale(0.5, z + 1.6, 12, 5, 0.4); hale(0.5, z - 2.4, 9, 5);
})();
/* stüdyo ekipmani */
function ayakliIsik(x, z, donus){
  for(let i = 0; i < 3; i++){ const a = i*2.094; const b = silindir(0.02, 0.02, 0.7, mProfil, x + Math.cos(a)*0.22, 0.3, z + Math.sin(a)*0.22, sahne, 6);
    b.rotation.z = Math.cos(a)*0.7; b.rotation.x = -Math.sin(a)*0.7; }
  silindir(0.025, 0.025, 2.0, mMetal, x, 1.2, z, sahne, 8);
  kutu(0.8, 0.95, 0.22, mProfil, x, 2.3, z, sahne, donus);
  const y = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.86), mLed); y.position.set(x, 2.3, z); y.rotation.y = donus; y.translateZ(0.12); sahne.add(y);
  golge(x, z, 1.3, 1.3);
}
ayakliIsik(16.9, -12.9, -0.7);
/* urun cekim masasi */
kutu(1.2, 0.8, 0.9, mKagit, 14.8, 0.4, -13.9); kutu(0.5, 0.62, 0.5, mMetal, 14.8, 1.11, -13.9); golge(14.8, -13.9, 2.2, 1.8);
/* halka isik + telefon tripodu (sosyal medya) */
(function(){ const h = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.06, 8, 30), mLed); h.position.set(20.9, 1.9, 2.8); h.rotation.y = -0.9; sahne.add(h);
  silindir(0.025, 0.03, 1.5, mProfil, 20.9, 0.75, 2.8); kutu(0.18, 0.34, 0.04, mProfil, 20.9, 1.9, 2.8, sahne, -0.9); golge(20.9, 2.8, 1.2, 1.2); })();
/* orta hol: logosuz beyaz esya teshiri (magaza kimligi) */
(function(){
  const mBeyaz = renk(0xeef0f2, 0.22, 0.15), mCelik = renk(0xb9bec5, 0.25, 0.85), mSiyah = renk(0x101217, 0.12, 0.4);
  const bx = 3.6, bz = 8.4;
  kutu(8.6, 0.16, 2.6, mCeviz, bx, 0.08, bz); kutu(8.7, 0.04, 2.7, mLed, bx, 0.02, bz); golge(bx, bz, 11, 4.4);
  /* buzdolabi */
  kutu(1.15, 2.35, 0.95, mCelik, bx - 3.3, 1.34, bz); kutu(1.13, 0.03, 0.02, mSiyah, bx - 3.3, 1.55, bz + 0.48);
  [1.05, 1.95].forEach((y) => kutu(0.05, 0.55, 0.06, mMetal, bx - 2.86, y, bz + 0.51));
  /* camasir ve bulasik */
  [-1.65, -0.35].forEach((o, i) => { kutu(1.15, 1.2, 0.95, mBeyaz, bx + o, 0.76, bz); kutu(1.0, 0.14, 0.02, mSiyah, bx + o, 1.24, bz + 0.48);
    if(!i){ const h = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.07, 6, 18), mMetal); h.position.set(bx + o, 0.68, bz + 0.49); sahne.add(h);
      const c = new THREE.Mesh(new THREE.CircleGeometry(0.3, 28), mSiyah); c.position.set(bx + o, 0.68, bz + 0.485); sahne.add(c); }
    else kutu(0.8, 0.05, 0.05, mMetal, bx + o, 1.06, bz + 0.5); });
  /* firin */
  kutu(1.15, 1.2, 0.95, mCelik, bx + 0.95, 0.76, bz); kutu(0.95, 0.68, 0.02, mSiyah, bx + 0.95, 0.68, bz + 0.48); kutu(0.85, 0.05, 0.06, mMetal, bx + 0.95, 1.08, bz + 0.51);
  /* televizyon */
  kutu(2.3, 0.6, 0.6, mAntrasit, bx + 3.0, 0.46, bz); kutu(2.2, 1.28, 0.07, mSiyah, bx + 3.0, 1.5, bz);
  const t = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 1.18), EKRANLAR[1]); t.position.set(bx + 3.0, 1.5, bz + 0.04); sahne.add(t);
  tabela("Beko Yetkili Satıcısı", bx, 0.34, bz + 1.34, 3.4, 0.42, "#0a3f86", "#ffffff");
  hale(bx, bz + 0.5, 11, 5, 0.3);
})();
/* ortak calisma masasi (bos; sahte kisi yok) */
(function(){ const g = new THREE.Group(); g.position.set(-1.5, 0, 4.6); sahne.add(g);
  kutu(4.6, 0.09, 1.5, mCeviz, 0, 1.02, 0, g); [-1.9, 1.9].forEach((a) => kutu(0.12, 1.0, 1.2, mProfil, a, 0.5, 0, g));
  for(const a of [-1.4, 0, 1.4]){ for(const [dz, y] of [[1.25, 0], [-1.25, Math.PI]]){ const k = new THREE.Group(); k.position.set(a, 0, dz); k.scale.setScalar(OLCEK*0.9); koltuk(k, 0, 0, y, mKumas); g.add(k); } }
  golge(-1.5, 4.6, 7, 4.4); })();
/* dogal pencere isigi */
for(let i = 0; i < 6; i++){ const m = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 13), haleMat(0.13));
  m.rotation.set(-Math.PI/2, 0, -0.62); m.position.set(-17 + i*6.6, 0.07 + i*0.001, 7.5); sahne.add(m); }
/* orta hol */
hale(-7, 5, 9, 8, 0.16); hale(1, 6, 11, 9, 0.2); hale(9, 5.5, 8, 7, 0.16); hale(-10.6, -4, 4, 9, 0.2); hale(10.8, -10, 4, 5, 0.2);
saksi(-3.6, 8, 1.1); saksi(8.2, 8.6, 1.2); saksi(-10.8, -8.6, 1.2); saksi(11, -8.6, 1.1); saksi(-12, 4.6, 0.9);

/* ================= PERSONEL =================
   18.12.2026: Mehmet Bey "personeller gorunmuyor" dedi — hakliydi, hic
   eklenmemisti. Mimari kuruldu ama insanlar yoktu.

   Figurler yuvarlak hacimlerden kurulur (kapsul + lathe), kutu yigini DEGIL.
   three.js r187'de CapsuleGeometry VAR, r128'deki el yapimi kapsule gerek yok. */

const DURUM_RENK = {
  calisiyor:    0x0A4DBE,
  bekliyor:     0x8696B5,
  tamamlandi:   0x1E9E63,
  onay:         0xD98A00,
  hata:         0xD43A3A,
  dogrulanmadi: 0x5A6472
};

/* iki nokta arasinda incelen, uclari yuvarlak uzuv */
function uzuv(g, a, b, r1, r2, mat){
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A);
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r2, r1, d.length(), 10, 1, true), mat);
  m.position.copy(A).addScaledVector(d, 0.5); m.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0), d.normalize());
  m.castShadow = true; g.add(m);
  for(const [p, r] of [[A, r1], [B, r2]]){ const s = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 6), mat); s.position.copy(p); s.castShadow = true; g.add(s); }
}
function elips(g, r, sx, sy, sz, mat, x, y, z){
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, r < 0.03 ? 6 : 10, r < 0.03 ? 4 : 7), mat); m.scale.set(sx, sy, sz); m.position.set(x, y, z); m.castShadow = true; g.add(m); return m;
}
function insan(gr){
  const g = new THREE.Group();
  const kadin = gr.cinsiyet === "k";
  const mTen = renk(gr.ten, 0.62), mUst = renk(gr.ust, 0.78), mGom = renk(gr.gomlek, 0.7), mSac = renk(gr.sac, 0.5, 0.05);
  const mPan = renk(kadin ? 0x2a2b33 : 0x2c3440, 0.82), mAyk = renk(0x231a14, 0.35, 0.1), mDudak = renk(0x9c5a50, 0.5);
  const om = kadin ? 0.19 : 0.238;          /* omuz yari genisligi */

  /* govde: kalcadan boyna tek yumusak yuzey */
  const pr = [[0.001,0],[0.15,0.01],[kadin?0.17:0.16,0.08],[kadin?0.12:0.14,0.21],[kadin?0.155:0.17,0.36],
              [om*0.98,0.47],[om*0.95,0.54],[om*0.62,0.6],[0.062,0.645],[0.001,0.65]].map((p) => new THREE.Vector2(p[0], p[1]));
  const gGeo = new THREE.LatheGeometry(pr, 26); gGeo.scale(1, 1, 0.66);
  const govde = new THREE.Mesh(gGeo, mUst); govde.position.set(0, 0.54, 0); govde.rotation.x = 0.07; govde.castShadow = true; g.add(govde);

  /* bacaklar ve ayakkabi */
  [-1,1].forEach((s) => {
    uzuv(g, [s*0.095,0.57,0.01], [s*0.12,0.56,0.40], 0.094, 0.066, mPan);
    uzuv(g, [s*0.12,0.56,0.40], [s*0.125,0.10,0.44], 0.064, 0.045, mPan);
    elips(g, 0.075, 0.82, 0.55, 1.6, mAyk, s*0.125, 0.05, 0.49);
  });

  /* kollar: omuz - dirsek - el, masaya yaslanmis sakin durus */
  [-1,1].forEach((s) => {
    const O = [s*(om-0.015), 1.055, 0.02], D = [s*(om+0.055), 0.855, 0.10], E = [s*0.1, 0.815, 0.35];
    uzuv(g, O, D, 0.064, 0.046, mUst);
    uzuv(g, D, E, 0.046, 0.031, mUst);
    elips(g, 0.036, 0.95, 0.55, 1.5, mTen, E[0] - s*0.008, E[1], E[2] + 0.052);
    elips(g, 0.016, 1, 0.9, 1.8, mTen, E[0] - s*0.04, E[1] - 0.004, E[2] + 0.045);
  });

  /* ceket: klapa, dugme, manset, kemer */
  const mKlapa = renk(new THREE.Color(gr.ust).multiplyScalar(0.62).getHex(), 0.7);
  [-1,1].forEach((s) => {
    uzuv(g, [s*0.062,1.165,0.098], [s*0.012,0.945,0.142], 0.02, 0.008, mKlapa);
    uzuv(g, [s*0.1,0.822,0.318], [s*0.1,0.817,0.35], 0.034, 0.033, mGom);
  });
  elips(g, 0.011, 1, 1, 0.6, mKlapa, 0, 0.9, 0.14); elips(g, 0.011, 1, 1, 0.6, mKlapa, 0, 0.84, 0.128);
  uzuv(g, [-0.1,0.575,0.03], [0.1,0.575,0.03], 0.098, 0.098, mPan);
  /* yaka, gomlek onu, kravat */
  const v = new THREE.Mesh(new THREE.ConeGeometry(0.058, 0.2, 3), mGom);
  v.rotation.x = Math.PI + 0.12; v.scale.z = 0.28; v.position.set(0, 1.07, 0.133); g.add(v);
  if(!kadin && gr.kravat) uzuv(g, [0,1.13,0.14], [0,0.99,0.152], 0.012, 0.018, renk(0x23355c, 0.45));
  uzuv(g, [0,1.15,0.035], [0,1.235,0.045], 0.052, 0.046, mTen);
  const yaka = new THREE.Mesh(new THREE.TorusGeometry(0.058, 0.017, 8, 20), mGom);
  yaka.rotation.x = Math.PI/2 + 0.2; yaka.position.set(0, 1.178, 0.045); g.add(yaka);

  /* bas: cene daralan tek form */
  const kafa = new THREE.Group(); kafa.scale.setScalar(0.9); kafa.position.set(0, 1.325, 0.055); kafa.rotation.x = 0.08; g.add(kafa);
  const bGeo = new THREE.SphereGeometry(0.108, 20, 16), po = bGeo.attributes.position;
  for(let i = 0; i < po.count; i++){
    const x = po.getX(i), y = po.getY(i), z = po.getZ(i), k = Math.max(0, -y/0.108);
    po.setXYZ(i, x*0.9*(1 - (kadin?0.34:0.24)*k*k), y*1.18, z*(1 - 0.12*k*k) + 0.012*k);
  }
  bGeo.computeVertexNormals();
  const yuz = new THREE.Mesh(bGeo, mTen); yuz.castShadow = true; kafa.add(yuz);
  elips(kafa, 0.019, 0.75, 1.35, 1.2, mTen, 0, -0.012, 0.098);
  elips(kafa, 0.022, 1.25, 0.32, 0.5, mDudak, 0, -0.058, 0.092);
  [-1,1].forEach((s) => {
    elips(kafa, 0.012, 1.3, 0.75, 0.6, renk(0x241a16, 0.25), s*0.036, 0.018, 0.094);
    elips(kafa, 0.02, 1.35, 0.26, 0.5, mSac, s*0.038, 0.044, 0.096);
    elips(kafa, 0.026, 0.4, 1, 0.7, mTen, s*0.098, 0, -0.004);
  });
  /* sac: on cizgisi acik, arkayi saran kalip */
  const sGeo = new THREE.SphereGeometry(0.117, 22, 16), sp = sGeo.attributes.position;
  for(let i = 0; i < sp.count; i++){
    let x = sp.getX(i)*0.95, y = sp.getY(i)*1.18, z = sp.getZ(i)*1.02;
    const on = z > 0.035, alt = on ? 0.072 : (kadin ? -0.13 : -0.04 - Math.max(0, -z)*0.3);
    if(y < alt){ y = alt; const k = on ? 0.82 : 0.9; x *= k; z *= k; }
    sp.setXYZ(i, x, y + 0.008, z - 0.012);
  }
  sGeo.computeVertexNormals();
  const sac = new THREE.Mesh(sGeo, mSac); sac.castShadow = true; kafa.add(sac);
  if(kadin){
    if(gr.topuz) elips(kafa, 0.062, 1, 1, 0.9, mSac, 0, -0.015, -0.13);
    else { uzuv(kafa, [0,-0.02,-0.07], [0,-0.2,-0.085], 0.085, 0.06, mSac);
      [-1,1].forEach((s) => uzuv(kafa, [s*0.09,0.01,-0.02], [s*0.085,-0.17,-0.035], 0.035, 0.028, mSac)); }
  } else elips(kafa, 0.05, 1.5, 0.55, 1.2, mSac, -0.02, 0.118, 0.035);

  /* yaka karti: departman vurgu rengi */
  const kart = new THREE.Mesh(new THREE.BoxGeometry(0.055,0.075,0.008), renk(gr.vurgu, 0.4, 0.2));
  kart.position.set(0.09, 0.98, 0.135); g.add(kart);

  return {grup:g, kafa, govde, kollar:[], yuz};
}

/* ---- 20 personel: her biri gercek bir departman ---- */

/* ---- 20 personel: her biri GERCEK bir departman ----
   id'ler panelin KADRO dizisiyle birebir ayni. Bolgeler yukarida kurulan
   fiziksel alanlara karsilik gelir. */
const TEN = [0xE8C39E, 0xD8A87C, 0xC08B5E, 0x9A6B47, 0xEFD3B5];
const SAC = [0x1E1A18, 0x2E2420, 0x4A3528, 0x6B4A2E, 0x14100E];
const UST = [0x25355a, 0x3a3f49, 0x1f2a40, 0x8b7359, 0x59616e, 0x2b2d33];   /* takim elbise tonlari */

const KADRO3D = [
  /* merkez: uc pazaryeri */
  {id:"trendyol",    ad:"Trendyol Uzmanı",            b:"Trendyol",    vurgu:0xF27A1A},
  {id:"hepsiburada", ad:"Hepsiburada Uzmanı",         b:"Hepsiburada", vurgu:0xFF6000},
  {id:"akakce",      ad:"Akakçe Fiyat Analisti",      b:"Akakçe",      vurgu:0x17A2B8},
  {id:"stok",        ad:"Stok ve Lojistik",           b:"Trendyol",    vurgu:0xF27A1A},
  {id:"satinalma",   ad:"Satın Alma ve Ürün Portföyü",b:"Hepsiburada", vurgu:0xFF6000},
  {id:"beko",        ad:"Beko Ürün Araştırma",        b:"Akakçe",      vurgu:0x17A2B8},
  /* sol blok */
  {id:"teknoloji",   ad:"Teknoloji Araştırma",        b:"Teknoloji / Kalite", vurgu:0x3B5BA5},
  {id:"kalite",      ad:"Kalite Kontrol Denetçisi",   b:"Teknoloji / Kalite", vurgu:0x3B5BA5},
  {id:"guvenlik",    ad:"Güvenlik Denetçisi",         b:"Teknoloji / Kalite", vurgu:0x3B5BA5},
  {id:"musteri",     ad:"Müşteri Temsilcisi",         b:"Müşteri Destek", vurgu:0x2F7D62},
  {id:"iade",        ad:"İade ve İtiraz Uzmanı",      b:"Müşteri Destek", vurgu:0x2F7D62},
  {id:"finans",      ad:"Finans ve Kârlılık",         b:"Envanter · Finans · Raporlama", vurgu:0x7A5AA8},
  {id:"rapor",       ad:"Yönetim Raporlama",          b:"Envanter · Finans · Raporlama", vurgu:0x7A5AA8},
  {id:"hafiza",      ad:"Kurumsal Hafıza",            b:"Envanter · Finans · Raporlama", vurgu:0x7A5AA8},
  {id:"yetenek",     ad:"Skill ve Yetenek Merkezi",   b:"Envanter · Finans · Raporlama", vurgu:0x7A5AA8},
  /* yonetim */
  {id:"genel-mudur", ad:"Genel Müdür",                b:"Genel Müdürlük", vurgu:0xB08432},
  /* sag blok */
  {id:"video",       ad:"Video Prodüksiyon",          b:"Video Prodüksiyon", vurgu:0xC0453C},
  {id:"reklam",      ad:"Meta Reklam Uzmanı",         b:"Video Prodüksiyon", vurgu:0xC0453C},
  {id:"grafik",      ad:"Grafik Tasarım Uzmanı",      b:"Grafik Stüdyo",   vurgu:0x8C5AA8},
  {id:"sosyal",      ad:"Sosyal Medya Uzmanı",        b:"Sosyal Medya",    vurgu:0xD07A2A}
];

const personeller = {};
const sayac = {};
/* personel kimliği -> zemindeki masa noktası (panelin odaklanKisi'si için) */
const KISI_NOKTA = {};
KADRO3D.forEach((k, i) => {
  const liste = MASA_NOKTA[k.b]; if(!liste) return;
  const n = sayac[k.b] = (sayac[k.b] || 0);
  const p = liste[n % liste.length];
  sayac[k.b] = n + 1;

  const kadin = [1,3,4,9,12,14,18].includes(i);
  const kr = insan({
    cinsiyet: kadin ? "k" : "e",
    ten: TEN[i % TEN.length],
    sac: SAC[(i*3) % SAC.length],
    ust: UST[i % UST.length],
    gomlek: [0xF2F0EC, 0xE4EAF2, 0xEFE8DC][i % 3],
    vurgu: k.vurgu, kravat: i%2 === 0, topuz: i%3 === 0
  });
  kr.grup.position.set(p.x, 0, p.z);
  kr.grup.scale.setScalar(OLCEK*1.04);
  kr.grup.rotation.y = p.y || 0;
  sahne.add(kr.grup);

  /* durum halkasi: zeminde, gercek ajan durumunu gosterecek */
  const halka = new THREE.Mesh(new THREE.RingGeometry(0.78, 1.0, 30),
    new THREE.MeshBasicMaterial({color:DURUM_RENK.dogrulanmadi, transparent:true,
                                 opacity:0.0, side:THREE.DoubleSide}));
  halka.rotation.x = -Math.PI/2;
  halka.position.set(p.x, 0.07, p.z);
  sahne.add(halka);

  /* TIKLAMA KİMLİĞİ: karakterin tüm alt parçalarına personel kimliği işlenir,
     böylece panelde hangi parçaya tıklanırsa tıklansın doğru kart açılır. */
  kr.grup.traverse(o => { o.userData.kisi = k.id; });
  halka.userData.kisi = k.id;
  /* Panelin odaklanKisi(id) çağrısı için personel bazlı konum. */
  KISI_NOKTA[k.id] = {x:p.x, z:p.z};

  personeller[k.id] = {ad:k.ad, bolge:k.b, karakter:kr, halka:halka,
                       durum:"dogrulanmadi", faz: i*0.7};
});

/* ---- animasyon: GERCEK duruma bagli ----
   Canli veri baglanana kadar HEPSI "dogrulanmadi": nefes YOK, bas one egik,
   ekran kapali. Baglantisi olmayan departmani calisiyormus gibi GOSTERMEYIZ. */
function personelAnimasyon(){
  for(const id in personeller){
    const o = personeller[id];
    if(o.durum === "dogrulanmadi"){ o.halka.material.opacity = 0; continue; }
    o.halka.material.color.setHex(DURUM_RENK[o.durum] || DURUM_RENK.bekliyor);
    o.halka.material.opacity = 0.42;
  }
}

/* Panel bu fonksiyonla gercek durumlari gonderecek. */
window.ofisDurumAyarla = function(harita){
  let n = 0;
  for(const id in harita){
    if(personeller[id] && DURUM_RENK[harita[id]]){ personeller[id].durum = harita[id]; n++; }
  }
  /* UYARIYI BURADA GİZLEME. Önizleme uyarısı yalnızca gerçek bağlantı
     kanıtıyla değişir; bunu köprüdeki _uyariTazele yapar. Burada gizlemek,
     doğrulanmamış personeli bağlıymış gibi gösterirdi. */
  return n;
};

/* ---- sabit nesneler malzemeye gore birlestirilir: telefonda az cizim cagrisi ---- */
(function(){
  const kisiler = new Set();
  for(const id in personeller){ personeller[id].karakter.grup.traverse((o) => kisiler.add(o)); kisiler.add(personeller[id].halka); }
  sahne.updateMatrixWorld(true);
  const kume = new Map(), eski = [];
  sahne.traverse((o) => {
    if(!o.isMesh || kisiler.has(o)) return;
    const a = o.material.uuid + (o.castShadow ? "g" : "") + (o.receiveShadow ? "a" : "");
    if(!kume.has(a)) kume.set(a, {m:o.material, g:o.castShadow, a:o.receiveShadow, l:[]});
    const geo = o.geometry.clone().applyMatrix4(o.matrixWorld);
    kume.get(a).l.push(geo); eski.push(o);
  });
  eski.forEach((o) => o.parent.remove(o));
  for(const k of kume.values()){
    const m = new THREE.Mesh(mergeGeometries(k.l, false), k.m);
    m.castShadow = k.g; m.receiveShadow = k.a; sahne.add(m);
    k.l.forEach((g) => g.dispose());
  }
})();

/* her personel TEK cizim: parca renkleri kose rengine yazilir, kimlik korunur */
const mFigur = std({vertexColors:true, roughness:0.68, metalness:0.03});
for(const id in personeller){
  const kok = personeller[id].karakter.grup, parcalar = [], geolar = [];
  kok.updateMatrixWorld(true);
  const ters = kok.matrixWorld.clone().invert();
  kok.traverse((o) => { if(o.isMesh) parcalar.push(o); });
  for(const o of parcalar){
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    g.applyMatrix4(ters.clone().multiply(o.matrixWorld)); g.deleteAttribute("uv");
    const n = g.attributes.position.count, c = o.material.color, r = new Float32Array(n*3);
    for(let i = 0; i < n; i++) r.set([c.r, c.g, c.b], i*3);
    g.setAttribute("color", new THREE.BufferAttribute(r, 3)); geolar.push(g);
  }
  const tek = new THREE.Mesh(mergeGeometries(geolar, false), mFigur);
  tek.castShadow = true; tek.userData.kisi = id;
  kok.clear(); kok.add(tek); geolar.forEach((g) => g.dispose());
}

/* ---- dar ekran: bolum adlari ekranda sabit boyutta, ust uste binmeden ---- */
const _etiket = [];
["Trendyol","Hepsiburada","Akakçe","Genel Müdürlük","Video Prodüksiyon","Sosyal Medya","Grafik Stüdyo",
 "Teknoloji / Kalite","Envanter · Finans · Raporlama","Müşteri Destek","Toplantı Salonu"].forEach((ad) => {
  const b = BOLGELER.find((x) => x.ad === ad); if(!b) return;
  const d = document.createElement("div"); d.className = "etiket"; d.textContent = b.kisa;
  d.dataset.bolge = b.kisa; document.body.appendChild(d);
  d.addEventListener("click", () => { const x = [...document.querySelectorAll("#odak button")].find((n) => n.textContent === b.kisa); if(x) x.click(); });
  _etiket.push({d, p:new THREE.Vector3(b.x, 2.6, b.z)});
});
const _v = new THREE.Vector3();
function etiketYerlestir(){
  const g = tuval.clientWidth, y = tuval.clientHeight, dolu = [];
  for(const e of _etiket){
    _v.copy(e.p).project(kamera);
    const x = (_v.x + 1)/2*g, yy = (1 - _v.y)/2*y;
    const en = e.d.textContent.length*6.2 + 12;
    const r = [x - en/2, yy - 9, x + en/2, yy + 9];
    const goster = g < 700 && _v.z < 1 && r[0] > 0 && r[2] < g && r[1] > 0 && r[3] < y
      && !dolu.some((q) => r[0] < q[2] && r[2] > q[0] && r[1] < q[3] && r[3] > q[1]);
    e.d.style.display = goster ? "block" : "none";
    if(goster){ dolu.push(r); e.d.style.left = x + "px"; e.d.style.top = yy + "px"; }
  }
}

/* ================= DEPARTMAN ODAĞI ================= */
const odakKap = document.getElementById("odak");   /* panelde yoktur: null olabilir */
BOLGELER.forEach(b => {
  const d = document.createElement("button");
  d.textContent = b.kisa;
  d.addEventListener("click", () => {
    if(odakKap) odakKap.querySelectorAll("button").forEach(x => x.setAttribute("aria-pressed", "false"));
    d.setAttribute("aria-pressed", "true");
    const uzak = (Math.max(b.g, b.d) + 6) * Math.max(1, 1.25/kamera.aspect);
    ucur(new THREE.Vector3(b.x + uzak*0.25, uzak*1.0, b.z + uzak*1.1),
         new THREE.Vector3(b.x, 1.1, b.z));
  });
  if(odakKap) odakKap.appendChild(d);
});

/* ================= GECE / GÜNDÜZ ================= */
let gece = false;
function geceAyarla(acik){
  motor.shadowMap.needsUpdate = true; ciz(3);
  gece = acik;
  if(gece){
    gunIsik.intensity = 0.16;
    gunIsik.color.setHex(0x8FA8D8);
    gokIsik.intensity = 0.14;
    gokIsik.color.setHex(0x3C4A66);
    sahne.environmentIntensity = 0.55;
    motor.toneMappingExposure = 1.06;
    sahne.background = new THREE.Color(0x090D14);
    tavanIsiklari.forEach(t => {
      t.isik.intensity = 1.5;
      if(t.mesh.material.emissiveIntensity !== undefined)
        t.mesh.material.emissiveIntensity = 2.2;
    });
  }else{
    gunIsik.intensity = 1.55;
    gunIsik.color.setHex(0xffdcae);
    gokIsik.intensity = 0.32;
    gokIsik.color.setHex(0xf4eadc);
    sahne.environmentIntensity = 0.55;
    motor.toneMappingExposure = 1.06;
    sahne.background = new THREE.Color(0x6d675f);
    tavanIsiklari.forEach(t => {
      t.isik.intensity = 0;
      if(t.mesh.material.emissiveIntensity !== undefined)
        t.mesh.material.emissiveIntensity = 1.4;
    });
  }
}
geceAyarla(false);

/* ================= KONTROLLER ================= */

/* ================= ÇİZİM ================= */
/* Kullanıcı kamerayı eliyle oynattı mı? Oynattıysa kadraj ONUN olur,
   yeniden boyutlanmada zorla sıfırlanmaz. */
let _elleOynandi = false;
let _sonOran = 0;
try { gez.addEventListener("start", () => { _elleOynandi = true; }); } catch(e){}

function boyutla(){
  /* Panelin icindeki kutuya gore olcekle; tam ekran varsayimi YOK. */
  const k = (sarmal || tuval.parentElement || document.body).getBoundingClientRect();
  const g = Math.max(240, Math.round(k.width)), y = Math.max(200, Math.round(k.height));
  kamera.aspect = g / y;
  kamera.updateProjectionMatrix();
  motor.setSize(g, y, false);
  ciz(2);

  /* 3D sayfası açılana kadar kutu 0x0 ölçülür; görünür olduğunda en-boy
     oranı değişir ve ofis kadraja sığmaz. Kullanıcı kamerayı kendisi
     oynatmadıysa varsayılan görünüm bir kez yeniden kurulur. */
  const oran = g / y;
  if(!_elleOynandi && Math.abs(oran - _sonOran) > 0.12){
    _sonOran = oran;
    if(typeof gorunum === "function") gorunum("sifirla", 0);
  }
}
window.addEventListener("resize", boyutla);
if(window.ResizeObserver && sarmal){ try{ new ResizeObserver(boyutla).observe(sarmal); }catch(e){} }
/* Tam ekran durumu degisince dugme metni guncellensin; cikis yolu belirsiz kalmasin. */
/* ESC ile tam ekrandan cikis tarayicida zaten var; ek olarak geri tusu da
   calissin diye hicbir gecmis manipulasyonu YAPILMIYOR. */

(function(){
  const g = _kadraj(_ACI.sifirla);
  kamera.position.copy(g.k); gez.target.copy(g.h); ucus = null;
})();

let ilkKare = true;
var _kirli = 3, _sonHareket = 0, _oran = 0;
function ciz(n){ _kirli = Math.max(_kirli || 0, n || 2); }
const DPR_DURGUN = Math.min(window.devicePixelRatio || 1, 2);
const DPR_HAREKET = dar ? Math.min(DPR_DURGUN, 1.25) : DPR_DURGUN;
function dprAyarla(v){ if(v !== _oran){ _oran = v; motor.setPixelRatio(v); ciz(1); } }
gez.addEventListener("change", () => { _sonHareket = performance.now(); ciz(1); });
tuval.addEventListener("webglcontextrestored", () => { motor.shadowMap.needsUpdate = true; ciz(3); });
document.addEventListener("visibilitychange", () => ciz(2));
motor.setAnimationLoop(t => {
  if(ucus){
    const o = Math.min(1, (t - ucus.t0)/ucus.sure), e = yumusat(o);
    kamera.position.lerpVectors(ucus.k0, ucus.k1, e);
    gez.target.lerpVectors(ucus.h0, ucus.h1, e);
    if(o >= 1) ucus = null;
  }
  personelAnimasyon(t);
  gez.update();
  if(ucus) _sonHareket = performance.now();
  const hareket = performance.now() - _sonHareket < 220;
  dprAyarla(hareket ? DPR_HAREKET : DPR_DURGUN);
  if(ucus) ciz(1);
  if(_kirli <= 0) return;
  _kirli--;
  motor.render(sahne, kamera);
  etiketYerlestir();
  if(ilkKare){
    ilkKare = false;
    durumKapat();
  }
});

/* yükleme uzun sürerse haber ver */
setTimeout(() => {
  if(ilkKare) durum("Sahne hâlâ yükleniyor",
    "three.js dosyaları CDN üzerinden alınıyor.",
    "Bağlantı yavaşsa bu biraz sürebilir.");
}, 6000);

/* ==========================================================================
   PANEL KÖPRÜSÜ — bu sahneyi ana panelin 3D Ofis sayfasına bağlar.
   Eski r128 sahnesinin dışa açtığı arayüzün AYNISINI sunar, böylece
   paneldeki hiçbir düğme, görev verme akışı veya departman odağı değişmez.
   ========================================================================== */

/* --- 1. Tıklama: personele tıklanınca PANELİN kendi kartı açılır --- */
const _isin = new THREE.Raycaster(), _fare = new THREE.Vector2();
let _bas = null, _kayma = 0;
tuval.addEventListener("pointerdown", e => { _bas = {x:e.clientX, y:e.clientY}; _kayma = 0; });
tuval.addEventListener("pointermove", e => {
  if(_bas) _kayma = Math.max(_kayma, Math.abs(e.clientX-_bas.x) + Math.abs(e.clientY-_bas.y));
});
tuval.addEventListener("pointerup", e => {
  const basla = _bas; _bas = null;
  if(!basla || _kayma >= 8) return;          /* sürükleme kamera içindir, tıklama değildir */
  const r = tuval.getBoundingClientRect();
  _fare.x = ((e.clientX - r.left)/r.width)*2 - 1;
  _fare.y = -((e.clientY - r.top)/r.height)*2 + 1;
  _isin.setFromCamera(_fare, kamera);
  const v = _isin.intersectObjects(sahne.children, true);
  for(const k of v){
    let o = k.object;
    while(o){
      const id = o.userData && (o.userData.kisi || o.userData.personel);
      if(id){
        if(typeof window.panelAc === "function") window.panelAc(id);
        return;
      }
      o = o.parent;
    }
  }
  /* kucuk ekranda parmak payi: isin iskalarsa 24px icindeki en yakin personel */
  if(e.pointerType !== "touch") return;
  let yakin = null, enaz = 24;
  for(const id in KISI_NOKTA){
    const n = KISI_NOKTA[id]; _v.set(n.x, 1.5, n.z).project(kamera);
    const m = Math.hypot((_v.x + 1)/2*r.width + r.left - e.clientX, (1 - _v.y)/2*r.height + r.top - e.clientY);
    if(m < enaz){ enaz = m; yakin = id; }
  }
  if(yakin && typeof window.panelAc === "function") window.panelAc(yakin);
});

/* --- 2. Panelin GERÇEK durum verisini sahneye yansıt ---
   Uydurma yapılmaz: panelde kaydı olmayan personel "dogrulanmadi" kalır. */
function _durumTazele(){
  ciz(2);
  const harita = {};
  const kadro = window.KADRO || [];
  const durumlar = window.PERSONEL_DURUM || window.durumlar || null;
  for(const k of kadro){
    const id = k && k.id; if(!id) continue;
    let d = null;
    if(durumlar && durumlar[id]) d = durumlar[id].anahtar || durumlar[id];
    /* gerçek bağlantı kanıtı yoksa doğrulanmadı */
    if(typeof window.ajanDogrulamasi === "function"){
      const a = window.ajanDogrulamasi(id);
      if(!a || a.dogrulandi !== true) d = "dogrulanmadi";
    } else { d = "dogrulanmadi"; }
    harita[id] = d || "dogrulanmadi";
  }
  if(typeof window.ofisDurumAyarla === "function") window.ofisDurumAyarla(harita);
  _uyariTazele(harita);
}

/* --- 3. Önizleme uyarısı YALNIZCA gerçek bağlantı kanıtıyla değişir --- */
function _uyariTazele(harita){
  const u = document.getElementById("canliUyari");
  if(!u) return;
  const toplam = Object.keys(harita).length;
  let bagli = 0;
  for(const id in harita) if(harita[id] !== "dogrulanmadi") bagli++;
  if(bagli === 0){
    u.textContent = "Personel durumları canlı ajan verisine bağlı değil — hepsi doğrulanmadı.";
  } else {
    u.textContent = bagli + " / " + toplam + " personel gerçek görev verisine bağlı; " +
                    (toplam - bagli) + " personelin çalıştığı doğrulanmadı.";
  }
}

/* --- 4. Eski sahneyle BİREBİR AYNI arayüz --- */
window.ofis3dYeni = {
  surum: "r187",
  olcum: function(){ return {cagri:motor.info.render.calls, ucgen:motor.info.render.triangles}; },
  durumTazele: _durumTazele,
  sifirla:     function(){ gorunum("sifirla"); },
  ustGorunum:  function(){ gorunum("ust"); },
  perspektif:  function(){ gorunum("capraz"); },
  odaklanOda:  function(ad){
    /* BOLGELER bir DİZİdir, harita değil: ada göre aranır.
       Tam eşleşme bulunamazsa içeren ad da kabul edilir (panelin oda adları
       sahnedekinden biraz farklı yazılmış olabilir). */
    if(typeof BOLGELER === "undefined" || !BOLGELER || !BOLGELER.length) return false;
    const kucuk = String(ad || "").toLocaleLowerCase("tr");
    let b = BOLGELER.find(x => String(x.ad).toLocaleLowerCase("tr") === kucuk);
    if(!b) b = BOLGELER.find(x => String(x.ad).toLocaleLowerCase("tr").indexOf(kucuk) >= 0);
    if(!b) return false;
    const uzak = (Math.max(b.g, b.d) + 6) * Math.max(1, 1.25/kamera.aspect);
    ucur(new THREE.Vector3(b.x + uzak*0.25, uzak, b.z + uzak*1.1), new THREE.Vector3(b.x, 1.1, b.z), 820);
    return true;
  },
  odaklanKisi: function(id){
    /* MASA_NOKTA departman adıyla anahtarlıdır; personel için KISI_NOKTA kullanılır. */
    const n = KISI_NOKTA[id];
    if(!n) return false;
    ucur(new THREE.Vector3(n.x + 7.5, 6.2, n.z + 8.5), new THREE.Vector3(n.x, 1.25, n.z), 760);
    return true;
  },
  gece: function(acik){ if(typeof geceAyarla === "function") geceAyarla(!!acik); },
  boyutla: boyutla
};

/* --- 5. Panele hazır olduğunu bildir --- */
boyutla();
try { _durumTazele(); } catch(e){ console.warn("[3D ofis] durum tazelenemedi:", e && e.message); }
window.dispatchEvent(new CustomEvent("ofis3d-hazir", {detail:{surum:"r187"}}));
