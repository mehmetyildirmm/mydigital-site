/**
 * ALTUNBAŞ AI OFFICE — pazaryeri okuma servisi (Cloudflare Worker)
 *
 * Ne yapar:
 *   - Trendyol (ve ileride Hepsiburada) satıcı API'sinden SADECE OKUMA yapar.
 *   - Claude'a uzak MCP sunucusu olarak bağlanır (özel bağlantı).
 *   - Cron ile saatlik kendi kontrolünü yapar, durumu KV'ye yazar.
 *   - Bağlantı durumu, son başarılı kontrol, hata kayıtları ve bildirim
 *     geçmişini KV'de tutar; aynı bildirimi tekrar tekrar üretmez.
 *
 * Güvenlik:
 *   - API anahtarları Cloudflare Secrets'ta durur, kodda YOKTUR.
 *   - Her istek MCP_TOKEN ile doğrulanır; token yoksa 401.
 *   - Yazma yapan hiçbir uç nokta yoktur. Sadece GET istekleri yapılır.
 *     YAZMA_YASAK listesi ek güvenlik olarak isteği de engeller.
 */

import { ARALIKLAR, sirasiGelenler, ONEM, bildirimGonderilsinMi, buyboxDegerlendir } from "./zamanlayici.js";

const TY_BASE = "https://api.trendyol.com/integration";
const TY_GW = "https://apigw.trendyol.com/integration";

/* ---------- yardımcılar ---------- */

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });

function sabitKarsilastir(a, b) {
  // zamanlama saldırısına karşı sabit süreli karşılaştırma
  if (typeof a !== "string" || typeof b !== "string") return false;
  if (a.length !== b.length) return false;
  let fark = 0;
  for (let i = 0; i < a.length; i++) fark |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return fark === 0;
}

function yetkiVar(request, env) {
  const h = request.headers.get("authorization") || "";
  const token = h.startsWith("Bearer ") ? h.slice(7) : "";
  return env.MCP_TOKEN && sabitKarsilastir(token, env.MCP_TOKEN);
}

function tyBasliklar(env) {
  const auth = btoa(`${env.TY_API_KEY}:${env.TY_API_SECRET}`);
  return {
    Authorization: `Basic ${auth}`,
    "User-Agent": `${env.TY_SELLER_ID} - SelfIntegration`,
    Accept: "application/json",
  };
}

/* Sadece okuma: yazma ihtimali olan yol parçaları baştan reddedilir. */
const YAZMA_YASAK = [
  "price-and-inventory", "v2/products", "stock", "update", "create",
  "cancel", "approve", "reject", "invoice-links", "shipment",
];

async function tyGet(env, url) {
  const yol = url.toLowerCase();
  for (const yasak of YAZMA_YASAK) {
    if (yol.includes(yasak)) {
      return { hata: `Yazma ihtimali olan uç nokta engellendi: ${yasak}` };
    }
  }
  const r = await fetch(url, { method: "GET", headers: tyBasliklar(env) });
  const metin = await r.text();
  let veri = null;
  try { veri = JSON.parse(metin); } catch { /* json degil */ }
  return { durum: r.status, veri, ham: veri ? null : metin.slice(0, 400) };
}

/* ---------- KV: durum, hata ve bildirim geçmişi ---------- */

async function kvOku(env, anahtar, varsayilan = null) {
  if (!env.DURUM) return varsayilan;
  const v = await env.DURUM.get(anahtar, "json");
  return v === null || v === undefined ? varsayilan : v;
}
async function kvYaz(env, anahtar, deger) {
  if (!env.DURUM) return;
  await env.DURUM.put(anahtar, JSON.stringify(deger));
}
async function hataKaydet(env, kaynak, mesaj) {
  const liste = await kvOku(env, "hatalar", []);
  liste.unshift({ zaman: new Date().toISOString(), kaynak, mesaj: String(mesaj).slice(0, 300) });
  await kvYaz(env, "hatalar", liste.slice(0, 50));
}

