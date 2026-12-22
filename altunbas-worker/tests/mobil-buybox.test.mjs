import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { uygulamaIstegi } from "../src/uygulama.js";
import { mobilBuyboxOku } from "../src/mobilbuybox.js";
const now=Date.now(), date=new Date(now).toISOString();
const good={pazar:"trendyol",barkod:"123",ad:"Test product",sira:2,bizimFiyat:101,buyboxFiyat:100,fark:1,farkYuzde:1,stok:1,olculme:date,fiyatZamani:date};
function fixture(){
  const data={"barkodBilgi":{surum:2,baslangic:date,zaman:date,kapsamTam:true,urun:{"123":{fiyat:101,stok:1}}},"firsat:bb:trendyol:123":good,
  "firsat:bb:trendyol:124":{...good,barkod:"124",fiyatZamani:null},"firsat:bb:trendyol:125":{...good,aktif:false},"bildirimler":[{imza:"bbfirsat-test",metin:"buybox test",zaman:date},{imza:"order",metin:"unrelated"}],"rol/tech@example.test":{rol:"teknik"}};
  const reads=[];
  const env={ACCESS_TEAM:"example-team",ACCESS_AUD:"test-aud",SAHIP_EPOSTA:"owner@example.test",DURUM:{
    get:async k=>{if(Array.isArray(k)){reads.push(...k);return new Map(k.map(a=>[a,data[a]??null]));}reads.push(k);return data[k]??null;},
    list:async q=>{assert.equal(q.prefix,"firsat:bb:trendyol:");assert.equal(q.limit,1000); return {keys:Object.keys(data).filter(k=>k.startsWith(q.prefix)).map(name=>({name})),list_complete:true};}
  }};
  return {env,reads,data};
}
const status=async()=>({buyboxSonDilim:{zaman:date,okunan:3,adet:30,durum:"kismi"}});
test("bounded read, stale item, closed item, only buybox alerts",async()=>{
  const {env,reads}=fixture();
  const r=await mobilBuyboxOku(env,status,{bildirimYetkisi:true,simdi:now});
  assert.equal(r.firsatlar.length,2);assert.equal(r.firsatlar[0].tazelik,"taze");
  assert.equal(r.firsatlar[1].tazelik,"bayat-veya-dogrulanamadi");
  assert.equal(r.sonraki,null);assert.equal(r.siralama.eksik,false);assert.equal(r.bildirimler.length,1);
  assert.equal(r.sonTarama.okunan,3);assert.equal(reads.length,5);
});
test("legacy cache never claimed complete; no read of unauthorized alerts",async()=>{
  const {env,reads,data}=fixture(); data.barkodBilgi={urun:{}};
  const r=await mobilBuyboxOku(env,status,{simdi:now});
  assert.equal(r.katalog.kapsamTam,null);assert.equal(r.katalog.barkod,null);
  assert.equal(r.firsatlar[0].tazelik,"bayat-veya-dogrulanamadi");
  assert.ok(!reads.includes("bildirimler"));
});
const url="https://example.test/uygulama/buybox";
test("no authentication and mutation fail closed",async()=>{
  const {env,reads}=fixture();
  for(const [request,e,code] of [[new Request(url),env,401],[new Request(url),{},503],[new Request(url,{method:"POST"}),env,405]]) {
    const res=await uygulamaIstegi(request,e,status);
    assert.equal(res.status,code);assert.match(res.headers.get("cache-control"),/no-store/);
  }
  assert.equal(reads.length,0);
});
test("real signed JWT: owner allowed, technician denied, wrong audience rejected",async()=>{
  const alg={name:"RSASSA-PKCS1-v1_5",modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:"SHA-256"};
  const {publicKey,privateKey}=await crypto.subtle.generateKey(alg,true,["sign","verify"]);
  const jwk=await crypto.subtle.exportKey("jwk",publicKey);jwk.kid="test-key";
  const old=globalThis.fetch;
  globalThis.fetch=async u=>{assert.equal(u,"https://example-team.cloudflareaccess.com/cdn-cgi/access/certs");return Response.json({keys:[jwk]});};
  const b64=x=>Buffer.from(JSON.stringify(x)).toString("base64url");
  async function request(email,aud="test-aud",path=url){
    const input=b64({alg:"RS256",kid:"test-key"})+"."+b64({email,aud:[aud],iss:"https://example-team.cloudflareaccess.com",exp:Math.floor(now/1000)+600});
    const sig=await crypto.subtle.sign(alg,privateKey,new TextEncoder().encode(input));
    return new Request(path,{headers:{"Cf-Access-Jwt-Assertion":input+"."+Buffer.from(sig).toString("base64url")}});
  }
  try{
    const {env,reads}=fixture();
    let res=await uygulamaIstegi(await request("tech@example.test"),env,status);
    assert.equal(res.status,403); assert.deepEqual(reads,["rol/tech@example.test"]);
    res=await uygulamaIstegi(await request("owner@example.test","wrong"),env,status);
    assert.equal(res.status,401);
    res=await uygulamaIstegi(await request("owner@example.test"),env,status);
    assert.equal(res.status,200);assert.equal((await res.json()).firsatlar.length,2);
    assert.match(res.headers.get("cache-control"),/private, no-store/);
  }finally{globalThis.fetch=old;}
});
test("mobile JS compiles and service worker ignores private paths",async()=>{
  const html=await (await uygulamaIstegi(new Request("https://example.test/uygulama"),{},status)).text();
  new vm.Script(html.match(/<script>([\s\S]*?)<\/script>/)[1]);
  const sw=await (await uygulamaIstegi(new Request("https://example.test/uygulama/sw.js"),{},status)).text();
  const handlers={};
  vm.runInNewContext(sw,{URL,self:{location:{origin:"https://example.test"},addEventListener:(k,f)=>{handlers[k]=f;}}});
  for(const path of ["buybox","veri","profil","islem","galeri","medya","other"]){
    handlers.fetch({request:new Request("https://example.test/uygulama/"+path),respondWith:()=>assert.fail("private cached")});
  }
});

