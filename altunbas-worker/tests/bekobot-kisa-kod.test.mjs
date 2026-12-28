import test from "node:test";
import assert from "node:assert/strict";
import { uaModelSatis } from "../src/urun-arama.js";
const bugun="2026-12-28", kapsam={ty:{bas:"2026-12-01",bit:bugun},hb:{bas:"2026-12-01",bit:bugun}};
const rows=(kod,adet,brut)=>({kod,adet,brut,gun:"2026-12-20"});
const run=(soru,urunler,ty=[],hb=[])=>uaModelSatis({soru,urunler,ty,hb,kapsam,bugun});
test("AB12 gerçek kısa stok kodu iki kanalda hesaplanır, AB123 karışmaz",()=>{
 const r=run("AB12 kaç adet sattık",[{ad:"Kısa A",stokKodu:"AB12"},{ad:"Uzun B",stokKodu:"AB123"}],[rows("AB12",2,200),rows("AB123",9,900)],[rows("AB12",3,300),rows("AB123",8,800)]);
 assert.match(r.satirlar.join("\n"),/Trendyol: 2 adet/);assert.match(r.satirlar.join("\n"),/Hepsiburada: 3 adet/);assert.doesNotMatch(r.satirlar.join("\n"),/ayrı ürün eşleşti|9 adet|8 adet/);
});
test("arşivdeki kısa kod katalog dışında da hesaplanır",()=>{const r=run("AB12 satış",[],[],[rows("AB12",1,100)]);assert.match(r.satirlar.join("\n"),/Hepsiburada: 1 adet/);});
test("noktalama çakışan kısa SKU tam eşleşir",()=>{const r=run("AB-12 satış",[{ad:"İlk",stokKodu:"AB-12"},{ad:"İkinci",stokKodu:"AB12"}],[],[rows("AB-12",1,100),rows("AB12",5,500)]);assert.match(r.satirlar.join("\n"),/Hepsiburada: 1 adet/);assert.doesNotMatch(r.satirlar.join("\n"),/5 adet/);});
test("noktalama çakışmasında belirsiz kod hesaplanmaz",()=>{const r=run("AB 12 satış",[{ad:"İlk",stokKodu:"AB-12"},{ad:"İkinci",stokKodu:"AB12"}],[],[rows("AB-12",1,100),rows("AB12",5,500)]);assert.match(r.baslik,/Kod belirsiz/);});
