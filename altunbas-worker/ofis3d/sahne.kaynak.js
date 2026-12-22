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
const KAT_G = 54, KAT_D = 42;          /* metre */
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
motor.toneMappingExposure = 1.0;

/* ---- ortam aydınlatması (IBL) ----
   RoomEnvironment kodla üretilir; harici HDRI dosyası GEREKMEZ. Cam, metal ve
   cilalı yüzeylerin yansıması buradan gelir. r128'de bu yoktu, yüzeyler düz
   görünüyordu — görünüşteki en büyük sıçrama bu. */
const pmrem = new THREE.PMREMGenerator(motor);
pmrem.compileEquirectangularShader();
const ortam = pmrem.fromScene(new RoomEnvironment(), 0.04);
sahne.environment = ortam.texture;
sahne.environmentIntensity = 0.72;

/* ================= KAMERA ================= */
const sarmal = document.getElementById("sahnesarmal");
const ilkK = (sarmal || tuval.parentElement || document.body).getBoundingClientRect();
const kamera = new THREE.PerspectiveCamera(42, Math.max(0.4, ilkK.width/Math.max(1,ilkK.height)), 0.4, 400);
const gez = new OrbitControls(kamera, motor.domElement);
gez.enableDamping = true;
gez.dampingFactor = 0.075;
gez.minDistance = 6;
gez.maxDistance = 125;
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

/* 35–45° mimari perspektif: varsayılan görünüm */
/* Panel penceresi tam ekrandan çok daha geniş ve basıktır (ör. 1188x571).
   Kamera mesafesi en-boy oranına göre ölçeklenir, yoksa ofis kadraja sığmaz. */
function _mesafeCarpani(){
  const k = (sarmal || tuval.parentElement || document.body).getBoundingClientRect();
  const oran = Math.max(0.6, (k.width || 1) / Math.max(1, k.height || 1));
  /* 16:9'dan genişledikçe geri çekil; dar pencerede fazla uzaklaşma. */
  return Math.max(1.0, Math.min(1.55, 0.74 + oran * 0.30));
}
const _TEMEL = {
  capraz:  {k:[38, 31, 40],  h:[0, 1.2, -1]},
  sifirla: {k:[34, 27, 38],  h:[0, 1.0, -2]},
  ust:     {k:[0.1, 62, 16], h:[0, 0, -2]},
  giris:   {k:[0, 7.5, 40],  h:[0, 3.0, 8]}
};
const GORUNUMLER = new Proxy(_TEMEL, {
  get(hedef, ad){
    const g = hedef[ad]; if(!g) return g;
    const c = _mesafeCarpani();
    return {k:[g.k[0]*c, g.k[1]*c, g.k[2]*c], h:g.h};
  }
});
function gorunum(ad, sure){
  const g = GORUNUMLER[ad]; if(!g) return;
  ucur(new THREE.Vector3(g.k[0], g.k[1], g.k[2]),
       new THREE.Vector3(g.h[0], g.h[1], g.h[2]), sure);
}

/* yumuşak kamera geçişi — ani zıplama olmasın */
let ucus = null;
function ucur(kHedef, hHedef, sure){
  ucus = {k0:kamera.position.clone(), h0:gez.target.clone(),
          k1:kHedef.clone(), h1:hHedef.clone(),
          t0:performance.now(), sure:(sure === 0 ? 1 : (sure || 820))};
}
const yumusat = x => x < 0.5 ? 4*x*x*x : 1 - Math.pow(-2*x + 2, 3)/2;

/* ================= MALZEMELER (PBR) ================= */
function dokuTuval(g, y, ciz){
  const c = document.createElement("canvas"); c.width = g; c.height = y;
  ciz(c.getContext("2d"), g, y);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = motor.capabilities.getMaxAnisotropy();
  return t;
}

/* cilalı beton zemin: referanstaki ana zemin malzemesi */
const dokuBeton = dokuTuval(512, 512, (x, g, y) => {
  /* 18.12 revizyonu: soguk beyaz beton yerine SICAK gri-bej cilali tas.
     Referanslardaki zemin soguk degil, isik tutan ve hafif sari. */
  x.fillStyle = "#9E9689"; x.fillRect(0, 0, g, y);
  for(let i = 0; i < 3400; i++){
    const r = 1 + Math.random()*2.8;
    x.fillStyle = "rgba(" + (138 + Math.random()*52|0) + "," +
                  (130 + Math.random()*50|0) + "," + (118 + Math.random()*48|0) + ",.55)";
    x.beginPath(); x.arc(Math.random()*g, Math.random()*y, r, 0, 7); x.fill();
  }
  /* sicak damarlar */
  for(let i = 0; i < 40; i++){
    x.strokeStyle = "rgba(" + (170+Math.random()*30|0) + "," + (158+Math.random()*28|0) + ",140,.18)";
    x.lineWidth = 1 + Math.random()*2.5;
    x.beginPath();
    let px = Math.random()*g, py = Math.random()*y;
    x.moveTo(px, py);
    for(let k = 0; k < 5; k++){ px += (Math.random()-0.5)*160; py += (Math.random()-0.5)*160; x.lineTo(px, py); }
    x.stroke();
  }
  x.strokeStyle = "rgba(96,90,80,.5)"; x.lineWidth = 2;
  for(let i = 0; i <= 2; i++){
    x.beginPath(); x.moveTo(i*g/2, 0); x.lineTo(i*g/2, y); x.stroke();
    x.beginPath(); x.moveTo(0, i*y/2); x.lineTo(g, i*y/2); x.stroke();
  }
});
dokuBeton.wrapS = dokuBeton.wrapT = THREE.RepeatWrapping;
dokuBeton.repeat.set(9, 7);

/* ahşap lamel: operasyon duvarı ve stüdyo arkalıkları */
const dokuLamel = dokuTuval(512, 512, (x, g, y) => {
  x.fillStyle = "#7E4F28"; x.fillRect(0, 0, g, y);
  const n = 26, w = g/n;
  for(let i = 0; i < n; i++){
    const t = 0.82 + Math.random()*0.3;
    x.fillStyle = "rgba(" + (150*t|0) + "," + (96*t|0) + "," + (50*t|0) + ",1)";
    x.fillRect(i*w, 0, w - 2.4, y);
    x.fillStyle = "rgba(38,22,10,.68)"; x.fillRect(i*w + w - 2.4, 0, 2.4, y);
  }
});
dokuLamel.wrapS = dokuLamel.wrapT = THREE.RepeatWrapping;

const mZemin = new THREE.MeshStandardMaterial({map:dokuBeton, roughness:0.34, metalness:0.0,
                                               envMapIntensity:0.9});
const mLamel = new THREE.MeshStandardMaterial({map:dokuLamel, roughness:0.72, metalness:0.0});
/* "Beyaz" artik beyaz DEGIL: sicak kirik bej duvar boyasi.
   Mehmet Bey 18.12'de "bos, beyaz, cansiz" dedi; beyaz yuzeyler buradan geliyordu. */
