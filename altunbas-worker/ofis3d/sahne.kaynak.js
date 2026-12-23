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
  const egim = (oran < 0.8 && a.egim < 60 ? 58 : a.egim) * Math.PI/180, yaw = a.yaw*Math.PI/180;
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
  const kayma = ((Math.max(...ys) + Math.min(...ys))/2 + 0.035) * Math.tan(15*Math.PI/180) * cok;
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
const mZemin = std({map:dokuTas, color:0xc4bbae, roughness:0.2, metalness:0.05, envMapIntensity:0.75});
const mLamel = std({map:lamelDoku(2), roughness:0.6});
const mDuvar = renk(0x857d73, 0.88), mKasa = renk(0xd8d0c4, 0.7), mAntrasit = renk(0x2b2e33, 0.55, 0.2);
const mProfil = renk(0x17191d, 0.4, 0.7), mMese = std({map:ahsapDoku(199,154,99), roughness:0.32, envMapIntensity:0.9}), mCeviz = std({map:ahsapDoku(112,70,42), roughness:0.3, envMapIntensity:0.9});
const mMetal = renk(0xc3c8cf, 0.18, 0.95), mKoltuk = renk(0x25282e, 0.8), mKumas = renk(0xb9a488, 0.95);
const mDeri = renk(0x9a6337, 0.55), mSaksi = renk(0x8f8a84, 0.7), mMermer = renk(0xece7df, 0.18);
const mYaprak = renk(0x3f7a3a, 0.65), mYaprak2 = renk(0x2c5e2f, 0.7), mKagit = renk(0xf1ede4, 0.9);
const mCam = std({color:0xcfe0ea, roughness:0.04, metalness:0.4, transparent:true, opacity:0.11,
  depthWrite:false, side:THREE.DoubleSide, envMapIntensity:1.6});
const mLed = std({color:0xfff1d8, emissive:0xffc476, emissiveIntensity:2.2, roughness:0.6});

/* ================= IŞIK ================= */
const gunIsik = new THREE.DirectionalLight(0xffe2bd, 1.75);
gunIsik.position.set(-26, 34, 20); gunIsik.castShadow = true;
gunIsik.shadow.mapSize.set(dar ? 1024 : 2048, dar ? 1024 : 2048);
Object.assign(gunIsik.shadow.camera, {left:-30, right:30, top:28, bottom:-28, far:100});
gunIsik.shadow.bias = -0.0006; gunIsik.shadow.normalBias = 0.03;
sahne.add(gunIsik);
const gokIsik = new THREE.HemisphereLight(0xfff3e4, 0x8a7560, 0.72);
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
duzlem(220, 220, std({map:dokuDis, color:0x5f5a55, roughness:0.8}), 0, -0.42, 0);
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
  kutu(uzun, 0.09, 0.11, mProfil, 0, h, 0, g);
  const c = new THREE.Mesh(new THREE.PlaneGeometry(uzun, h - 0.1), mCam);
  c.position.y = h/2; g.add(c);
  const n = Math.max(1, Math.round(uzun/1.9));
  for(let i = 0; i <= n; i++) kutu(0.07, h, 0.1, mProfil, -uzun/2 + i*uzun/n, h/2, 0, g);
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
  [-0.82, 0.82].forEach((s) => kutu(0.06, 0.72, 0.76, mProfil, s, 0.36, 0, g));
  kutu(0.42, 0.6, 0.6, mMese, 0.55, 0.3, 0, g);
  kutu(1.6, 0.5, 0.04, mCeviz, 0, 0.45, -0.38, g);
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
tabela(["E-ticaret", "Operasyon"], -1.8, 1.85, -14.38, 4.6, 1.7, "#3a2a1c", "#fff3dc");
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
pano("Yönetim", -19.8, 7.4, 3.6);
kutu(3.9, 2.0, 0.45, mCeviz, -15.6, 1.0, 7.5);
for(let r = 0; r < 3; r++) for(let k = 0; k < 17; k++)
  kutu(0.13, rnd(0.34, 0.44), 0.08, renk([0x2f3b52, 0x6e3b30, 0x35563e, 0xd9d2c4][(k+r*2)%4], 0.8), -17.35 + k*0.22, 0.48 + r*0.58, 7.75);
