import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { bekobotCevapla, oturumKarti, tyDonem, hbDonem, donemler, satisIstegi } from "../src/bekobot-mobil.js";
import { mobilOzetYaz, mobilOzetOku, mobilEkOku } from "../src/kopru.js";

const simdi = Date.parse("2026-12-25T21:00:00Z");           /* 26.12 00:00 Istanbul */
const oz = (s) => createHash("sha256").update(s).digest("hex").slice(0, 16);
const paket = (veri, ek = {}) => ({ veri, ozet: oz(veri), ...ek });
const T = "T:2026-12-24,100,90,1,1,0,0,0,0,0,0,9,0,1,1;2026-12-25,28599,28599,1,1,1,50,0,0,0,0,3431.88,0,1,0";
const H = "H:2026-12-25,26000,25000,2,2,1,100,2500,0";
const ek = {
  hb: paket("9250000241:10:28599:26311.08:2026-12-28", { okunma: "2026-12-25T22:31:00+03:00", komisyonOkunma: "2026-12-25T23:30:00+03:00" }),
  satis: paket(T + "|" + H, { tyOkunma: "2026-12-25T23:00:00+03:00", hbOkunma: "2026-12-25T22:00:00+03:00", hbBas: "2026-12-01", hbBit: "2026-12-25" }),
  oturum: { durum: "erisildi", olcum: "2026-12-25T23:27:00+03:00", tarayici: "Chrome", icDurum: "kapali", icOlcum: "2026-12-25T23:10:00+03:00" },
};
const katalog = { surum: 2, zaman: "2026-12-25T23:00:00+03:00", urun: {
  "9250000241": { ad: "960310 G NO FROST BUZDOLABI", model: "960310 G", stokKodu: "9250000241", fiyat: 28599, komisyon: 12 } } };
const veri = { katalog, ek, ozet: { onayBekleyen: 200, bekleyenGorev: 3, guncellemeZamani: "2026-12-25T23:13:00+03:00" }, durum: {} };
const sor = async (s, v = veri) => { const y = await bekobotCevapla(s, v, { simdi }); return { ...y, m: y.satirlar.join("\n") }; };

test("urun sorusu iki kanali ortak hesapla verir", async () => {
  for (const s of ["960310 G komisyon ve sonrası hesabımıza yatacak para", "960310 g", "9250000241 elimize ne kalır"]) {
    const y = await sor(s);
    assert.match(y.m, /28\.599,00 ₺ − %12 \(3\.431,88 ₺\) = 25\.167,12 ₺/, s);
    assert.match(y.m, /%10 \(2\.859,90 ₺, KDV hariç\) = 25\.739,10 ₺/, s);
    assert.match(y.m, /net para değildir/);
  }
});