const mBeyaz = new THREE.MeshStandardMaterial({color:0xC9C0B2, roughness:0.92, metalness:0.0});
const mAntrasit = new THREE.MeshStandardMaterial({color:0x22272E, roughness:0.44, metalness:0.3});
const mProfil = new THREE.MeshStandardMaterial({color:0x1E242B, roughness:0.38, metalness:0.72});
const mMasaAhsap = new THREE.MeshStandardMaterial({map:dokuLamel.clone(), color:0xB08A5E, roughness:0.46, metalness:0.0, envMapIntensity:1.0});
const mKoyuAhsap = new THREE.MeshStandardMaterial({color:0x5C3A1E, roughness:0.42, metalness:0.0, envMapIntensity:1.1});
const mMetal = new THREE.MeshStandardMaterial({color:0x9BA3AC, roughness:0.3, metalness:0.85});
const mHali = new THREE.MeshStandardMaterial({color:0x4A3B30, roughness:0.98, metalness:0.0});
const mDeri = new THREE.MeshStandardMaterial({color:0x8C5A35, roughness:0.62, metalness:0.05});
const mSaksi = new THREE.MeshStandardMaterial({color:0xA9A49C, roughness:0.82});
const mYaprak = new THREE.MeshStandardMaterial({color:0x3F7F4C, roughness:0.68});
const mYaprak2 = new THREE.MeshStandardMaterial({color:0x2F6B3C, roughness:0.7});

/* gerçek cam: iletim (transmission) ile — r128'de bu mümkün değildi */
const mCam = new THREE.MeshPhysicalMaterial({
  color:0xDCE8F2, roughness:0.035, metalness:0.0, transmission:0.94, thickness:0.03,
  ior:1.5, transparent:true, opacity:0.5, side:THREE.DoubleSide, envMapIntensity:1.25
});
const mEkran = new THREE.MeshStandardMaterial({color:0x10151C, roughness:0.22, metalness:0.1});

/* ================= IŞIK ================= */
const gunIsik = new THREE.DirectionalLight(0xFFE9C9, 2.45);
gunIsik.position.set(30, 44, 26);
gunIsik.castShadow = true;
gunIsik.shadow.mapSize.set(dar ? 1024 : 2048, dar ? 1024 : 2048);
gunIsik.shadow.camera.left = -40; gunIsik.shadow.camera.right = 40;
gunIsik.shadow.camera.top = 38; gunIsik.shadow.camera.bottom = -34;
gunIsik.shadow.camera.far = 120;
gunIsik.shadow.bias = -0.0009;
gunIsik.shadow.normalBias = 0.022;
sahne.add(gunIsik);

const gokIsik = new THREE.HemisphereLight(0xDCE8FA, 0x6B5B46, 0.42);
sahne.add(gokIsik);

/* tavan aydınlatması: emissive şeritler + noktasal dolgu */
const tavanIsiklari = [];
function tavanSerit(x, z, uzun, yon){
  const g = new THREE.Mesh(
    new THREE.BoxGeometry(yon ? uzun : 0.3, 0.07, yon ? 0.3 : uzun),
    new THREE.MeshStandardMaterial({color:0xFFFFFF, emissive:0xFFF0DA, emissiveIntensity:1.4,
                                    roughness:0.6}));
  g.position.set(x, CEPHE_Y + 0.5, z); sahne.add(g);
  const nk = new THREE.PointLight(0xFFEFD8, 0, 16, 2);
  nk.position.set(x, CEPHE_Y + 0.25, z); sahne.add(nk);
  tavanIsiklari.push({mesh:g, isik:nk});
  return g;
}

/* ================= YAPI ================= */
/* zemin */
const zemin = new THREE.Mesh(new THREE.PlaneGeometry(KAT_G, KAT_D), mZemin);
zemin.rotation.x = -Math.PI/2; zemin.receiveShadow = true; sahne.add(zemin);

const tabanBlok = new THREE.Mesh(new THREE.BoxGeometry(KAT_G + 2.2, 1.1, KAT_D + 2.2),
                  new THREE.MeshStandardMaterial({color:0x5C6269, roughness:0.9}));
tabanBlok.position.y = -0.56; tabanBlok.receiveShadow = true; sahne.add(tabanBlok);

/* dış cephe: alçak duvar + cam + metal profil (referanstaki çevre korkuluğu) */
function disCephe(x, z, uzun, yon){
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = yon;
  const etek = new THREE.Mesh(new THREE.BoxGeometry(uzun, 0.42, 0.26), mBeyaz);
  etek.position.y = 0.21; etek.castShadow = etek.receiveShadow = true; g.add(etek);
  const cam = new THREE.Mesh(new THREE.PlaneGeometry(uzun, CEPHE_Y - 0.42), mCam);
  cam.position.y = 0.42 + (CEPHE_Y - 0.42)/2; g.add(cam);
  const ust = new THREE.Mesh(new THREE.BoxGeometry(uzun, 0.14, 0.2), mProfil);
  ust.position.y = CEPHE_Y; ust.castShadow = true; g.add(ust);
  const n = Math.max(2, Math.round(uzun/4.2));
  for(let i = 0; i <= n; i++){
    const d = new THREE.Mesh(new THREE.BoxGeometry(0.1, CEPHE_Y, 0.16), mProfil);
    d.position.set(-uzun/2 + i*uzun/n, CEPHE_Y/2, 0); d.castShadow = true; g.add(d);
  }
  sahne.add(g); return g;
}
disCephe(0, -KAT_D/2, KAT_G, 0);
disCephe(-KAT_G/2, 0, KAT_D, Math.PI/2);
disCephe(KAT_G/2, 0, KAT_D, Math.PI/2);
/* ön cephe: giriş için ortası boş */
disCephe(-KAT_G/4 - 2.5, KAT_D/2, KAT_G/2 - 5, 0);
disCephe(KAT_G/4 + 2.5, KAT_D/2, KAT_G/2 - 5, 0);

/* ---- iç cam bölme: ofis içindeki cam duvarlar ---- */
function icBolme(x, z, uzun, yon, yukseklik){
  const h = yukseklik || BOLME_Y;
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = yon;
  const alt = new THREE.Mesh(new THREE.BoxGeometry(uzun, 0.1, 0.12), mProfil);
  alt.position.y = 0.05; g.add(alt);
  const cam = new THREE.Mesh(new THREE.PlaneGeometry(uzun, h - 0.2), mCam);
  cam.position.y = 0.1 + (h - 0.2)/2; g.add(cam);
  const ust = new THREE.Mesh(new THREE.BoxGeometry(uzun, 0.1, 0.12), mProfil);
  ust.position.y = h; ust.castShadow = true; g.add(ust);
  const n = Math.max(1, Math.round(uzun/3.4));
  for(let i = 0; i <= n; i++){
    const d = new THREE.Mesh(new THREE.BoxGeometry(0.07, h, 0.1), mProfil);
    d.position.set(-uzun/2 + i*uzun/n, h/2, 0); g.add(d);
  }
  sahne.add(g); return g;
}

/* ---- tabela: kanvas dokulu, okunur, ters dönmeyen ---- */
function tabelaDoku(yazi, zeminRenk, yaziRenk, genislik){
  const g = Math.max(256, Math.round(genislik*96)), y = 128;
  return dokuTuval(g, y, (x) => {
    x.fillStyle = zeminRenk; x.fillRect(0, 0, g, y);
    x.fillStyle = yaziRenk;
    x.font = "600 " + Math.round(y*0.42) + "px system-ui, 'Segoe UI', Roboto, sans-serif";
    x.textAlign = "center"; x.textBaseline = "middle";
    x.fillText(yazi, g/2, y/2 + 2);
  });
}
/* tabelalar her zaman kameraya DÖNÜK değil, duvara SABİT durur; ama arka yüzü
   olmayan düzlem kullandığımız için ters okuma olmaz. */
