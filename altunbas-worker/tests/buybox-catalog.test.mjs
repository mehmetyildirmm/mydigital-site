import test from 'node:test';
import assert from 'node:assert/strict';
import { ISLER, yazmaSayaciSifirla, turYazmaSayisi } from '../src/index.js';
import { katalogSayfasi } from '../src/buyboxfirsat.js';
function envFake(){
  const records = new Map();
  return {records, env:{TY_SELLER_ID:'123',TY_API_KEY:'mock',TY_API_SECRET:'mock',
    DURUM:{get:async k=>records.get(k)??null, put:async(k,v)=>records.set(k,JSON.parse(v))}}};
}
const row = i=>({satista:true,barkod:'sku-'+i,stok:4,fiyat:100});
test('missing or changed pages cannot create a complete catalog',()=>{
  const a={sayfa:0,toplamSayfa:6,toplamUrun:6,urunSayisi:1,surum:'v2',satirlar:[row(0)]};
  const start=katalogSayfasi(null,a);
  assert.equal(start.bilgi,null);
  assert.equal(katalogSayfasi(start.taslak,{...a,sayfa:2}).bilgi,null);
  assert.equal(katalogSayfasi(start.taslak,{...a,sayfa:1,toplamUrun:7}).taslak,null);
});
test('six stock pages create one complete catalog and buybox makes no product-list request',async()=>{
  const {env,records}=envFake();
  const state={};
  const old=globalThis.fetch;
  let stockRequests=0;
  let bbRequests=0;
  globalThis.fetch=async (url,opts)=>{
    const u=new URL(url);
    if(u.pathname.endsWith('/products/approved')){
      stockRequests++;
      const i=Number(u.searchParams.get('page'));
      return Response.json({totalPages:6,totalElements:6,content:[{
        title:'Product '+i,variants:[{barcode:'sku-'+i,onSale:true,stock:{quantity:4},price:{salePrice:101}}]}]});
    }
    if(u.pathname.endsWith('/buybox-information')){
      bbRequests++;
      return Response.json({buyboxInfo:JSON.parse(opts.body).barcodes.map(barcode=>({barcode,buyboxPrice:100,buyboxOrder:2}))});
    }
    throw Error('unexpected test request '+u.pathname);
  };
  try{
    yazmaSayaciSifirla();
    // A legacy cache is not accepted, even if it claims it is complete.
    records.set('barkodBilgi',{zaman:new Date().toISOString(),kapsamTam:true,urun:{legacy:{fiyat:1}}});
    await ISLER.buybox(env,state);
    assert.equal(bbRequests,0);
    assert.equal(state.buyboxSonDilim.durum,'katalog-bekleniyor');
    for(let i=0;i<6;i++) await ISLER.stok(env,state);
    const catalog=records.get('barkodBilgi');
    assert.equal(catalog.kapsamTam,true);
    assert.equal(Object.keys(catalog.urun).length,6);
    assert.equal(stockRequests,6);
    await ISLER.buybox(env,state);
    assert.equal(stockRequests,6);
    assert.equal(bbRequests,1);
    assert.equal(state.buyboxSonDilim.okunan,6);
    assert.equal(state.buyboxSonDilim.firsat,6);
    assert.equal(state.buyboxSonDilim.bildirimLimitindenBekleyen,3);
    assert.ok(turYazmaSayisi()>=7);
  }finally{globalThis.fetch=old;}
});
