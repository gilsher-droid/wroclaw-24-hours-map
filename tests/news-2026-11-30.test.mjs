import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {createHash} from 'node:crypto';
const window={};
for(const file of ['data/place-catalog.js','data/now-in-wroclaw.js','data/place-visit-updates.js','place-visit-updates.js'])vm.runInNewContext(fs.readFileSync(file,'utf8'),{window,console});
const current=window.WROC_NOW_IN_WROCLAW_ITEMS.filter(x=>x.startDate==='2026-11-30');
test('Current news preserves the opening/programme distinction and expiring service advice',()=>{
 assert.equal(current.length,8);
 assert.equal(current.find(x=>x.id.endsWith('-huta')).status,'confirmed');
 for(const id of ['partynice','tram','weekend','daisy','regional'])assert.equal(current.find(x=>x.id.endsWith('-'+id)).status,'announced');
 assert.equal(current.find(x=>x.id.endsWith('-daisy')).endDate,'2026-11-30');
 assert.equal(current.find(x=>x.id.endsWith('-transport')).endDate,'2026-12-04');
 for(const x of current){assert.equal(x.verifiedAt,'2026-11-30');assert.ok(!('coordinates' in x));if(x.status==='confirmed')assert.ok(x.eventStartDate<=x.verifiedAt);}
});
test('Existing place identities and coordinates are preserved; notices expire and localize',()=>{
 assert.equal(Object.keys(window.WROC_CATALOG.places).length,347);
 assert.equal(Object.keys(window.WROC_CATALOG.aliases).length,269);
 const api=window.WROC_PLACE_VISITS;
 assert.ok(api.html('rynek','de',new Date('2026-11-30T12:00:00Z')).includes('/news/2026-11-30-de.html#weekend'));
 assert.equal(api.forPlace('ksiaz-castle',new Date('2026-12-01T12:00:00Z')).filter(x=>x.id==='weekly-2026-11-30-daisy').length,0);
 assert.equal(api.forPlace('zoo-wroclaw',new Date('2026-12-05T12:00:00Z')).filter(x=>x.id==='weekly-2026-11-30-transport').length,0);
});
test('All five bulletin pages have eight sourced stories; foreign pages contain no Hebrew',()=>{
 for(const lang of ['he','en','pl','de','cs']){
  const suffix=lang==='he'?'':'-'+lang,page=fs.readFileSync('news/2026-11-30'+suffix+'.html','utf8');
  assert.ok(page.includes('<html lang="'+lang+'"'));assert.equal((page.match(/<article /g)||[]).length,8);
  for(const id of ['huta','partynice','tram','road','weekend','daisy','regional','transport'])assert.ok(page.includes('id="'+id+'"'));
  assert.ok(page.includes('https://wroc-love.com/news/2026-11-30'+suffix+'.html'));
  assert.match(page,/<article id="partynice" data-status="announced">/);
  assert.match(page,/<article id="daisy" data-status="announced">/);
  assert.ok(page.includes('mpk.wroc.pl/komunikat/1173/'));
  assert.ok(!page.includes('\u2014'));
  if(lang!=='he')assert.ok(!/[\u0590-\u05ff]/.test(page));
 }
 assert.equal(createHash('sha256').update(fs.readFileSync('assets/news/2026-11-30-wroc-love-original.png')).digest('hex'),'bd3bb06a0760c5db9dafb264e56b738ea042296be98b7838abd2cc33131137fe');
});