function tabela(yazi, x, y, z, yon, genislik, zeminRenk, yaziRenk, isikli){
  const g = genislik || Math.max(2.4, yazi.length*0.33);
  const mat = new THREE.MeshStandardMaterial({
    map:tabelaDoku(yazi, zeminRenk || "#1B2229", yaziRenk || "#FFFFFF", g),
    roughness:0.55, metalness:0.08
  });
  if(isikli){
    mat.emissiveMap = mat.map;
    mat.emissive = new THREE.Color(0xFFFFFF);
    mat.emissiveIntensity = 0.55;
  }
  const m = new THREE.Mesh(new THREE.PlaneGeometry(g, g*0.26), mat);
  m.position.set(x, y, z); m.rotation.y = yon; sahne.add(m);
  /* arkalık: tabelanın gövdesi */
  const ark = new THREE.Mesh(new THREE.BoxGeometry(g + 0.1, g*0.26 + 0.1, 0.07), mAntrasit);
  ark.position.set(x, y, z); ark.rotation.y = yon;
  ark.translateZ(-0.05); ark.castShadow = true; sahne.add(ark);
  return m;
}

/* ================= MOBİLYA ================= */
function calismaMasasi(x, z, yon, genislik){
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = yon || 0;
  const G = genislik || 1.7, D = 0.78;
  const tabla = new THREE.Mesh(new THREE.BoxGeometry(G, 0.055, D), mMasaAhsap);
  tabla.position.y = 0.745; tabla.castShadow = tabla.receiveShadow = true; g.add(tabla);
  const kenar = new THREE.Mesh(new THREE.BoxGeometry(G, 0.035, 0.03), mKoyuAhsap);
  kenar.position.set(0, 0.725, D/2); g.add(kenar);
  [-1, 1].forEach(s => {
    const ayak = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.72, D - 0.12), mProfil);
    ayak.position.set(s*(G/2 - 0.08), 0.36, 0); ayak.castShadow = true; g.add(ayak);
  });
  const kiris = new THREE.Mesh(new THREE.BoxGeometry(G - 0.2, 0.05, 0.05), mProfil);
  kiris.position.set(0, 0.12, 0); g.add(kiris);
  sahne.add(g); return g;
}

function keson(x, z, yon){
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = yon || 0;
  const govde = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.58, 0.52), mMasaAhsap);
  govde.position.y = 0.3; govde.castShadow = true; g.add(govde);
  [0.19, 0.42].forEach(yy => {
    const kol = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.018, 0.02), mProfil);
    kol.position.set(0, yy, 0.27); g.add(kol);
  });
  sahne.add(g); return g;
}

function ofisKoltugu(x, z, yon){
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = yon || 0;
  const mKum = new THREE.MeshStandardMaterial({color:0x23282F, roughness:0.88});
  const otur = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.09, 0.48), mKum);
  otur.position.y = 0.45; otur.castShadow = true; g.add(otur);
  /* file sırtlık: hafif eğimli */
  const sirt = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.62, 0.055), mKum);
  sirt.position.set(0, 0.8, 0.22); sirt.rotation.x = -0.14; sirt.castShadow = true; g.add(sirt);
  [-1, 1].forEach(s => {
    const kolcak = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.035, 0.3), mProfil);
    kolcak.position.set(s*0.26, 0.62, 0.02); g.add(kolcak);
    const dikme = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.16, 0.035), mProfil);
    dikme.position.set(s*0.26, 0.53, 0.1); g.add(dikme);
  });
  const kolon = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.34, 12), mMetal);
  kolon.position.y = 0.23; g.add(kolon);
  for(let i = 0; i < 5; i++){
    const a = i/5*Math.PI*2;
    const kol = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.03, 0.05), mProfil);
    kol.position.set(Math.cos(a)*0.13, 0.055, Math.sin(a)*0.13);
    kol.rotation.y = -a; g.add(kol);
    const tk = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.022, 10), mAntrasit);
    tk.rotation.z = Math.PI/2;
    tk.position.set(Math.cos(a)*0.25, 0.03, Math.sin(a)*0.25); g.add(tk);
  }
  sahne.add(g); return g;
}

function monitor(x, z, yon, genislik, ekranRenk){
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = yon || 0;
  const G = genislik || 0.62;
  const ayak = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.022, 18), mAntrasit);
  ayak.position.y = 0.783; g.add(ayak);
  const direk = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.2, 0.045), mAntrasit);
  direk.position.y = 0.89; g.add(direk);
  const kasa = new THREE.Mesh(new THREE.BoxGeometry(G, G*0.6, 0.035), mAntrasit);
  kasa.position.y = 1.19; kasa.castShadow = true; g.add(kasa);
  const ek = new THREE.Mesh(new THREE.PlaneGeometry(G - 0.035, G*0.6 - 0.035),
    new THREE.MeshStandardMaterial({color:ekranRenk || 0x1C2A3C, roughness:0.2,
      emissive:new THREE.Color(ekranRenk || 0x1C2A3C), emissiveIntensity:0.5}));
  ek.position.set(0, 1.19, 0.019); g.add(ek);
  sahne.add(g); return g;
}

function saksi(x, z, olcek){
  const g = new THREE.Group(); g.position.set(x, 0, z);
  g.scale.setScalar(olcek || 1); g.rotation.y = Math.random()*6.3;
  const s = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.23, 0.56, 18), mSaksi);
  s.position.y = 0.28; s.castShadow = s.receiveShadow = true; g.add(s);
  const toprak = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.04, 16),
                 new THREE.MeshStandardMaterial({color:0x3B2E24, roughness:1}));
  toprak.position.y = 0.55; g.add(toprak);
  for(let i = 0; i < 9; i++){
    const a = i/9*Math.PI*2, r = 0.1 + Math.random()*0.26;
    const y = new THREE.Mesh(new THREE.SphereGeometry(0.2 + Math.random()*0.14, 10, 8),
              i%2 ? mYaprak : mYaprak2);
    y.position.set(Math.cos(a)*r, 0.75 + Math.random()*0.6, Math.sin(a)*r);
    y.scale.set(1, 0.72, 1); y.castShadow = true; g.add(y);
  }
  sahne.add(g); return g;
}

/* ================= DEPARTMAN BÖLGELERİ ================= */
const BOLGELER = [];
function bolge(ad, x, z, g, d, renk, yaziRenk, isikli){
  BOLGELER.push({ad:ad, x:x, z:z, g:g, d:d, renk:renk});
  return {ad:ad, x:x, z:z, g:g, d:d};
}

