import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {createHash} from 'node:crypto';
const window={};
for(const file of ['data/place-catalog.js','data/now-in-wroclaw.js','data/place-visit-updates.js','place-visit-updates.js'])vm.runInNewContext(fs.readFileSync(file,'utf8'),{window,console});
const current=window.WROC_NOW_IN_WROCLAW_ITEMS.filter(x=>x.startDate==='2026-12-07');
test('December news separates actual operation from future programmes',()=>{
 assert.equal(current.length,9);
 for(const id of ['tree','vehicles','dwarf','airport','teatralny'])assert.equal(current.find(x=>x.id.endsWith('-'+id)).status,'confirmed');
 for(const id of ['lesnica','carols','kudowa','weekend'])assert.equal(current.find(x=>x.id.endsWith('-'+id)).status,'announced');
 assert.equal(current.find(x=>x.id.endsWith('-kudowa')).eventStartDate,'2026-12-13');
 assert.equal(current.find(x=>x.id.endsWith('-carols')).eventStartDate,'2026-12-20');
 for(const x of current){assert.equal(x.verifiedAt,'2026-12-07');assert.equal(x.endDate,'2026-12-13');assert.ok(!('coordinates' in x));if(x.status==='confirmed')assert.ok(x.eventStartDate<=x.verifiedAt);}
});
test('Canonical updates expire without reviving old diversions or inventing markers',()=>{
 assert.equal(Object.keys(window.WROC_CATALOG.places).length,347);
 assert.equal(Object.keys(window.WROC_CATALOG.aliases).length,269);
 const api=window.WROC_PLACE_VISITS,now=new Date('2026-12-07T12:00:00Z');
 assert.ok(api.html('rynek','de',now).includes('/news/2026-12-07-de.html#tree'));
 assert.ok(api.html('hala','en',now).includes('/news/2026-12-07-en.html#carols'));
 assert.equal(api.forPlace('hala',new Date('2026-12-09T12:00:00Z')).filter(x=>x.id==='weekly-2026-12-07-carols').length,0);
 assert.equal(api.forPlace('zoo-wroclaw',now).filter(x=>x.id==='weekly-2026-11-30-transport').length,0);
});
test('Five sourced language pages preserve the image and local preview language',()=>{
 for(const lang of ['he','en','pl','de','cs']){
  const suffix=lang==='he'?'':'-'+lang,page=fs.readFileSync('news/2026-12-07'+suffix+'.html','utf8');
  assert.ok(page.includes('<html lang="'+lang+'"'));assert.equal((page.match(/<article /g)||[]).length,9);
  assert.ok(page.includes('https://wroc-love.com/news/2026-12-07'+suffix+'.html'));
  assert.match(page,/<article id="kudowa" data-status="announced">/);
  assert.ok(page.includes('1420472-wroclawskie-koledowanie'));
  assert.ok(page.includes('13-grudnia-konczy-sie-remont-trasy-kolejowej-do-kudowy-zdroju'));
  assert.ok(!page.includes('\u2014'));
  if(lang!=='he')assert.ok(!/[\u0590-\u05ff]/.test(page));
 }
 assert.equal(createHash('sha256').update(fs.readFileSync('assets/news/2026-12-07-wroc-love-original.png')).digest('hex'),'bd3bb06a0760c5db9dafb264e56b738ea042296be98b7838abd2cc33131137fe');
});
test('Dwarf paragraphs retain complete dates and street abbreviations',()=>{
 const expected={pl:['4 grudnia','SP nr 22','ul. Karpnickiej'],de:['4. Dezember','Grundschule 22','Karpnicka'],cs:['4. prosince','školou č. 22','ulici Karpnicka'],en:['4 December','Primary School 22','Karpnicka Street'],he:['ב־4 בדצמבר','בית ספר 22','Karpnicka']};
 for(const [lang,phrases] of Object.entries(expected)){
  const page=fs.readFileSync('news/2026-12-07'+(lang==='he'?'':'-'+lang)+'.html','utf8');
  const paragraph=page.match(/<article id="dwarf"[\s\S]*?<\/article>/)[0];
  for(const phrase of phrases)assert.ok(paragraph.includes(phrase),lang+' missing '+phrase);
 }
});
