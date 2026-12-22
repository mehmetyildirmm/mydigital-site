import test from "node:test";
import assert from "node:assert/strict";
import { uygulamaIstegi } from "../src/uygulama.js";
import { ofis3dYaniti } from "../src/ofis3d.js";

const al = (yol, env = {}) => uygulamaIstegi(new Request("https://ornek.test/uygulama/" + yol), env, async () => ({}));

test("3D uçları Access olmadan içerik vermez", async () => {
  for (const d of ["3d/cerceve", "3d/sahne.js", "3d/LICENSE"]) {
    const y = await al(d);
    assert.ok(y.status >= 400, d);
    assert.ok(!(await y.text()).includes("three"), d);
  }
});

test("paket aynı origin, lisanslı, CDN'siz; 20 personel", async () => {
  const js = await ofis3dYaniti("sahne.js", {}).text();
  const html = await ofis3dYaniti("cerceve", {}).text();
  assert.match(js, /The MIT License/);
  assert.doesNotMatch(js + html, /jsdelivr|unpkg|cdnjs|from\s*["']https?:/);
  assert.doesNotMatch(html, /calisiyor/);
  for (const k of "genel-mudur trendyol hepsiburada akakce satinalma stok finans rapor sosyal grafik reklam musteri iade video teknoloji beko guvenlik kalite hafiza yetenek".split(" "))
    assert.ok(js.includes('"' + k + '"'), k);
});

test("ana sayfa betiği geçerli; 3D yalnız istekle yüklenir", async () => {
  const html = await (await al("")).text();
  for (const m of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new Function(m[1]);
  assert.match(html, /data-ofis3d="ac"/);
  assert.doesNotMatch(html, /<iframe|<script[^>]+3d\/sahne/);
});
