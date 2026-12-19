import { rolBul, kullaniciProfili } from "./roller.js";
/**
 * ALTUNBAŞ AI OFFICE — MOBİL UYGULAMA UCU (PWA)
 *
 * Mehmet Bey'in 18.12.2026 talimatı:
 *  - MCP_TOKEN mobil uygulamaya, HTML'e, JavaScript'e, tarayıcı depolamasına
 *    veya GitHub Pages dosyalarına KESİNLİKLE konulmayacak.
 *  - Ayrı ve güvenli kullanıcı kimlik doğrulaması. Cloudflare Access.
 *  - Yetkisiz erişimin engellendiği DOĞRULANMADAN gerçek şirket verisi YAYINLANMAYACAK.
 *  - Mobil veri erişimi başlangıçta SALT OKUNUR.
 *
 * TASARIM KARARI — KAPI KAPALI DOĞAR (fail closed):
 * Bu modül, Cloudflare Access doğrulanmadan HİÇBİR ŞİRKET VERİSİ döndürmez.
 * ACCESS_AUD ve ACCESS_TEAM secret'ları tanımlı değilse veri ucu 503 döner.
 * Yanlış yapılandırma "veri sızar" değil, "veri gelmez" ile sonuçlanır.
 *
 * MCP_TOKEN bu dosyada HİÇ GEÇMEZ. Kimlik, Cloudflare'ın imzaladığı
 * Cf-Access-Jwt-Assertion başlığından gelir. İstemci hiçbir sır taşımaz.
 */

/** ACCESS_TEAM degerini tam alan adina cevirir. Her iki bicimi de kabul eder. */
export function accessTakimAlani(env) {
  const ham = String(env.ACCESS_TEAM || "").trim().toLowerCase()
    .replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  if (!ham) return "";
  return ham.endsWith(".cloudflareaccess.com") ? ham : `${ham}.cloudflareaccess.com`;
}

const JWKS_ONBELLEK = { anahtar: null, zaman: 0 };
const JWKS_OMUR_MS = 60 * 60 * 1000;   /* 1 saat */

function b64urlCoz(s) {
  s = s.replace(/-/g, "+").replace(/_/g, "/");
  while (s.length % 4) s += "=";
  const ham = atob(s);
  const d = new Uint8Array(ham.length);
  for (let i = 0; i < ham.length; i++) d[i] = ham.charCodeAt(i);
  return d;
}
const b64urlMetin = (s) => new TextDecoder().decode(b64urlCoz(s));

/** Cloudflare Access'in açık anahtarlarını alır ve önbelleğe koyar. */
async function jwksAl(env) {
  const simdi = Date.now();
  if (JWKS_ONBELLEK.anahtar && simdi - JWKS_ONBELLEK.zaman < JWKS_OMUR_MS) {
    return JWKS_ONBELLEK.anahtar;
  }
  // ACCESS_TEAM iki bicimde verilebilir: yalnizca takim adi ("ornek-takim")
  // veya tam alan adi ("ornek-takim.cloudflareaccess.com"). Ikisini de kabul et;
  // aksi halde adres .cloudflareaccess.com.cloudflareaccess.com olur ve JWKS alinamaz.
  const url = `https://${accessTakimAlani(env)}/cdn-cgi/access/certs`;
  const y = await fetch(url);
  if (!y.ok) throw new Error(`JWKS alınamadı: HTTP ${y.status}`);
  const veri = await y.json();
  JWKS_ONBELLEK.anahtar = veri.keys || [];
  JWKS_ONBELLEK.zaman = simdi;
  return JWKS_ONBELLEK.anahtar;
}

/**
 * TESHIS: Istekte hangi Cloudflare Access baslilari var? YALNIZCA BASLIK ADI
 * doner; DEGER ASLA donmez (jeton, e-posta, kimlik sizmaz).
 *
 * Neden gerekli: Access, jetonu yalnizca istek bir Access uygulamasinin
 * ICINDEN gectiginde ekler. Hic Access basligi yoksa sorun Worker'da degil,
 * uygulamanin yol eslesmesindedir. 19.12.2026'da tam bu durum yasandi:
 * sayfa aciliyor ama jeton gelmiyordu.
 */