/* ---- MERKEZ: üç pazaryeri operasyon merkezi (ana referans) ---- */
const MERKEZ_Z = -3.5, MERKEZ_D = 15;
const PAZARLAR = [
  {ad:"Trendyol",    x:-11, renk:"#F27A1A", ekran:0x2A3A52},
  {ad:"Hepsiburada", x:  0, renk:"#FF6000", ekran:0x2A3A52},
  {ad:"Akakçe",      x: 11, renk:"#17A2B8", ekran:0x1E3A46}
];
PAZARLAR.forEach(p => {
  const G = 9.4;
  bolge(p.ad, p.x, MERKEZ_Z, G, MERKEZ_D, p.renk);
  /* cam bölmeler: her merkez ayrı oda */
  icBolme(p.x - G/2, MERKEZ_Z, MERKEZ_D, Math.PI/2);
  icBolme(p.x + G/2, MERKEZ_Z, MERKEZ_D, Math.PI/2);
  icBolme(p.x, MERKEZ_Z + MERKEZ_D/2, G, 0);
  /* arkalık: ahşap lamel + kurumsal tabela */
  const ark = new THREE.Mesh(new THREE.BoxGeometry(G, 2.9, 0.18), mLamel);
  ark.position.set(p.x, 1.45, MERKEZ_Z - MERKEZ_D/2);
  ark.castShadow = ark.receiveShadow = true; sahne.add(ark);
  tabela(p.ad, p.x, 2.05, MERKEZ_Z - MERKEZ_D/2 + 0.12, 0, 3.4, p.renk, "#FFFFFF", true);

  /* altı çalışma istasyonu: karşılıklı iki sıra */
  for(let sira = 0; sira < 2; sira++){
    for(let i = 0; i < 3; i++){
      const mx = p.x - 2.6 + i*2.6;
      const mz = MERKEZ_Z - 3.2 + sira*5.0;
      const yon = sira ? Math.PI : 0;
      calismaMasasi(mx, mz, yon, 2.4);
      monitor(mx - 0.3, mz - (sira ? -0.26 : 0.26), yon, 0.66, p.ekran);
      keson(mx + 0.86, mz - (sira ? -0.2 : 0.2), yon);
      ofisKoltugu(mx, mz + (sira ? -0.78 : 0.78), yon);
    }
  }
  saksi(p.x - G/2 + 0.7, MERKEZ_Z + MERKEZ_D/2 - 0.9, 1);
  saksi(p.x + G/2 - 0.7, MERKEZ_Z - MERKEZ_D/2 + 1.0, 0.9);
  tavanSerit(p.x, MERKEZ_Z - 2.5, G - 1, true);
  tavanSerit(p.x, MERKEZ_Z + 3.5, G - 1, true);
});

/* ---- ARKA: E-ticaret Operasyon duvarı ---- */
(function(){
  const z = -KAT_D/2 + 0.5;
  const duvar = new THREE.Mesh(new THREE.BoxGeometry(22, 3.2, 0.5), mLamel);
  duvar.position.set(0, 1.6, z); duvar.castShadow = duvar.receiveShadow = true; sahne.add(duvar);
  tabela("E-ticaret Operasyon", 0, 2.45, z + 0.27, 0, 6.2, "#1B2229", "#F0F3F8", false);
  /* raflar ve kutular */
  for(let r = 0; r < 3; r++){
    const raf = new THREE.Mesh(new THREE.BoxGeometry(9, 0.07, 0.42), mKoyuAhsap);
    raf.position.set(5.4, 0.62 + r*0.62, z + 0.42); raf.castShadow = true; sahne.add(raf);
    for(let k = 0; k < 6; k++){
      const kutu = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.44, 0.34),
        new THREE.MeshStandardMaterial({color:[0xD8C6A8, 0xC9B493, 0xE2D4BA][k%3], roughness:0.9}));
      kutu.position.set(1.6 + k*1.4, 0.87 + r*0.62, z + 0.42);
      kutu.castShadow = true; sahne.add(kutu);
    }
  }
  saksi(-9.5, z + 1.4, 1.15); saksi(10.5, z + 1.5, 1.0);
})();

/* ---- SOL BLOK ---- */
(function(){
  const X = -KAT_G/2 + 7.5;
  /* Teknoloji / Kalite Kontrol */
  bolge("Teknoloji / Kalite", X, -14, 13, 9, "#3B5BA5");
  icBolme(X + 6.5, -14, 9, Math.PI/2);
  tabela("Teknoloji · Kalite Kontrol", X - 5.5, 2.0, -9.4, 0, 5.4, "#1B2229", "#F0F3F8");
  for(let i = 0; i < 4; i++){
    calismaMasasi(X - 4.5 + i*2.6, -15.5, 0, 2.4);
    monitor(X - 4.8 + i*2.6, -15.8, 0, 0.7, 0x16304A);
    ofisKoltugu(X - 4.5 + i*2.6, -14.6, 0);
  }
  tavanSerit(X, -15, 11, true);

  /* Müşteri Destek */
  bolge("Müşteri Destek", X, -4.5, 13, 8, "#2F7D62");
  icBolme(X + 6.5, -4.5, 8, Math.PI/2);
  tabela("Müşteri Destek", X - 5.5, 2.0, -0.6, 0, 4.2, "#1B2229", "#F0F3F8");
  for(let i = 0; i < 3; i++){
    calismaMasasi(X - 3.5 + i*2.8, -5.8, 0, 2.5);
    monitor(X - 3.8 + i*2.8, -6.1, 0, 0.66, 0x1C3A2E);
    ofisKoltugu(X - 3.5 + i*2.8, -4.9, 0);
  }
  tavanSerit(X, -5.5, 11, true);

  /* Envanter / Finans / Raporlama */
  bolge("Envanter · Finans · Raporlama", X, 5, 13, 9, "#7A5AA8");
  icBolme(X + 6.5, 5, 9, Math.PI/2);
  tabela("Envanter · Finans · Raporlama", X - 5.5, 2.0, 9.6, 0, 6.0, "#1B2229", "#F0F3F8");
  for(let i = 0; i < 4; i++){
    calismaMasasi(X - 4.5 + i*2.6, 3.6, 0, 2.4);
    monitor(X - 4.8 + i*2.6, 3.3, 0, 0.7, 0x2A2140);
    ofisKoltugu(X - 4.5 + i*2.6, 4.5, 0);
  }
  tavanSerit(X, 4, 11, true);
  saksi(X - 6.2, 0, 1.2); saksi(X - 6.4, -10, 1.05);
})();

