import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { uygulamaIstegi } from "../src/uygulama.js";

const html = await (await uygulamaIstegi(new Request("https://ornek.test/uygulama/"), {}, async () => ({}))).text();
const betik = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).join("\n");

function ciz(ofis) {
  const oge = () => ({ innerHTML: "", textContent: "", addEventListener() {}, setAttribute() {}, dataset: {} });
  const ortam = { document: { querySelector: oge, querySelectorAll: () => [], addEventListener() {} },
    fetch: () => new Promise(() => {}), navigator: {}, window: { addEventListener() {} }, setTimeout, clearTimeout };
  vm.createContext(ortam);
  vm.runInContext(betik + "\nglobalThis.__ciz = (o) => { VERI = { ofis: o }; return [ekranOfis(), ofisKisileri()]; };", ortam);
  return ortam.__ciz(ofis);
}
const kadro = Array.from({ length: 20 }, (_, i) => ({ kod: "p" + i, unvan: "P" + i, ekip: "analiz", durum: "iyi", durumYazi: "bugün çalıştı" }));

test("veri yoksa kat planı ve 3D düğmesi kalır, sahte personel yok", () => {
  for (const o of [undefined, { yok: true }, { personel: [] }]) {
    const [h, k] = ciz(o);
    assert.match(h, /class="plan"/);
    assert.match(h, /data-ofis3d="ac"/);
    assert.match(h, /durumları doğrulanmadı/);
    assert.doesNotMatch(h, /class="kisi"|pNokta|>0\/0</);
    assert.equal(k.length, 0);
  }
});

test("bayat veya yaşı bilinmeyen veride 20 kart kalır, durum doğrulanmadı", () => {
  for (const o of [{ personel: kadro, bayat: true, yasDakika: 300 }, { personel: kadro, yasDakika: null }]) {
    const [h, k] = ciz(o);
    assert.equal(h.match(/class="kisi"/g).length, 20);
    assert.ok(k.every((x) => x.durum === "notr" && x.durumYazi === "doğrulanmadı"));
    assert.doesNotMatch(h, /bugün çalıştı<\/span>|fill="#1e8e3e"/);
    assert.match(h, /data-ofis3d="ac"/);
  }
});

test("taze veride gerçek durumlar aynen gösterilir", () => {
  const [h, k] = ciz({ personel: kadro, bayat: false, yasDakika: 5 });
  assert.equal(h.match(/class="kisi"/g).length, 20);
  assert.match(h, /fill="#1e8e3e"/);
  assert.doesNotMatch(h, /durumları doğrulanmadı/);
  assert.ok(k.every((x) => x.durum === "iyi"));
});
