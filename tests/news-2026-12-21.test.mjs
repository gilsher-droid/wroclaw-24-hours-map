import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {createHash} from 'node:crypto';
const window={};for(const f of ['data/place-catalog.js','data/now-in-wroclaw.js','data/place-visit-updates.js','place-visit-updates.js'])vm.runInNewContext(fs.readFileSync(f,'utf8'),{window,console});
const items=window.WROC_NOW_IN_WROCLAW_ITEMS.filter(x=>x.startDate==='2026-12-21');
test('December21 distinguishes actual opening, future fee and construction',()=>{
 assert.equal(items.length,9);assert.equal(new Set(items.map(x=>x.id)).size,9);
 const by=id=>items.find(x=>x.id==='weekly-2026-12-21-'+id);
 assert.equal(by('flowering-jungle').status,'confirmed');assert.equal(by('flowering-jungle').eventStartDate,'2026-12-19');assert.equal(by('flowering-jungle').eventEndDate,'2027-01-31');
 assert.equal(by('tourist-fee').status,'announced');assert.equal(by('tourist-fee').eventStartDate,'2027-02-01');assert.equal(by('new-years-eve').status,'announced');assert.equal(by('s8-construction').eventStartDate,'2026-12-18');
 for(const x of items){assert.equal(x.endDate,'2026-12-27');assert.ok(!('coordinates' in x));}
});
test('Five pages retain full date, facts, source links, brand and audience language',()=>{
 const phrases={he:['1 בפברואר 2027','אינו מקנה זכאות','עד 13:00','אין בדיווח פתיחת'],en:['1 February 2027','Israeli passport alone does not qualify','until 13:00','not an opening announcement'],pl:['1 lutego 2027','paszport izraelski','do 13:00','nie komunikat o otwarciu'],de:['1. Februar 2027','israelischer Pass allein','bis 13:00','keine Verkehrsfreigabe'],cs:['1. února 2027','izraelský pas nestačí','do 13:00','oznámení otevření']};
 for(const lang of ['he','en','pl','de','cs']){
  const suffix=lang==='he'?'':'-'+lang,html=fs.readFileSync('news/2026-12-21'+suffix+'.html','utf8');
  assert.ok(html.includes('<html lang="'+lang+'"'));assert.ok(html.includes('https://wroc-love.com/news/2026-12-21'+suffix+'.html'));assert.equal((html.match(/<article /g)||[]).length,9);
  for(const p of phrases[lang])assert.ok(html.includes(p),lang+': '+p);
  assert.ok(html.includes('zoo.wroclaw.pl/en/opening-hours/'));assert.ok(html.includes('gov.pl/web/dolnoslaski-uw/'));assert.ok(!/[\u2013\u2014]/.test(html));
  if(lang!=='he')assert.ok(!/[\u0590-\u05ff]/.test(html));
 }
 assert.equal(createHash('sha256').update(fs.readFileSync('assets/news/2026-12-21-wroc-love-original.png')).digest('hex'),'bd3bb06a0760c5db9dafb264e56b738ea042296be98b7838abd2cc33131137fe');
});
test('Existing botanical place uses current confirmed notice and expires January31',()=>{
 const api=window.WROC_PLACE_VISITS,now=new Date('2026-12-21T12:00:00Z');
 const current=api.forPlace('wroclaw-botanical-garden',now);
 assert.ok(current.some(x=>x.id==='weekly-2026-12-21-flowering-jungle'&&x.status==='confirmed'));
 assert.ok(!current.some(x=>x.id==='weekly-2026-12-14-flowering-jungle'));
 assert.ok(api.html('wroclaw-botanical-garden','pl',now).includes('/news/2026-12-21-pl.html#flowering-jungle'));
 assert.ok(!api.forPlace('wroclaw-botanical-garden',new Date('2027-02-01T12:00:00Z')).some(x=>x.id==='weekly-2026-12-21-flowering-jungle'));
});
