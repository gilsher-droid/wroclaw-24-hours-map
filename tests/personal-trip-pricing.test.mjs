import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
const root=resolve(import.meta.dirname,'..');
const read=f=>readFileSync(resolve(root,f),'utf8');
const window={};runInNewContext(read('personal-trip-pricing.js'),{window});
const pricing=window.WROC_PERSONAL_PRICING;
test('full-total conversion matches the server and independently rounds rational ECB rates in five languages',()=>{
  const php=process.env.PHP_BINARY||'php';
  for(const [lang,currency,rate] of [['he','ILS',353700],['en','GBP',83400],['de','EUR',100000],['pl','PLN',443250],['cs','CZK',2433100]]){
    for(let days=1;days<=10;days++){
      const client=pricing.quote(lang,days);
      assert.equal(client.currency,currency);assert.equal(client.baseDailyILS,50);
      const n=BigInt(days*50)*BigInt(rate), d=353700n;
      assert.equal(client.total,Number(n/d+(n%d?1n:0n)));
      const server=JSON.parse(execFileSync(php,['-r','require $argv[1]; echo json_encode(tripRequestPrice($argv[2],(int)$argv[3]));',resolve(root,'bluehost-api/public/trip-requests/pricing.php'),lang,String(days)],{encoding:'utf8'}));
      assert.equal(JSON.stringify(server),JSON.stringify(client));
    }
  }
  assert.equal(pricing.quote('de',3).total,43); // ceil(150 / 3.537), not ceil(50 / 3.537) * 3 = 45
  assert.equal(pricing.quote('pl',3).total,188);
  assert.equal(pricing.quote('he',10).total,500);
});
test('invalid planning scope cannot produce a client quote and pricing loads before the form',()=>{
  for(const days of [0,11,-1,1.5,NaN,Infinity,'3'])assert.equal(pricing.quote('en',days),null);
  for(const language of ['unknown','constructor','__proto__','toString'])assert.equal(pricing.quote(language,3),null);
  const html=read('personal-trip.html');assert.ok(html.indexOf('/personal-trip-pricing.js')<html.indexOf('/personal-trip.js'));
  assert.match(read('build-static.mjs'),/"personal-trip-pricing\.js"/);
  assert.doesNotMatch(html,/<select name="currency"/);
});

test('dated internal price snapshot remains consistent while public copy stays concise',()=>{
  const snapshot=JSON.parse(read('personal-trip-fx.json'));
  assert.equal(snapshot.version,pricing.version);assert.equal(snapshot.rateDate,pricing.rateDate);
  assert.equal(snapshot.source,pricing.source);
  const copyWindow={};runInNewContext(read('personal-trip-copy.js'),{window:copyWindow});
  for(const lang of ['he','en','de','pl','cs']){
    const p=pricing.quote(lang,3);
    assert.equal(p.rateNumerator,Math.round(Number(snapshot.ratesPerEUR[p.currency])*100000));
    assert.doesNotMatch(copyWindow.WROC_PERSONAL_COPY[lang].process3text,/24/);
    assert.doesNotMatch(copyWindow.WROC_PERSONAL_COPY[lang].priceNote,/ILS|50|₪/);
    const delivery=execFileSync(process.env.PHP_BINARY||'php',['-r','require $argv[1]; echo tripRequestDelivery($argv[2]);',resolve(root,'bluehost-api/public/trip-requests/pricing.php'),lang],{encoding:'utf8'});
    assert.doesNotMatch(delivery,/24/);assert.doesNotMatch(delivery,/Synthetic/);
  }
});
