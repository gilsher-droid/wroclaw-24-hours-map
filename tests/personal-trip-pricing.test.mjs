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
test('published daily tariffs and all totals match the server in all five languages',()=>{
  const php=process.env.PHP_BINARY||'php';
  for(const [lang,currency,amount] of [['he','ILS',50],['en','GBP',12],['de','EUR',15],['pl','PLN',63],['cs','CZK',344]]){
    for(let days=1;days<=10;days++){
      const client=pricing.quote(lang,days);
      assert.equal(client.currency,currency);assert.equal(client.dailyAmount,amount);assert.equal(client.total,days*amount);
      const server=JSON.parse(execFileSync(php,['-r','require $argv[1]; echo json_encode(tripRequestPrice($argv[2],(int)$argv[3]));',resolve(root,'bluehost-api/public/trip-requests/pricing.php'),lang,String(days)],{encoding:'utf8'}));
      assert.equal(server.version,pricing.version);assert.equal(server.rateDate,pricing.rateDate);
      for(const key of ['currency','dailyAmount','days','total'])assert.equal(client[key],server[key],`${lang}/${days}/${key}`);
    }
  }
});
test('invalid planning scope cannot produce a client quote and pricing loads before the form',()=>{
  for(const days of [0,11,-1,1.5,NaN,Infinity,'3'])assert.equal(pricing.quote('en',days),null);
  assert.equal(pricing.quote('unknown',3),null);
  const html=read('personal-trip.html');assert.ok(html.indexOf('/personal-trip-pricing.js')<html.indexOf('/personal-trip.js'));
  assert.match(read('build-static.mjs'),/"personal-trip-pricing\.js"/);
  assert.doesNotMatch(html,/<select name="currency"/);
});