export function accessBaslikTeshisi(istek) {
  const bulunan = [];
  for (const [ad] of istek.headers) {
    const a = ad.toLowerCase();
    if (a.startsWith("cf-access-") || a === "cf-ray" || a === "cf-ipcountry") {
      bulunan.push(ad);
    }
  }
  bulunan.sort();
  const jetonVar = bulunan.some((a) => a.toLowerCase() === "cf-access-jwt-assertion");
  return {
    accessBasliklari: bulunan,          /* yalnizca ADLAR */
    jetonGeldiMi: jetonVar,
    teshis: jetonVar
      ? "Access jetonu geldi: istek Access uzerinden gecti."
      : (bulunan.length === 0
          ? "HIC Access basligi yok: istek Access uygulamasina UGRAMADAN Worker'a geldi. Uygulamanin alan adi veya yol eslesmesi bu adresi KAPSAMIYOR."
          : "Access baslilari var ama JETON YOK: uygulama eslesiyor olabilir fakat oturum kurulmamis."),
  };
}

/**
 * Access jetonunu DOĞRULAR. İmza, süre ve aud alanı kontrol edilir.
 * Doğrulanmayan hiçbir jeton kabul edilmez — jetonun içindeki e-postaya
 * imza doğrulanmadan ASLA güvenilmez.
 */
