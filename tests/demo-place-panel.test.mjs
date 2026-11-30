import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
test('both public examples expose canonical media and guide editions in five languages',()=>{
 const window={location:{origin:'https://wroc-love.com'}};
 const document={documentElement:{lang:'en'},addEventListener(){}};
 const context={window,document,URLSearchParams};
 for(const f of ['data/place-catalog.js','place-panel-copy.js','guide-video.js','place-panel.js'])runInNewContext(read(f),context);
 for(const lang of ['he','en','pl','de','cs'])for(const id of ['rynek','czarna-magia','university','japanese','hala','fountain']){
  const place=window.WROC_CATALOG.getPlace(id),html=window.WROC_PLACE_PANEL.popup(place,lang);
  assert.match(html,new RegExp(`data-panel-place="${id}"`));
  assert.match(html,new RegExp(`data-panel-language="${lang}"`));
  assert.match(html,/data-place-panel-action="photos"/);assert.match(html,/data-place-panel-action="about"/);
  assert.match(html,/google\.com\/maps\/dir/);assert.doesNotMatch(html,/data-add-memory|data-record-visit/);
  const source=window.WROC_GUIDE_VIDEO.sourceFor(id,lang);
  if(source){assert.match(html,/guide-video-action/);assert.equal(source,lang==='he'?(place.media.guideVideos.he||place.media.guideVideos.en):place.media.guideVideos.en);}
  if(lang!=='he')assert.doesNotMatch(html,/[\u0590-\u05ff]/);
 }
});
test('demo loads existing public media dependencies before its renderer and uses canonical popup',()=>{
 const html=read('personal-trip.html');
 for(const f of ['data/youtube-video-hosting.js','youtube-video.js','guide-video.js','place-panel-copy.js','place-panel.js']){
  assert.ok(html.indexOf('/'+f)>-1,f);assert.ok(html.indexOf('/'+f)<html.indexOf('/personal-trip.js'));
 }
 assert.match(html,/place-panel\.css/);assert.match(html,/guide-video\.css/);
 assert.match(read('personal-trip.js'),/WROC_PLACE_PANEL\.popup\(place, language\)/);
 assert.doesNotMatch(read('personal-trip.js'),/personal: true/);
});
test('public demo media view excludes portraits without mutating canonical records or guide editions',()=>{
 const window={};runInNewContext(read('data/place-catalog.js'),{window});const original=window.WROC_CATALOG;
 const before=original.getPlace('university');const photos=[...before.media.photos];
 runInNewContext(read('demo-place-catalog.js'),{window});
 assert.equal(original.getPlace('university'),before);assert.deepEqual(Array.from(before.media.photos),photos);
 assert.equal(window.WROC_CATALOG.getPlace('university').media.photos.length,6);
 assert.equal(window.WROC_CATALOG.getPlace('rynek').media.photos.length,38);
 assert.equal(window.WROC_CATALOG.getPlace('japanese').media.photos.length,8);
 assert.equal(window.WROC_CATALOG.getPlace('hala').media.photos.length,16);
 assert.deepEqual(window.WROC_CATALOG.getPlace('japanese').media.guideVideos,original.getPlace('japanese').media.guideVideos);
 assert.ok(window.WROC_CATALOG.getPlace('rynek').media.videos.every(x=>!x.includes('wl_HlDde4n8')));
 assert.ok(window.WROC_CATALOG.getPlace('fountain').media.videos.every(x=>!x.includes('j8HliEzlKG0')));
 assert.match(read('build-static.mjs'),/"demo-place-catalog\.js"/);
});