/* ---- SOL ÖN: Genel Müdürlük + Toplantı Salonu ---- */
(function(){
  const X = -KAT_G/2 + 8, Z = 14.5;
  bolge("Genel Müdürlük", X - 4, Z, 9, 10, "#B08432");
  bolge("Toplantı Salonu", X + 5.5, Z, 10, 10, "#B08432");

  icBolme(X + 0.6, Z, 10, Math.PI/2);        /* GM ile toplantı arası */
  icBolme(X + 10.6, Z, 10, Math.PI/2);       /* toplantı salonu sağ duvarı */
  icBolme(X + 3, Z - 5, 20, 0);              /* arka cam duvar */

  /* GM odası */
  const gmHali = new THREE.Mesh(new THREE.PlaneGeometry(7, 5.4), mHali);
  gmHali.rotation.x = -Math.PI/2; gmHali.position.set(X - 4, 0.012, Z);
  gmHali.receiveShadow = true; sahne.add(gmHali);
  const gmMasa = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.08, 1.35), mKoyuAhsap);
  gmMasa.position.set(X - 4, 0.75, Z); gmMasa.castShadow = true; sahne.add(gmMasa);
  [-1, 1].forEach(s => {
    const g = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.74, 1.2), mKoyuAhsap);
    g.position.set(X - 4 + s*1.3, 0.37, Z); g.castShadow = true; sahne.add(g);
  });
  monitor(X - 4.3, Z - 0.3, 0, 0.72, 0x14233A);
  ofisKoltugu(X - 4, Z + 1.1, Math.PI);
  /* kitaplık */
  const kitaplik = new THREE.Mesh(new THREE.BoxGeometry(3.6, 2.2, 0.42), mKoyuAhsap);
  kitaplik.position.set(X - 4, 1.1, Z - 2.4); kitaplik.castShadow = true; sahne.add(kitaplik);
  for(let r = 0; r < 4; r++) for(let k = 0; k < 14; k++){
    const kt = new THREE.Mesh(new THREE.BoxGeometry(0.1 + Math.random()*0.06,
                0.26 + Math.random()*0.1, 0.3),
      new THREE.MeshStandardMaterial({color:[0x8E4B3C, 0x3C5A8E, 0x4C7A52, 0x8A7A3C][k%4],
                                      roughness:0.85}));
    kt.position.set(X - 5.6 + k*0.25, 0.42 + r*0.52, Z - 2.3); sahne.add(kt);
  }
  /* misafir koltukları */
  [-0.9, 0.9].forEach(s => {
    const k = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.6, 0.72), mDeri);
    k.position.set(X - 4 + s, 0.3, Z + 2.6); k.castShadow = true; sahne.add(k);
    const sirt = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.5, 0.14), mDeri);
    sirt.position.set(X - 4 + s, 0.78, Z + 2.9); sirt.castShadow = true; sahne.add(sirt);
  });
  tabela("Genel Müdürlük", X - 8.2, 1.9, Z, Math.PI/2, 4.4, "#1B2229", "#F0F3F8");

  /* Toplantı salonu */
  const tHali = new THREE.Mesh(new THREE.PlaneGeometry(8, 6), mHali);
  tHali.rotation.x = -Math.PI/2; tHali.position.set(X + 5.5, 0.012, Z);
  tHali.receiveShadow = true; sahne.add(tHali);
  const tMasa = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.09, 1.9),
    new THREE.MeshStandardMaterial({color:0xE8E4DC, roughness:0.22, metalness:0.0,
                                    envMapIntensity:1.1}));
  tMasa.position.set(X + 5.5, 0.75, Z); tMasa.castShadow = true; sahne.add(tMasa);
  const tAyak = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.72, 0.5), mAntrasit);
  tAyak.position.set(X + 5.5, 0.36, Z); sahne.add(tAyak);
  for(let i = 0; i < 3; i++){
    ofisKoltugu(X + 4 + i*1.5, Z - 1.5, 0);
    ofisKoltugu(X + 4 + i*1.5, Z + 1.5, Math.PI);
  }
  /* halka avize: referanstaki aydınlatma */
  const halka = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.055, 10, 48),
    new THREE.MeshStandardMaterial({color:0xFFFFFF, emissive:0xFFEBCF,
                                    emissiveIntensity:1.5, roughness:0.5}));
  halka.rotation.x = Math.PI/2; halka.position.set(X + 5.5, 2.75, Z); sahne.add(halka);
  const halkaIsik = new THREE.PointLight(0xFFE9CC, 0, 12, 2);
  halkaIsik.position.set(X + 5.5, 2.6, Z); sahne.add(halkaIsik);
  tavanIsiklari.push({mesh:halka, isik:halkaIsik});
  /* sunum ekranı */
  const sunum = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.2, 0.07), mEkran);
  sunum.position.set(X + 10.4, 1.8, Z); sunum.rotation.y = -Math.PI/2;
  sunum.castShadow = true; sahne.add(sunum);
  tabela("Toplantı Salonu", X + 5.5, 2.25, Z - 4.9, 0, 4.6, "#1B2229", "#F0F3F8");
  saksi(X + 0.2, Z + 4, 1.1); saksi(X + 10, Z + 4.2, 1.0);
})();

/* ---- SAĞ BLOK: stüdyolar ---- */
(function(){
  const X = KAT_G/2 - 8;

  /* Video Prodüksiyon */
  bolge("Video Prodüksiyon", X, -14, 13, 10, "#C0453C");
  icBolme(X - 6.5, -14, 10, Math.PI/2);
  tabela("Video Prodüksiyon", X + 5.6, 2.1, -14, -Math.PI/2, 5.0, "#1B2229", "#F0F3F8");
  /* çekim fonu: beyaz sonsuz fon */
  const fon = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 3.0),
              new THREE.MeshStandardMaterial({color:0xF4F4F2, roughness:0.95,
                                              side:THREE.DoubleSide}));
  fon.position.set(X + 1.5, 1.5, -18.2); sahne.add(fon);
  /* tripod + kamera */
  const tripod = new THREE.Group(); tripod.position.set(X + 1.2, 0, -14.6); sahne.add(tripod);
  for(let i = 0; i < 3; i++){
    const a = i/3*Math.PI*2;
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.016, 1.45, 8), mProfil);
    b.position.set(Math.cos(a)*0.3, 0.72, Math.sin(a)*0.3);
    b.rotation.z = Math.cos(a)*0.22; b.rotation.x = -Math.sin(a)*0.22;
    b.castShadow = true; tripod.add(b);
  }
  const kam = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.26, 0.6), mAntrasit);
  kam.position.y = 1.56; kam.castShadow = true; tripod.add(kam);
  const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.26, 18), mProfil);
  lens.rotation.x = Math.PI/2; lens.position.set(0, 1.56, -0.4); tripod.add(lens);
  /* softbox ışık */
  const sbDirek = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 2.1, 10), mProfil);
  sbDirek.position.set(X - 2.2, 1.05, -15.5); sbDirek.castShadow = true; sahne.add(sbDirek);
  const sb = new THREE.Mesh(new THREE.BoxGeometry(1.15, 1.15, 0.5),
    new THREE.MeshStandardMaterial({color:0x14181E, roughness:0.85}));
  sb.position.set(X - 2.2, 2.3, -15.5); sb.rotation.y = 0.5; sb.castShadow = true; sahne.add(sb);
  const sbYuz = new THREE.Mesh(new THREE.PlaneGeometry(1.05, 1.05),
    new THREE.MeshStandardMaterial({color:0xFFFFFF, emissive:0xFFF6E8,
                                    emissiveIntensity:2.2, roughness:0.6}));
  sbYuz.position.set(X - 2.2, 2.3, -15.5); sbYuz.rotation.y = 0.5;
  sbYuz.translateZ(0.26); sahne.add(sbYuz);
  const sbIsik = new THREE.PointLight(0xFFF4E4, 1.4, 14, 2);
  sbIsik.position.set(X - 1.6, 2.3, -14.8); sahne.add(sbIsik);
  /* kurgu masası */
  calismaMasasi(X + 3.4, -11.2, Math.PI, 2.6);
  monitor(X + 3.0, -11.5, Math.PI, 0.8, 0x241A2E);
  monitor(X + 4.1, -11.5, Math.PI, 0.6, 0x1A2430);
  ofisKoltugu(X + 3.4, -12.0, Math.PI);
  tavanSerit(X, -14, 11, true);

  /* Grafik Stüdyo */
  bolge("Grafik Stüdyo", X, -2.5, 13, 9, "#8C5AA8");
  icBolme(X - 6.5, -2.5, 9, Math.PI/2);
  const gArk = new THREE.Mesh(new THREE.BoxGeometry(0.3, 2.9, 9), mAntrasit);
  gArk.position.set(X + 6.4, 1.45, -2.5); gArk.castShadow = true; sahne.add(gArk);
  tabela("Grafik Stüdyo", X + 6.2, 2.1, -2.5, -Math.PI/2, 4.4, "#1B2229", "#F0F3F8");
  /* duvarda asılı tasarım baskıları */
  for(let r = 0; r < 2; r++) for(let k = 0; k < 4; k++){
    const b = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.8),
      new THREE.MeshStandardMaterial({color:[0xD9A05B, 0xB36A5E, 0x5E7FB3, 0x6FA37A][k],
                                      roughness:0.75}));
    b.position.set(X + 6.22, 1.35 + r*0.95, -5 + k*1.1);
    b.rotation.y = -Math.PI/2; sahne.add(b);
  }
  for(let i = 0; i < 2; i++){
    calismaMasasi(X + 3.6, -4 + i*3, Math.PI/2, 2.8);
    monitor(X + 4.4, -4.3 + i*3, Math.PI/2, 0.86, 0x2A1E3A);
    ofisKoltugu(X + 2.6, -4 + i*3, Math.PI/2);
  }
  tavanSerit(X, -2.5, 10, true);

  /* Sosyal Medya Stüdyo */
  bolge("Sosyal Medya", X, 7.5, 13, 10, "#D07A2A");
  icBolme(X - 6.5, 7.5, 10, Math.PI/2);
  icBolme(X, 2.5, 13, 0);
  const sArk = new THREE.Mesh(new THREE.BoxGeometry(0.3, 2.9, 10), mAntrasit);
  sArk.position.set(X + 6.4, 1.45, 7.5); sArk.castShadow = true; sahne.add(sArk);
  tabela("Sosyal Medya Stüdyo", X + 6.2, 2.1, 7.5, -Math.PI/2, 5.2, "#1B2229", "#F0F3F8");
  const sHali = new THREE.Mesh(new THREE.PlaneGeometry(7, 5), mHali);
  sHali.rotation.x = -Math.PI/2; sHali.position.set(X + 1, 0.012, 7.5);
  sHali.receiveShadow = true; sahne.add(sHali);
  for(let i = 0; i < 2; i++){
    calismaMasasi(X + 3.6, 5.8 + i*3.2, Math.PI/2, 3.0);
    monitor(X + 4.4, 5.5 + i*3.2, Math.PI/2, 0.78, 0x3A2416);
    monitor(X + 4.4, 6.4 + i*3.2, Math.PI/2, 0.62, 0x1E2C3C);
    ofisKoltugu(X + 2.4, 5.8 + i*3.2, Math.PI/2);
  }
  tavanSerit(X, 7.5, 11, true);

  /* dinlenme alanı */
  bolge("Dinlenme", X, 16.5, 13, 7, "#6F7F8C");
  const dHali = new THREE.Mesh(new THREE.PlaneGeometry(7.5, 5.2), mHali);
  dHali.rotation.x = -Math.PI/2; dHali.position.set(X, 0.012, 16.5);
  dHali.receiveShadow = true; sahne.add(dHali);
  [[-1.8, 0], [1.8, 0], [0, -1.8]].forEach(p => {
    const k = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.52, 0.95),
              new THREE.MeshStandardMaterial({color:0xC3B5A2, roughness:0.9}));
    k.position.set(X + p[0], 0.26, 16.5 + p[1]); k.castShadow = true; sahne.add(k);
    const s = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.46, 0.2),
              new THREE.MeshStandardMaterial({color:0xC3B5A2, roughness:0.9}));
    s.position.set(X + p[0]*1.3, 0.72, 16.5 + p[1]*1.3); s.castShadow = true; sahne.add(s);
  });
  const sehpa = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.42, 0.42, 20), mKoyuAhsap);
  sehpa.position.set(X, 0.21, 16.5); sehpa.castShadow = true; sahne.add(sehpa);
  saksi(X - 5.5, 14, 1.3); saksi(X + 5.3, 19, 1.15);
})();

