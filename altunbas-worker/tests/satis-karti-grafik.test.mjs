import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { uygulamaIstegi } from "../src/uygulama.js";
import { bugunKarti, gunDokumu, tyDonem } from "../src/bekobot-mobil.js";
const simdi = Date.parse("2026-12-29T15:00:00+03:00"), bugun = "2026-12-29";
/* [brut,tutar,siparis,adet,iptalN,iptalTL,iadeN,iadeTL,tedarikN,tedarikTL,komisyon,komisyonYok,tamam,kapanis] */
const ek = (...satir) => ({ satis: { veri: "T:" + satir.join(";") + "|H:", tyOkunma: "2026-12-29T10:53:49+03:00" } });
const iptalli = ek(bugun + ",0,0,0,0,1,16469,0,0,0,0,0,0,1,0");

test("tek iptal: kart, dönem toplamı ve gün dökümü aynı sıfırı verir, iptal ayrı", () => {
  const k = bugunKarti(iptalli, simdi);
  assert.deepEqual([k.var, k.brut, k.siparis, k.iptalN, k.iptal], [true, 0, 0, 1, 16469]);
  assert.equal(tyDonem(iptalli, bugun, bugun, bugun).brut, k.brut);
  assert.match(gunDokumu(iptalli, bugun, bugun, bugun)[0].ty, /^0,00/);
});
test("bugünün kaydı yoksa veya eksikse veri yok; 0 değil", () => {
  for (const e of [null, {}, ek("2026-12-28,100,100,1,1,0,0,0,0,0,0,0,0,1,1"), ek(bugun + ",0,0,0,0,0,0,0,0,0,0,0,0,0,0")]) {
    const k = bugunKarti(e, simdi);
    assert.equal(k.var, false); assert.equal(k.brut, undefined);
  }
});
test("gün İstanbul saatine göre döner", () => {
  assert.equal(bugunKarti(iptalli, Date.parse("2026-12-29T22:30:00Z")).gun, "2026-12-30");
});

const html = await (await uygulamaIstegi(new Request("https://ornek.test/uygulama/"), {}, async () => ({}))).text();
const betik = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).join("\n");
function ekran(veri) {
  const oge = () => ({ innerHTML: "", textContent: "", addEventListener() {}, setAttribute() {}, dataset: {} });
  class Saat extends Date { static now() { return simdi; } }
  const o = { Date: Saat, document: { querySelector: oge, querySelectorAll: () => [], addEventListener() {} },
    fetch: () => new Promise(() => {}), navigator: {}, window: { addEventListener() {} }, setTimeout, clearTimeout };
  vm.createContext(o);
  vm.runInContext(betik + "\nglobalThis.__o = (v) => { VERI = v; return ekranOzet(); };", o);
  return o.__o(veri);
}
test("ana ekran: arşiv 0 gösterir, iptal hariç yazılır, ham tutar ayrı adla kalır", () => {
  const h = ekran({ bugun: { gun: bugun, brutCiro: 16469 }, bugunArsiv: bugunKarti(iptalli, simdi) });
  assert.match(h, /class="buyuk">₺0,00/);
  assert.match(h, /Hariç: iptal 1<\/span><b>₺16\.469,00/);
  assert.match(h, /Ham sipariş tutarı/);
});
test("ana ekran: arşiv yoksa 'veri yok'; ham tutar büyük rakam olmaz", () => {
  const h = ekran({ bugun: { gun: bugun, brutCiro: 16469 }, bugunArsiv: bugunKarti(null, simdi) });
  assert.match(h, /class="buyuk">veri yok/);
  assert.doesNotMatch(h, /class="buyuk">₺16\.469/);
});