test("verified unchanged opportunity stays fresh without rewriting the record; mismatching measurement fails closed",async()=>{
  const {olcumImzasi}=await import("../src/buyboxfirsat.js");
  const {env,data}=fixture();
  data["firsat:bb:trendyol:123"]={...good,olculme:new Date(now-4*3600_000).toISOString(),fiyatZamani:new Date(now-4*3600_000).toISOString()};
  const o={iz:olcumImzasi(good),zaman:date,fiyatZamani:date};
  const s=async()=>({buyboxOlcumler:{"123":o}});
  const r=await mobilBuyboxOku(env,s,{simdi:now});
  assert.equal(r.firsatlar[0].tazelik,"taze");
  assert.equal(r.firsatlar[0].olculme,date);
  o.iz="different";
  assert.equal((await mobilBuyboxOku(env,s,{simdi:now})).firsatlar[0].tazelik,"bayat-veya-dogrulanamadi");
});

function cokKayit(n,{tamam=true}={}){
  const data={}; for(let i=0;i<n;i++){const b=String(1000+i); data["firsat:bb:trendyol:"+b]={...good,barkod:b,farkYuzde:5};}
  const say={list:0,gruplar:[]};
  return {data,say,env:{DURUM:{get:async (k,tip)=>{if(!Array.isArray(k))return data[k]??null;
      assert.ok(k.length<=100);assert.equal(tip,"json");say.gruplar.push(k.length);return new Map(k.map(a=>[a,data[a]??null]));},
    list:async q=>{say.list++;return {keys:Object.keys(data).map(name=>({name})).slice(0,q.limit),list_complete:tamam};}}}};
}
test("20 records: closest one stored on page two is shown first",async()=>{
  const {env,data}=cokKayit(20); data["firsat:bb:trendyol:1018"].farkYuzde=0.1;
  const r=await mobilBuyboxOku(env,status,{simdi:now});
  assert.equal(r.firsatlar[0].barkod,"1018");assert.equal(r.siralama.acik,20);
  /* esit sira/farkta, liste sirasi ters olsa da barkoda gore */
  const ters=cokKayit(20); const l=ters.env.DURUM.list; ters.env.DURUM.list=async q=>{const x=await l(q);x.keys.reverse();return x;};
  assert.deepEqual((await mobilBuyboxOku(ters.env,status,{simdi:now})).firsatlar.slice(0,3).map(f=>f.barkod),["1000","1001","1002"]);
});
test("pages split after global sort: 15 + 5, no duplicates, one list, no write",async()=>{
  const {env,say}=cokKayit(20);
  const a=await mobilBuyboxOku(env,status,{simdi:now});
  const b=await mobilBuyboxOku(env,status,{cursor:a.sonraki,simdi:now});
  assert.deepEqual([a.firsatlar.length,b.firsatlar.length,a.sonraki,b.sonraki],[15,5,"15",null]);
  assert.equal(new Set([...a.firsatlar,...b.firsatlar].map(f=>f.barkod)).size,20);
  assert.equal(say.list,2); /* sayfa basina bir list; put yok: sahte KV'de put tanimsiz */
});
test("over the cap or incomplete listing is declared, not hidden",async()=>{
  const tam=cokKayit(300);
  assert.equal((await mobilBuyboxOku(tam.env,status,{simdi:now})).siralama.eksik,false);
  assert.deepEqual(tam.say.gruplar,[100,100,100]);
  const bos=cokKayit(20); bos.data["firsat:bb:trendyol:1005"]=null;
  const y=await mobilBuyboxOku(bos.env,status,{simdi:now});
  assert.equal(y.siralama.eksik,true);assert.equal(y.siralama.acik,19);
  const r=await mobilBuyboxOku(cokKayit(301).env,status,{simdi:now});
  assert.equal(r.siralama.eksik,true);assert.equal(r.siralama.acik,300);
  assert.equal((await mobilBuyboxOku(cokKayit(5,{tamam:false}).env,status,{simdi:now})).siralama.eksik,true);
});