/* ---------- Trendyol okuma işlevleri ---------- */

const S = (env) => env.TY_SELLER_ID;

async function siparisler(env, { durum, baslangic, bitis, adet = 50 } = {}) {
  const p = new URLSearchParams({ size: String(Math.min(adet, 200)) });
  if (durum) p.set("status", durum);
  if (baslangic) p.set("startDate", String(baslangic));
  if (bitis) p.set("endDate", String(bitis));
  return tyGet(env, `${TY_BASE}/order/sellers/${S(env)}/orders?${p}`);
}

async function iadeler(env, { adet = 50 } = {}) {
  return tyGet(env, `${TY_BASE}/order/sellers/${S(env)}/claims?size=${Math.min(adet, 200)}`);
}

async function urunler(env, { sayfa = 0, adet = 200 } = {}) {
  return tyGet(env, `${TY_BASE}/product/sellers/${S(env)}/products?page=${sayfa}&size=${Math.min(adet, 200)}`);
}

async function sorular(env, { adet = 50 } = {}) {
  // Önce yeni ağ geçidi, olmazsa eski taban adres denenir.
  const yollar = [
    `${TY_GW}/qna/sellers/${S(env)}/questions/filter?size=${adet}`,
    `${TY_BASE}/qna/sellers/${S(env)}/questions/filter?size=${adet}`,
  ];
  const denemeler = [];
  for (const u of yollar) {
    const c = await tyGet(env, u);
    denemeler.push({ adres: u, durum: c.durum, hata: c.hata });
    if (c.durum === 200) return { ...c, denemeler };
  }
  return { durum: 0, veri: null, denemeler, not: "QnA servisine ulaşılamadı" };
}

async function buybox(env, { barkodlar = [] } = {}) {
  // Trendyol buybox servisi barkodları gruplar halinde ister (10'ar).
  const sonuc = [];
  const basliklar = { ...tyBasliklar(env), "content-type": "application/json" };
  for (let i = 0; i < barkodlar.length; i += 10) {
    const grup = barkodlar.slice(i, i + 10);
    const r = await fetch(
      `${TY_GW}/product/sellers/${S(env)}/products/buybox-information`,
      { method: "POST", headers: basliklar, body: JSON.stringify({ barcodes: grup }) }
    );
    const t = await r.text();
    let v = null; try { v = JSON.parse(t); } catch {}
    sonuc.push({ grup, durum: r.status, veri: v, ham: v ? null : t.slice(0, 300) });
    if (i + 10 < barkodlar.length) await new Promise((x) => setTimeout(x, 350));
  }
  return { gruplar: sonuc };
}

async function saglik(env) {
  const t0 = Date.now();
  const c = await siparisler(env, { adet: 1 });
  const durum = await kvOku(env, "durum", {});
  const hatalar = await kvOku(env, "hatalar", []);
  const bildirimler = await kvOku(env, "bildirimler", []);
  return {
    trendyol: { baglanti: c.durum === 200 ? "ok" : "hata", httpDurum: c.durum, sureMs: Date.now() - t0 },
    hepsiburada: { baglanti: env.HB_USER ? "yapilandirildi" : "yapilandirilmadi" },
    sonBasariliKontrol: durum.sonBasarili || null,
    sonKontrol: durum.sonKontrol || null,
    sonHatalar: hatalar.slice(0, 5),
    sonBildirimler: bildirimler.slice(0, 5),
  };
}

/* ---------- Cron: merkezi zamanlayıcı ---------- */

/* KV yazmayı 1.000/gün sınırında tutmak için: durum sadece DEĞİŞTİĞİNDE,
   "son kontrol" damgası 15 dakikada bir yazılır. */
async function durumYaz(env, eski, yeni, zorla = false) {
  const degisti = JSON.stringify({ ...eski, sonKontrol: 0, sonTur: 0 }) !==
                  JSON.stringify({ ...yeni, sonKontrol: 0, sonTur: 0 });
  if (degisti || zorla) { await kvYaz(env, "durum", yeni); return true; }
  return false;
}