/* ---- ÖN: ışıklı giriş tabelası ---- */
(function(){
  const z = KAT_D/2;
  const blok = new THREE.Mesh(new THREE.BoxGeometry(11, 3.9, 1.0), mAntrasit);
  blok.position.set(0, 1.95, z); blok.castShadow = blok.receiveShadow = true; sahne.add(blok);
  /* ışıklı yazı */
  const yaziDoku = dokuTuval(1024, 192, (x, g, y) => {
    x.fillStyle = "#1B2229"; x.fillRect(0, 0, g, y);
    x.fillStyle = "#F7E7C8";
    x.font = "700 86px system-ui, 'Segoe UI', Roboto, sans-serif";
    x.textAlign = "center"; x.textBaseline = "middle";
    x.letterSpacing = "6px";
    x.fillText("ALTUNBAŞ AI OFFICE", g/2, y/2 + 4);
  });
  const yazi = new THREE.Mesh(new THREE.PlaneGeometry(9.4, 1.76),
    new THREE.MeshStandardMaterial({map:yaziDoku, emissiveMap:yaziDoku,
      emissive:0xFFFFFF, emissiveIntensity:0.9, roughness:0.5}));
  yazi.position.set(0, 2.55, z + 0.51); sahne.add(yazi);
  const yaziIsik = new THREE.PointLight(0xFFE3B0, 1.1, 14, 2);
  yaziIsik.position.set(0, 2.2, z + 2); sahne.add(yaziIsik);

  /* yan aydınlatma çubukları */
  [-4.4, 4.4].forEach(s => {
    const c = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.5, 0.08),
      new THREE.MeshStandardMaterial({color:0xFFFFFF, emissive:0xFFD79A,
                                      emissiveIntensity:1.8, roughness:0.5}));
    c.position.set(s, 1.3, z + 0.52); sahne.add(c);
  });
  /* cam kapı */
  const kapi = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 2.5), mCam);
  kapi.position.set(0, 1.25, z - 0.52); sahne.add(kapi);
  [-0.35, 0.35].forEach(s => {
    const kol = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.1, 10), mMetal);
    kol.position.set(s, 1.3, z - 0.56); sahne.add(kol);
  });
  saksi(-6.6, z - 1.2, 1.35); saksi(6.6, z - 1.2, 1.35);
})();

/* koridor halıları */
[[0, 11, 16, 5], [-21.5, 0, 4, 30], [21.5, 0, 4, 30]].forEach(k => {
  const h = new THREE.Mesh(new THREE.PlaneGeometry(k[2], k[3]),
            new THREE.MeshStandardMaterial({color:0xA8ADB4, roughness:0.75}));
  h.rotation.x = -Math.PI/2; h.position.set(k[0], 0.008, k[1]);
  h.receiveShadow = true; sahne.add(h);
});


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

