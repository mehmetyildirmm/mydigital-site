import test from "node:test";
import assert from "node:assert/strict";
import { ANAHTAR, SINIR, sepette365Adimi, sepette365Ozeti, bloklariAyristir, zarfDenetle, birlestir, ceyizGrubu, STOK_ETIKETI } from "../src/sepette365.js";
import { uygulamaIstegi } from "../src/uygulama.js";
import { urun, xml } from "./sepette365-ornek.mjs";

const ADRES = "https://example.invalid/gizli-adres?anahtar=SIR";
function ortam() {
  const m = new Map(), yazim = [];
  const env = { SEPETTE365_XML_URL: ADRES, DURUM: {
    async get(k, t) { const v = m.get(k); return v ? (t === "json" ? JSON.parse(v.v) : v.v) : null; },
    async getWithMetadata(k) { const v = m.get(k); return { value: v ? v.v.slice().buffer : null, metadata: v?.meta ?? null }; },
    async put(k, v, o) { yazim.push(k); m.set(k, { v, meta: o?.metadata }); },
  } };
  return { env, m, yazim };
}
const yanit = (govde, ek = {}) => async () => new Response(govde, { status: 200, ...ek });
async function tur(env, govde, simdi, ek) {
  const adimlar = [];
  for (let i = 0; i < 100; i++) {
    const r = await sepette365Adimi(env, { getir: yanit(govde, ek), simdi: simdi + i * 60000 });
    adimlar.push(r);
    if (["bitti", "hata", "degismedi", "bekle", "kapali"].includes(r.adim)) return adimlar;
  }
  throw new Error("bitmedi");
}
const T = Date.parse("2026-12-24T00:00:00Z"), SAAT = 3600e3;

test("alanlar, aktif/adet ayrimi, fiyat ayri; indirim alanlari tasinmaz", () => {
  const s = bloklariAyristir(xml([urun(1), urun(2, { quantity: 0 }), urun(3, { active: 0 }),
    urun(4, { active: 0, quantity: 0 }), urun(5, { price: "1.234,50", quantity: "x" })]));
  const { sayim } = birlestir(s, null);
  assert.deepEqual(sayim, { urun: 5, kaynakStoklu: 1, kaynakStokluFiyatsiz: 0, aktifStoksuz: 1, aktifStokBilinmiyor: 1, pasif: 2, pasifStoklu: 1, fiyatsiz: 1, barkodsuz: 0, cakisanBarkod: 0 });
  assert.equal(s[0].length, 12);
  assert.equal(s[0][0], "S1");
  assert.equal(s[0][6], 15050);
  assert.doesNotMatch(JSON.stringify(s), /200\.00|20000|999/);
});

test("barkod cakismasi isaretlenir, id cakismasi reddedilir", () => {
  const k = birlestir(bloklariAyristir(xml([urun(1, { barcode: "7" }), urun(2, { barcode: "7" })])), null);
  assert.deepEqual(k.cakisanBarkodlar, ["7"]);
  assert.throws(() => birlestir(bloklariAyristir(xml([urun(1), urun(1)])), null), /id-cakismasi/);
});

test("HTML ve betik temizlenir, yalniz https adres kalir, varlik genisletilmez", () => {
  const [s] = bloklariAyristir(xml([urun(1, { name: "A &lt;script&gt;alert(1)&lt;/script&gt; &lt;b&gt;B&lt;/b&gt; &xxe;", url: "javascript:alert(1)" })]));
  assert.equal(s[3], "A B &xxe;");
  assert.equal(s[10], null);
});

test("bos, HTML sayfasi, DTD ve yarim dosya reddedilir", () => {
  const b = (s) => new TextEncoder().encode(s), tam = xml([urun(1)]);
  assert.throws(() => zarfDenetle(b("")), /bos/);
  assert.throws(() => zarfDenetle(b("<html>giris</html>")), /kok-yok/);
  assert.throws(() => zarfDenetle(b('<!DOCTYPE x [<!ENTITY xxe SYSTEM "file:///etc/passwd">]>' + tam)), /dtd-yasak/);
  assert.throws(() => zarfDenetle(b(tam.slice(0, -40))), /yarim-dosya/);
});

test("Secret yoksa istek ve yazma yok", async () => {
  const { env, yazim } = ortam();
  delete env.SEPETTE365_XML_URL;
  const r = await sepette365Adimi(env, { getir: () => assert.fail("istek atildi") });
  assert.equal(r.adim, "kapali");
  assert.equal(yazim.length, 0);
});