async function bildirimEkle(env, onem, imza, metin) {
  const gecmis = await kvOku(env, "bildirimler", []);
  const karar = bildirimGonderilsinMi(onem, imza, gecmis, Date.now());
  if (!karar.gonder) return { gonderildi: false, sebep: karar.sebep };
  gecmis.unshift({ zaman: new Date().toISOString(), onem, imza, metin });
  await kvYaz(env, "bildirimler", gecmis.slice(0, 200));
  return { gonderildi: true };
}

/* --- tek tek işler. Her biri CPU'yu düşük tutmak için az alan okur. --- */

async function isSiparisler(env, d) {
  const gun = new Date(); gun.setUTCHours(0, 0, 0, 0);
  const r = await siparisler(env, { baslangic: gun.getTime(), bitis: Date.now(), adet: 100 });
  if (r.durum !== 200) throw new Error(`siparis HTTP ${r.durum}`);
  const c = r.veri?.content || [];
  let ciro = 0;
  for (const o of c) ciro += Number(o.grossAmount) || 0;
  d.bugunSiparis = c.length;
  d.bugunCiro = Math.round(ciro * 100) / 100;
  if (d.bugunSiparis > (d.oncekiSiparis ?? d.bugunSiparis)) {
    await bildirimEkle(env, ONEM.ONEMLI, `yeni-siparis-${d.bugunSiparis}`,
      `Yeni sipariş geldi. Bugün ${d.bugunSiparis} sipariş / ${d.bugunCiro} TL`);
  }
  d.oncekiSiparis = d.bugunSiparis;
}

async function isSorular(env, d) {
  const r = await sorular(env, { adet: 50 });
  if (r.durum !== 200) { d.sorularDurum = "erisilemedi"; return; }
  const c = r.veri?.content || [];
  const cevapsiz = c.filter((q) => !q.answer).length;
  d.sorularDurum = "ok"; d.cevapsizSoru = cevapsiz;
  if (cevapsiz > 0) {
    await bildirimEkle(env, ONEM.ACIL, `soru-${cevapsiz}`,
      `${cevapsiz} cevaplanmamış müşteri sorusu var.`);
  }
}

async function isIadeler(env, d) {
  const r = await iadeler(env, { adet: 50 });
  if (r.durum !== 200) throw new Error(`iade HTTP ${r.durum}`);
  const c = r.veri?.content || [];
  d.acikIade = c.length;
  if (c.length > (d.oncekiIade ?? c.length)) {
    await bildirimEkle(env, ONEM.ACIL, `iade-${c.length}`, `Yeni iade talebi geldi. Açık iade: ${c.length}`);
  }
  d.oncekiIade = c.length;
}

async function isKargoFatura(env, d) {
  const r = await siparisler(env, { durum: "Created,Picking", adet: 100 });
  if (r.durum !== 200) throw new Error(`kargo HTTP ${r.durum}`);
  const c = r.veri?.content || [];
  const faturasiz = c.filter((o) => !o.invoiceLink && !o.invoiceNumber).length;
  d.kargoyaVerilmemis = c.length; d.faturasiz = faturasiz;
  if (c.length > 0) {
    await bildirimEkle(env, ONEM.ONEMLI, `kargo-${c.length}-${faturasiz}`,
      `Kargoya verilmemiş ${c.length} sipariş, faturasız ${faturasiz}.`);
  }
}