function insan(gr){
  const g = new THREE.Group();
  const mTen = new THREE.MeshStandardMaterial({color:gr.ten, roughness:0.72, metalness:0.0});
  const mUst = new THREE.MeshStandardMaterial({color:gr.ust, roughness:0.82, metalness:0.0});
  const mGom = new THREE.MeshStandardMaterial({color:gr.gomlek, roughness:0.78, metalness:0.0});
  const mSac = new THREE.MeshStandardMaterial({color:gr.sac, roughness:0.62, metalness:0.05});
  const mPan = new THREE.MeshStandardMaterial({color:0x252A33, roughness:0.86, metalness:0.0});
  const mAyk = new THREE.MeshStandardMaterial({color:0x15181E, roughness:0.5, metalness:0.1});
  const kadin = gr.cinsiyet === "k";

  /* govde silueti: omuz genis, bel dar, onden arkaya basik */
  const omuzR = kadin ? 0.235 : 0.275, gogusR = kadin ? 0.205 : 0.238;
  const belR = kadin ? 0.165 : 0.205, kalcaR = 0.215;
  const profil = [
    new THREE.Vector2(0.001,-0.34), new THREE.Vector2(kalcaR*0.92,-0.33),
    new THREE.Vector2(kalcaR,-0.24), new THREE.Vector2(belR,-0.06),
    new THREE.Vector2(gogusR,0.12), new THREE.Vector2(omuzR,0.26),
    new THREE.Vector2(omuzR*0.86,0.33), new THREE.Vector2(0.001,0.345)
  ];
  const gGeo = new THREE.LatheGeometry(profil, 22); gGeo.scale(1,1,0.70);
  const govde = new THREE.Mesh(gGeo, mUst);
  govde.position.set(0,0.97,0.03); govde.castShadow = true; g.add(govde);

  /* bacaklar: oturur */
  [-1,1].forEach(s => {
    const uyluk = new THREE.Mesh(new THREE.CapsuleGeometry(0.105,0.40,6,12), mPan);
    uyluk.position.set(s*0.145,0.50,0.24); uyluk.rotation.x = Math.PI/2;
    uyluk.castShadow = true; g.add(uyluk);
    const diz = new THREE.Mesh(new THREE.SphereGeometry(0.102,12,9), mPan);
    diz.position.set(s*0.145,0.49,0.53); g.add(diz);
    const baldir = new THREE.Mesh(new THREE.CapsuleGeometry(0.09,0.28,6,12), mPan);
    baldir.position.set(s*0.145,0.26,0.55); baldir.castShadow = true; g.add(baldir);
    const ayak = new THREE.Mesh(new THREE.SphereGeometry(0.1,12,9), mAyk);
    ayak.scale.set(0.92,0.5,1.55); ayak.position.set(s*0.145,0.055,0.63);
    ayak.castShadow = true; g.add(ayak);
  });

  const yaka = new THREE.Mesh(new THREE.CylinderGeometry(0.1,0.135,0.17,16,1,true), mGom);
  yaka.position.set(0,1.25,0.045); yaka.scale.z = 0.8; g.add(yaka);
  [-1,1].forEach(s => {
    const om = new THREE.Mesh(new THREE.SphereGeometry(kadin?0.105:0.12,14,10), mUst);
    om.position.set(s*(kadin?0.225:0.26),1.22,0.02);
    om.scale.set(1,0.95,0.85); om.castShadow = true; g.add(om);
  });

  /* kollar */
  const kollar = [];
  [-1,1].forEach(s => {
    const omuz = new THREE.Group();
    omuz.position.set(s*(kadin?0.225:0.26),1.21,0.02); g.add(omuz);
    const ust = new THREE.Mesh(new THREE.CapsuleGeometry(0.066,0.25,5,10), mUst);
    ust.position.y = -0.19; ust.castShadow = true; omuz.add(ust);
    const dirsek = new THREE.Group(); dirsek.position.y = -0.38; omuz.add(dirsek);
    dirsek.add(new THREE.Mesh(new THREE.SphereGeometry(0.064,10,8), mUst));
    const on = new THREE.Mesh(new THREE.CapsuleGeometry(0.056,0.25,5,10), mGom);
    on.position.y = -0.18; on.castShadow = true; dirsek.add(on);
    const el = new THREE.Mesh(new THREE.SphereGeometry(0.062,10,8), mTen);
    el.scale.set(0.85,1.15,0.6); el.position.y = -0.375; dirsek.add(el);
    omuz.rotation.x = -0.55; dirsek.rotation.x = -0.72;
    kollar.push({omuz, dirsek});
  });

  /* boyun ve kafa */
  const boyun = new THREE.Mesh(new THREE.CylinderGeometry(0.072,0.082,0.14,12), mTen);
  boyun.position.set(0,1.325,0.035); g.add(boyun);
  const kafa = new THREE.Group(); kafa.position.set(0,1.5,0.035); g.add(kafa);
  const yuz = new THREE.Mesh(new THREE.SphereGeometry(0.125,18,14), mTen);
  yuz.scale.set(0.92,1.08,1.0); yuz.castShadow = true; kafa.add(yuz);
  const cene = new THREE.Mesh(new THREE.CylinderGeometry(0.108,0.072,0.11,16), mTen);
  cene.position.y = -0.095; cene.scale.z = 0.95; kafa.add(cene);
  const burun = new THREE.Mesh(new THREE.SphereGeometry(0.026,8,6), mTen);
  burun.scale.set(0.8,1.1,1.3); burun.position.set(0,-0.012,0.117); kafa.add(burun);
  [-1,1].forEach(s => {
    const ak = new THREE.Mesh(new THREE.SphereGeometry(0.023,10,8),
      new THREE.MeshStandardMaterial({color:0xF4F1EC, roughness:0.3}));
    ak.scale.set(1,0.72,0.55); ak.position.set(s*0.047,0.035,0.105); kafa.add(ak);
    const bebek = new THREE.Mesh(new THREE.SphereGeometry(0.0115,8,6),
      new THREE.MeshStandardMaterial({color:0x14161C, roughness:0.2}));
    bebek.position.set(s*0.047,0.033,0.119); kafa.add(bebek);
    const kas = new THREE.Mesh(new THREE.BoxGeometry(0.045,0.012,0.02), mSac);
    kas.position.set(s*0.048,0.068,0.108); kas.rotation.z = s*0.08; kafa.add(kas);
    const kulak = new THREE.Mesh(new THREE.SphereGeometry(0.032,8,6), mTen);
    kulak.scale.set(0.42,1,0.75); kulak.position.set(s*0.115,-0.005,0); kafa.add(kulak);
  });
  const sacK = new THREE.Mesh(
    new THREE.SphereGeometry(0.132,18,14,0,Math.PI*2,0,Math.PI*0.58), mSac);
  sacK.scale.set(0.95,1.1,1.03); sacK.position.y = 0.012; sacK.castShadow = true; kafa.add(sacK);
  const ense = new THREE.Mesh(
    new THREE.SphereGeometry(0.125,16,12,0,Math.PI*2,Math.PI*0.32,Math.PI*0.34), mSac);
  ense.scale.set(0.95,1.05,1.0); ense.position.z = -0.022; kafa.add(ense);
  if(kadin){
    [-1,1].forEach(s => {
      const yan = new THREE.Mesh(new THREE.CapsuleGeometry(0.045,0.25,5,10), mSac);
      yan.position.set(s*0.125,-0.1,-0.025); yan.scale.z = 1.5; kafa.add(yan);
    });
    const topuz = new THREE.Mesh(new THREE.SphereGeometry(0.082,12,9), mSac);
    topuz.position.set(0,0.045,-0.145); topuz.castShadow = true; kafa.add(topuz);
  }
  /* yaka karti: departman vurgu rengi */
  const kart = new THREE.Mesh(new THREE.BoxGeometry(0.1,0.07,0.012),
    new THREE.MeshStandardMaterial({color:gr.vurgu, roughness:0.4, metalness:0.2}));
  kart.position.set(0,1.12,0.17); kart.rotation.x = -0.1; g.add(kart);

  return {grup:g, kafa, govde, kollar, yuz};
}

/* ---- 20 personel: her biri gercek bir departman ---- */

/* ---- 20 personel: her biri GERCEK bir departman ----
   id'ler panelin KADRO dizisiyle birebir ayni. Bolgeler yukarida kurulan
   fiziksel alanlara karsilik gelir. */
