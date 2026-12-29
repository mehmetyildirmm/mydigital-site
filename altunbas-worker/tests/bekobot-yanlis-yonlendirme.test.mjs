import test from "node:test";
import assert from "node:assert/strict";
import { bekobotCevapla } from "../src/bekobot-mobil.js";
import { uaUrunAra } from "../src/urun-arama.js";
const veri={katalog:{urun:{}},ek:{},durum:{}};
const simdi=Date.parse("2026-12-29T09:00:00Z");
const sor=(q)=>bekobotCevapla(q,veri,{simdi});
test("missing numeric product with current commission intent is not system support",async()=>{
 const r=await sor("9999999999 güncel komisyon oranı nedir");
 assert.equal(r.baslik,"Ürün bulunamadı");assert.match(r.satirlar.join(" "),/9999999999/);
});
for(const q of ["stok kodu ABCD kaç adet sattık","ürün kodu ABCD satış","model kodu abcd satış"]){
 test("explicit missing product "+q,async()=>{
  assert.equal(uaUrunAra([],q).kodlu,true);
  const r=await sor(q);assert.match(r.baslik,/ABCD/i);
  assert.doesNotMatch(r.baslik,/Bugün|Bu ay|Sistem Destek/);
 });
}
test("unknown explicit product commission not system support",async()=>assert.equal((await sor("stok kodu ABCD güncel komisyon")).baslik,"Ürün bulunamadı"));
test("general sales stays general",async()=>assert.match((await sor("bu ay kaç adet sattık")).baslik,/Bu ay/));
test("API failure remains system support",async()=>assert.equal((await sor("Hepsiburada API 503 hata var mı")).baslik,"Sistem Destek"));
test("a known short product continues to match",()=>assert.equal(uaUrunAra([{stokKodu:"ABCD",ad:"Test"}],"stok kodu ABCD komisyon").liste.length,1));