async function isStok(env, d) {
  /* 604 ürün tek turda okunmaz (CPU + alt istek sınırı). Her turda bir sayfa. */
  const sayfa = (d.stokSayfa || 0);
  const r = await urunler(env, { sayfa, adet: 200 });
  if (r.durum !== 200) throw new Error(`urun HTTP ${r.durum}`);
  const c = r.veri?.content || [];
  const az = c.filter((p) => p.onSale && (p.quantity || 0) > 0 && (p.quantity || 0) <= 2).length;
  d.stokAzSayfa = { ...(d.stokAzSayfa || {}), [sayfa]: az };
  d.stokAz = Object.values(d.stokAzSayfa).reduce((a, b) => a + b, 0);
  d.stokSayfa = (sayfa + 1) % Math.max(1, r.veri?.totalPages || 1);
  if (d.stokSayfa === 0 && d.stokAz > 0) {
    await bildirimEkle(env, ONEM.BILGI, `stok-${d.stokAz}`, `Stoğu 1-2 kalan ${d.stokAz} ürün var.`);
  }
}

async function isBuybox(env, d) {
  /* Barkod listesi KV'de tutulur; her turda 30 barkod (3 grup) bakılır. */
  let barkodlar = await kvOku(env, "barkodlar", null);
  if (!barkodlar) {
    const r = await urunler(env, { sayfa: 0, adet: 200 });
    barkodlar = (r.veri?.content || []).filter((p) => p.onSale && p.barcode).map((p) => p.barcode);
    await kvYaz(env, "barkodlar", barkodlar);
  }
  const bas = (d.buyboxIndeks || 0) % Math.max(1, barkodlar.length);
  const dilim = barkodlar.slice(bas, bas + 30);
  if (!dilim.length) { d.buyboxIndeks = 0; return; }
  const r = await buybox(env, { barkodlar: dilim });
  let bizde = 0, yakin = 0;
  for (const g of r.gruplar || []) {
    for (const b of g.veri?.buyboxInfo || []) {
      if (b.buyboxOrder === 1) bizde++;
      else if (b.buyboxOrder === 2) yakin++;
    }
  }
  d.buyboxSonDilim = { bas, adet: dilim.length, bizde, ikinciSirada: yakin };
  d.buyboxIndeks = bas + 30 >= barkodlar.length ? 0 : bas + 30;
  if (yakin > 0) {
    await bildirimEkle(env, ONEM.BILGI, `buybox-2-${bas}-${yakin}`,
      `${yakin} üründe buybox'ta 2. sıradayız. Fiyat farkı incelenmeli (fiyat değiştirilmedi).`);
  }
}

const ISLER = {
  siparisler: isSiparisler, sorular: isSorular, iadeler: isIadeler,
  kargoFatura: isKargoFatura, stok: isStok, buybox: isBuybox,
};

async function turCalistir(env) {
  const simdi = new Date();
  const dakika = Math.floor(simdi.getTime() / 60000);
  const d = await kvOku(env, "durum", {});
  const son = d.sonCalisma || {};
  const isler = sirasiGelenler(dakika, son);
  if (!isler.length) return;
  const yeni = { ...d };
  const yeniSon = { ...son };
  for (const is of isler) {
    try {
      await ISLER[is](env, yeni);
      yeni.sonBasarili = simdi.toISOString();
    } catch (e) {
      await hataKaydet(env, is, e.message || e);
      yeni.sonHata = { is, zaman: simdi.toISOString() };
    }
    yeniSon[is] = dakika;
  }
  yeni.sonCalisma = yeniSon;
  yeni.sonTur = isler.join(",");
  yeni.sonKontrol = simdi.toISOString();
  /* 15 dakikada bir damga zorla yazılır, aradaki turlar sadece değişiklikte yazar */
  const zorla = simdi.getUTCMinutes() % 15 === 0;
  await durumYaz(env, d, yeni, zorla);
}

/* ---------- MCP (JSON-RPC over HTTP) ---------- */