test("dilimli tur tam sonucu verir; degismeyen kaynak katalogu yeniden yazmaz", async () => {
  const { env, yazim, m } = ortam();
  const govde = xml(Array.from({ length: 400 }, (_, i) => urun(i, { aciklama: "ğ".repeat(1500) })));
  const ilk = await tur(env, govde, T);
  assert.ok(ilk.filter((a) => a.adim === "dilim").length > 3);
  assert.equal(ilk.at(-1).sayim.urun, 400);
  assert.equal((await tur(env, govde, T + SAAT)).at(-1).adim, "bekle");
  const ikinci = await tur(env, govde, T + 7 * SAAT);
  assert.equal(ikinci.at(-1).degisti, false);
  assert.equal(yazim.filter((k) => k === ANAHTAR.katalog).length, 1);
  assert.ok(m.has(ANAHTAR.katalog));
});

test("ayni ETag yalniz damga yazar", async () => {
  const { env, yazim } = ortam();
  const ek = { headers: { etag: '"v1"' } };
  await tur(env, xml([urun(1)]), T, ek);
  const once = yazim.length;
  assert.equal((await tur(env, xml([urun(1)]), T + 7 * SAAT, ek)).at(-1).adim, "degismedi");
  assert.equal(yazim.length, once + 2); /* indirme öncesi iz + damga */
});

test("bozuk veya ani kuculen kaynak eski katalogu korur; adres sizmaz; tazelik", async () => {
  const { env, m } = ortam();
  await tur(env, xml(Array.from({ length: 10 }, (_, i) => urun(i))), T);
  const eski = m.get(ANAHTAR.katalog).v;
  assert.equal((await tur(env, xml([urun(1)]), T + 7 * SAAT)).at(-1).hata, "supheli-dusus");
  assert.equal((await tur(env, "<products><product><id>1</id>", T + 14 * SAAT)).at(-1).hata, "yarim-dosya");
  const r = await sepette365Adimi(env, { getir: async () => { throw new Error(ADRES); }, simdi: T + 21 * SAAT });
  assert.equal(r.hata, "kaynak-okunamadi");
  assert.equal(m.get(ANAHTAR.katalog).v, eski);
  assert.doesNotMatch(m.get(ANAHTAR.durum).v + JSON.stringify(r), /SIR|example\.invalid\/gizli/);
  const o = await sepette365Ozeti(env, T + 21 * SAAT);
  assert.deepEqual([o.bagli, o.bayat, o.hata, o.sayim.urun], [true, true, "kaynak-okunamadi", 10]);
});

test("mobil ucu kimliksiz istekte katalog vermez", async () => {
  const { env } = ortam();
  await tur(env, xml([urun(1)]), T);
  const r = await uygulamaIstegi(new Request("https://x.invalid/uygulama/katalog"), env, async () => ({}));
  assert.ok(r.status >= 400);
  assert.doesNotMatch(await r.text(), /sayim/);
});

test("ceyiz: grup yalniz kategoriden, aksesuar disarida, addan tahmin yok", () => {
  const beklenen = { "Beyaz Eşya > Buzdolabı": "buzdolabi", "ÇAMAŞIR MAKİNESİ": "camasirMakinesi",
    "Kurutmalı Çamaşır Makinesi": "camasirMakinesi", "Çamaşır Kurutma Makinesi": "camasirMakinesi",
    "Kurutma Makinesi": "kurutmaMakinesi", "Bulaşık Makinesi": "bulasikMakinesi", "Ankastre Fırın": "pisirme",
    "Mikrodalga Fırın": "kucukEvAletleri", "Türk Kahvesi Makinesi": "kucukEvAletleri", "Ütü": "kucukEvAletleri",
    "Televizyon": "televizyon", "Dikey Süpürge": "supurge", "Buzdolabı Aksesuarları": null,
    "Bulaşık Deterjanı": null, "Klima": null, "Su Sebili": null, "": null };
  for (const [k, g] of Object.entries(beklenen)) assert.equal(ceyizGrubu(k), g, k);
  const c = birlestir(bloklariAyristir(xml([urun(1, { category: "Buzdolabı", productCode: "B-1" }),
    urun(2, { category: "Buzdolabı", productCode: "b-1", quantity: 0 }), urun(3, { category: "Buzdolabı", productCode: "" }),
    urun(4, { category: "Klima", name: "Buzdolabı kokulu klima" }), urun(5, { category: "" })])), null).ceyiz;
  assert.deepEqual(c.gruplar.buzdolabi, { urun: 3, kaynakStoklu: 2, kaynakStokluFiyatsiz: 0, model: 1, modelsiz: 1 });
  assert.deepEqual([c.kategorisiz, c.kapsamDisi, c.kapsamDisiKategoriler], [1, 1, [{ ad: "Klima", urun: 1 }]]);
  assert.equal(c.kural, "oneri-onay-bekliyor");
});

