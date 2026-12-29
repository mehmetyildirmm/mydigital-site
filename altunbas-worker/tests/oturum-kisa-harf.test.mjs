import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { uaModelSatis, uaUrunAra } from "../src/urun-arama.js";
import { oturumKarti } from "../src/bekobot-mobil.js";
const bugun="2026-12-29", kapsam={ty:{bas:"2026-12-01",bit:bugun},hb:{bas:"2026-12-01",bit:bugun}};
const rows=(kod,adet)=>({kod,adet,brut:adet*100,gun:"2026-12-20"});
const run=(soru,urunler,ty=[],hb=[])=>uaModelSatis({soru,urunler,ty,hb,kapsam,bugun});
test("ABCD exact SKU, ABCDE excluded, both channels",()=>{
 const urunler=[{ad:"Kısa",stokKodu:"ABCD"},{ad:"Uzun",stokKodu:"ABCDE"}];
 const r=run("ABCD kaç adet sattık",urunler,[rows("ABCD",2),rows("ABCDE",9)],[rows("ABCD",3),rows("ABCDE",8)]);
 assert.match(r.satirlar.join("\n"),/Trendyol: 2 adet/);
 assert.match(r.satirlar.join("\n"),/Hepsiburada: 3 adet/);
 assert.doesNotMatch(r.satirlar.join("\n"),/9 adet|8 adet/);
 assert.equal(uaUrunAra(urunler,"ABCD komisyon").liste[0].stokKodu,"ABCD");
});
test("archive-only short letter SKU",()=>assert.match(run("ABCD satış",[],[],[rows("ABCD",1)]).satirlar.join("\n"),/Hepsiburada: 1 adet/));
test("period and common words do not select short product",()=>assert.equal(run("bu ay kaç adet sattık",[{stokKodu:"AY"},{stokKodu:"CIRO"}]),null));
const now=Date.parse("2026-12-29T09:00:00Z"), fresh="2026-12-29T08:55:00Z";
function bridge(sonuc,tarih=fresh){
 const dir=mkdtempSync(join(tmpdir(),"oturum-test-"));
 try {
  const file=join(dir,"takip.jsonl");
  writeFileSync(file,JSON.stringify({id:"son-durum-hepsiburada",data:{hepsiburada_durum:"erisildi",tarih:fresh,oturum_kontrolu:{tarayici:"Chrome"},uygulama_ici_tarayici_kontrolu:{sonuc,tarih}}})+"\n");
  return JSON.parse(execFileSync("python3",[fileURLToPath(new URL("../kopru/ozet_ek.py",import.meta.url)),"takip="+file],{encoding:"utf8"})).ek;
 } finally {rmSync(dir,{recursive:true,force:true});}
}
for(const [raw,expected] of [["AÇIK","acik"],["ERİŞİLDİ","acik"],["OTURUM KAPALI","kapali"],["Waiting for computer",null],["hata",null],["bilinmiyor",null],["KAPALI MI?",null]]){
 test("bridge status "+raw,()=>{
  const ek=bridge(raw); assert.equal(ek.oturum.icDurum,expected);
  const card=oturumKarti(ek,now); assert.equal(card.deger,"açık");
  assert.match(card.satirlar[1],new RegExp(expected==="acik"?"açık":expected==="kapali"?"KAPALI":"bilinmiyor"));
 });
}
test("old app check does not override fresh Chrome",()=>{
 const card=oturumKarti(bridge("AÇIK","2026-12-29T05:00:00Z"),now);
 assert.equal(card.deger,"açık"); assert.match(card.satirlar[1],/bilinmiyor/);
});
test("access error is not verified closed",()=>assert.equal(oturumKarti({oturum:{durum:"erisilemedi",olcum:fresh}},now).deger,"bilinmiyor"));