export async function accessDogrula(istek, env) {
  if (!env.ACCESS_AUD || !env.ACCESS_TEAM) {
    return { gecerli: false, kod: 503,
      sebep: "Cloudflare Access yapılandırılmadı (ACCESS_AUD / ACCESS_TEAM yok). " +
             "Kapı kapalı doğar: yapılandırma tamamlanmadan veri verilmez." };
  }
  const jeton = istek.headers.get("Cf-Access-Jwt-Assertion");
  if (!jeton) {
    return { gecerli: false, kod: 401,
      sebep: "Access jetonu yok. Bu uç yalnızca Cloudflare Access arkasından çağrılabilir." };
  }
  const parca = jeton.split(".");
  if (parca.length !== 3) return { gecerli: false, kod: 401, sebep: "Jeton biçimi geçersiz." };
  /* Parcalar BOS OLAMAZ: "a..c" uc parcaya bolunur ama jeton degildir. */
  if (parca.some((x) => x.length === 0)) {
    return { gecerli: false, kod: 401, sebep: "Jeton biçimi geçersiz." };
  }

  let bas, govde;
  try {
    bas = JSON.parse(b64urlMetin(parca[0]));
    govde = JSON.parse(b64urlMetin(parca[1]));
  } catch {
    return { gecerli: false, kod: 401, sebep: "Jeton çözümlenemedi." };
  }

  /* ALGORITMA DENETIMI (19.12.2026 eklendi): Cloudflare Access RS256 kullanir.
     "none" ile imzasiz jeton veya HS256 ile simetrik jeton KABUL EDILMEZ.
     Imza dogrulamasi bunlari zaten gecirmezdi, ama niyeti kodda acikca
     belirtmek, ileride imza kurulumu degisirse acik birakmaz. */
  if (bas.alg !== "RS256") {
    return { gecerli: false, kod: 401, sebep: "Jeton algoritması kabul edilmiyor." };
  }

  let anahtarlar;
  try { anahtarlar = await jwksAl(env); }
  catch (e) { return { gecerli: false, kod: 503, sebep: `Anahtar sunucusuna ulaşılamadı: ${e.message}` }; }

  const jwk = anahtarlar.find((k) => k.kid === bas.kid);
  if (!jwk) return { gecerli: false, kod: 401, sebep: "Jetonun anahtarı tanınmıyor." };

  let anahtar;
  try {
    anahtar = await crypto.subtle.importKey("jwk", jwk,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  } catch {
    return { gecerli: false, kod: 401, sebep: "Anahtar yüklenemedi." };
  }

  const imza = b64urlCoz(parca[2]);
  const veri = new TextEncoder().encode(parca[0] + "." + parca[1]);
  const tamam = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", anahtar, imza, veri);
  if (!tamam) return { gecerli: false, kod: 401, sebep: "Jeton imzası geçersiz." };

  /* aud: bu jeton BİZİM uygulamamız için mi üretilmiş? */
  const aud = Array.isArray(govde.aud) ? govde.aud : [govde.aud];
  if (!aud.includes(env.ACCESS_AUD)) {
    return { gecerli: false, kod: 401, sebep: "Jeton başka bir uygulama için üretilmiş." };
  }
  const simdi = Math.floor(Date.now() / 1000);
  /* iss: jeton BİZİM Access takımımızdan mı geliyor? Başka bir Cloudflare
     takımının ürettiği jeton, aud tutsa bile kabul EDİLMEZ. */
  const beklenenIss = `https://${accessTakimAlani(env)}`;
  if (!govde.iss || govde.iss.replace(/\/$/, "") !== beklenenIss) {
    return { gecerli: false, kod: 401, sebep: "Jeton başka bir Access takımından." };
  }

  /* exp ZORUNLUDUR: süresiz jeton kabul edilmez. */
  if (!govde.exp) return { gecerli: false, kod: 401, sebep: "Jetonda son kullanma yok." };
  if (govde.exp < simdi) return { gecerli: false, kod: 401, sebep: "Jeton süresi dolmuş." };
  if (govde.nbf && govde.nbf > simdi + 60) return { gecerli: false, kod: 401, sebep: "Jeton henüz geçerli değil." };

  return { gecerli: true, eposta: govde.email || null };
}

/* ---------------------------------------------------------------- *
 * PWA KABUĞU — hiçbir sır içermez, hiçbir veri gömülü değildir.
 * Veri yalnızca Access doğrulamasından geçen /uygulama/veri ucundan gelir.
 * ---------------------------------------------------------------- */
const PWA_HTML = `<!DOCTYPE html>
<html lang="tr"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>ALTUNBAŞ AI OFFICE</title>
<link rel="manifest" href="./manifest.webmanifest">
<meta name="theme-color" content="#0B1B33">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="Altunbaş AI">
<link rel="apple-touch-icon" href="./simge-180.png">
<style>
:root{--mavi:#0A4DBE;--lacivert:#0B1B33;--metin:#101828;--soluk:#5A6A8A;--cizgi:#DCE3EE;
 --tamam:#1E9E63;--hata:#D43A3A;--onay:#D98A00}
*{box-sizing:border-box}
body{margin:0;background:#EEF1F7;color:var(--metin);
 font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;
 padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)}
header{background:linear-gradient(90deg,#06306F,var(--mavi));color:#fff;padding:14px 16px}
header h1{margin:0;font-size:15px;letter-spacing:.5px}
header .alt{font-size:11.5px;opacity:.82;margin-top:2px}
main{padding:12px}
.kart{background:#fff;border:1px solid var(--cizgi);border-radius:12px;padding:13px;margin-bottom:10px}
.kart h2{margin:0 0 8px;font-size:12px;text-transform:uppercase;letter-spacing:.6px;color:var(--soluk)}
.sat{display:flex;justify-content:space-between;align-items:baseline;padding:5px 0;
 border-bottom:1px solid #F0F3F8;font-size:13.5px}
.sat:last-child{border-bottom:0}
.sat b{font-variant-numeric:tabular-nums}
.rozet{display:inline-block;padding:2px 8px;border-radius:20px;font-size:11px;font-weight:600}
.iyi{background:#E6F6EE;color:var(--tamam)}.kotu{background:#FDECEC;color:var(--hata)}
.bekle{background:#FDF3E2;color:var(--onay)}
.not{font-size:11px;color:var(--soluk);line-height:1.5;margin-top:8px}
.yukleniyor{text-align:center;padding:26px;color:var(--soluk);font-size:13px}
.hata{background:#FDECEC;border-color:#F3C9C9;color:#8A2222}
.salt{background:#FFF8E6;border:1px solid #F0DFB0;color:#7A5A12;border-radius:10px;
 padding:9px 11px;font-size:11.5px;margin-bottom:10px;line-height:1.5}
</style></head><body>
<header><h1>ALTUNBAŞ AI OFFICE</h1><div class="alt" id="kim">kimlik doğrulanıyor…</div></header>
<main>
<div class="salt" id="yetkiNotu"><b>Bu sürüm yalnızca okur.</b>
Görev verme, onaylama, fiyat ve stok değişikliği bu ekranda HENÜZ UYGULANMADI.
Bu bir rol kısıtı değildir; yetkileriniz aşağıda görünür.</div>
<div id="icerik" class="yukleniyor">Veri alınıyor…</div>
</main>
<script>
/* Bu dosyada HİÇBİR anahtar, jeton veya parola YOKTUR.
   Kimlik, Cloudflare Access'in tarayıcıya verdiği çerezle taşınır ve
   doğrulamayı SUNUCU yapar. İstemci sır taşımaz. */
const $ = (s) => document.querySelector(s);
function rozet(d){ return d==="ok"||d===true ? '<span class="rozet iyi">iyi</span>'
  : d==="bekliyor" ? '<span class="rozet bekle">bekliyor</span>'
  : '<span class="rozet kotu">sorun</span>'; }
async function yukle(){
  try{
    /* 19.12.2026 DUZELTME: burasi "./veri" idi. Sayfa /uygulama adresinde
       (sonda egik cizgi YOK) acildiginda "./veri" -> "/veri" olarak cozuluyor,
       yani Access kapsamindaki /uygulama/ yolunun DISINA cikiyordu. /veri
       uygulama yonlendiricisine hic ulasmiyor, MCP jeton kapisina dusuyor ve
       401 donuyordu; arayuz de bunu "Oturum dogrulanamadi" diye gosteriyordu.
       Giris BASARILI oldugu halde panel acilmiyordu. MUTLAK yol kullaniyoruz. */
    const y = await fetch("/uygulama/veri", {credentials:"include", cache:"no-store"});
    if(y.status === 401 || y.status === 403){
      $("#icerik").className = "kart hata";
      $("#icerik").innerHTML = "<b>Oturum doğrulanamadı.</b><div class=not>" +
        "Cloudflare Access oturumu yok veya süresi dolmuş. Sayfayı yenileyip tekrar giriş yapın.</div>";
      return;
    }
    if(y.status === 503){
      const h = await y.json().catch(()=>({}));
      $("#icerik").className = "kart hata";
      $("#icerik").innerHTML = "<b>Kimlik doğrulama henüz kurulmadı.</b><div class=not>" +
        (h.sebep || "") + "<br>Kapı kapalı doğar: yapılandırma tamamlanmadan veri verilmez.</div>";
      return;
    }
    if(!y.ok) throw new Error("HTTP " + y.status);
    const v = await y.json();
    $("#kim").textContent = v.kullanici || "oturum açık";
    /* 19.12.2026: Ekran "salt okunur" yazıyordu ve bu bir ROL kısıtı sanılıyordu.
       Gerçek rolü ve yetkileri profil ucundan okuyup gösteriyoruz ki arayüzün
       sınırı ile rolün sınırı karışmasın. */
    fetch("/uygulama/profil", {credentials:"include", cache:"no-store"})
      .then(p => p.ok ? p.json() : null)
      .then(p => {
        if(!p || !p.girisVar) return;
        const yet = Array.isArray(p.yetkiler) ? p.yetkiler : [];
        const ad = p.unvan || p.ad || "";
        if(ad) $("#kim").textContent = (v.kullanici || "oturum açık") + " · " + ad;
        if(yet.length){
          $("#yetkiNotu").innerHTML =
            "<b>Bu sürüm yalnızca okur.</b> Görev verme ve onaylama bu ekranda " +
            "HENÜZ UYGULANMADI — rol kısıtı değildir." +
            "<div class=not>Rolünüzün yetkileri: " + yet.join(" · ") + "</div>";
        }
      })
      .catch(()=>{});
    const b = v.bugun || {}, s = v.sistem || {};
    $("#icerik").className = "";
    $("#icerik").innerHTML =
      '<div class="kart"><h2>Bugün · ' + (b.gun || "-") + '</h2>' +
      '<div class="sat"><span>Sipariş</span><b>' + (b.siparisAdedi ?? "-") + '</b></div>' +
      '<div class="sat"><span>Paket</span><b>' + (b.paketAdedi ?? "-") + '</b></div>' +
      '<div class="sat"><span>Brüt ciro</span><b>' + (b.brutCiro ?? "-") + ' TL</b></div>' +
      '<div class="sat"><span>İptal</span><b>' + (b.iptalTutari ?? "-") + ' TL</b></div>' +
      '<div class="sat"><span>İade</span><b>' + (b.iadeTutari ?? "-") + ' TL</b></div>' +
      '<div class="sat"><span>Net satış</span><b>' + (b.netSatis ?? "-") + ' TL</b></div>' +
      '<div class="not">Tümü BRÜT CİRO ve sipariş tutarıdır. Net kâr DEĞİLDİR: alış maliyeti, ' +
      'kargo ve reklam gideri sistemde yoktur.</div></div>' +
      '<div class="kart"><h2>Sistem</h2>' +
      '<div class="sat"><span>Trendyol</span>' + rozet(s.trendyol) + '</div>' +
      '<div class="sat"><span>Hepsiburada (SIT)</span>' + rozet(s.hepsiburada) + '</div>' +
      '<div class="sat"><span>Aktif hata</span><b>' + (s.aktifHata ?? "-") + '</b></div>' +
      '<div class="sat"><span>Kritik stok</span><b>' + (s.kritikStok ?? "-") + '</b></div>' +
      '<div class="sat"><span>Son kontrol</span><b>' + (s.sonKontrol || "-") + '</b></div>' +
      '<div class="not">' + (v.kapsam || "") + '</div></div>';
  }catch(h){
    $("#icerik").className = "kart hata";
    $("#icerik").innerHTML = "<b>Veri alınamadı.</b><div class=not>" + h.message +
      "<br>Bağlantı yoksa eski veri GÖSTERİLMEZ.</div>";
  }
}
yukle();
if("serviceWorker" in navigator){
  navigator.serviceWorker.register("./sw.js", {scope:"./"})
    .catch(function(h){ console.info("[pwa] service worker:", h && h.message); });
}
</script></body></html>`;

const PWA_MANIFEST = JSON.stringify({
  name: "ALTUNBAŞ AI OFFICE", short_name: "Altunbaş AI", lang: "tr",
  start_url: "./", scope: "./", display: "standalone",
  background_color: "#0B1B33", theme_color: "#0B1B33",
  icons: [
    { src: "./simge-180.png", sizes: "180x180", type: "image/png" },
    { src: "./simge-192.png", sizes: "192x192", type: "image/png" },
    { src: "./simge-512.png", sizes: "512x512", type: "image/png" },
    { src: "./simge-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" }
  ]
});

/* Service worker: YALNIZCA kabuk. Veri ucu ASLA önbelleğe alınmaz. */
const PWA_SW = `const SURUM="altunbas-mobil-v1";
/* Kabuk yollari da MUTLAK: "./" /uygulama adresinde site KOKUNU onbellege
   aliyordu, uygulamayi degil. */
const KABUK=["/uygulama/","/uygulama/manifest.webmanifest","/uygulama/simge-180.png","/uygulama/simge-192.png"];
self.addEventListener("install",e=>{e.waitUntil(caches.open(SURUM)
  .then(k=>Promise.all(KABUK.map(u=>k.add(u).catch(()=>{})))).then(()=>self.skipWaiting()))});
self.addEventListener("activate",e=>{e.waitUntil(caches.keys()
  .then(a=>Promise.all(a.filter(x=>x!==SURUM).map(x=>caches.delete(x)))).then(()=>self.clients.claim()))});
self.addEventListener("fetch",e=>{
  const u=new URL(e.request.url);
  /* /veri ASLA onbellege alinmaz: sirket verisi tarayici onbelleginde durmaz.
     Cevrimdisiyken istek basarisiz olur ve uygulama "veri alinamadi" der. */
  if(e.request.method!=="GET"||u.pathname==="/uygulama/veri"||u.pathname.endsWith("/profil")) return;
  e.respondWith(fetch(e.request).then(y=>{
    if(y&&y.ok&&y.type==="basic"){const k=y.clone();caches.open(SURUM).then(c=>c.put(e.request,k)).catch(()=>{})}
    return y;
  }).catch(()=>caches.match(e.request).then(v=>v||caches.match("/uygulama/"))));
});`;

/* ---------------------------------------------------------------- *
 * YÖNLENDİRME
 * ---------------------------------------------------------------- */
export async function uygulamaIstegi(istek, env, durumOku) {
  const u = new URL(istek.url);
  const yol = u.pathname.replace(/^\/uygulama\/?/, "");

  /* Kabuk dosyaları: sır içermez. Access yine de hostname'i koruyorsa
     bunlara da giriş gerekir; korumuyorsa yalnızca boş kabuk görünür. */
  const basliklar = { "cache-control": "no-store", "x-content-type-options": "nosniff" };

  if (yol === "" || yol === "index.html") {
    return new Response(PWA_HTML, { headers: { ...basliklar, "content-type": "text/html; charset=utf-8" } });
  }
  if (yol === "manifest.webmanifest") {
    return new Response(PWA_MANIFEST, { headers: { ...basliklar, "content-type": "application/manifest+json" } });
  }
  if (yol === "sw.js") {
    return new Response(PWA_SW, { headers: { ...basliklar, "content-type": "application/javascript; charset=utf-8" } });
  }

  /* ---- PROFİL UCU: KULLANICININ ROLÜ VE YETKİLERİ ----
     Kimlik Cloudflare Access'ten gelir; rol KV'den okunur. Kodda gömülü
     e-posta yoktur. KAPALI DOĞAR: Access yoksa veya rol tanımlı değilse
     yetki listesi BOŞ döner, yani arayüz hiçbir geliştirme ekranı açmaz.
     Bu uç yalnızca GÖRÜNÜRLÜK içindir; asıl denetim her istekte sunucuda
     yeniden yapılır. */
  if (yol === "profil") {
    if (istek.method !== "GET") {
      return Response.json({ hata: "Bu uç yalnızca okur." }, { status: 405 });
    }
    const k = await accessDogrula(istek, env);
    if (!k.gecerli) {
      /* Veri YOK, yetki YOK. Yalnizca NEDEN giremedigini soyleyen teshis:
         baslik ADLARI ve sebep. Hicbir deger, jeton veya e-posta yok. */
      return Response.json({
        girisVar: false, yetkiler: [], ekranlar: [],
        sebep: k.sebep,
        ...accessBaslikTeshisi(istek),
      }, { status: k.kod, headers: basliklar });
    }
    const r = await rolBul(env, k.eposta);
    const profil = kullaniciProfili(r.rol, r.ad);
    // Rol kodunu istemciye GÖNDERME: arayüz yalnızca yetki listesine bakar,
    // rol adına göre karar vermeye kalkmasın.
    delete profil.rol;
    return Response.json(profil, { headers: basliklar });
  }

  /* ---- VERİ UCU: SALT OKUNUR, ACCESS ZORUNLU ---- */
  if (yol === "veri") {
    if (istek.method !== "GET") {
      return Response.json({ hata: "Bu uç yalnızca okur. Yazma işlemi YOKTUR." }, { status: 405 });
    }
    const k = await accessDogrula(istek, env);
    if (!k.gecerli) {
      return Response.json({ hata: "yetkisiz", sebep: k.sebep }, { status: k.kod });
    }
    const d = await durumOku();
    const b = d.bugun || {};
    return Response.json({
      kullanici: k.eposta,
      yetki: "SALT OKUNUR",
      bugun: {
        gun: b.gun, siparisAdedi: b.siparisAdedi, paketAdedi: b.paketAdedi,
        brutCiro: b.brutCiro, iptalTutari: b.iptalTutari,
        iadeTutari: b.iadeTutari, netSatis: b.netSatis
      },
      sistem: {
        trendyol: d.trendyolDurum || "bilinmiyor",
        hepsiburada: d.hbDurum || "bilinmiyor",
        aktifHata: (d.hatalar && d.hatalar.aktif) ? d.hatalar.aktif.length : 0,
        kritikStok: d.stokKritik ?? null,
        sonKontrol: d.sonKontrol || null
      },
      kapsam: "Trendyol kanalı. Net kâr hesaplanmaz: alış maliyeti, kargo ve reklam gideri sistemde yok.",
      not: "Müşteri adı, telefonu ve adresi bu uçtan DÖNMEZ."
    }, { headers: basliklar });
  }

  return new Response("bulunamadı", { status: 404, headers: basliklar });
}
