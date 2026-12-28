import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bekobotCevapla } from "../src/bekobot-mobil.js";
import { ekDenetle } from "../src/kopru.js";
import { uaSatisNiyeti, uaDonemSec, uaModelSatis } from "../src/urun-arama.js";

const simdi = Date.parse("2026-12-26T12:00:00Z");
const oz = (s) => createHash("sha256").update(s).digest("hex").slice(0, 16);
const katalog = { zaman: "2026-12-26T14:00:00+03:00", urun: {
  "9250000241": { ad: "960310 G NO FROST BUZDOLABI", model: "960310 G", stokKodu: "9250000241", fiyat: 28599, komisyon: 12 },
  "8697630910277": { ad: "BM 4144 OK Bulaşık Makinesi", model: "7630910277", stokKodu: "7630910277", fiyat: 26489, komisyon: 12 },
  "6242235956101": { ad: "BM 4144 OK+7030 MB Seti", model: "BM 4144 OK", stokKodu: "S3BDVHG0BY", fiyat: 40000, komisyon: 12 } } };
const veri1 = "T:9250000241,2026-12-17,1,28599,0;8697630910277,2026-12-26,2,52000,0|H:7630910277,2026-12-24,1,26000,0";
const urun = { veri: veri1, ozet: oz(veri1), bas: "2026-11-26", tyBas: "2026-11-26", tyBit: "2026-12-26", hbBas: "2026-11-25", hbBit: "2026-12-26" };
const veri = { katalog, ek: { urun }, ozet: {}, durum: {} };
const sor = async (s, v = veri) => { const y = await bekobotCevapla(s, v, { simdi }); return { ...y, m: y.satirlar.join("\n") }; };

test("satis niyeti komisyon niyetinden ayri", () => {
  for (const s of ["960310 G kaç adet sattık?", "BM 4144 OK ciro", "9250000241 satış adedi"]) assert.equal(uaSatisNiyeti(s), true, s);
  for (const s of ["960310 G komisyon sonrası", "BM 4144 OK 15.000 TL satarsam kaç kalır", "960310 G satış fiyatı", "960310 G stokta kaç adet"]) assert.equal(uaSatisNiyeti(s), false, s);
});

test("model sorusu adet ve ciroyu arsivden verir; kayit yoklugu 0 degildir", async () => {
  const y = await sor("960310 G kaç adet sattık?");
  assert.match(y.baslik, /^Satış: 960310G/);
  assert.match(y.m, /Trendyol: 1 adet · 28\.599,00 ₺ brüt ciro/);
  assert.match(y.m, /Hepsiburada: sayılabilen satış kaydı bulunamadı\. Bu, 0 satış demek değildir/);
  assert.doesNotMatch(y.m, /(^|\s)0 adet|komisyon sonrası/i);
});

test("ayni modeli tasiyan urunler ayri sayilir (set ile tekil karismaz)", async () => {
  const y = await sor("BM 4144 OK kaç adet sattık");
  assert.match(y.m, /2 ayrı ürün eşleşti/);
  assert.match(y.m, /BM 4144 OK Bulaşık Makinesi \(7630910277\)\nTrendyol: 2 adet · 52\.000,00[^\n]*\nHepsiburada: 1 adet · 26\.000,00/);
});

test("tam kod, barkod, donem ve bilinmeyen kod", async () => {
  assert.match((await sor("8697630910277 satış adedi")).m, /Trendyol: 2 adet/);
  assert.match((await sor("9250000241 bugün kaç sattık")).m, /Trendyol: sayılabilen satış kaydı bulunamadı/);
  assert.match((await sor("XYZ 99999 kaç adet sattık")).baslik, /Ürün bulunamadı/);
  assert.deepEqual(uaDonemSec("son 7 gün", "2026-12-26"), { ad: "son 7 gün", bas: "2026-12-20", bit: "2026-12-26" });
  assert.equal(uaDonemSec("12.12 satışı", "2026-12-26").bas, "2026-12-12");
  assert.equal(uaDonemSec("31.04 satışı", "2026-12-26").desteksiz, true);
});