test("satir ve alan eksikligi: kimlik/aktif yoksa tur reddedilir; diger eksikler sayilir", () => {
  assert.throws(() => bloklariAyristir(xml([urun(1, { id: "" })])), /urun-id/);
  assert.throws(() => bloklariAyristir(xml([urun(1, { active: "" })])), /aktif-alani/);
  assert.throws(() => birlestir(bloklariAyristir(xml([])), null), /urun-yok/);
  const { sayim } = birlestir(bloklariAyristir(xml([urun(1, { barcode: "" }), urun(2, { barcode: "" }),
    urun(3, { price: "" }), urun(4, { currency: "" }), urun(5, { quantity: "" })])), null);
  assert.deepEqual([sayim.barkodsuz, sayim.cakisanBarkod, sayim.fiyatsiz, sayim.aktifStokBilinmiyor], [2, 0, 2, 1]);
});

test("XML yoksa bagli degil; eskiyen katalog bayat; kaynak stogu fiziksel stok degil", async () => {
  const { env, m } = ortam();
  const r = await sepette365Adimi(env, { getir: async () => new Response("", { status: 404 }), simdi: T });
  assert.equal(r.hata, "http-404");
  assert.equal(m.has(ANAHTAR.katalog), false);
  assert.equal((await sepette365Ozeti(env, T)).bagli, false);
  await tur(env, xml([urun(1)]), T + 7 * SAAT);
  const o = await sepette365Ozeti(env, T + 8 * SAAT);
  assert.deepEqual([o.bayat, o.fizikselMagazaStogu, o.stokTuru, o.stokEtiketi], [false, false, "kaynak-xml", STOK_ETIKETI]);
  assert.match(o.stokEtiketi, /fiziksel mağaza stoğu DEĞİLDİR/);
  assert.equal((await sepette365Ozeti(env, T + 30 * SAAT)).bayat, true);
});

test("ceyiz setleri ayri grup; '3 Parça' dislanmaz; fiyatsiz stok satisa hazir sayilmaz", () => {
  for (const k of ["Çeyiz Setleri", "3 Parça Çeyiz Seti", "Beyaz Eşya > Çeyiz Setleri", "Buzdolabı + Bulaşık Çeyiz Paketi"])
    assert.equal(ceyizGrubu(k), "ceyizSetleri", k);
  for (const k of ["Çeyiz Seti Aksesuarları", "Süpürge Yedek Parça", "Süpürge Parçaları"]) assert.equal(ceyizGrubu(k), null, k);
  const k = birlestir(bloklariAyristir(xml([urun(1, { category: "Çeyiz Setleri", price: "" }),
    urun(2, { category: "Çeyiz Setleri", currency: "USD" }), urun(3, { category: "Buzdolabı" })])), null);
  assert.deepEqual([k.ceyiz.gruplar.ceyizSetleri.urun, k.ceyiz.gruplar.ceyizSetleri.kaynakStoklu,
    k.ceyiz.gruplar.ceyizSetleri.kaynakStokluFiyatsiz, k.ceyiz.gruplar.buzdolabi.urun], [2, 2, 2, 1]);
  assert.deepEqual([k.sayim.kaynakStoklu, k.sayim.kaynakStokluFiyatsiz, "satista" in k.sayim], [3, 2, false]);
});

test("indirme yarida kesilirse her dakika yeniden indirilmez; ozet tam katalogu okumaz", async () => {
  const { env, m } = ortam(); let istek = 0;
  const kesik = async () => { istek++; throw new Error("kesildi " + ADRES); };
  await sepette365Adimi(env, { getir: kesik, simdi: T });
  await sepette365Adimi(env, { getir: kesik, simdi: T + 60000 });
  assert.equal(istek, 1);
  await tur(env, xml([urun(1), urun(2, { category: "Çeyiz Setleri" })]), T + 7 * SAAT);
  m.delete(ANAHTAR.katalog);
  const o = await sepette365Ozeti(env, T + 8 * SAAT);
  assert.equal(o.sayim.urun, 2);
  assert.equal(o.ceyiz.gruplar.ceyizSetleri.urun, 1);
  assert.doesNotMatch(JSON.stringify(o), /gizli-adres|SIR/);
});

test("zamanlayici: sepette365 kendi dakikasinda; agir is ve hbCanli ile cakismaz, tur 3 saate sigar", async () => {
  const { sepetDakikasi, sirasiGelenler } = await import("../src/zamanlayici.js");
  let son = 0, aralik = 0, adet = 0;
  for (let m = 0; m < 1440; m++) {
    if (!sepetDakikasi(m)) continue;
    assert.ok(!sirasiGelenler(m).some((a) => ["stok", "buybox", "hbCanli"].includes(a)));
    aralik = Math.max(aralik, m - son); son = m; adet++;
  }
  assert.ok(adet >= 180 && aralik <= 16, JSON.stringify({ adet, aralik }));
});