const TEN = [0xE8C39E, 0xD8A87C, 0xC08B5E, 0x9A6B47, 0xEFD3B5];
const SAC = [0x1E1A18, 0x2E2420, 0x4A3528, 0x6B4A2E, 0x14100E];
const UST = [0x2B3645, 0x374250, 0x1F2A38, 0x44372E, 0x2E3B34, 0x3A3340];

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

/* Bolge basina masa noktalari — mobilya yerlesimiyle AYNI koordinatlar */
const MASA_NOKTA = {};
PAZARLAR.forEach(p => {
  MASA_NOKTA[p.ad] = [
    {x:p.x-2.6, z:MERKEZ_Z-3.2, y:0},
    {x:p.x,     z:MERKEZ_Z-3.2, y:0}
  ];
});
(function(){
  const XS = -KAT_G/2 + 7.5, XR = KAT_G/2 - 8, XG = -KAT_G/2 + 8;
  MASA_NOKTA["Teknoloji / Kalite"] = [
    {x:XS-4.5, z:-14.6, y:0}, {x:XS-1.9, z:-14.6, y:0}, {x:XS+0.7, z:-14.6, y:0}];
  MASA_NOKTA["Müşteri Destek"] = [{x:XS-3.5, z:-4.9, y:0}, {x:XS-0.7, z:-4.9, y:0}];
  MASA_NOKTA["Envanter · Finans · Raporlama"] = [
    {x:XS-4.5, z:4.5, y:0}, {x:XS-1.9, z:4.5, y:0}, {x:XS+0.7, z:4.5, y:0}, {x:XS+3.3, z:4.5, y:0}];
  MASA_NOKTA["Genel Müdürlük"] = [{x:XG-4, z:14.5+1.1, y:Math.PI}];
  MASA_NOKTA["Video Prodüksiyon"] = [{x:XR+3.4, z:-12.0, y:Math.PI}, {x:XR+1.2, z:-14.6, y:0}];
  MASA_NOKTA["Grafik Stüdyo"] = [{x:XR+2.6, z:-4, y:Math.PI/2}];
  MASA_NOKTA["Sosyal Medya"] = [{x:XR+2.4, z:5.8, y:Math.PI/2}];
})();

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
    vurgu: k.vurgu
  });
  kr.grup.position.set(p.x, 0, p.z + 0.1);
  kr.grup.rotation.y = p.y || 0;
  sahne.add(kr.grup);

  /* durum halkasi: zeminde, gercek ajan durumunu gosterecek */
  const halka = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.8, 30),
    new THREE.MeshBasicMaterial({color:DURUM_RENK.dogrulanmadi, transparent:true,
                                 opacity:0.0, side:THREE.DoubleSide}));
  halka.rotation.x = -Math.PI/2;
  halka.position.set(p.x, 0.03, p.z + 0.1);
  sahne.add(halka);

  /* TIKLAMA KİMLİĞİ: karakterin tüm alt parçalarına personel kimliği işlenir,
     böylece panelde hangi parçaya tıklanırsa tıklansın doğru kart açılır. */
  kr.grup.traverse(o => { o.userData.kisi = k.id; });
  halka.userData.kisi = k.id;
  /* Panelin odaklanKisi(id) çağrısı için personel bazlı konum. */
  KISI_NOKTA[k.id] = {x:p.x, z:p.z + 0.1};

  personeller[k.id] = {ad:k.ad, bolge:k.b, karakter:kr, halka:halka,
                       durum:"dogrulanmadi", faz: i*0.7};
});

/* ---- animasyon: GERCEK duruma bagli ----
   Canli veri baglanana kadar HEPSI "dogrulanmadi": nefes YOK, bas one egik,
   ekran kapali. Baglantisi olmayan departmani calisiyormus gibi GOSTERMEYIZ. */
function personelAnimasyon(t){
  const sn = t / 1000;
  for(const id in personeller){
    const o = personeller[id], kr = o.karakter, d = o.durum;
    const faz = sn + o.faz;
    if(d === "dogrulanmadi"){
      kr.govde.scale.y = 1;
      kr.kafa.rotation.set(0.26, 0, 0);
      kr.kollar.forEach(k => { k.omuz.rotation.x = -0.28; k.dirsek.rotation.x = -0.5; });
      o.halka.material.opacity = 0;
      continue;
    }
    const calisir = d === "calisiyor";
    kr.govde.scale.y = 1 + Math.sin(faz * (calisir ? 1.5 : 1.05)) * (calisir ? 0.016 : 0.011);
    kr.kafa.rotation.y = Math.sin(faz * 0.38) * (d === "tamamlandi" ? 0.26 : d === "hata" ? 0.08 : 0.18);
    kr.kafa.rotation.x = Math.sin(faz * 0.27) * 0.05 + (calisir ? 0.1 : 0);
    kr.kollar.forEach((k, ki) => {
      if(calisir){
        k.omuz.rotation.x = -0.55 + Math.sin(faz*5.2 + ki*1.7)*0.045;
        k.dirsek.rotation.x = -0.72 + Math.cos(faz*5.2 + ki*1.7)*0.055;
      }else if(d === "onay"){
        k.omuz.rotation.x = -0.5; k.dirsek.rotation.x = -0.78;
      }else{
        k.omuz.rotation.x = -0.4 + Math.sin(faz*0.9 + ki)*0.02;
        k.dirsek.rotation.x = -0.62;
      }
    });
    o.halka.material.color.setHex(DURUM_RENK[d] || DURUM_RENK.bekliyor);
    o.halka.material.opacity = 0.3 + Math.sin(faz*1.6)*0.12;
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

/* ================= DEPARTMAN ODAĞI ================= */
const odakKap = document.getElementById("odak");   /* panelde yoktur: null olabilir */
BOLGELER.forEach(b => {
  const d = document.createElement("button");
  d.textContent = b.ad;
  d.addEventListener("click", () => {
    if(odakKap) odakKap.querySelectorAll("button").forEach(x => x.setAttribute("aria-pressed", "false"));
    d.setAttribute("aria-pressed", "true");
    const uzak = Math.max(b.g, b.d)*0.95 + 6;
    ucur(new THREE.Vector3(b.x + uzak*0.55, uzak*0.62, b.z + uzak*0.78),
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
    sahne.environmentIntensity = 0.26;
    motor.toneMappingExposure = 1.22;
    sahne.background = new THREE.Color(0x090D14);
    tavanIsiklari.forEach(t => {
      t.isik.intensity = 1.5;
      if(t.mesh.material.emissiveIntensity !== undefined)
        t.mesh.material.emissiveIntensity = 2.2;
    });
  }else{
    gunIsik.intensity = 2.1;
    gunIsik.color.setHex(0xFFF4E2);
    gokIsik.intensity = 0.55;
    gokIsik.color.setHex(0xEAF2FF);
    sahne.environmentIntensity = 0.72;
    motor.toneMappingExposure = 1.0;
    sahne.background = new THREE.Color(0x8FA3BC);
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
  const c = _mesafeCarpani();
  kamera.position.set(34*c, 27*c, 38*c);
  gez.target.set(0, 1.0, -2);
  gorunum("sifirla", 0);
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
    ucur(new THREE.Vector3(b.x + 14, 11, b.z + 16), new THREE.Vector3(b.x, 1.1, b.z), 820);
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
