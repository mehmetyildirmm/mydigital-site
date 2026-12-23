import test from "node:test";
import assert from "node:assert/strict";
import { ANAHTAR, SINIR, sepette365Adimi, sepette365Ozeti, bloklariAyristir, zarfDenetle, birlestir } from "../src/sepette365.js";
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
  assert.deepEqual(sayim, { urun: 5, satista: 1, aktifStoksuz: 1, aktifStokBilinmiyor: 1, pasif: 2, pasifStoklu: 1, fiyatsiz: 1, cakisanBarkod: 0 });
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
  assert.equal(yazim.length, once + 1);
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