duvarHale(-15.6, 1.3, 7.8, 4.4, 2.4, 0, 0.18);
cam(-17.4, 6.9, 9, 0, 2.5); cam(-8.6, 6.9, 8.4, 0, 2.5);
cam(-12.9, 11.45, 9.1, Math.PI/2, 2.5); cam(-4.4, 11.45, 9.1, Math.PI/2, 2.5);
duzlem(6.4, 5.2, renk(0x6a5a4a, 0.98), -17.4, 0.033, 11.4);
(function(){
  /* GM makam masasi */
  const g = new THREE.Group(); g.position.set(-17.4, 0, 10.6); g.scale.setScalar(OLCEK);
  kutu(2.3, 0.09, 1.05, mCeviz, 0, 0.76, 0, g);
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
  hale(bx, bz + 0.5, 11, 5, 0.3);
})();
/* ortak calisma masasi (bos; sahte kisi yok) */
(function(){ const g = new THREE.Group(); g.position.set(-1.5, 0, 4.6); sahne.add(g);
  kutu(4.6, 0.09, 1.5, mCeviz, 0, 1.02, 0, g); [-1.9, 1.9].forEach((a) => kutu(0.12, 1.0, 1.2, mProfil, a, 0.5, 0, g));
  for(const a of [-1.4, 0, 1.4]){ for(const [dz, y] of [[1.25, 0], [-1.25, Math.PI]]){ const k = new THREE.Group(); k.position.set(a, 0, dz); k.scale.setScalar(OLCEK*0.9); koltuk(k, 0, 0, y, mKumas); g.add(k); } }
  golge(-1.5, 4.6, 7, 4.4); })();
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
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 7), mat); m.scale.set(sx, sy, sz); m.position.set(x, y, z); m.castShadow = true; g.add(m); return m;
}
function insan(gr){
  const g = new THREE.Group();
  const kadin = gr.cinsiyet === "k";
  const mTen = renk(gr.ten, 0.62), mUst = renk(gr.ust, 0.78), mGom = renk(gr.gomlek, 0.7), mSac = renk(gr.sac, 0.5, 0.05);
  const mPan = renk(kadin ? 0x2a2b33 : 0x2c3440, 0.82), mAyk = renk(0x231a14, 0.35, 0.1), mDudak = renk(0x9c5a50, 0.5);
  const om = kadin ? 0.185 : 0.22;          /* omuz yari genisligi */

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

  /* yaka, gomlek onu, kravat */
  const v = new THREE.Mesh(new THREE.ConeGeometry(0.058, 0.2, 3), mGom);
  v.rotation.x = Math.PI + 0.12; v.scale.z = 0.28; v.position.set(0, 1.07, 0.133); g.add(v);
  if(!kadin && gr.kravat) uzuv(g, [0,1.13,0.14], [0,0.99,0.152], 0.012, 0.018, renk(0x23355c, 0.45));
  uzuv(g, [0,1.15,0.035], [0,1.235,0.045], 0.052, 0.046, mTen);
  const yaka = new THREE.Mesh(new THREE.TorusGeometry(0.058, 0.017, 8, 20), mGom);
  yaka.rotation.x = Math.PI/2 + 0.2; yaka.position.set(0, 1.178, 0.045); g.add(yaka);

  /* bas: cene daralan tek form */
  const kafa = new THREE.Group(); kafa.position.set(0, 1.325, 0.055); kafa.rotation.x = 0.08; g.add(kafa);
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
const UST = [0x2f4a70, 0x5a6472, 0x233650, 0x7a5a44, 0x3f6355, 0x6d4a5e];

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

/* figurler de birlestirilir: her eklem grubunda ayni malzeme tek parca (poz korunur) */
for(const id in personeller){
  const kr = personeller[id].karakter, gruplar = [];
  kr.grup.traverse((o) => { if(!o.isMesh) gruplar.push(o); });
  for(const gr of gruplar){
    const kume = new Map();
    for(const c of gr.children) if(c.isMesh && c !== kr.govde && !c.children.length){
      if(!kume.has(c.material)) kume.set(c.material, []);
      kume.get(c.material).push(c);
    }
    for(const [mat, l] of kume){
      if(l.length < 2) continue;
      const geo = l.map((c) => { c.updateMatrix(); return c.geometry.clone().applyMatrix4(c.matrix); });
      const m = new THREE.Mesh(mergeGeometries(geo, false), mat);
      m.castShadow = true; m.userData.kisi = id;
      l.forEach((c) => gr.remove(c)); gr.add(m); geo.forEach((g) => g.dispose());
    }
  }
}

/* ---- dar ekran: bolum adlari ekranda sabit boyutta, ust uste binmeden ---- */
const _etiket = [];
["Trendyol","Hepsiburada","Akakçe","Genel Müdürlük","Video Prodüksiyon","Sosyal Medya","Grafik Stüdyo",
 "Teknoloji / Kalite","Envanter · Finans · Raporlama","Müşteri Destek","Toplantı Salonu"].forEach((ad) => {
  const b = BOLGELER.find((x) => x.ad === ad); if(!b) return;
  const d = document.createElement("div"); d.className = "etiket"; d.textContent = b.kisa;
  document.body.appendChild(d);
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
    sahne.background = new THREE.Color(0x4a453f);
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
motor.setAnimationLoop(t => {
  if(ucus){
    const o = Math.min(1, (t - ucus.t0)/ucus.sure), e = yumusat(o);
    kamera.position.lerpVectors(ucus.k0, ucus.k1, e);
    gez.target.lerpVectors(ucus.h0, ucus.h1, e);
    if(o >= 1) ucus = null;
  }
  personelAnimasyon(t);
  gez.update();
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
});

/* --- 2. Panelin GERÇEK durum verisini sahneye yansıt ---
   Uydurma yapılmaz: panelde kaydı olmayan personel "dogrulanmadi" kalır. */
function _durumTazele(){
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
