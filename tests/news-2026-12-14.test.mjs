import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {createHash} from 'node:crypto';
const window={};for(const f of ['data/place-catalog.js','data/now-in-wroclaw.js','data/place-visit-updates.js','place-visit-updates.js'])vm.runInNewContext(fs.readFileSync(f,'utf8'),{window,console});
const items=window.WROC_NOW_IN_WROCLAW_ITEMS.filter(x=>x.startDate==='2026-12-14');
test('December14 edition separates current operation, ceremony and plans',()=>{
 assert.equal(items.length,7);assert.equal(new Set(items.map(x=>x.id)).size,7);
 const by=id=>items.find(x=>x.id==='weekly-2026-12-14-'+id);
 assert.equal(by('flowering-jungle').status,'announced');assert.equal(by('flowering-jungle').eventStartDate,'2026-12-19');assert.equal(by('flowering-jungle').eventEndDate,'2027-01-31');
 assert.equal(by('lesnica-market').status,'confirmed');assert.equal(by('lesnica-market').eventStartDate,'2026-12-11');assert.equal(by('lesnica-market').eventEndDate,'2026-12-20');
 assert.equal(by('hotel-ceremony').eventStartDate,'2026-12-07');assert.equal(by('holiday-shopping').status,'announced');
 for(const x of items){assert.equal(x.endDate,'2026-12-20');assert.ok(!('coordinates' in x));}
});
test('Five language pages preserve source image, full useful paragraphs and source links',()=>{
 const phrases={he:['מאפריל 2026','לא נפתחה','אוטובוסים חלופיים'],en:['since April 2026','Not open yet','replacement buses'],pl:['od kwietnia 2026','Jeszcze nie działa','autobusy zastępcze'],de:['seit April 2026','Noch nicht geöffnet','Ersatzbusse'],cs:['od dubna 2026','Zatím není otevřena','náhradní autobusy']};
 for(const lang of ['he','en','pl','de','cs']){
  const s=lang==='he'?'':'-'+lang,html=fs.readFileSync('news/2026-12-14'+s+'.html','utf8');
  assert.ok(html.includes('<html lang="'+lang+'"'));assert.ok(html.includes('https://wroc-love.com/news/2026-12-14'+s+'.html'));assert.equal((html.match(/<article /g)||[]).length,7);
  for(const p of phrases[lang])assert.ok(html.includes(p),lang+': '+p);
  assert.ok(html.includes('starakopalnia.pl/tygiel/'));assert.ok(html.includes('krakow.pip.gov.pl'));assert.ok(!html.includes('Bilbao'));assert.ok(!/[\u2013\u2014]/.test(html));
  if(lang!=='he')assert.ok(!/[\u0590-\u05ff]/.test(html));
 }
 assert.equal(createHash('sha256').update(fs.readFileSync('assets/news/2026-12-14-wroc-love-original.png')).digest('hex'),'bd3bb06a0760c5db9dafb264e56b738ea042296be98b7838abd2cc33131137fe');
});
test('Botanical event enriches existing place and expires after January31',()=>{
 const api=window.WROC_PLACE_VISITS;assert.ok(api.html('wroclaw-botanical-garden','pl',new Date('2026-12-20T12:00:00Z')).includes('/news/2026-12-14-pl.html#flowering-jungle'));
 assert.equal(api.forPlace('wroclaw-botanical-garden',new Date('2027-02-01T12:00:00Z')).filter(x=>x.id==='weekly-2026-12-14-flowering-jungle').length,0);
});
