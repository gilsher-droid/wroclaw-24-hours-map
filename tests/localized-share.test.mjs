import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';
const root=resolve(import.meta.dirname,'..');
test('social crawlers receive native-language previews before JavaScript runs',()=>{
 const expected={he:'he_IL',en:'en_GB',pl:'pl_PL',de:'de_DE',cs:'cs_CZ'};
 for(const [lang,locale] of Object.entries(expected)) for(const map of ['home','map','premium','moshe','lifestyle','excursions','cultural','nearby','personal-trip']){
  const html=readFileSync(resolve(root,`dist/client/share/${lang}/${map}.html`),'utf8');
  assert.ok(html.includes(`<html lang="${lang}"`));
  assert.ok(html.includes(`og:locale" content="${locale}"`));
  const title=html.match(/og:title" content="([^"]+)"/)[1];
  const description=html.match(/og:description" content="([^"]+)"/)[1];
  assert.ok(title.length>10&&description.length>30);
  if(lang!=='he')assert.doesNotMatch(title+description,/[\u0590-\u05ff]/);
  assert.ok(html.includes(`?lang=${lang}`));
  assert.ok(html.includes('key!=="lang"'));
  assert.ok(html.includes('target.searchParams.set(key,value)'));
  assert.ok(html.includes('location.replace(target.href+location.hash)'));
  assert.ok(html.includes(`og:url" content="https://wroc-love.com/share/${lang}/${map}.html"`));
 }
 assert.ok(existsSync(resolve(root,'dist/client/assets/logo.png')));
});

test('personal-map request previews are safe without executing JavaScript',()=>{
 const image='https://wroc-love.com/assets/rynek-market-square.jpg';
 for(const lang of ['he','en','pl','de','cs']){
  const html=readFileSync(resolve(root,`dist/client/share/${lang}/personal-trip.html`),'utf8');
  if(lang!=='he')assert.doesNotMatch(html,/[\u0590-\u05ff]/,`${lang}: no Hebrew in crawler response`);
  assert.ok(html.includes(`og:image" content="${image}"`));
  assert.ok(html.includes(`twitter:image" content="${image}"`));
  assert.ok(html.includes('og:image:alt" content="Wrocław Market Square"'));
  assert.ok(html.includes(`/personal-trip.html?lang=${lang}`));
  assert.doesNotMatch(html,/mailto:|[\w.+-]+@gmail\.com/i);
 }
 const direct=readFileSync(resolve(root,'dist/client/personal-trip.html'),'utf8');
 assert.doesNotMatch(direct,/[\u0590-\u05ff]/,'direct links and first paint have an English fallback');
 const head=direct.split('</head>')[0];
 assert.ok(head.includes(`twitter:image" content="${image}"`));
});
