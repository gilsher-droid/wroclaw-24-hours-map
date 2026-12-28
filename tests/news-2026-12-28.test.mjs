import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {createHash} from 'node:crypto';
const window={};vm.runInNewContext(fs.readFileSync('data/now-in-wroclaw.js','utf8'),{window});
const items=window.WROC_NOW_IN_WROCLAW_ITEMS.filter(x=>x.startDate==='2026-12-28');
test('December28 separates New Year dates and plans from openings',()=>{
 assert.equal(items.length,9);assert.equal(new Set(items.map(x=>x.id)).size,9);
 const by=id=>items.find(x=>x.id==='weekly-2026-12-28-'+id);
 assert.equal(by('carol-procession').eventStartDate,'2027-01-02');
 assert.equal(by('market-new-year').eventEndDate,'2027-01-07');
 assert.equal(by('rail-design-tender').status,'announced');assert.equal(by('jawornik-tower').status,'announced');
 for(const x of items){assert.equal(x.endDate,'2027-01-03');assert.ok(!('coordinates' in x));}
});
test('Five pages retain full practical details, language and sources',()=>{
 const phrases={he:['19:45','סגור','חצות 30-31','15:30','03:00','אמצע 2027'],en:['19:45','Closed on 1 January','midnight 30/31','15:30','03:00','mid-2027'],pl:['19:45','1 stycznia nieczynne','północy 30/31','15:30','03:00','połowie 2027'],de:['19:45','Am 1. Januar geschlossen','Mitternacht 30./31.','15:30','03:00','Mitte 2027'],cs:['19:45','1. ledna zavřeno','půlnoci 30./31.','15:30','03:00','polovině roku 2027']};
 for(const l of Object.keys(phrases)){
 const suffix=l==='he'?'':'-'+l,h=fs.readFileSync('news/2026-12-28'+suffix+'.html','utf8');
 assert.ok(h.includes('<html lang="'+l+'"'));assert.ok(h.includes('https://wroc-love.com/news/2026-12-28'+suffix+'.html'));assert.equal((h.match(/<article /g)||[]).length,9);
 for(const p of phrases[l])assert.ok(h.includes(p),l+':'+p);
 assert.ok(h.includes('plk-sa.pl/'));assert.ok(h.includes('jarmarkbozonarodzeniowy.com'));assert.ok(!/[\u2013\u2014]/.test(h));if(l!=='he')assert.ok(!/[\u0590-\u05ff]/.test(h));
 }
 assert.equal(createHash('sha256').update(fs.readFileSync('assets/news/2026-12-28-wroc-love-original.png')).digest('hex'),'bd3bb06a0760c5db9dafb264e56b738ea042296be98b7838abd2cc33131137fe');
});
