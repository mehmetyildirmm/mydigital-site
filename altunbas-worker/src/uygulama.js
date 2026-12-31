import { mobilBuyboxOku } from "./mobilbuybox.js";
import { ilanAra } from "./mobililan.js";
import { buyboxOzeti } from "./buyboxozet.js";
import { sepette365Ozeti, sepette365AdKaynagi } from "./sepette365.js";
import { hbCanliYapilandirildi, hbYapilandirildi } from "./hepsiburada.js";
import { mobilOzetOku, mobilHbOku, mobilEkOku } from "./kopru.js";
import { bekobotCevapla, oturumKarti, satisIstegi, bugunKarti } from "./bekobot-mobil.js";
import { islemAl, kuyrukOku, ISLEM_TURLERI } from "./islem.js";
import { ofis3dYaniti } from "./ofis3d.js";
import { rolBul, kullaniciProfili, yetkisiVar } from "./roller.js";
import { medyaListe, medyaTip } from "./medya.js";

/* BekoBot Sistem Destek icin kayitli yoklama ozeti (aga cikmaz). */
function bbDurum(d = {}) {
  const hata = d.hatalar?.aktif?.length ?? 0;
  return { aktifHata: hata,
    trendyol: { baglanti: hata ? "aktif hata var" : d.sonKontrol ? "yoklandı" : "kontrol yok", sonKontrol: d.sonKontrol ?? null },
    hepsiburadaCanli: { baglanti: d.hbCanliDurum ?? "bilinmiyor", sonKontrol: d.hbCanliSonKontrol ?? null } };
}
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
<meta name="theme-color" content="#0b1b2b">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="ALTUNBAŞ AI">
<link rel="manifest" href="/uygulama/manifest.webmanifest">
<link rel="apple-touch-icon" href="/uygulama/simge-180.png">
<title>ALTUNBAŞ AI OFFICE</title>
<style>
:root{
  --lacivert:#0b1b2b; --lacivert2:#13293f; --mavi:#1f7ae0; --mavi-acik:#4da3ff;
  --kart:#ffffff; --zemin:#eef2f7; --metin:#16222e; --soluk:#5b6b7c;
  --iyi:#0f9d58; --bekle:#e8a33d; --kotu:#d93025; --cizgi:#dde4ec;
  --ust: env(safe-area-inset-top); --alt: env(safe-area-inset-bottom);
}
@media (prefers-color-scheme: dark){
  :root{ --kart:#16202b; --zemin:#0b1118; --metin:#e8eef5; --soluk:#9fb0c0; --cizgi:#243141; }
}
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
html,body{margin:0;padding:0;background:var(--zemin);color:var(--metin);
  font:16px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;
  overscroll-behavior-y:none}
header{position:sticky;top:0;z-index:20;background:var(--lacivert);color:#fff;
  padding:calc(10px + var(--ust)) 16px 10px}
header h1{margin:0;font-size:17px;font-weight:650;letter-spacing:.2px}
header .alt{font-size:12px;opacity:.78;margin-top:2px}
main{padding:12px 12px calc(76px + var(--alt))}
.kart{background:var(--kart);border:1px solid var(--cizgi);border-radius:14px;
  padding:14px;margin-bottom:12px}
.kart h2{margin:0 0 10px;font-size:14px;font-weight:650;color:var(--soluk);
  text-transform:uppercase;letter-spacing:.6px}
.sat{display:flex;justify-content:space-between;align-items:center;gap:10px;
  padding:9px 0;border-bottom:1px solid var(--cizgi)}
.sat:last-child{border-bottom:0}
.sat span{color:var(--soluk);font-size:14px}
.sat b{font-size:15px;font-variant-numeric:tabular-nums}
.buyuk{font-size:26px;font-weight:700;font-variant-numeric:tabular-nums}
.rozet{display:inline-block;padding:3px 9px;border-radius:999px;font-size:11px;
  font-weight:650;letter-spacing:.3px}
.r-iyi{background:rgba(15,157,88,.14);color:var(--iyi)}
.r-bekle{background:rgba(232,163,61,.16);color:var(--bekle)}
.r-kotu{background:rgba(217,48,37,.14);color:var(--kotu)}
.r-notr{background:rgba(91,107,124,.14);color:var(--soluk)}
.not{color:var(--soluk);font-size:12.5px;margin-top:8px;line-height:1.45}
.hata{border-color:var(--kotu)}
.uyari{background:rgba(232,163,61,.1);border-color:var(--bekle)}
nav{position:fixed;left:0;right:0;bottom:0;z-index:30;display:flex;
  background:var(--kart);border-top:1px solid var(--cizgi);
  padding-bottom:var(--alt)}
nav button{flex:1;background:none;border:0;color:var(--soluk);font:inherit;
  font-size:10.5px;padding:8px 2px 7px;display:flex;flex-direction:column;
  align-items:center;gap:3px;cursor:pointer;min-height:54px}
nav button .ikon{font-size:19px;line-height:1}
nav button[aria-selected="true"]{color:var(--mavi)}
/* 2D OFİS IZGARASI */
.ofis{display:grid;grid-template-columns:repeat(2,1fr);gap:9px}
@media (min-width:430px){.ofis{grid-template-columns:repeat(3,1fr)}}
.kisi{background:var(--kart);border:1px solid var(--cizgi);border-radius:12px;
  padding:11px;text-align:left;font:inherit;color:inherit;cursor:pointer;
  display:flex;flex-direction:column;gap:5px;min-height:92px}
.kisi:active{transform:scale(.985)}
.kisi .ad{font-size:13px;font-weight:650;line-height:1.25}
.kisi .unvan{font-size:11px;color:var(--soluk);line-height:1.3}
.kisi .durum{margin-top:auto;display:flex;align-items:center;gap:5px;font-size:11px}
.nokta{width:8px;height:8px;border-radius:50%;flex:none}
.n-iyi{background:var(--iyi)} .n-bekle{background:var(--bekle)}
.n-kotu{background:var(--kotu)} .n-notr{background:var(--soluk)}
.oda{font-size:11px;color:var(--soluk);font-weight:650;text-transform:uppercase;
  letter-spacing:.5px;margin:14px 0 7px}
#govde,header{overflow-wrap:anywhere}
#bbAc{position:fixed;right:12px;bottom:calc(72px + env(safe-area-inset-bottom));z-index:31;border:0;border-radius:999px;padding:11px 16px;font:inherit;font-size:14px;background:var(--mavi);color:#fff;box-shadow:0 4px 14px rgba(0,0,0,.25)}
#govde{padding-bottom:140px}
.bbSoru{margin:10px 0 6px auto;max-width:85%;width:fit-content;padding:8px 12px;border-radius:12px;background:var(--mavi);color:#fff}
.bbCevap{padding:10px 12px;border:1px solid var(--cizgi);border-radius:12px;display:flex;flex-direction:column;gap:4px}
.bbSec{display:block;width:100%;text-align:left;margin:4px 0;padding:10px 12px;font:inherit;font-size:14px;border-radius:10px;border:1px solid var(--cizgi);background:none;color:inherit}
.ilanForm{display:flex;flex-direction:column;gap:8px}
.ilanForm input,.ilanForm button{font:inherit;font-size:16px;padding:10px 12px;border-radius:10px;border:1px solid var(--cizgi);width:100%;box-sizing:border-box}
.ilanForm button{background:var(--mavi);color:#fff;border-color:var(--mavi)}
.ilanSatir{border-top:1px solid var(--cizgi);margin-top:10px;padding-top:10px}
/* GÖREV LİSTESİ */
.gorev{background:var(--kart);border:1px solid var(--cizgi);border-radius:12px;
  padding:12px;margin-bottom:9px}
.gorev .bas{display:flex;justify-content:space-between;gap:8px;align-items:flex-start}
.gorev .baslik{font-size:14px;font-weight:600;line-height:1.3}
.gorev .meta{font-size:11.5px;color:var(--soluk);margin-top:5px}
.suzgec{display:flex;gap:7px;overflow-x:auto;padding:2px 0 10px;
  -webkit-overflow-scrolling:touch}
.suzgec button{flex:none;background:var(--kart);border:1px solid var(--cizgi);
  border-radius:999px;padding:7px 13px;font:inherit;font-size:13px;
  color:var(--soluk);cursor:pointer}
.suzgec button[aria-pressed="true"]{background:var(--mavi);color:#fff;
  border-color:var(--mavi)}
/* ALT SAYFA (personel kartı) */
.perde{position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:40;display:none}
.perde[data-acik="1"]{display:block}
.sayfa{position:fixed;left:0;right:0;bottom:0;z-index:41;background:var(--kart);
  border-radius:18px 18px 0 0;padding:16px 16px calc(18px + var(--alt));
  max-height:86vh;overflow-y:auto;transform:translateY(100%);
  transition:transform .22s ease;-webkit-overflow-scrolling:touch}
.sayfa[data-acik="1"]{transform:translateY(0)}
.tutamak{width:38px;height:4px;border-radius:2px;background:var(--cizgi);
  margin:0 auto 12px}
.kapat{position:absolute;right:14px;top:12px;background:none;border:0;
  font-size:22px;color:var(--soluk);cursor:pointer;padding:4px 8px}
.yukleniyor{text-align:center;color:var(--soluk);padding:28px 10px;font-size:14px}
.bos{text-align:center;color:var(--soluk);padding:22px 10px;font-size:13.5px}
a.ind{color:var(--mavi);text-decoration:none;font-weight:600}
label.alan{display:block;margin:12px 0 5px;font-size:12.5px;color:var(--soluk);
  font-weight:650;text-transform:uppercase;letter-spacing:.4px}
select,input[type=text],textarea{width:100%;padding:12px;border-radius:10px;
  border:1px solid var(--cizgi);background:var(--zemin);color:var(--metin);
  font:inherit;font-size:16px;min-height:46px}
textarea{min-height:96px;resize:vertical}
button.birincil{width:100%;padding:14px;border:0;border-radius:12px;
  background:var(--mavi);color:#fff;font:inherit;font-size:16px;font-weight:650;
  margin-top:16px;cursor:pointer;min-height:50px}
button.birincil:disabled{opacity:.55}
.sonuc{margin-top:12px;padding:12px;border-radius:10px;font-size:13.5px}
.sonuc.iyi{background:rgba(15,157,88,.12);color:var(--iyi)}
.sonuc.kotu{background:rgba(217,48,37,.12);color:var(--kotu)}
/* ---- 2D KAT PLANI ---- */
.plan{width:100%;height:auto;display:block;margin:4px 0 2px;touch-action:manipulation}
.plan rect{fill:var(--yuzey2,#f1f3f4);stroke:var(--cizgi,#dadce0);stroke-width:1.2}
.odaG{cursor:pointer}
.odaG:active rect{fill:rgba(26,115,232,.14)}
.odaAd{font-size:9px;font-weight:700;fill:var(--ikincil,#5f6368);letter-spacing:.3px}
.odaSay{font-size:9px;font-weight:700;fill:var(--ikincil,#5f6368)}
.pNokta{cursor:pointer;stroke:#fff;stroke-width:1.5}
.pNokta:active{stroke:var(--vurgu,#1a73e8);stroke-width:2.5}
/* ---- GALERİ ---- */
.galeri{display:grid;grid-template-columns:repeat(2,1fr);gap:10px;margin:2px 0 14px}
.gkart{display:flex;flex-direction:column;align-items:stretch;gap:4px;padding:8px;
  background:var(--yuzey,#fff);border:1px solid var(--cizgi,#dadce0);border-radius:12px;
  min-height:120px;text-align:left;font:inherit;color:inherit;cursor:pointer}
.gkart:active{background:rgba(26,115,232,.08)}
.gkart img{width:100%;height:84px;object-fit:cover;border-radius:8px;background:#eee}
.gikon{height:84px;display:flex;align-items:center;justify-content:center;font-size:30px;
  background:var(--yuzey2,#f1f3f4);border-radius:8px}
.gad{font-size:12px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.gnot{font-size:11px;color:var(--ikincil,#5f6368)}
.tamGorsel{width:100%;max-height:52vh;object-fit:contain;border-radius:10px;background:#000;display:block}
.indirBtn{display:block;margin-top:12px;padding:14px;border-radius:12px;text-align:center;
  background:var(--vurgu,#1a73e8);color:#fff;font-weight:700;text-decoration:none;font-size:16px}
/* ---- GÖREV SONUCU ---- */
.dal{padding:7px 10px;margin:4px 0;background:var(--yuzey2,#f1f3f4);border-radius:8px;
  font-size:13px;line-height:1.45;word-break:break-word}
.dalAd{margin:10px 0 2px;font-size:11px;font-weight:700;letter-spacing:.4px;
  text-transform:uppercase;color:var(--ikincil,#5f6368)}
</style></head><body>
<header>
  <h1>ALTUNBAŞ AI OFFICE</h1>
  <div class="alt" id="kim">kimlik doğrulanıyor…</div>
</header>
<main id="govde"><div class="yukleniyor">Veri alınıyor…</div></main>
<button type="button" id="bbAc" aria-label="BekoBot">🤖 BekoBot</button>
<nav id="menu" role="tablist">
  <button role="tab" data-ekran="ozet" aria-selected="false"><span class="ikon">📊</span>Özet</button>
  <button role="tab" data-ekran="ofis" aria-selected="true"><span class="ikon">🏢</span>Ofis</button>
  <button role="tab" data-ekran="gorevler" aria-selected="false"><span class="ikon">✓</span>Görevler</button>
  <button role="tab" data-ekran="pazaryeri" aria-selected="false"><span class="ikon">🛒</span>Pazaryeri</button>
  <button role="tab" data-ekran="islem" aria-selected="false"><span class="ikon">✎</span>İşlem</button>
  <button role="tab" data-ekran="galeri" aria-selected="false"><span class="ikon">🖼️</span>Galeri</button>
  <button role="tab" data-ekran="sistem" aria-selected="false"><span class="ikon">⚙️</span>Sistem</button>
</nav>
<div class="perde" id="perde"></div>
<div class="sayfa" id="altsayfa" role="dialog" aria-modal="true">
  <div class="tutamak"></div><button class="kapat" id="kapatDugme">×</button>
  <div id="altIcerik"></div>
</div>
<script>
"use strict";
const $ = (s) => document.querySelector(s);
let VERI = null, PROFIL = null, EKRAN = "ofis", GOREV_SUZGEC = "bekliyor";
let ISLEM_IZIN = [], ISLEM_KUYRUK = [];
let GALERI = null, GALERI_HATA = null, GALERI_YUKLENIYOR = false;
let BB = null, BB_HATA = null, BB_YUKLENIYOR = false;

/* ---- TÜRKÇE BİÇİMLENDİRME ---- */
const PARA = new Intl.NumberFormat("tr-TR", { style:"currency", currency:"TRY",
  minimumFractionDigits:2, maximumFractionDigits:2 });
const SAYI = new Intl.NumberFormat("tr-TR");
function para(v){ const n = Number(v); return Number.isFinite(n) ? PARA.format(n) : "—"; }
function sayi(v){ const n = Number(v); return Number.isFinite(n) ? SAYI.format(n) : "—"; }
/* Tarihler Türkiye saatinde gösterilir. Sunucu UTC gönderir. */
function saat(iso){
  if(!iso) return "—";
  const t = new Date(iso); if(Number.isNaN(t.getTime())) return "—";
  return new Intl.DateTimeFormat("tr-TR", { timeZone:"Europe/Istanbul",
    day:"2-digit", month:"2-digit", hour:"2-digit", minute:"2-digit" }).format(t);
}
function gecenSure(iso){
  if(!iso) return "";
  const t = new Date(iso); if(Number.isNaN(t.getTime())) return "";
  const dk = Math.floor((Date.now() - t.getTime())/60000);
  if(dk < 1) return "az önce";
  if(dk < 60) return dk + " dk önce";
  const sa = Math.floor(dk/60);
  if(sa < 24) return sa + " saat önce";
  return Math.floor(sa/24) + " gün önce";
}
function kacar(s){ return String(s == null ? "" : s)
  .replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;")
  .replace(/"/g,"&quot;").replace(/'/g,"&#39;"); }

/* ---- ROZET: sunucu artık açık durum kodu gönderiyor ---- */
function rozet(d){
  const s = (d && d.durum) || d;
  const yazi = (d && d.yazi) || s;
  if(s === "iyi" || s === "ok" || s === true) return '<span class="rozet r-iyi">'+kacar(yazi)+'</span>';
  if(s === "bekle" || s === "bekliyor")       return '<span class="rozet r-bekle">'+kacar(yazi)+'</span>';
  if(s === "kotu")                            return '<span class="rozet r-kotu">'+kacar(yazi)+'</span>';
  return '<span class="rozet r-notr">'+kacar(yazi || "bilinmiyor")+'</span>';
}
function nokta(s){
  const k = s === "iyi" ? "n-iyi" : s === "bekle" ? "n-bekle" : s === "kotu" ? "n-kotu" : "n-notr";
  return '<span class="nokta '+k+'"></span>';
}

/* ---- EKRANLAR ---- */
function ekranOzet(){
  const b = VERI.bugun || {}, s = VERI.sistem || {}, o = VERI.ofis || {};
  const bil = Array.isArray(VERI.bildirimler) ? VERI.bildirimler : [];
  /* Satış rakamı satış sekmesiyle aynı gün arşivinden gelir. Saatlik özetin tutarı iptalleri de
     içerdiği için yalnız "ham" adıyla ayrıca gösterilir. */
  const istBugun = new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10);
  const a = VERI.bugunArsiv && VERI.bugunArsiv.var && VERI.bugunArsiv.gun === istBugun ? VERI.bugunArsiv : null;
  const olcum = a && a.olcum ? new Date(a.olcum).toLocaleString("tr-TR", {timeZone:"Europe/Istanbul", day:"2-digit", month:"2-digit", hour:"2-digit", minute:"2-digit"}) : "bilinmiyor";
  const baslik = a || b.gun === istBugun ? "Bugün · " + istBugun
    : b.gun ? "Son kayıt · " + b.gun + " (bugünün verisi değil)" : "Bugünün verisi okunmadı";
  let h = '<div class="kart"><h2>'+kacar(baslik)+'</h2>';
  if (a) h += '<div class="buyuk">'+para(a.brut)+'</div>'
    + '<div class="not">Trendyol brüt ciro · iptal/iade/tedarik hariç · net kâr değil · okuma '+kacar(olcum)+'</div>'
    + '<div class="sat"><span>Sipariş</span><b>'+sayi(a.siparis)+'</b></div>'
    + '<div class="sat"><span>Adet</span><b>'+sayi(a.adet)+'</b></div>'
    + '<div class="sat"><span>Hariç: iptal '+sayi(a.iptalN)+'</span><b>'+para(a.iptal)+'</b></div>'
    + '<div class="sat"><span>Hariç: iade '+sayi(a.iadeN)+'</span><b>'+para(a.iade)+'</b></div>'
    + '<div class="sat"><span>Hariç: tedarik '+sayi(a.tedarikN)+'</span><b>'+para(a.tedarik)+'</b></div>';
  else h += '<div class="buyuk">veri yok</div><div class="not">Bugünün gün arşivi henüz mobile aktarılmadı. Bu, 0 satış demek değildir.</div>';
  if (b.gun === istBugun && b.brutCiro != null) h += '<div class="not">Ham sipariş tutarı (saatlik özet, iptal ve iade dahil): '+para(b.brutCiro)+'. Satış toplamı değildir.</div>';
  h += '</div>';
  h += '<div class="kart"><h2>Bekleyen iş</h2>'
    + '<div class="sat"><span>Kargoya verilmemiş</span><b>'+sayi(s.kargoyaVerilmemis)+'</b></div>'
    + '<div class="sat"><span>Faturasız</span><b>'+sayi(s.faturasiz)+'</b></div>'
    + '<div class="sat"><span>Bekleyen soru</span><b>'+sayi(s.bekleyenSoru)+'</b></div>'
    + '<div class="sat"><span>Kritik stok</span><b>'+sayi(s.kritikStok)+'</b></div>'
    + '<div class="sat"><span>Bekleyen görev</span><b>'+sayi(o.bekleyenGorev)+'</b></div>'
    + '<div class="sat"><span>Onay bekleyen</span><b>'+sayi(o.onayBekleyen)+'</b></div>'
    + '</div>';
  if(bil.length){
    h += '<div class="kart"><h2>Kritik bildirimler</h2>';
    for(const x of bil.slice(0,6)){
      h += '<div class="sat"><span style="flex:1">'+kacar(x.metin)+'<div class="not" style="margin-top:3px">'
        + saat(x.zaman)+' · '+gecenSure(x.zaman)+'</div></span>'
        + rozet({durum: x.onem === "onemli" ? "bekle" : "notr", yazi: x.onem === "onemli" ? "önemli" : "bilgi"})
        + '</div>';
    }
    h += '</div>';
  }
  h += '<div class="kart"><h2>Sürüm notu · 31.12.2026</h2><div class="not">Eski oturum ölçümünde artık ne görüldüğü yazıyor (güncel sayılmaz). Buybox ekranı Hepsiburada özet kartına yönlendiriyor. Test: otomatik testler geçti. Gerçek iPhone kontrolü yapılmadı.</div></div>';
  return h;
}

/* Veri yoksa, bayatsa veya yasi bilinmiyorsa hicbir personel durumu
   "calisiyor/tamamlandi" gibi gosterilmez. Kat plani ve 3D yine acilir. */
function ofisDogrulanmadi(o){
  return !Array.isArray(o.personel) || !o.personel.length || !!o.bayat || o.yasDakika == null;
}
function ofisKisileri(){
  const o = VERI.ofis || {}, liste = Array.isArray(o.personel) ? o.personel : [];
  if(!ofisDogrulanmadi(o)) return liste;
  return liste.map((k) => ({ ...k, durum:"notr", durumYazi:"doğrulanmadı" }));
}

function ekranOfis(){
  const o = VERI.ofis || {}, kisiler = ofisKisileri();
  const supheli = ofisDogrulanmadi(o), yok = !kisiler.length;
  const odalar = {};
  for(const k of kisiler){ (odalar[k.ekip || "diger"] ||= []).push(k); }
  const odaAd = { makam:"Genel Müdürlük", pazaryeri:"Pazaryerleri", operasyon:"Operasyon",
    pazarlama:"Pazarlama ve Tasarım", musteri:"Müşteri Hizmetleri", uretim:"Üretim Stüdyosu",
    analiz:"Analiz", destek:"Destek", denetim:"Denetim", diger:"Diğer" };
  let h = "";
  /* ESKI KAYIT ANLIK CALISMA GIBI GOSTERILMEZ. */
  if(supheli){
    h += '<div class="kart hata"><b>Personel durumları doğrulanmadı.</b><div class="not">'
      + kacar(yok ? "Personel verisi aktarılmadı. Kat planı boş gösteriliyor."
                  : (o.bayatUyarisi || "Verinin yaşı bilinmiyor. Anlık çalışma durumu DEĞİLDİR."))
      + '</div></div>';
  }
  /* ---- GERCEK 2D KAT PLANI ----
     19.12.2026: Mehmet Bey kutucuk listesini acikca reddetti. Bu bir kat
     planidir: odalar olceklenmis, personel noktalari odalarin ICINE yerlesir,
     her oda dokunulabilir. Telefonda parmakla kullanilsin diye 360x520
     viewBox ve en az 44px dokunma hedefi. Renkler GERCEK calisma kaydindan:
     yesil bugun calisti, sari kaydi eski, kirmizi gorevi yok, gri kayit yok. */
  const ODA_YERI = {
    makam:      { x: 14,  y: 14,  g: 332, h: 74,  ad: "GENEL MÜDÜRLÜK" },
    pazaryeri:  { x: 14,  y: 96,  g: 162, h: 92,  ad: "PAZARYERLERİ" },
    operasyon:  { x: 184, y: 96,  g: 162, h: 92,  ad: "OPERASYON" },
    analiz:     { x: 14,  y: 196, g: 162, h: 82,  ad: "ANALİZ" },
    musteri:    { x: 184, y: 196, g: 162, h: 82,  ad: "MÜŞTERİ HİZMETLERİ" },
    pazarlama:  { x: 14,  y: 286, g: 162, h: 92,  ad: "GRAFİK STÜDYOSU" },
    uretim:     { x: 184, y: 286, g: 162, h: 92,  ad: "VİDEO VE SES STÜDYOSU" },
    denetim:    { x: 14,  y: 386, g: 162, h: 82,  ad: "DENETİM" },
    destek:     { x: 184, y: 386, g: 162, h: 82,  ad: "DESTEK" },
    diger:      { x: 14,  y: 476, g: 332, h: 36,  ad: "DİĞER" },
  };
  const NOKTA_RENK = { iyi:"#1e8e3e", bekle:"#f29900", kotu:"#d93025", notr:"#9aa0a6" };
  let svg = '<svg viewBox="0 0 360 524" class="plan" role="img" '
    + 'aria-label="Altunbaş AI Office kat planı">';
  for(const [ekip, oda] of Object.entries(ODA_YERI)){
    const liste = odalar[ekip] || [];
    if(!liste.length && ekip === "diger") continue;
    const bugun = liste.filter((k) => k.durum === "iyi").length;
    svg += '<g class="odaG" data-oda="'+kacar(ekip)+'">'
      + '<rect x="'+oda.x+'" y="'+oda.y+'" width="'+oda.g+'" height="'+oda.h+'" rx="8"/>'
      + '<text class="odaAd" x="'+(oda.x+9)+'" y="'+(oda.y+17)+'">'+kacar(oda.ad)+'</text>'
      + '<text class="odaSay" x="'+(oda.x+oda.g-9)+'" y="'+(oda.y+17)+'" text-anchor="end">'
      + (yok ? '—' : (supheli ? '?' : bugun)+'/'+liste.length)+'</text>';
    /* Personel noktalari odanin icine satir satir dizilir. */
    const sutun = Math.max(1, Math.floor((oda.g - 18) / 30));
    liste.forEach((k, i) => {
      const cx = oda.x + 18 + (i % sutun) * 30;
      const cy = oda.y + 36 + Math.floor(i / sutun) * 26;
      if(cy > oda.y + oda.h - 6) return;   /* tasma: cizme, listede zaten var */
      svg += '<circle class="pNokta" data-kisi="'+kacar(k.kod)+'" cx="'+cx+'" cy="'+cy
        + '" r="9" fill="'+(NOKTA_RENK[k.durum] || NOKTA_RENK.notr)+'">'
        + '<title>'+kacar((k.unvan || k.kod)+" — "+(k.durumYazi || ""))+'</title></circle>';
    });
    svg += '</g>';
  }
  svg += '</svg>';
  h += '<div class="kart"><h2>3D ofis</h2><button type="button" data-ofis3d="ac">3D görünümü aç</button>'
    + '<div class="not" id="ofis3dNot">'+kacar(OFIS3D_NOT)+'</div></div>';
  h += '<div class="kart"><h2>Kat planı</h2>'+svg
    + '<div class="not">Odaya veya personel noktasına dokunun. '
    + 'Noktalar gerçek çalışma kaydından gelir; boş oda boş gösterilir.</div></div>';

  h += '<div class="kart"><h2>2D Ofis · '+(yok ? 'personel verisi yok' : sayi(kisiler.length)+' personel')+'</h2>'
    + '<div class="sat"><span>Son veri güncellemesi</span><b>'+saat(o.guncellemeZamani)+'</b></div>'
    + '<div class="sat"><span>Tazelik</span>'
    + rozet({durum: supheli ? "kotu" : (o.yasDakika <= 60 ? "iyi" : "bekle"),
             yazi: o.yasDakika != null ? o.yasDakika + " dk önce" : "bilinmiyor"})+'</div>'
    + '<div class="sat"><span>Bugün çalışan</span><b>'+(supheli ? "doğrulanmadı" : sayi(o.bugunCalisan))+'</b></div>'
    + '<div class="sat"><span>Kendi görevi olan</span><b>'+sayi(o.kendiGoreviOlan)+'</b></div>'
    + '<div class="sat"><span>Bilgisayara bağlı</span><b>'+sayi(o.bilgisayaraBagli)+'</b></div>'
    + '<div class="not">Noktalar gerçek çalışma kaydından gelir: yeşil bugün çalıştı, '
    + 'sarı kaydı eski, gri doğrulanmadı veya kayıt yok.</div></div>';
  for(const [ekip, liste] of Object.entries(odalar)){
    h += '<div class="oda" data-odaliste="'+kacar(ekip)+'">'+kacar(odaAd[ekip] || ekip)
      + '</div><div class="ofis">';
    for(const k of liste){
      h += '<button class="kisi" data-kisi="'+kacar(k.kod)+'">'
        + '<span class="ad">'+kacar(k.unvan || k.kod)+'</span>'
        + '<span class="unvan">'+kacar(k.sonGorev || "görev kaydı yok")+'</span>'
        + '<span class="durum">'+nokta(k.durum)+kacar(k.durumYazi || "")+'</span>'
        + '</button>';
    }
    h += '</div>';
  }
  return h;
}

function ekranGorevler(){
  const o = VERI.ofis || {}, hepsi = Array.isArray(o.gorevler) ? o.gorevler : [];
  const sayac = o.gorevSayaci || {};
  let h = '<div class="suzgec">';
  for(const [k, ad] of [["bekliyor","Bekleyen"],["onay","Onay bekleyen"],
                        ["calisiyor","Çalışıyor"],["tamamlandi","Tamamlanan"],["hata","Hata"]]){
    h += '<button data-suzgec="'+k+'" aria-pressed="'+(GOREV_SUZGEC===k)+'">'
      + ad + ' ('+sayi(sayac[k] || 0)+')</button>';
  }
  h += '</div>';
  const liste = hepsi.filter(g => g.durum === GOREV_SUZGEC);
  if(!hepsi.length){
    return h + '<div class="kart uyari"><b>Görev verisi henüz aktarılmadı.</b>'
      + '<div class="not">Panel anlık görüntüsü oluşturulmadı.</div></div>';
  }
  if(!liste.length) return h + '<div class="bos">Bu durumda görev yok.</div>';
  for(const g of liste.slice(0,40)){
    /* data-gorev: dokununca sonuc alani ayrintili acilir (19.12.2026). */
    h += '<div class="gorev" data-gorev="'+kacar(g.id)+'" role="button" tabindex="0">'
      + '<div class="bas">'
      + '<div style="flex:1"><div class="baslik">'+kacar(g.baslik || g.id)+'</div>'
      + '<div class="meta">'+kacar(g.personelAd || g.personel || "—")
      + (g.tarih ? ' · '+saat(g.tarih) : '')
      + (g.cikti != null ? ' · sonuç var' : '') + '</div></div>'
      + rozet({durum: g.durum === "tamamlandi" ? "iyi" : g.durum === "hata" ? "kotu" : "bekle",
               yazi: g.durum}) + '</div></div>';
  }
  return h;
}

function bbSayi(v, bicim){ return v == null ? "—" : bicim(v); }
function hbKarti(hb){
  let h = '<div class="kart"><h2>Hepsiburada · Buybox özeti</h2>';
  if(!hb) return h+'<div class="not">Hepsiburada özeti henüz aktarılmadı.</div></div>';
  if(hb.gecersiz) return h+'<div class="not">⚠ '+kacar(hb.uyari)+'</div></div>';
  h += '<div class="not">Tur '+sayi(hb.tur)+' · en eski ölçüm: '+saat(hb.olcum)+' · en yeni: '+saat(hb.sonOlcum)+'</div>'
    + '<div class="sat"><span>Taranan</span><b>'+sayi(hb.taranan)+'</b></div>'
    + '<div class="sat"><span>Yanıtlanan</span><b>'+sayi(hb.yanitlanan)+'</b></div>'
    + '<div class="sat"><span>Aktif katalog toplamı</span><b>'+sayi(hb.aktifKatalog)+'</b></div>';
  if(hb.eksik) h += '<div class="not">⚠ Tur eksik: aşağıdaki sayılar yalnız yanıtlanan SKU’ları kapsar.</div>';
  if(hb.bayat) h += '<div class="not">⚠ Eski veri: en eski ölçüm 6 saatten eski, güncel durum değildir.</div>';
  h += '<div class="sat"><span>Kazandık</span><b>'+sayi(hb.kazandik)+'</b></div>'
    + '<div class="sat"><span>Yakın</span><b>'+sayi(hb.yakin)+'</b></div>'
    + '<div class="sat"><span>Geride</span><b>'+sayi(hb.geride)+'</b></div>'
    + '<div class="sat"><span>Listede yok</span><b>'+sayi(hb.listedeYok)+'</b></div>';
  for(const [ad,liste] of [["En yakın kayıtlar (en fazla 5 gösterilir)",hb.enYakin],["En büyük gerilikler (en fazla 5 gösterilir)",hb.enGeride]]){
    if(!liste.length) continue;
    h += '<h2>'+ad+'</h2>';
    for(const x of liste) h += '<div class="gorev"><b>'+kacar(x.sku)+'</b>'
      + '<div class="meta">Sıra '+(x.sira==null?'doğrulanmadı':sayi(x.sira))+' · bizim '+para(x.bizim)+' · 1. sıra '+para(x.kazanan)+' · fark %'+sayi(x.farkYuzde)+'</div>'
      + (x.sira > 1 && x.bizim < x.kazanan ? '<div class="not">Fiyatımız daha düşük olduğu hâlde 1. sırada değiliz.</div>' : '')
      + '</div>';
  }
  return h+'<div class="not">Alış maliyeti bilinmiyor; kâr hesaplanmaz, fiyat indirimi önerilmez. Sıralamayı teslim süresi ve mağaza puanı da etkiler.</div></div>';
}
function ekranBuybox(){
  if(!PROFIL || !(PROFIL.yetkiler||[]).includes("buybox.oku")) return "";
  let h = '<div class="kart"><h2>Buybox fırsatları · Trendyol</h2>'
    + '<button class="birincil" data-bb-load '+(BB_YUKLENIYOR?'disabled':'')+'>'
    + (BB_YUKLENIYOR?'Yükleniyor…':BB?'Yenile':'Fırsatları ve uyarıları göster')+'</button>';
  if(BB_HATA) h += '<div class="not">'+kacar(BB_HATA)+'</div>';
  if(!BB) return h+'</div>';
  const k = BB.katalog || {}, d = BB.sonTarama || {};
  h += '<div class="not">Son tarama: '+saat(d.zaman)+' · '+kacar(d.durum||"ölçüm yok")
    + ' · '+bbSayi(d.okunan,sayi)+' / '+bbSayi(d.adet,sayi)+' (son dilim)</div>'
    + '<div class="not">Katalog: '+(k.guncel?'güncel':'eski veya belirsiz')
    + ' · '+(k.kapsamTam===true?'barkod kapsamı tam':k.kapsamTam===false?'eksik kapsam':'kapsam bilinmiyor')
    +' · '+bbSayi(k.barkod,sayi)+' barkod · '+saat(k.zaman)+'</div>'
    + '<div class="not">'+kacar(d.aciklama||"")+'</div>';
  const sr = BB.siralama || {};
  if(sr.eksik) h += '<div class="not"><b>Sıralama eksik: kayıtların tamamı okunamadı (sınır '+bbSayi(sr.tavan,sayi)+'). Daha yakın bir fırsat bu listede olmayabilir.</b></div>';
  if(BB.firsatlar.length) h += '<div class="not">Açık fırsat: '+bbSayi(sr.acik,sayi)+' · önce sıra, sonra fark yüzdesi · '+bbSayi(sr.ilk,sayi)+'. kayıttan itibaren</div>';
  if(!BB.firsatlar.length) h += '<div class="not">Bu sayfada açık fırsat kaydı yok. Bu, tüm mağazada fırsat olmadığı anlamına gelmez.</div>';
  for(const f of BB.firsatlar){
    h += '<div class="gorev"><b>'+kacar(f.ad||f.barkod)+'</b>'
      + '<div class="meta">'+kacar(f.barkod)+' · '+bbSayi(f.sira,sayi)+'. sıra · stok '+bbSayi(f.stok,sayi)+'</div>'
      + rozet({durum:f.tazelik==="taze"?"iyi":"bekle",yazi:f.tazelik==="taze"?"ölçüm güncel":"eski / doğrulanamadı"})
      + '<div class="sat"><span>Bizim fiyat</span><b>'+bbSayi(f.bizimFiyat,para)+'</b></div>'
      + '<div class="sat"><span>Buybox fiyatı</span><b>'+bbSayi(f.buyboxFiyat,para)+'</b></div>'
      + '<div class="sat"><span>Fark</span><b>'+bbSayi(f.fark,para)+' · %'+bbSayi(f.farkYuzde,sayi)+'</b></div>'
      + '<div class="not">Ölçüm: '+saat(f.olculme)+' · fiyat kaynağı: '+saat(f.fiyatZamani)+'</div></div>';
  }
  if(BB.sonraki) h += '<button class="birincil" data-bb-next '+(BB_YUKLENIYOR?'disabled':'')+'>Sonraki kayıtlar</button>';
  h += '<div class="not">'+kacar(BB.not)+'</div>'+(BB.hb?'':'<div class="not">'+kacar(BB.hepsiburada)+'</div>')+'</div>';
  h += hbKarti(BB.hb);
  if(BB.bildirimler.length){
    h += '<div class="kart"><h2>Son Buybox bildirimleri</h2>';
    for(const b of BB.bildirimler) h += '<div class="gorev"><div>'+kacar(b.metin)+'</div><div class="not">'+saat(b.zaman)+'</div></div>';
    h += '</div>';
  }
  return h;
}
async function bbYukle(sonraki){
  if(BB_YUKLENIYOR) return;
  const cursor = sonraki && BB ? BB.sonraki : null;
  BB_YUKLENIYOR=true; BB_HATA=null;
  if(!cursor) BB=null;
  ciz();
  try{
    const y=await fetch("/uygulama/buybox"+(cursor?"?"+new URLSearchParams({cursor}):""),
      {credentials:"include",cache:"no-store"});
    if(!y.ok) throw new Error("HTTP "+y.status);
    const v=await y.json();
    if(cursor && BB) v.bildirimler=BB.bildirimler;
    BB=v;
  }catch(e){ BB=null; BB_HATA="Buybox verisi alınamadı: "+e.message; }
  BB_YUKLENIYOR=false;
  if(EKRAN==="pazaryeri") ciz();
}
function sepetKarti(s){
  if(!s) return "";
  let h = '<div class="kart"><h2>Sepette365 · XML kataloğu</h2>';
  if(!s.bagli) return h+'<div class="not">Henüz alınmadı'+(s.hata?' · '+kacar(s.hata):'')+'. Bu, “ürün yok” anlamına gelmez.</div></div>';
  const y = s.sayim || {};
  if(s.bayat || s.hata) h += '<div class="not">⚠ Eski veri'+(s.hata?' · '+kacar(s.hata):'')+'</div>';
  h += '<div class="sat"><span>Katalog ürünü</span><b>'+sayi(y.urun)+'</b></div>'
    + '<div class="sat"><span>Kaynak stoklu (fiyatsız)</span><b>'+sayi(y.kaynakStoklu)+' ('+sayi(y.kaynakStokluFiyatsiz)+')</b></div>'
    + '<div class="sat"><span>Aktif, stoksuz</span><b>'+sayi(y.aktifStoksuz)+'</b></div>'
    + '<div class="sat"><span>Stok bilgisi okunamayan</span><b>'+sayi(y.aktifStokBilinmiyor)+'</b></div>'
    + '<div class="sat"><span>Fiyatı eksik</span><b>'+sayi(y.fiyatsiz)+'</b></div>'
    + '<div class="sat"><span>Çeyiz seti (ayrı)</span><b>'+sayi(s.ceyiz?.gruplar?.ceyizSetleri?.urun)+'</b></div>'
    + '<div class="sat"><span>Son kontrol</span><b>'+saat(new Date(s.sonKontrol).toISOString())+'</b></div>';
  return h+'<div class="not">'+kacar(s.stokEtiketi)+'</div></div>';
}
let SOHBET = {gecmis:[], oturum:null, bekliyor:false, okundu:false};
function oturumKutusu(){
  const o = SOHBET.oturum;
  let h = '<div class="kart"><h2>Hepsiburada satıcı oturumu</h2>';
  if(!o) return h + '<div class="not">'+(SOHBET.okundu ? "Okunamadı." : "Okunuyor…")+'</div></div>';
  h += '<div class="sat"><span>Durum</span><b>'+kacar(o.deger)+'</b></div>';
  return h + (o.satirlar || []).map(x => '<div class="not">'+kacar(x)+'</div>').join("") + '</div>';
}
function bbBalon(g){
  let h = '<div class="bbSoru">'+kacar(g.soru)+'</div><div class="bbCevap">';
  if(g.hata) return h + kacar(g.hata) + '</div>';
  const y = g.yanit;
  if(!y) return h + 'Bakıyorum…</div>';
  h += '<b>'+kacar(y.baslik)+'</b>' + (y.satirlar || []).map(x => '<div>'+kacar(x)+'</div>').join("");
  h += (y.secenekler || []).map(x => '<button type="button" class="bbSec" data-bb-soru="'+kacar(x.soru)+'">'+kacar(x.ad)+'</button>').join("");
  h += (y.kaynaklar || []).map(k => '<div class="not">'+(k.eski ? "⚠ ESKİ · " : "")+kacar(k.ad)+': '+kacar(k.zaman)+'</div>').join("");
  return h + '</div>';
}
function ekranBekobot(){
  return '<div class="kart"><h2>BekoBot</h2>'
    + '<div class="not">Salt okunur. Fiyat ve komisyon, satış, sistem destek ve onay sayıları. Sohbet bu cihaza kaydedilmez.</div>'
    + (SOHBET.gecmis.length ? SOHBET.gecmis.map(bbBalon).join("")
       : ['960310 g komisyon sonrası','bu ay satış','sistem destek','bekleyen onay kaç'].map(x => '<button type="button" class="bbSec" data-bb-soru="'+x+'">'+x+'</button>').join(""))
    + '<form id="bbForm" class="ilanForm"><input id="bbGiris" maxlength="200" placeholder="Model, stok kodu ya da soru" autocomplete="off">'
    + '<button type="submit">Sor</button></form></div>' + oturumKutusu();
}
async function bbIstek(soru){
  const y = await fetch("/uygulama/bekobot" + (soru ? "?soru=" + encodeURIComponent(soru) : ""), {credentials:"include", cache:"no-store"});
  if(!y.ok) throw new Error(y.status === 401 ? "Oturum doğrulanamadı; sayfayı yenileyin." : y.status === 403 ? "Bu rol için yetki yok." : "HTTP " + y.status);
  return y.json();
}
async function bbOturumYukle(){
  try{ SOHBET.oturum = (await bbIstek("")).oturum; }catch(err){ SOHBET.oturum = null; }
  SOHBET.okundu = true;
  if(EKRAN === "bekobot") ciz();
}
async function bbSor(soru){
  if(SOHBET.bekliyor || !soru) return;
  const g = {soru, yanit:null, hata:""};
  SOHBET.gecmis = SOHBET.gecmis.concat(g).slice(-8); SOHBET.bekliyor = true; ciz();
  try{ const v = await bbIstek(soru); g.yanit = v; SOHBET.oturum = v.oturum; SOHBET.okundu = true; }
  catch(err){ g.hata = "Okunamadı: " + err.message; }
  SOHBET.bekliyor = false;
  if(EKRAN === "bekobot"){ ciz(); $("#bbForm").scrollIntoView({block:"end"}); }
}
document.addEventListener("submit", (e) => {
  if(e.target.id !== "bbForm") return;
  e.preventDefault();
  bbSor($("#bbGiris").value.trim());
});
document.addEventListener("click", (e) => {
  const sec = e.target.closest("[data-bb-soru]");
  if(sec){ bbSor(sec.dataset.bbSoru); return; }
  if(e.target.closest("#bbAc")){ EKRAN = "bekobot"; ciz(); window.scrollTo(0,0); bbOturumYukle(); }
});
const SATIS = {yanit:null, hata:"", bekliyor:false, bas:"", bit:""};
function satisKarti(){
  if(!PROFIL || !(PROFIL.yetkiler||[]).includes("finans.oku")) return "";
  const y = SATIS.yanit;
  let h = '<div class="kart"><h2>Satış ve Finans</h2>'
    + [['bugun','Bugün'],['hafta','Bu hafta'],['ay','Bu ay'],['otuz','Son 30 gün']].map(x => '<button type="button" class="bbSec" data-satis="'+x[0]+'">'+x[1]+'</button>').join("")
    + '<form id="satisForm" class="ilanForm"><input type="date" id="satisBas" aria-label="Başlangıç" value="'+kacar(SATIS.bas)+'" required>'
    + '<input type="date" id="satisBit" aria-label="Bitiş" value="'+kacar(SATIS.bit)+'" required><button type="submit">Göster</button></form>';
  if(SATIS.bekliyor) h += '<div class="not">Okunuyor…</div>';
  if(SATIS.hata) h += '<div class="not">⚠ '+kacar(SATIS.hata)+'</div>';
  if(y){
    h += '<h3>'+kacar(y.baslik)+'</h3>' + y.satirlar.map(s => '<div class="not">'+kacar(s)+'</div>').join("")
      + (y.kaynaklar||[]).map(k => '<div class="not">'+(k.eski ? "⚠ ESKİ · " : "")+kacar(k.ad)+': '+kacar(k.zaman)+'</div>').join("");
    if((y.gunler||[]).length) h += '<details><summary>Gün gün brüt</summary>' + y.gunler.map(g => '<div class="sat"><span>'+kacar(g.gun)+'</span><span style="text-align:right">TY '+kacar(g.ty ?? "veri yok")+'<br>HB '+kacar(g.hb ?? "veri yok")+'</span></div>').join("") + '</details>';
  }
  return h + '</div>';
}
async function satisYukle(sorgu){
  if(SATIS.bekliyor) return;
  SATIS.bekliyor = true; SATIS.hata = ""; SATIS.yanit = null; ciz();
  try{
    const y = await fetch("/uygulama/satis?" + sorgu, {credentials:"include", cache:"no-store"});
    const v = await y.json().catch(()=>({}));
    if(!y.ok) throw new Error(v.hata || "HTTP " + y.status);
    SATIS.yanit = v;
  }catch(err){ SATIS.hata = "Okunamadı: " + err.message; }
  SATIS.bekliyor = false; if(EKRAN === "pazaryeri") ciz();
}
document.addEventListener("click", (e) => { const d = e.target.closest("[data-satis]"); if(d) satisYukle("donem=" + d.dataset.satis); });
document.addEventListener("submit", (e) => {
  if(e.target.id !== "satisForm") return;
  e.preventDefault();
  SATIS.bas = $("#satisBas").value; SATIS.bit = $("#satisBit").value;
  satisYukle("bas=" + encodeURIComponent(SATIS.bas) + "&bit=" + encodeURIComponent(SATIS.bit));
});
function ekranPazaryeri(){
  const p = VERI.pazaryeri || {};
  const ty = p.trendyol || {}, hbC = p.hepsiburadaCanli || {}, hbS = p.hepsiburadaSit || {};
  let h = satisKarti() + '<div class="kart"><h2>Trendyol · canlı</h2>'
    + '<div class="sat"><span>Bağlantı</span>'+rozet(ty.baglanti)+'</div>'
    + '<div class="sat"><span>Ürün / varyant</span><b>'+sayi(ty.urun)+' / '+sayi(ty.varyant)+'</b></div>'
    + '<div class="sat"><span>Buybox bizde (ölçülenler içinde)</span><b>'+bbSayi(ty.buyboxBizde,sayi)+'</b></div>'
    + '<div class="sat"><span>Buybox ölçülen (son 3 saat)</span><b>'+bbSayi(ty.buyboxOlculen,sayi)+' / '+bbSayi(ty.buyboxToplam,sayi)+'</b></div>'
    + (ty.buyboxToplam != null && ty.buyboxOlculen < ty.buyboxToplam
        ? '<div class="not">⚠ Kapsam eksik: '+sayi(ty.buyboxToplam - ty.buyboxOlculen)+' ürün okunamadı veya ölçümü 3 saatten eski.</div>' : '')
    + '<div class="sat"><span>Açık iade</span><b>'+sayi(ty.acikIade)+'</b></div>'
    + '<div class="sat"><span>Son kontrol</span><b>'+saat(ty.sonKontrol)+'</b></div>'
    + '</div>';
  h += '<div class="kart"><h2>Hepsiburada · CANLI</h2>'
    + '<div class="sat"><span>Bağlantı</span>'+rozet(hbC.baglanti)+'</div>'
    + '<div class="sat"><span>İlan</span><b>'+sayi(hbC.ilan)+'</b></div>'
    + '<div class="sat"><span>Doğrulanan servis</span><b>'+sayi(hbC.dogrulananServis)+'</b></div>'
    + '<div class="sat"><span>Yanıt süresi</span><b>'
    + (hbC.sureMs != null ? sayi(hbC.sureMs)+" ms" : "—")+'</b></div>'
    + '<div class="sat"><span>Son kontrol</span><b>'+saat(hbC.sonKontrol)+'</b></div>'
    + '<div class="not">'+kacar(hbC.not || "")+'</div></div>';
  h += '<div class="kart"><h2>Hepsiburada · SIT (test)</h2>'
    + '<div class="sat"><span>Yapılandırma</span>'+rozet(hbS.baglanti)+'</div>'
    + '<div class="sat"><span>Servis testi</span><b>'+kacar(hbS.testOzeti || "—")+'</b></div>'
    + '<div class="not">Test ortamıdır. Buradaki veri GERÇEK MAĞAZA VERİSİ DEĞİLDİR '
    + 've canlı rakamlarla karıştırılmaz.</div></div>';
  return h + sepetKarti(p.sepette365) + ekranBuybox();
}

function ekranSistem(){
  const s = VERI.sistem || {}, k = VERI.kota || {}, a = VERI.otomasyon || {};
  let h = '<div class="kart"><h2>Sistem sağlığı</h2>'
    + '<div class="sat"><span>Aktif hata</span>'
    + rozet({durum: (s.aktifHata||0) === 0 ? "iyi" : "kotu",
             yazi: (s.aktifHata||0) === 0 ? "hata yok" : s.aktifHata + " hata"})+'</div>'
    + '<div class="sat"><span>Son kontrol</span><b>'+saat(s.sonKontrol)+'</b></div>'
    + '<div class="sat"><span>Tazelik</span><b>'+kacar(gecenSure(s.sonKontrol) || "—")+'</b></div>'
    + '<div class="sat"><span>Çözülen hata</span><b>'+sayi(s.cozulenHata)+'</b></div>'
    + '</div>';
  h += '<div class="kart"><h2>Kullanım limitleri</h2>'
    + '<div class="sat"><span>KV yazma (günlük)</span><b>'+sayi(k.kvYazma)+' / '+sayi(k.kvSinir)+'</b></div>'
    + '<div class="sat"><span>R2 depolama</span><b>%'+sayi(k.r2Yuzde)+'</b></div>'
    + '<div class="sat"><span>Medya nesnesi</span><b>'+sayi(k.medyaNesne)+'</b></div>'
    + '<div class="sat"><span>Arşiv bütünlüğü</span>'+rozet(k.butunluk)+'</div>'
    + '<div class="not">Ücretli servis kullanılmıyor.</div></div>';
  if(a.etkinGorev != null){
    h += '<div class="kart"><h2>Otomasyon</h2>'
      + '<div class="sat"><span>Etkin görev</span><b>'+sayi(a.etkinGorev)+'</b></div>'
      + '<div class="sat"><span>Bulutta çalışan</span><b>'+sayi(a.bulutta)+'</b></div>'
      + '<div class="sat"><span>Bilgisayara bağlı</span><b>'+sayi(a.bilgisayaraBagli)+'</b></div>'
      + '<div class="not">Bilgisayara bağlı görevler bilgisayar kapalıyken ÇALIŞMAZ.</div></div>';
  }
  /* 19.12.2026: Ekran "salt okunur" yaziyordu ve bu bir ROL kisiti saniliyordu.
     Gercek rolu ve yetkileri gosteriyoruz ki arayuzun siniri ile rolun siniri
     karismasin. Uygulamanin yapamadigini yapabiliyormus gibi GOSTERMIYORUZ. */
  if(PROFIL && PROFIL.girisVar){
    const yet = Array.isArray(PROFIL.yetkiler) ? PROFIL.yetkiler : [];
    const ekr = Array.isArray(PROFIL.ekranlar) ? PROFIL.ekranlar : [];
    h += '<div class="kart" id="yetkiNotu"><h2>Yetkileriniz</h2>'
      + '<div class="sat"><span>Rol</span><b>'+kacar(PROFIL.unvan || PROFIL.ad || "—")+'</b></div>'
      + '<div class="sat"><span>Yetki sayısı</span><b>'+sayi(yet.length)+'</b></div>'
      + (yet.length ? '<div class="not">'+yet.map(kacar).join(' · ')+'</div>' : '')
      + (ekr.length ? '<div class="not">Açabileceğiniz ekranlar: '+ekr.map(kacar).join(' · ')+'</div>' : '')
      + '<div class="not">Görev verme ve içerik onayı İşlem sekmesindedir (rol yetkisine bağlı). Uygulama pazaryerine yazmaz; fiyat, stok ve sipariş işlemi yoktur.</div></div>';
  }
  h += '<div class="kart"><h2>Bu sürümde olmayanlar</h2>'
    + '<div class="not">Masaüstü panelde olup mobilde olmayanlar:'
    + '<br>· Finans ve Raporlar ekranları (komisyon dökümü, grafikler)'
    + '<br>· Ayrı satış/Finans ekranı (dönem toplamı BekoBot’a sorulabilir)'
    + '<br>· BekoBot’un serbest sorulardaki Claude desteği'
    + '</div></div>';
  return h;
}

function ekranIslem(){
  if(!PROFIL || !PROFIL.girisVar){
    return '<div class="kart uyari"><b>Yetki okunuyor…</b></div>';
  }
  const yapabilir = Array.isArray(ISLEM_IZIN) ? ISLEM_IZIN : [];
  if(!yapabilir.length){
    return '<div class="kart uyari"><b>Bu hesabın işlem yetkisi yok.</b>'
      + '<div class="not">Görev verme ve içerik onaylama yetkisi tanımlı değil.</div></div>';
  }
  const kisiler = (VERI.ofis && VERI.ofis.personel) || [];
  let h = '<div class="kart"><h2>Yeni işlem</h2><form id="islemForm">'
    + '<label class="alan" for="iTur">İşlem türü</label><select id="iTur">'
    + yapabilir.map(t => '<option value="'+kacar(t.kod)+'">'+kacar(t.ad)+'</option>').join('')
    + '</select>'
    + '<label class="alan" for="iHedef">Hedef</label><select id="iHedef">'
    + (kisiler.length
        ? kisiler.map(x => '<option value="'+kacar(x.kod)+'">'+kacar(x.unvan||x.kod)+'</option>').join('')
        : '<option value="genel-mudur">Genel Müdür</option>')
    + '</select>'
    + '<label class="alan" for="iBaslik">Başlık</label>'
    + '<input type="text" id="iBaslik" maxlength="140" placeholder="Kısa ve net" required>'
    + '<label class="alan" for="iAciklama">Açıklama</label>'
    + '<textarea id="iAciklama" maxlength="1200" placeholder="Ne yapılsın, neden"></textarea>'
    + '<label class="alan" for="iOncelik">Öncelik</label><select id="iOncelik">'
    + '<option value="1">1 — acil</option><option value="2">2 — yüksek</option>'
    + '<option value="3" selected>3 — normal</option><option value="4">4 — düşük</option>'
    + '<option value="5">5 — sıra bekler</option></select>'
    + '<button type="submit" class="birincil" id="iGonder">İşlemi gönder</button>'
    + '<div id="iSonuc"></div></form>'
    + '<div class="not">Bu işlem kuyruğa alınır ve panele aktarılır. '
    + 'Fiyat, stok, ilan, sipariş, iade ve reklam değişikliği bu ekrandan YAPILAMAZ.</div></div>';
  const kuyruk = Array.isArray(ISLEM_KUYRUK) ? ISLEM_KUYRUK : [];
  h += '<div class="kart"><h2>Gönderdiğim işlemler ('+sayi(kuyruk.length)+')</h2>';
  if(!kuyruk.length) h += '<div class="bos">Henüz işlem göndermediniz.</div>';
  else for(const x of kuyruk.slice(0,20)){
    h += '<div class="sat"><span style="flex:1">'+kacar(x.baslik)
      + '<div class="not" style="margin-top:2px">'+kacar(x.hedef||'')+' · '+saat(x.olusturma)+'</div></span>'
      + rozet({durum: x.durum === "islendi" ? "iyi" : "bekle", yazi: x.durum})+'</div>';
  }
  h += '</div>';
  return h;
}

/* ---- PERSONEL KARTI ---- */
function kisiAc(kod){
  const o = VERI.ofis || {}, kisi = ofisKisileri().find(x => x.kod === kod);
  if(!kisi) return;
  const gorevler = (o.gorevler || []).filter(g => g.personel === kod);
  let h = '<h2 style="margin:0 0 4px;font-size:18px">'+kacar(kisi.unvan || kod)+'</h2>'
    + '<div class="not" style="margin:0 0 14px">'+kacar(kisi.gorevTanimi || "")+'</div>'
    + '<div class="kart" style="margin:0 0 12px"><h2>Gerçek çalışma kaydı</h2>'
    + '<div class="sat"><span>Durum</span>'+rozet({durum:kisi.durum, yazi:kisi.durumYazi})+'</div>'
    + '<div class="sat"><span>Son görev</span><b style="text-align:right;font-size:13px">'
    + kacar(kisi.sonGorev || "—")+'</b></div>'
    + '<div class="sat"><span>Son çalışma</span><b>'+saat(kisi.sonCalisma)+'</b></div>'
    + '<div class="sat"><span>Toplam kayıt</span><b>'+sayi(kisi.gorevKaydi)+'</b></div>'
    + '<div class="sat"><span>Bugünkü kayıt</span><b>'+(ofisDogrulanmadi(o) ? "doğrulanmadı" : sayi(kisi.bugunku))+'</b></div>'
    + '<div class="sat"><span>Çıktı üretilen</span><b>'+sayi(kisi.ciktili)+'</b></div>'
    + '<div class="sat"><span>Kendi zamanlanmış görevi</span>'
    + rozet({durum: kisi.kendiGorevi ? "iyi" : "kotu", yazi: kisi.kendiGorevi ? "var" : "yok"})+'</div>'
    + (kisi.kendiGorevi ? '<div class="sat"><span>Çalışma saati</span><b>'+kacar(kisi.saat || "—")+'</b></div>' : '')
    + '<div class="sat"><span>Nerede çalışır</span>'
    + rozet({durum: kisi.bilgisayaraBagliMi ? "bekle" : "iyi",
             yazi: kisi.bilgisayaraBagliMi ? "bilgisayara bağlı" : "bulut"})+'</div>'
    + '</div>';
  if(kisi.veriKaynaklari && kisi.veriKaynaklari.length){
    h += '<div class="kart" style="margin:0 0 12px"><h2>Veri kaynakları</h2><div class="not">'
      + kisi.veriKaynaklari.map(kacar).join(' · ')+'</div></div>';
  }
  h += '<div class="kart" style="margin:0"><h2>İşlem geçmişi ('+sayi(gorevler.length)+')</h2>';
  if(!gorevler.length) h += '<div class="bos">Bu personel için görev kaydı yok.</div>';
  else for(const g of gorevler.slice(0,15)){
    h += '<div class="sat"><span style="flex:1">'+kacar(g.baslik || g.id)
      + '<div class="not" style="margin-top:2px">'+saat(g.tarih)+'</div></span>'
      + rozet({durum: g.durum === "tamamlandi" ? "iyi" : g.durum === "hata" ? "kotu" : "bekle",
               yazi: g.durum})+'</div>';
  }
  h += '</div>';
  $("#altIcerik").innerHTML = h;
  $("#perde").dataset.acik = "1"; $("#altsayfa").dataset.acik = "1";
}
function kisiKapat(){ $("#perde").dataset.acik = "0"; $("#altsayfa").dataset.acik = "0"; }

/* ---- GALERİ: GÖRSEL, REELS VE SESLENDİRME ----
   19.12.2026'da eklendi. Dosyalar R2'de ve HERKESE AÇIK DEĞİL: her istek
   Cloudflare Access girişi ister. Bu yüzden <img> ve <video> etiketleri
   /uygulama/medya/... adresini kullanır; tarayıcı Access çerezini kendisi taşır. */
const MEDYA_YOL = (a) => "/uygulama/medya/" + a.split("/").map(encodeURIComponent).join("/");

async function galeriYukle(){
  if(GALERI_YUKLENIYOR) return;
  GALERI_YUKLENIYOR = true; GALERI_HATA = null;
  try{
    const y = await fetch("/uygulama/galeri", { credentials:"include", cache:"no-store" });
    if(!y.ok){ GALERI_HATA = "Galeri alınamadı (HTTP " + y.status + ")."; }
    else { GALERI = await y.json(); }
  }catch(e){ GALERI_HATA = "Galeri alınamadı: " + (e && e.message || e); }
  GALERI_YUKLENIYOR = false;
  if(EKRAN === "galeri") ciz();
}

function ekranGaleri(){
  if(GALERI_HATA){
    return '<div class="kart hata"><b>Galeri açılamadı.</b><div class="not">'
      + kacar(GALERI_HATA)+'</div></div>';
  }
  if(!GALERI){ galeriYukle(); return '<div class="yukleniyor">Galeri yükleniyor…</div>'; }
  const gruplar = Array.isArray(GALERI.gruplar) ? GALERI.gruplar : [];
  const toplam = gruplar.reduce((t, g) => t + (g.dosyalar || []).length, 0);
  let h = '<div class="kart"><h2>Galeri · '+sayi(toplam)+' dosya</h2>'
    + '<div class="not">Dosyalar R2 arşivinde ve herkese açık değildir; '
    + 'her açılış girişinizi gerektirir.</div></div>';
  if(!toplam){
    h += '<div class="kart uyari"><b>Arşivde henüz onaylı içerik yok.</b>'
      + '<div class="not">Onayladığınız görsel ve videolar arşive yazıldıkça '
      + 'burada görünür. Boş olmasını dolu göstermiyorum.</div></div>';
  }
  for(const g of gruplar){
    const d = g.dosyalar || [];
    if(g.hata){
      h += '<div class="kart hata"><b>'+kacar(g.ad)+'</b><div class="not">'
        + kacar(g.hata)+'</div></div>'; continue;
    }
    if(!d.length) continue;
    h += '<div class="oda">'+kacar(g.ad)+' · '+sayi(d.length)+'</div><div class="galeri">';
    for(const f of d){
      const tip = String(f.tip || "");
      const yol = MEDYA_YOL(f.anahtar);
      const ad = f.anahtar.split("/").pop();
      h += '<button class="gkart" data-medya="'+kacar(f.anahtar)+'" data-tip="'+kacar(tip)+'">';
      if(tip.startsWith("image/")){
        h += '<img loading="lazy" src="'+kacar(yol)+'" alt="'+kacar(ad)+'">';
      } else if(tip.startsWith("video/")){
        h += '<span class="gikon">▶</span>';
      } else if(tip.startsWith("audio/")){
        h += '<span class="gikon">🔊</span>';
      } else {
        h += '<span class="gikon">📄</span>';
      }
      h += '<span class="gad">'+kacar(ad)+'</span>'
        + '<span class="gnot">'+(f.bayt != null ? boyut(f.bayt) : "")+'</span></button>';
    }
    h += '</div>';
  }
  return h;
}

function boyut(b){
  const n = Number(b); if(!Number.isFinite(n)) return "";
  if(n < 1024) return n + " B";
  if(n < 1024*1024) return (n/1024).toFixed(0) + " KB";
  return (n/1024/1024).toFixed(1) + " MB";
}

/* Dosyayi tam ekran ac: gorsel buyur, video oynar, ses calar, indirme baglantisi verir. */
function medyaAc(anahtar, tip){
  const yol = MEDYA_YOL(anahtar);
  const ad = anahtar.split("/").pop();
  let h = '<h2 style="margin:0 0 10px">'+kacar(ad)+'</h2>';
  if(String(tip).startsWith("image/")){
    h += '<img class="tamGorsel" src="'+kacar(yol)+'" alt="'+kacar(ad)+'">';
  } else if(String(tip).startsWith("video/")){
    /* playsinline: iPhone videoyu tam ekrana zorlamasin. */
    h += '<video class="tamGorsel" src="'+kacar(yol)+'" controls playsinline preload="metadata"></video>';
  } else if(String(tip).startsWith("audio/")){
    h += '<audio style="width:100%" src="'+kacar(yol)+'" controls preload="metadata"></audio>'
      + '<div class="not" style="margin-top:8px">Türkçe seslendirme. Telefonun sesini açın.</div>';
  } else {
    h += '<div class="not">Bu dosya türü önizlenemiyor; indirip açabilirsiniz.</div>';
  }
  h += '<a class="indirBtn" href="'+kacar(yol)+'?indir=1" download>Dosyayı indir</a>'
    + '<div class="not" style="margin-top:10px">Arşiv yolu: '+kacar(anahtar)+'</div>';
  $("#altIcerik").innerHTML = h;
  $("#perde").dataset.acik = "1"; $("#altsayfa").dataset.acik = "1";
}

/* Gorev sonucunu OKUNABILIR goster. Mehmet Bey 19.12'de ayrintili ve
   okunabilir bicim istedi: ic ice nesneler satir satir acilir. */
function gorevAc(id){
  const g = (VERI.ofis && VERI.ofis.gorevler || []).find((x) => x.id === id);
  if(!g){ return; }
  let h = '<h2 style="margin:0 0 4px">'+kacar(g.baslik || g.id)+'</h2>'
    + '<div class="not">'+kacar(g.personelAd || g.personel || "")+' · '+saat(g.tarih)+'</div>'
    + '<div class="sat" style="margin-top:10px"><span>Durum</span>'
    + rozet({durum: g.durum === "tamamlandi" ? "iyi" : g.durum === "hata" ? "kotu" : "bekle",
             yazi: g.durum})+'</div>';
  if(g.cikti != null){
    h += '<div class="oda">Sonuç</div>' + dallandir(g.cikti, 0);
  } else {
    h += '<div class="not" style="margin-top:10px">Bu görevin sonuç alanı boş. '
      + 'Boş sonucu tamamlanmış gibi göstermiyorum.</div>';
  }
  $("#altIcerik").innerHTML = h;
  $("#perde").dataset.acik = "1"; $("#altsayfa").dataset.acik = "1";
}

/* Ic ice nesneyi okunabilir satirlara acar. Derinlik siniri: sonsuz dongu olmasin. */
function dallandir(v, derinlik){
  if(derinlik > 4) return '<div class="not">…</div>';
  if(v === null || v === undefined) return '<div class="not">—</div>';
  if(typeof v !== "object"){
    return '<div class="dal">'+kacar(String(v))+'</div>';
  }
  if(Array.isArray(v)){
    if(!v.length) return '<div class="not">(boş)</div>';
    let h = "";
    for(const x of v.slice(0, 40)) h += dallandir(x, derinlik+1);
    if(v.length > 40) h += '<div class="not">… '+(v.length-40)+' kayıt daha</div>';
    return h;
  }
  let h = "";
  for(const [ad, deger] of Object.entries(v)){
    if(deger && typeof deger === "object"){
      h += '<div class="dalAd">'+kacar(ad)+'</div>'
        + '<div style="padding-left:10px">'+dallandir(deger, derinlik+1)+'</div>';
    } else {
      h += '<div class="sat"><span>'+kacar(ad)+'</span><b style="text-align:right;max-width:62%">'
        + kacar(String(deger))+'</b></div>';
    }
  }
  return h;
}

/* ---- ÇİZ ---- */
/* 3D ofis isteğe bağlıdır: yalnızca düğmeyle yüklenir, kapanınca çerçeve kaldırılır. */
let OFIS3D = null, OFIS3D_NOT = "İsteğe bağlı; açınca yaklaşık birkaç yüz KB indirilir.";
function ofis3dKapat(not){
  if(!OFIS3D) return;
  const o = OFIS3D; OFIS3D = null;
  clearTimeout(o.sure);
  try{ o.cerceve.contentWindow.ofis3dBirak && o.cerceve.contentWindow.ofis3dBirak(); }catch(e){}
  o.kutu.remove();
  if(not){ OFIS3D_NOT = not; const n = $("#ofis3dNot"); if(n) n.textContent = not; }
}
function ofis3dGonder(){
  if(!OFIS3D || !OFIS3D.hazir) return;
  const o = VERI.ofis || {};
  OFIS3D.cerceve.contentWindow.postMessage({ tip:"kadro",
    kisiler:ofisKisileri().map(k => ({ kod:k.kod, durum:k.durum })) }, location.origin);
  OFIS3D.bilgi.textContent = "Son veri: " + saat(o.guncellemeZamani) + (ofisDogrulanmadi(o) ? " (durumlar doğrulanmadı)" : "")
    + " · yeşil bugün kayıt, sarı eski, kırmızı sorun, halkasız doğrulanmadı";
}
function ofis3dAc(){
  if(OFIS3D) return;
  const t = document.createElement("canvas");
  const gl = t.getContext("webgl2") || t.getContext("webgl");
  if(!gl){
    OFIS3D_NOT = "Bu cihazda WebGL yok; 2D kat planı kullanılıyor.";
    $("#ofis3dNot").textContent = OFIS3D_NOT; return;
  }
  const x = gl.getExtension("WEBGL_lose_context"); if(x) x.loseContext();
  const kutu = document.createElement("div");
  kutu.style.cssText = "position:fixed;inset:0;z-index:30;display:flex;flex-direction:column;background:#fff;color:#111;padding-top:env(safe-area-inset-top)";
  const kapat = document.createElement("button");
  kapat.type = "button"; kapat.textContent = "✕ 2D ofise dön"; kapat.style.cssText = "padding:12px;font:inherit";
  kapat.onclick = () => ofis3dKapat();
  const bilgi = document.createElement("div"); bilgi.style.cssText = "font-size:11px;padding:4px 10px";
  const cerceve = document.createElement("iframe");
  cerceve.title = "3D ofis"; cerceve.src = "/uygulama/3d/cerceve"; cerceve.style.cssText = "flex:1;border:0;width:100%";
  kutu.append(kapat, bilgi, cerceve); document.body.append(kutu);
  OFIS3D = { kutu, cerceve, bilgi, hazir:false,
    sure:setTimeout(() => ofis3dKapat("3D sahne açılamadı; 2D görünüm kullanılıyor."), 20000) };
}
window.addEventListener("message", (e) => {
  if(!OFIS3D || e.origin !== location.origin || e.source !== OFIS3D.cerceve.contentWindow) return;
  const m = e.data || {};
  if(m.tip === "hazir"){ OFIS3D.hazir = true; clearTimeout(OFIS3D.sure); ofis3dGonder(); }
  else if(m.tip === "kisi") kisiAc(m.kod);
  else if(m.tip === "kayip") ofis3dKapat("3D bağlantısı kesildi; 2D görünüme dönüldü.");
  else if(m.tip === "hata" && !OFIS3D.hazir) ofis3dKapat("3D sahne açılamadı; 2D görünüm kullanılıyor.");
});

function ciz(){
  if(!VERI){ return; }
  const ciziciler = { ozet:ekranOzet, ofis:ekranOfis, gorevler:ekranGorevler,
                      pazaryeri:ekranPazaryeri, islem:ekranIslem, galeri:ekranGaleri,
                      sistem:ekranSistem, bekobot:ekranBekobot };
  $("#govde").innerHTML = (ciziciler[EKRAN] || ekranOzet)();
  const bbDugme = $("#bbAc"); if(bbDugme) bbDugme.hidden = EKRAN === "bekobot";
  ofis3dGonder();
  for(const d of document.querySelectorAll("#menu button")){
    d.setAttribute("aria-selected", String(d.dataset.ekran === EKRAN));
  }
}
document.addEventListener("submit", async (e) => {
  if(e.target.id !== "islemForm") return;
  e.preventDefault();
  const dugme = $("#iGonder"), sonuc = $("#iSonuc");
  dugme.disabled = true; dugme.textContent = "Gönderiliyor…";
  /* Tekrar gonderim korumasi: her gonderim icin TEK anahtar. */
  const anahtar = "mob-" + Date.now().toString(36) + "-"
    + Math.random().toString(36).slice(2, 10);
  try{
    const y = await fetch("/uygulama/islem", {
      method:"POST", credentials:"include", cache:"no-store",
      headers:{ "Content-Type":"application/json" },
      body: JSON.stringify({
        tur: $("#iTur").value, hedef: $("#iHedef").value,
        baslik: $("#iBaslik").value, aciklama: $("#iAciklama").value,
        oncelik: Number($("#iOncelik").value), istemciAnahtari: anahtar,
      }),
    });
    const v = await y.json().catch(()=>({}));
    if(y.ok && (v.yazildi || v.tekrar)){
      sonuc.className = "sonuc iyi";
      sonuc.textContent = v.tekrar
        ? "Bu işlem zaten alınmıştı (" + v.islemId + ")."
        : "İşlem kuyruğa alındı: " + v.islemId;
      $("#iBaslik").value = ""; $("#iAciklama").value = "";
      islemleriTazele();
    } else {
      sonuc.className = "sonuc kotu";
      sonuc.textContent = (v.hata || "İşlem alınamadı") +
        (v.gereken ? " (gereken yetki: " + v.gereken + ")" : "");
    }
  }catch(err){
    sonuc.className = "sonuc kotu"; sonuc.textContent = "Bağlantı hatası: " + err.message;
  }
  dugme.disabled = false; dugme.textContent = "İşlemi gönder";
});
document.addEventListener("click", (e) => {
  const sek = e.target.closest("#menu button");
  if(sek){
    EKRAN = sek.dataset.ekran; ciz(); window.scrollTo(0,0);
    if(EKRAN === "galeri" && !GALERI) galeriYukle();
    return;
  }
  if(e.target.closest("[data-bb-load]")){ bbYukle(false); return; }
  if(e.target.closest("[data-bb-next]")){ bbYukle(true); return; }
  const suz = e.target.closest("[data-suzgec]");
  if(suz){ GOREV_SUZGEC = suz.dataset.suzgec; ciz(); return; }
  if(e.target.closest("[data-ofis3d]")){ ofis3dAc(); return; }
  /* SVG icindeki data-kisi de calissin: closest SVG ogelerinde de gecerlidir. */
  const kisi = e.target.closest("[data-kisi]");
  if(kisi){ kisiAc(kisi.dataset.kisi); return; }
  /* Kat planinda odaya dokunma: o odanin personel listesine kaydir. */
  const oda = e.target.closest("[data-oda]");
  if(oda){
    const hedef = document.querySelector('[data-odaliste="' + oda.dataset.oda + '"]');
    if(hedef) hedef.scrollIntoView({ behavior:"smooth", block:"start" });
    return;
  }
  const medya = e.target.closest("[data-medya]");
  if(medya){ medyaAc(medya.dataset.medya, medya.dataset.tip || ""); return; }
  const gorev = e.target.closest("[data-gorev]");
  if(gorev){ gorevAc(gorev.dataset.gorev); return; }
  if(e.target.closest("#kapatDugme") || e.target.id === "perde"){ kisiKapat(); }
});

async function islemleriTazele(){
  try{
    const y = await fetch("/uygulama/islem", {credentials:"include", cache:"no-store"});
    if(!y.ok) return;
    const v = await y.json();
    ISLEM_IZIN = v.yapabilecekleriniz || [];
    ISLEM_KUYRUK = v.islemler || [];
    if(EKRAN === "islem") ciz();
  }catch(e){}
}

/* ---- VERİ ---- */
async function yukle(){
  try{
    const y = await fetch("/uygulama/veri", {credentials:"include", cache:"no-store"});
    if(y.status === 401 || y.status === 403){
      $("#govde").innerHTML = '<div class="kart hata"><b>Oturum doğrulanamadı.</b>'
        + '<div class="not">Cloudflare Access oturumu yok veya süresi dolmuş. '
        + 'Sayfayı yenileyip tekrar giriş yapın.</div></div>';
      return;
    }
    if(y.status === 503){
      const h = await y.json().catch(()=>({}));
      $("#govde").innerHTML = '<div class="kart hata"><b>Kimlik doğrulama kurulmadı.</b>'
        + '<div class="not">'+kacar(h.sebep || "")+'</div></div>';
      return;
    }
    if(!y.ok) throw new Error("HTTP " + y.status);
    VERI = await y.json();
    $("#kim").textContent = VERI.kullanici || "oturum açık";
    ciz();
    const p = await fetch("/uygulama/profil", {credentials:"include", cache:"no-store"});
    if(p.ok){
      PROFIL = await p.json();
      if(PROFIL && PROFIL.girisVar){
        const ad = PROFIL.unvan || PROFIL.ad || "";
        $("#kim").textContent = (VERI.kullanici || "oturum açık") + (ad ? " · " + ad : "");
      }
    }
    await islemleriTazele();
    if(EKRAN === "islem" || EKRAN === "pazaryeri") ciz();
  }catch(err){
    $("#govde").innerHTML = '<div class="kart hata"><b>Veri alınamadı.</b>'
      + '<div class="not">'+kacar(err.message)+'</div></div>';
  }
}
yukle();
document.addEventListener("visibilitychange", () => {
  if(document.visibilityState === "visible") yukle();
});
if("serviceWorker" in navigator){
  navigator.serviceWorker.register("/uygulama/sw.js").catch(()=>{});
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
const PWA_SW = `const SURUM="altunbas-mobil-v2";
/* Kabuk yollari da MUTLAK: "./" /uygulama adresinde site KOKUNU onbellege
   aliyordu, uygulamayi degil. */
const KABUK=["/uygulama/","/uygulama/manifest.webmanifest","/uygulama/simge-180.png","/uygulama/simge-192.png"];
self.addEventListener("install",e=>{e.waitUntil(caches.open(SURUM)
  .then(k=>Promise.all(KABUK.map(u=>k.add(u).catch(()=>{})))).then(()=>self.skipWaiting()))});
self.addEventListener("activate",e=>{e.waitUntil(caches.keys()
  .then(a=>Promise.all(a.filter(x=>x.startsWith("altunbas-mobil-")&&x!==SURUM).map(x=>caches.delete(x)))).then(()=>self.clients.claim()))});
self.addEventListener("fetch",e=>{
  const u=new URL(e.request.url);
  /* /veri ASLA onbellege alinmaz: sirket verisi tarayici onbelleginde durmaz.
     Cevrimdisiyken istek basarisiz olur ve uygulama "veri alinamadi" der. */
  if(e.request.method!=="GET"||u.origin!==self.location.origin||!KABUK.includes(u.pathname)||u.search) return;
  e.respondWith(fetch(e.request).then(y=>{
    if(y&&y.ok&&y.type==="basic"){const k=y.clone();caches.open(SURUM).then(c=>c.put(e.request,k)).catch(()=>{})}
    return y;
  }).catch(()=>caches.match(e.request)));
});`;

/* Galeriden sunulan önekler. MEDYA_IZINLI_ONEKLER'in ALT KÜMESİDİR:
   ürün fotoğrafları (2.885 dosya) galeriye konmaz, onlar üretim malzemesidir.
   Bu listeyi genişletmek Mehmet Bey'in onayını gerektirir. */
export const GALERI_ONEKLERI = [
  "onayli-reklamlar/gorsel/",
  "onayli-reklamlar/video/",
  "kurumsal/logolar/",
  "kurumsal/bekobot/",
  "kurumsal/tasarim-referanslari/",
  "raporlar/",
];
export const GALERI_ADLARI = {
  "onayli-reklamlar/gorsel/": "Onaylı görseller",
  "onayli-reklamlar/video/": "Onaylı videolar ve seslendirmeler",
  "kurumsal/logolar/": "Logolar",
  "kurumsal/bekobot/": "BekoBOT",
  "kurumsal/tasarim-referanslari/": "Tasarım referansları",
  "raporlar/": "Raporlar",
};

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

  if (yol === "buybox") {
    const h = {...basliklar, "cache-control":"private, no-store"};
    if (istek.method !== "GET") return Response.json({hata:"Salt okunur."},{status:405,headers:h});
    const k = await accessDogrula(istek,env);
    if (!k.gecerli) return Response.json({hata:"yetkisiz"},{status:k.kod,headers:h});
    const r = await rolBul(env,k.eposta);
    if (!yetkisiVar(r.rol,"buybox.oku")) return Response.json({hata:"yetki yok"},{status:403,headers:h});
    const cursor = u.searchParams.get("cursor");
    if (cursor && cursor.length>2048) return Response.json({hata:"Geçersiz sayfa."},{status:400,headers:h});
    try {
      return Response.json({...await mobilBuyboxOku(env,durumOku,{cursor,bildirimYetkisi:yetkisiVar(r.rol,"bildirim.oku")}),hb:await mobilHbOku(env)},{headers:h});
    } catch {
      return Response.json({hata:"Buybox kayıtları okunamadı."},{status:503,headers:h});
    }
  }

  /* Sepette365 katalog ÖZETİ (yalnız sayımlar, salt okunur). Aynı Access + rol kapısı. */
  if (yol === "katalog") {
    const h = {...basliklar, "cache-control":"private, no-store"};
    if (istek.method !== "GET") return Response.json({hata:"Salt okunur."},{status:405,headers:h});
    const k = await accessDogrula(istek,env);
    if (!k.gecerli) return Response.json({hata:"yetkisiz"},{status:k.kod,headers:h});
    const r = await rolBul(env,k.eposta);
    if (!yetkisiVar(r.rol,"buybox.oku")) return Response.json({hata:"yetki yok"},{status:403,headers:h});
    try { return Response.json(await sepette365Ozeti(env),{headers:h}); }
    catch { return Response.json({hata:"Katalog özeti okunamadı."},{status:503,headers:h}); }
  }

  /* Trendyol ilan fiyatı ve komisyonu: yalnız kayıtlı katalog okunur. */
  if (yol === "ilan") {
    const h = {...basliklar, "cache-control":"private, no-store"};
    if (istek.method !== "GET") return Response.json({hata:"Salt okunur."},{status:405,headers:h});
    const k = await accessDogrula(istek,env);
    if (!k.gecerli) return Response.json({hata:"yetkisiz"},{status:k.kod,headers:h});
    const r = await rolBul(env,k.eposta);
    if (!yetkisiVar(r.rol,"buybox.oku")) return Response.json({hata:"yetki yok"},{status:403,headers:h});
    const q = new URL(istek.url).searchParams;
    try {
      return Response.json(ilanAra(await env.DURUM.get("barkodBilgi","json"), q.get("ara"), {fiyat:q.get("fiyat")}),{headers:h});
    } catch { return Response.json({hata:"Katalog okunamadı."},{status:503,headers:h}); }
  }

  /* Mobil BekoBot: salt okunur, kural tabanli. Yalniz kayitli veriler. */
  if (yol === "bekobot") {
    const h = {...basliklar, "cache-control":"private, no-store"};
    if (istek.method !== "GET") return Response.json({hata:"Salt okunur."},{status:405,headers:h});
    const k = await accessDogrula(istek,env);
    if (!k.gecerli) return Response.json({hata:"yetkisiz"},{status:k.kod,headers:h});
    const r = await rolBul(env,k.eposta);
    if (!yetkisiVar(r.rol,"buybox.oku")) return Response.json({hata:"yetki yok"},{status:403,headers:h});
    const soru = new URL(istek.url).searchParams.get("soru");
    try {
      const ek = await mobilEkOku(env);
      if (!soru) return Response.json({oturum:oturumKarti(ek)},{headers:h});
      const [katalog, ozet, d, sepet, sepetUrunler] = await Promise.all([env.DURUM.get("barkodBilgi","json"), mobilOzetOku(env), durumOku(), sepette365Ozeti(env).catch(() => null), sepette365AdKaynagi(env).catch(() => [])]);
      const cevap = await bekobotCevapla(soru, {katalog, ek, ozet, sepet, sepetUrunler, durum:bbDurum(d)});
      return Response.json({...cevap, oturum:oturumKarti(ek)},{headers:h});
    } catch { return Response.json({hata:"BekoBot verisi okunamadı."},{status:503,headers:h}); }
  }

  /* ---- SATIS VE FINANS: yalniz kayitli ozet, GET. ---- */
  if (yol === "satis") {
    const h = {"Cache-Control":"no-store"};
    if (istek.method !== "GET") return Response.json({hata:"Bu uç yalnızca okur."},{status:405,headers:h});
    const k = await accessDogrula(istek, env);
    if (!k.gecerli) return Response.json({hata:"yetkisiz"},{status:k.kod,headers:h});
    const r = await rolBul(env,k.eposta);
    if (!yetkisiVar(r.rol,"finans.oku")) return Response.json({hata:"yetki yok"},{status:403,headers:h});
    try {
      const v = satisIstegi(await mobilEkOku(env), new URL(istek.url).searchParams);
      return Response.json(v,{status:v.hata?400:200,headers:h});
    } catch { return Response.json({hata:"Satış verisi okunamadı."},{status:503,headers:h}); }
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

  /* ---- GALERİ UCU: ÜRETİLEN İÇERİĞİN LİSTESİ ----
     19.12.2026'da eklendi. Mehmet Bey tasarım galerisini, Reels izlemeyi ve
     Türkçe seslendirme dinlemeyi telefondan istedi. Hepsi R2'deki nesnelere
     erişmeyi gerektiriyor; R2 herkese açık DEĞİLDİR ve öyle de kalacak.
     Çözüm: Access arkasında, SALT OKUNUR, önek beyaz listeli bir uç.
     Bu uç R2'ye YAZMAZ ve SİLMEZ — medya.js'te yazma ucu zaten yoktur. */
  if (yol === "galeri") {
    if (istek.method !== "GET") {
      return Response.json({ hata: "Bu uç yalnızca okur." }, { status: 405 });
    }
    const k = await accessDogrula(istek, env);
    if (!k.gecerli) {
      return Response.json({ hata: "yetkisiz", sebep: k.sebep }, { status: k.kod });
    }
    if (!env.MEDYA) {
      return Response.json({ hata: "R2 baglamasi yok", gruplar: [] },
                           { status: 503, headers: basliklar });
    }
    const istenenOnek = String(u.searchParams.get("onek") || "").trim();
    const gruplar = [];
    for (const onek of GALERI_ONEKLERI) {
      if (istenenOnek && onek !== istenenOnek) continue;
      try {
        const r = await medyaListe(env, { onek, adet: 200 });
        const dosyalar = (r.nesneler || r.objects || r.liste || []).map((o) => ({
          anahtar: o.anahtar || o.key,
          bayt: o.bayt ?? o.size ?? null,
          yuklenme: o.yuklenme || o.uploaded || null,
          tip: medyaTip(o.anahtar || o.key || ""),
        }));
        /* En yeni önce: üretilen içerik kronolojik okunur. */
        dosyalar.sort((a, b) => String(b.yuklenme || "").localeCompare(String(a.yuklenme || "")));
        gruplar.push({ onek, ad: GALERI_ADLARI[onek] || onek, adet: dosyalar.length, dosyalar });
      } catch (e) {
        gruplar.push({ onek, ad: GALERI_ADLARI[onek] || onek, hata: String(e && e.message || e).slice(0, 160), dosyalar: [] });
      }
    }
    return Response.json({
      gruplar,
      not: "R2 SALT OKUNUR. Bu uc yazmaz ve silmez. Dosyalar herkese acik DEGILDIR; "
         + "her istek Cloudflare Access girisi gerektirir.",
    }, { headers: basliklar });
  }

  /* ---- MEDYA AKIŞ UCU: GÖRSEL, VİDEO VE SES ----
     /uygulama/medya/<anahtar>. Access zorunlu. Yalnızca beyaz listedeki
     önekler. Range destekli: video ve ses telefonda ancak böyle oynar.
     İndirme için ?indir=1 — tarayıcı dosyayı kaydeder.
     DİKKAT: Bu uç R2'yi herkese AÇMAZ. r2.dev yoktur, imzalı genel bağlantı
     üretilmez, önbellek herkese açık değildir (private). */
  if (yol.startsWith("medya/")) {
    if (istek.method !== "GET" && istek.method !== "HEAD") {
      return Response.json({ hata: "Bu uç yalnızca okur." }, { status: 405 });
    }
    const k = await accessDogrula(istek, env);
    if (!k.gecerli) {
      return Response.json({ hata: "yetkisiz", sebep: k.sebep }, { status: k.kod });
    }
    if (!env.MEDYA) return Response.json({ hata: "R2 baglamasi yok" }, { status: 503 });

    let anahtar;
    try { anahtar = decodeURIComponent(yol.slice("medya/".length)); }
    catch { return Response.json({ hata: "anahtar cozulemedi" }, { status: 400 }); }

    /* Yol gezinmesi ve gizli dosya: medyaAnahtarDenetle zaten reddeder, ama
       burada da kesiyoruz ki hata mesajı R2'ye hiç gitmesin. */
    if (!anahtar || anahtar.includes("..") || anahtar.startsWith("/") || anahtar.length > 400) {
      return Response.json({ hata: "gecersiz anahtar" }, { status: 400 });
    }
    if (!GALERI_ONEKLERI.some((o) => anahtar.startsWith(o))) {
      return Response.json({
        hata: "Bu onek galeriden sunulmuyor",
        izinliOnekler: GALERI_ONEKLERI,
      }, { status: 403 });
    }

    const aralik = istek.headers.get("range");
    let nesne;
    try {
      if (aralik) {
        const m = /^bytes=(\d*)-(\d*)$/.exec(aralik.trim());
        if (!m) return new Response("Gecersiz Range", { status: 416 });
        const bas = m[1] === "" ? null : Number(m[1]);
        const son = m[2] === "" ? null : Number(m[2]);
        const secenek = bas === null
          ? { suffix: son }
          : { offset: bas, ...(son !== null ? { length: son - bas + 1 } : {}) };
        nesne = await env.MEDYA.get(anahtar, { range: secenek });
      } else {
        nesne = await env.MEDYA.get(anahtar);
      }
    } catch (e) {
      return Response.json({ hata: "R2 okunamadi", sebep: String(e && e.message || e).slice(0, 160) }, { status: 502 });
    }
    if (!nesne) return Response.json({ hata: "bulunamadi", anahtar }, { status: 404 });

    const ad = anahtar.split("/").pop() || "dosya";
    const h = new Headers({
      "content-type": medyaTip(anahtar),
      /* private: herkese acik onbellege ASLA girmez. */
      "cache-control": "private, max-age=3600",
      "x-content-type-options": "nosniff",
      "accept-ranges": "bytes",
      "content-disposition": (u.searchParams.get("indir") === "1" ? "attachment" : "inline")
        + `; filename="${ad.replace(/["\\]/g, "")}"`,
    });
    if (istek.method === "HEAD") {
      h.set("content-length", String(nesne.size ?? 0));
      return new Response(null, { status: 200, headers: h });
    }
    if (aralik && nesne.range) {
      const bas = nesne.range.offset ?? 0;
      const uzunluk = nesne.range.length ?? 0;
      h.set("content-length", String(uzunluk));
      h.set("content-range", `bytes ${bas}-${bas + uzunluk - 1}/${nesne.size}`);
      return new Response(nesne.body, { status: 206, headers: h });
    }
    h.set("content-length", String(nesne.size ?? 0));
    return new Response(nesne.body, { status: 200, headers: h });
  }

  /* ---- VERİ UCU: SALT OKUNUR, ACCESS ZORUNLU ---- */
  if (yol.startsWith("3d/")) {
    if (istek.method !== "GET") return Response.json({ hata: "Salt okunur." }, { status: 405, headers: basliklar });
    const k = await accessDogrula(istek, env);
    if (!k.gecerli) return Response.json({ hata: "yetkisiz" }, { status: k.kod, headers: basliklar });
    return ofis3dYaniti(yol.slice(3), basliklar);
  }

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
    const aktifHata = (d.hatalar && d.hatalar.aktif) ? d.hatalar.aktif.length : 0;

    /* ---- DURUM KODLARI (19.12.2026 DUZELTME) ----
       Eskiden d.trendyolDurum ve d.hbDurum okunuyordu. Bu alanlar KV'ye HIC
       YAZILMIYOR, yani undefined geliyordu; arayuzun rozeti tanimadigi degeri
       "sorun" sayiyordu. Aktif hata 0 iken ekranda "sorun" yazmasinin sebebi
       buydu. Artik durum GERCEK veriden turetiliyor: veri tazeligi + aktif hata.
       Canli her sayfa aciliista aga cikmaz; maliyet ve limit icin boyle. */
    const sonKontrol = d.sonKontrol || null;
    const yasDk = sonKontrol
      ? Math.floor((Date.now() - new Date(sonKontrol).getTime()) / 60000) : null;
    const tyDurum = aktifHata > 0 ? { durum: "kotu", yazi: aktifHata + " aktif hata" }
      : yasDk === null ? { durum: "notr", yazi: "kontrol yok" }
      : yasDk <= 10 ? { durum: "iyi", yazi: "bagli" }
      : yasDk <= 60 ? { durum: "bekle", yazi: yasDk + " dk gecikme" }
      : { durum: "kotu", yazi: "veri bayat" };

    const hbCanliVar = hbCanliYapilandirildi(env);
    const hbSitVar = hbYapilandirildi(env);

    return Response.json({
      kullanici: k.eposta,
      yetki: "SALT OKUNUR",
      sunucuZamani: new Date().toISOString(),
      bugunArsiv: bugunKarti(await mobilEkOku(env).catch(() => null)),
      bugun: {
        gun: b.gun, siparisAdedi: b.siparisAdedi, paketAdedi: b.paketAdedi,
        brutCiro: b.brutCiro, iptalTutari: b.iptalTutari,
        iadeTutari: b.iadeTutari, netSatis: b.netSatis
      },
      sistem: {
        aktifHata,
        cozulenHata: (d.hatalar && d.hatalar.cozulen) ? d.hatalar.cozulen.length : 0,
        kritikStok: d.stokAz ?? null,
        kargoyaVerilmemis: d.kargoyaVerilmemis ?? null,
        faturasiz: d.faturasiz ?? null,
        bekleyenSoru: d.cevapsizSoru ?? null,
        sonKontrol
      },
      /* CANLI VE SIT AYRI — karistirilmaz. */
      pazaryeri: {
        trendyol: {
          baglanti: tyDurum,
          urun: d.urunToplam ?? null, varyant: d.varyantToplam ?? null,
          ...buyboxOzeti(d.buyboxHarita, d.buyboxSonDilim?.toplamBarkod),
          acikIade: d.acikIade ?? null,
          sonKontrol
        },
        sepette365: await sepette365Ozeti(env).catch(() => null),
        /* 21.12.2026 — ARTIK OLCULEN DURUM.
           Onceki surum YALNIZCA Secret'larin varligina bakiyordu ve
           "yapilandirildi" yaziyordu; bu, canli baglantinin calistigini
           SOYLEMEZ. Trendyol'un yaninda olu duruyordu. Ayrica hbCanliIlan ve
           hbCanliDogrulananServis alanlarini KV'ye yazan hicbir sey yoktu.
           Artik zamanlayicidaki hbCanli isi 15 dakikada bir GERCEK bir GET
           yapiyor ve olcumu buraya yaziyor. Tazelik Trendyol ile ayni
           kurala tabi: 10 dk taze, 60 dk gecikmeli, otesi bayat. */
        hepsiburadaCanli: (() => {
          if (!hbCanliVar) {
            return { baglanti: { durum: "kotu", yazi: "yapilandirilmadi" },
                     ilan: null, dogrulananServis: null, sonKontrol: null,
                     not: "Canli kimlikler tanimli degil." };
          }
          const sk = d.hbCanliSonKontrol || null;
          const yas = sk ? Math.floor((Date.now() - new Date(sk).getTime()) / 60000) : null;
          const dur = d.hbCanliDurum || null;
          const baglanti =
            dur === "hata"      ? { durum: "kotu",  yazi: d.hbCanliHttp ? `HTTP ${d.hbCanliHttp}` : "hata" }
          : dur !== "ok"        ? { durum: "notr",  yazi: "yoklama bekleniyor" }
          : yas === null        ? { durum: "notr",  yazi: "kontrol yok" }
          : yas <= 20           ? { durum: "iyi",   yazi: `bagli · HTTP ${d.hbCanliHttp || 200}` }
          : yas <= 60           ? { durum: "bekle", yazi: `${yas} dk gecikme` }
                                : { durum: "kotu",  yazi: "veri bayat" };
          return {
            baglanti,
            ilan: d.hbCanliIlan ?? null,
            dogrulananServis: d.hbCanliDogrulananServis ?? null,
            sureMs: d.hbCanliSureMs ?? null,
            sonKontrol: sk,
            sonDeneme: d.hbCanliSonDeneme || null,
            not: d.hbCanliNot || "Canli magaza verisi.",
          };
        })(),
        hepsiburadaSit: {
          baglanti: hbSitVar ? { durum: "iyi", yazi: "yapilandirildi" }
                             : { durum: "notr", yazi: "yapilandirilmadi" },
          testOzeti: d.hbSitOzet ?? null
        }
      },
      kota: {
        kvYazma: d.kvYazma ?? null, kvSinir: 1000,
        r2Yuzde: d.r2Yuzde ?? null, medyaNesne: d.medyaNesne ?? null,
        butunluk: d.medyaButunluk === true ? { durum: "iyi", yazi: "dogrulandi" }
                : d.medyaButunluk === false ? { durum: "kotu", yazi: "uyusmuyor" }
                : { durum: "notr", yazi: "olculmedi" }
      },
      bildirimler: Array.isArray(d.bildirimler) ? d.bildirimler.slice(0, 8) : [],
      /* OFIS VE OTOMASYON: panel anlik goruntusu. Kopru gorevi yazmadiysa BOS
         gelir ve arayuz "henuz aktarilmadi" der. SAHTE PERSONEL DURUMU URETMEZ. */
      /* OFIS: kopruden gelir. Yoksa arayuz "henuz aktarilmadi" der.
         Bayatsa bayatUyarisi ile gelir ve arayuz ANLIK CALISMA gibi gostermez. */
      ofis: await mobilOzetOku(env),
      otomasyon: d.mobilOtomasyon || {},
      kapsam: "Trendyol kanali. Net kar hesaplanmaz: alis maliyeti, kargo ve reklam gideri sistemde yok.",
      not: "Musteri adi, telefonu ve adresi bu uctan DONMEZ."
    }, { headers: basliklar });
  }

  /* ---- İŞLEM UCU: GÖREV VERME VE İÇERİK ONAYI ----
     Mehmet Bey 19.12.2026 onayı. Veri köprüsünden AYRIDIR; köprüyü genel
     amaçlı yazma kapısına ÇEVİRMEZ. Access zorunlu, rol kontrolü SUNUCUDA,
     tekrar gönderim koruması ve denetim izi var. Ticari işlem türü YOKTUR. */
  if (yol === "islem") {
    const k = await accessDogrula(istek, env);
    if (!k.gecerli) {
      return Response.json({ hata: "yetkisiz", sebep: k.sebep },
        { status: k.kod, headers: basliklar });
    }
    const r = await rolBul(env, k.eposta);
    const profil = kullaniciProfili(r.rol, r.ad);
    const rolBilgisi = { rol: r.rol, yetkiler: profil.yetkiler || [] };

    if (istek.method === "GET") {
      const kuyruk = await kuyrukOku(env);
      return Response.json({
        ...kuyruk,
        yetkileriniz: rolBilgisi.yetkiler,
        yapabilecekleriniz: Object.entries(ISLEM_TURLERI)
          .filter(([, t]) => rolBilgisi.yetkiler.includes(t.yetki))
          .map(([kod, t]) => ({ kod, ad: t.ad })),
      }, { headers: basliklar });
    }
    if (istek.method !== "POST") {
      return Response.json({ hata: "Yalnızca GET ve POST." },
        { status: 405, headers: basliklar });
    }
    let govde = null;
    try { govde = await istek.json(); }
    catch { return Response.json({ hata: "gövde JSON olmalı" },
      { status: 400, headers: basliklar }); }

    const sonuc = await islemAl(env, { eposta: k.eposta }, rolBilgisi, govde);
    const kod = sonuc.kod || (sonuc.hata ? 400 : 200);
    delete sonuc.kod;
    return Response.json(sonuc, { status: kod, headers: basliklar });
  }

  return new Response("bulunamadı", { status: 404, headers: basliklar });
}