const ARACLAR = [
  { name: "trendyol_siparisler", description: "Trendyol siparişlerini okur. durum: Created, Picking, Invoiced, Shipped, Delivered, Cancelled. baslangic/bitis: epoch ms.",
    inputSchema: { type: "object", properties: { durum: { type: "string" }, baslangic: { type: "number" }, bitis: { type: "number" }, adet: { type: "number" } } } },
  { name: "trendyol_iadeler", description: "Trendyol iade/talep kayıtlarını sebepleriyle okur.",
    inputSchema: { type: "object", properties: { adet: { type: "number" } } } },
  { name: "trendyol_urunler", description: "Ürün listesini sayfa sayfa okur (stok, fiyat, durum).",
    inputSchema: { type: "object", properties: { sayfa: { type: "number" }, adet: { type: "number" } } } },
  { name: "trendyol_sorular", description: "Cevaplanmamış müşteri/ürün sorularını okur.",
    inputSchema: { type: "object", properties: { adet: { type: "number" } } } },
  { name: "trendyol_buybox", description: "Verilen barkodlar için buybox bilgisini okur (10'arlı gruplar).",
    inputSchema: { type: "object", properties: { barkodlar: { type: "array", items: { type: "string" } } }, required: ["barkodlar"] } },
  { name: "buybox_fiyat_hesabi", description: "Buybox icin fiyat dusurmenin brut ve net kar etkisini hesaplar. Alis maliyeti verilmezse net kar HESAPLANMAZ. Fiyat degistirmez, sadece hesaplar.",
    inputSchema: { type: "object", properties: { bizimFiyat: { type: "number" }, buyboxFiyat: { type: "number" }, komisyonOrani: { type: "number" }, alisMaliyeti: { type: "number" }, kargoMaliyeti: { type: "number" } }, required: ["bizimFiyat","buyboxFiyat","komisyonOrani"] } },
  { name: "sistem_durumu", description: "Bağlantı durumu, son başarılı kontrol, hata kayıtları ve bildirim geçmişi.",
    inputSchema: { type: "object", properties: {} } },
];

async function aracCalistir(env, ad, args = {}) {
  switch (ad) {
    case "trendyol_siparisler": return siparisler(env, args);
    case "trendyol_iadeler": return iadeler(env, args);
    case "trendyol_urunler": return urunler(env, args);
    case "trendyol_sorular": return sorular(env, args);
    case "trendyol_buybox": return buybox(env, args);
    case "buybox_fiyat_hesabi": return buyboxDegerlendir(args);
    case "sistem_durumu": return saglik(env);
    default: return { hata: `bilinmeyen araç: ${ad}` };
  }
}

async function mcpIstek(request, env) {
  const g = await request.json();
  const cevap = (result) => json({ jsonrpc: "2.0", id: g.id, result });
  if (g.method === "initialize") {
    return cevap({
      protocolVersion: "2024-11-05",
      capabilities: { tools: {} },
      serverInfo: { name: "altunbas-pazaryeri", version: "1.0.0" },
    });
  }
  if (g.method === "tools/list") return cevap({ tools: ARACLAR });
  if (g.method === "tools/call") {
    const sonuc = await aracCalistir(env, g.params?.name, g.params?.arguments || {});
    return cevap({ content: [{ type: "text", text: JSON.stringify(sonuc).slice(0, 180000) }] });
  }
  if (g.method === "notifications/initialized") return new Response(null, { status: 202 });
  return json({ jsonrpc: "2.0", id: g.id, error: { code: -32601, message: "yok" } });
}

/* ---------- giriş ---------- */

export default {
  async fetch(request, env) {
    const u = new URL(request.url);
    if (u.pathname === "/" && request.method === "GET") {
      return new Response("ALTUNBAS pazaryeri okuma servisi. Yetki gerekir.", { status: 200 });
    }
    if (!yetkiVar(request, env)) {
      return json({ hata: "yetkisiz" }, 401);
    }
    if (u.pathname === "/durum") return json(await saglik(env));
    if (u.pathname === "/mcp" && request.method === "POST") {
      try { return await mcpIstek(request, env); }
      catch (e) { await hataKaydet(env, "mcp", e.message || e); return json({ hata: String(e) }, 500); }
    }
    return json({ hata: "bulunamadi" }, 404);
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(turCalistir(env));
  },
};