test("senaryo fiyati iki kanala uygulanir; HB verisi yoksa uydurulmaz", async () => {
  assert.match((await sor("960310 g 8.999 TL komisyon sonrası")).m, /8\.999,00 ₺ − %12/);
  assert.match((await sor("960310 g")).m, /kampanya fiyatı: 26\.311,08 ₺ \(28\.12/);
  assert.match((await sor("960310 g", { ...veri, ek: {} })).m, /henüz aktarılmadı/);
});

test("satis donemi, sistem destek, onay sayisi, bilinmeyen soru", async () => {
  const ay = await sor("bu ay satış");
  assert.match(ay.baslik, /Bu ay/);
  const tum = await sor("son 7 gün ciro");
  assert.match(tum.m, /Trendyol: 28\.699,00 ₺ brüt/);
  assert.match(tum.m, /KISMİ: 1\/7|KISMİ: 2\/7|KISMİ: 0\/7/);
  assert.match(tum.m, /Hepsiburada: 26\.000,00 ₺ brüt/);
  assert.match((await sor("hepsiburada oturumu açık mı")).m, /HB satıcı oturumu: açık/);
  assert.match((await sor("bekleyen onay kaç")).m, /Onay bekleyen: 200/);
  assert.equal((await sor("yarın hava nasıl")).baslik, "Bunu mobilde cevaplayamıyorum");
  assert.match((await sor("bu ay satış", { ...veri, ek: {} })).m, /0 satış demek değildir/);
});

test("eski oturum olcumu acik sayilmaz", () => {
  assert.equal(oturumKarti(ek, simdi).deger, "açık");
  assert.equal(oturumKarti(ek, simdi + 3 * 3600_000).deger, "bilinmiyor");
  assert.equal(oturumKarti({}, simdi).deger, "bilinmiyor");
});

test("donem toplamlari gun satirlarindan", () => {
  const d = donemler("2026-12-25");
  assert.equal(tyDonem(ek, d.bugun[1], d.bugun[2], "2026-12-25").okunan, 1);
  assert.equal(hbDonem(ek, d.otuz[1], d.otuz[2]).tam, false);
});

function ortam() {
  const m = new Map();
  return { m, DURUM: { get: async (k) => (m.has(k) ? JSON.parse(m.get(k)) : null), put: async (k, v) => void m.set(k, v) } };
}
const yuk = (e) => ({ uretilme: new Date().toISOString(), personel: [], gorevler: [], ...(e ? { ek: e } : {}) });

test("kopru: ek dogrulanir, bozuk blok oncekini silmez, ofis ucundan donmez", async () => {
  const env = ortam();
  assert.deepEqual((await mobilOzetYaz(env, { yuk: yuk(ek) })).ek.sort(), ["hb", "oturum", "satis"]);
  const bozuk = { hb: { ...ek.hb, veri: "9250000241:11:1" } };
  assert.match((await mobilOzetYaz(env, { yuk: yuk(bozuk) })).ekUyari, /hb/);
  assert.equal((await mobilEkOku(env)).hb.veri, ek.hb.veri);
  await mobilOzetYaz(env, { yuk: yuk() });
  assert.equal((await mobilEkOku(env)).satis.veri, ek.satis.veri);
  assert.equal((await mobilOzetOku(env)).ek, undefined);
  assert.match((await mobilOzetYaz(env, { yuk: yuk({ musteri: { veri: "x" } }) })).ekUyari, /musteri/);
});


test("yalniz ek yazmasi ofis verisini ve zamanini degistirmez", async () => {
  const env = ortam();
  const tek = () => ({ uretilme: new Date().toISOString(), ek });
  assert.match((await mobilOzetYaz(env, { yuk: tek() })).hata, /tam kopru/);
  await mobilOzetYaz(env, { yuk: yuk() });
  const once = JSON.parse(env.m.get("mobil:ozet"));
  assert.equal((await mobilOzetYaz(env, { yuk: tek() })).yazildi, true);
  const sonra = JSON.parse(env.m.get("mobil:ozet"));
  assert.equal(sonra.yazilma, once.yazilma);
  assert.deepEqual(sonra.veri.personel, once.veri.personel);
  assert.equal(sonra.veri.ek.hb.veri, ek.hb.veri);
  assert.equal((await mobilOzetYaz(env, { yuk: tek() })).sebep, "ek degismedi");
});

test("satis istegi: donem, ozel tarih, sinirlar ve veri yok", () => {
  const q = (s) => satisIstegi(veri.ek, new URLSearchParams(s), simdi);
  assert.ok(q("donem=ay").gunler.length >= 1);
  assert.match(q("donem=ay").satirlar.join("\n"), /Net kâr değildir/);
  for (const k of ["", "bas=2026-02-30&bit=2026-03-01", "bas=2026-12-25&bit=2026-12-01", "bas=2026-01-01&bit=2026-12-01", "donem=__proto__"]) assert.ok(q(k).hata, k);
  const eski = q("bas=2026-10-01&bit=2026-10-02");
  assert.equal(eski.gunler[0].ty, null);
  assert.equal(eski.gunler[0].hb, null);
});
