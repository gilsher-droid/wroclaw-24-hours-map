import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
function setup(){
 const nodes=[];
 const document={createElement(tag){const n={tag,children:[],events:{},append(...c){this.children.push(...c)},addEventListener(t,fn){this.events[t]=fn},remove(){this.removed=true}};nodes.push(n);return n}};
 const L={divIcon:options=>options,marker:(coordinates,options)=>({coordinates,options})};
 const window={};runInNewContext(read('public-photo-pin.js'),{window,document,L});return {create:window.WROC_PHOTO_PIN.create,nodes};
}
test('photo pins keep numbered badge, safe title, keyboard activation and map geometry',()=>{
 const {create}=setup();const title='<img src=x onerror=alert(1)>';
 const marker=create({photo:'/public-photo.jpg',number:3,title});
 assert.equal(marker.options.title,title);assert.equal(marker.options.alt,title);assert.equal(marker.options.keyboard,true);
 const icon=marker.options.icon;assert.deepEqual(Array.from(icon.iconSize),[56,64]);assert.deepEqual(Array.from(icon.iconAnchor),[28,63]);
 assert.equal(icon.html.children[0].src,'/public-photo.jpg');assert.equal(icon.html.children[0].alt,'');
 assert.equal(icon.html.children[1].textContent,'3');assert.equal(icon.html.innerHTML,undefined);
});
test('missing or failed photo keeps a visible numbered fallback',()=>{
 const {create}=setup();const absent=create({number:2,title:'stop'}).options.icon.html;
 assert.equal(absent.children.length,1);assert.equal(absent.children[0].textContent,'2');
 const failed=create({photo:'/broken.jpg',number:1,title:'stop'}).options.icon.html;
 failed.children[0].events.error();assert.equal(failed.children[0].removed,true);assert.equal(failed.children[1].textContent,'1');
});
test('public demo retains routes, layer clearing, popups and card click behavior',()=>{
 const script=read('personal-trip.js');
 assert.match(script,/oldtown: \['rynek', 'czarna-magia', 'university'\], green: \['japanese', 'hala', 'fountain'\]/);
 assert.match(script,/photo: place\.media\.thumbnail \|\| photo, number: index \+ 1/);
 assert.match(script,/layer\?\.clearLayers\(\)/);assert.match(script,/marker\.bindPopup\(window\.WROC_PLACE_PANEL\.popup\(place, language\)/);assert.match(script,/marker\.openPopup\(\)/);
 assert.doesNotMatch(script,/className: 'demo-marker'/);
 const html=read('personal-trip.html');assert.ok(html.indexOf('/public-photo-pin.js')<html.indexOf('/personal-trip.js'));
 assert.match(read('build-static.mjs'),/"public-photo-pin\.js"/);
});
test('actual demo renderer keeps both ordered routes and localized clickable markers in five languages',()=>{
 const script=read('personal-trip.js');
 const renderer=script.slice(script.indexOf('  function renderDemo()'),script.indexOf('  function setLanguage('));
 const catalogWindow={};runInNewContext(read('data/place-catalog.js'),{window:catalogWindow});
 for(const language of ['he','en','pl','de','cs'])for(const [demo,ids] of Object.entries({oldtown:['rynek','czarna-magia','university'],green:['japanese','hala','fountain']})){
  const drawn=[];const nodes=[];const root={replaceChildren(){},append(){}};
  const node=(tag,value,className)=>{const n={tag,textContent:value,className,style:{},children:[],append(...c){this.children.push(...c)},addEventListener(type,fn){this[type]=fn},setAttribute(){},remove(){}};nodes.push(n);return n};
  const document={createElement:tag=>node(tag),querySelector:()=>root,querySelectorAll:()=>[]};
  const layer={clearLayers(){drawn.length=0}};
  const map={setView(){},fitBounds(){},stop(){},invalidateSize(){}};
  const L={divIcon:x=>x,marker:(c,options)=>({options,setLatLng(coords){this.coords=coords;return this},addTo(){drawn.push(this);return this},bindPopup(p){this.popup=p},openPopup(){this.opened=true}}),polyline:()=>({addTo(){}})};
  const window={L,WROC_CATALOG:catalogWindow.WROC_CATALOG,WROC_PLACE_PANEL:{popup:(p,l)=>`${p.id}:${l}`}};
  const context={window,L,document,node,language,demo,map,layer,demos:{[demo]:ids},text:x=>x,matchMedia:()=>({matches:true})};
  runInNewContext(read('public-photo-pin.js')+'\n'+renderer+'\nrenderDemo();renderDemo();',context);
  assert.equal(drawn.length,3,`${language}/${demo} duplicated markers`);
  drawn.forEach((m,i)=>{
   const p=window.WROC_CATALOG.getPlace(ids[i]);
   assert.deepEqual(Array.from(m.coords),[p.location.coordinates.lat,p.location.coordinates.lng]);
   assert.equal(m.options.title,`${i+1}. ${p.name[language]||p.localName}`);
   const face=m.options.icon.html;assert.equal(face.children.at(-1).textContent,String(i+1));
   assert.equal(face.children[0].src,p.media.thumbnail||p.media.photos[0]);assert.ok(m.popup);
  });
 }
});
