import test from 'node:test';import assert from 'node:assert/strict';import{readFileSync}from'node:fs';import vm from'node:vm';
const read=p=>readFileSync(p,'utf8');const window={};vm.runInNewContext(read('home-discovery.js'),{window});
test('home entry opens a real localized map and preserves the separate catalogue choice',()=>{
 const state={};vm.runInNewContext(read('home-discovery.js'),{window:state,URLSearchParams});
 for(const l of ['he','en','pl','de','cs']){
  assert.equal(state.WROC_HOME_DISCOVERY.mapEntry(l),`/products/interactive-maps/map.html?lang=${l}#map`);
  assert.equal(state.WROC_HOME_DISCOVERY.mapEntry(l,`?utm_source=youtube&utm_medium=paid_video&utm_campaign=wroc_winter_20261223&utm_content=video_${l}`),`/products/interactive-maps/moshe.html?lang=${l}#map`);
  assert.equal(state.WROC_HOME_DISCOVERY.mapEntry(l,'?utm_source=other&utm_medium=paid_video&utm_campaign=wroc_winter_20261223&utm_content=video_en'),`/products/interactive-maps/map.html?lang=${l}#map`);
 }
 assert.match(read('home-discovery.js'),/href="#map-library">\$\{c\.browse\}/);
});
test('homepage sample uses the canonical Public Hebrew and English guide editions',()=>{const canonical={};vm.runInNewContext(read('data/place-catalog.js'),{window:canonical});assert.deepEqual(JSON.parse(JSON.stringify(window.WROC_HOME_DISCOVERY.guideEditions)),JSON.parse(JSON.stringify(canonical.WROC_CATALOG.getPlace('wuwa-estate').media.guideVideos)));});
test('promotion preserves production entry points and excludes sandbox behavior',()=>{const js=read('home-discovery.js');assert.ok(!/localStorage|WROC_SANDBOX|api\.wroc|fetch\(/.test(js));assert.match(js,/proof\.append\(hero\.querySelector\('\.real-map-preview'\)\)/);assert.ok(!js.includes('&pace='));const html=read('index.html');for(const file of ['home-discovery.js','home-discovery.css','guide-video.js'])assert.ok(html.includes('/'+file));for(const l of ['he','en','pl','de','cs'])assert.ok(js.includes(l+':'));assert.ok(!/[\u2014]/.test(js));});