test("veri aktarilmamissa acikca soylenir; komisyon ve genel satis yolu korunur", async () => {
  assert.match((await sor("960310 G kaç adet sattık?", { ...veri, ek: {} })).m, /henüz aktarılmadı\. Bu, 0 satış demek değildir/);
  assert.equal((await sor("960310 G komisyon sonrası")).baslik, "Fiyat ve komisyon");
  assert.match((await sor("bu ay satış")).baslik, /^Bu ay/);
});

test("cok kalemli ve haric kayitlar sayilmaz, belirtilir", () => {
  const s = uaModelSatis({ soru: "9250000241 kaç adet", urunler: [{ ad: "X", stokKodu: "9250000241", barkod: "" }], bugun: "2026-12-26",
    ty: [{ gun: "2026-12-20", kod: "9250000241", ad: "", adet: 2, brut: 10, coklu: true }, { gun: "2026-12-20", kod: "9250000241", ad: "", adet: 1, brut: 5, haric: true }], hb: [], kapsam: { ty: { bas: "2026-11-26", bit: "2026-12-26" }, hb: null } });
  const m = s.satirlar.join("\n");
  assert.match(m, /çok kalemli/); assert.match(m, /hariç tutulan[^\n]*1 adet/); assert.match(m, /Hepsiburada: satış arşivi yok/);
});

test("XML sorusu baglanti, son guncelleme ve katalog kapsamini cevaplar", async () => {
  const sepet = { bagli: true, sonKontrol: Date.parse("2026-12-26T11:00:00Z"), degisti: Date.parse("2026-12-25T11:00:00Z"), sayim: { urun: 737, kaynakStoklu: 500, fiyatsiz: 3, pasif: 10, barkodsuz: 2, cakisanBarkod: 1 } };
  const y = await sor("XML bağlı mı, veriler güncel mi?", { ...veri, sepet });
  assert.match(y.m, /Bağlantı: bağlı/); assert.match(y.m, /Son başarılı güncelleme: 26\/12 14:00|26\.12 14:00/); assert.match(y.m, /737 ürün/);
  assert.match((await sor("sepette365 durumu", { ...veri, sepet: { bagli: false } })).m, /doğrulanmadı/);
  assert.match((await sor("xml durumu", { ...veri, sepet: null })).m, /okunamadı/);
});

test("kopru betigi urun blogunu uretir ve Worker kabul eder", async () => {
  const d = mkdtempSync(join(tmpdir(), "ek-"));
  const yaz = (ad, o) => { writeFileSync(join(d, ad), JSON.stringify(o)); return join(d, ad); };
  const a = yaz("sip", { id: "siparisarsiv/2026-12-26", data: { olcum: "2026-12-26T14:00:00+03:00", tamam: true, satirlar: [{ no: "1", siparisGunu: "2026-12-26", durum: "Created", adet: 1, brut: 100, tutar: 100, urun: "X 7630910277" }] } });
  const b = yaz("hb", { id: "guncel", data: { bas: "2026-12-01", bit: "2026-12-26", okunma: "2026-12-26T09:00:00+03:00", siparisler: [{ no: "2", gun: "2026-12-25", adet: 1, indirimli: 90, indirim: 10, talep: false, kod: "7630910277", komisyon: 9 }] } });
  const { ek } = JSON.parse(execFileSync("python3", ["-I", new URL("../kopru/ozet_ek.py", import.meta.url).pathname, "siparisarsiv=" + a, "hbarsiv=" + b], { timeout: 20000 }).toString());
  assert.equal(ek.urun.veri, "T:7630910277,2026-12-26,1,100,0|H:7630910277,2026-12-25,1,100,0");
  assert.deepEqual((await ekDenetle({ urun: ek.urun })).red, []);
});
