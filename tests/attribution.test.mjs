import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';
const source=readFileSync(new URL('../analytics.js',import.meta.url),'utf8');
function visit(url,{storage=new Map(),referrer='',now=10000000,storageThrows=false}={}) {
 const sent=[],scripts=[],location=new URL(url),clock={now,referrerReads:0};
 class Clock extends Date {static now(){return clock.now;}}
 const window={WROC_ANALYTICS_CONFIG:{ga4MeasurementId:'G-TEST',firstPartyEndpoint:'https://api.wroc-love.com/place-events/'},fetch:(url,options)=>{sent.push(JSON.parse(options.body));return Promise.resolve({ok:true});},setTimeout:()=>1,addEventListener:()=>{}};
 const document={get referrer(){clock.referrerReads++;return referrer;},readyState:'complete',documentElement:{lang:location.searchParams.get('lang')||'en'},head:{appendChild:s=>scripts.push(s)},createElement:()=>({}),addEventListener:()=>{}};
 const unavailable=()=>{throw new Error('Storage unavailable');};
 vm.runInNewContext(source,{window,document,location,URL,URLSearchParams,Date:Clock,console,sessionStorage:storageThrows?{getItem:unavailable,setItem:unavailable,removeItem:unavailable}:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}});
 return {api:window.WROC_ANALYTICS,window,sent,scripts,storage,clock};
}
const landing='https://wroc-love.com/?utm_source=facebook&utm_medium=paid_social&utm_campaign=wang_en&utm_id=12345&utm_content=fb_post_20261120_v1';
const map='https://wroc-love.com/products/interactive-maps/guides.html?lang=en';
test('campaign and exact publication survive consented internal navigation in both providers',()=>{
 const a=visit(landing);assert.equal(a.storage.size,0);assert.equal(a.sent.length,0);a.api.setConsent({analytics:true});a.api.flush();
 const b=visit(map,{storage:a.storage,referrer:landing,now:a.clock.now+10000});b.api.setConsent({analytics:true});b.api.flush();
 const event=b.sent[0].events.find(e=>e.event==='map_open');assert.equal(event.utm_content,'fb_post_20261120_v1');assert.equal(event.utm_id,'12345');assert.equal(event.arrival_source,'facebook');
 const ga=Array.from(b.window.dataLayer,e=>Array.from(e)).find(e=>e[1]==='map_open')[2];assert.equal(ga.utm_campaign,event.utm_campaign);
});
test('old campaign expires, but a new tagged external visit replaces it immediately',()=>{
 const a=visit(landing);a.api.setConsent({analytics:true});
 const expired=visit(map,{storage:a.storage,referrer:landing,now:a.clock.now+1800001});expired.api.setConsent({analytics:true});assert.equal(expired.api.context().utm_campaign,undefined);assert.equal(expired.api.context().arrival_basis,'direct_or_unknown');
 const next=visit(landing.replace('facebook','instagram').replace('wang_en','pergola_en'),{storage:a.storage});next.api.setConsent({analytics:true});assert.equal(next.api.context().utm_campaign,'pergola_en');assert.equal(next.api.context().arrival_source,'instagram');
});
test('external search referrer is preserved through navigation without inventing campaign tags',()=>{
 const a=visit('https://wroc-love.com/',{referrer:'https://www.google.com/search?q=PRIVATE'});a.api.setConsent({analytics:true});
 const b=visit(map,{storage:a.storage,referrer:'https://wroc-love.com/',now:a.clock.now+10000});b.api.setConsent({analytics:true});b.api.flush();
 const e=b.sent[0].events.find(e=>e.event==='map_open');assert.equal(e.arrival_source,'google');assert.equal(e.arrival_medium,'organic');assert.equal(e.utm_campaign,undefined);assert.ok(!JSON.stringify(b.sent).includes('PRIVATE'));
});
test('social referrers do not prove paid placement; unknown traffic is not falsely classified',()=>{
 const a=visit(map,{referrer:'https://l.facebook.com/redirect?secret=x'});a.api.setConsent({analytics:true});assert.equal(a.api.context().arrival_medium,'referral');assert.equal(a.api.context().arrival_basis,'referrer');assert.equal(a.api.context().utm_campaign,undefined);
 const b=visit(map);b.api.setConsent({analytics:true});assert.equal(b.api.context().arrival_source,'direct_or_unknown');
});
test('personal strings in tags and unapproved event parameters never reach collection',()=>{
 const a=visit(map+'&utm_source=facebook&utm_content=person%40example.com&utm_campaign=https%3A%2F%2Fsecret.test&email=private&fbclid=unique-click');a.api.setConsent({analytics:true});a.api.track('place_open',{email:'private@example.com',canonical_place_id:'opera'});a.api.flush();
 const wire=JSON.stringify([a.sent,Array.from(a.window.dataLayer,e=>Array.from(e))]);assert.ok(!/person@|private|unique-click|secret.test/.test(wire));assert.equal(a.api.context().utm_content,undefined);
});
test('withdrawal clears attribution and prevents pending collector batches',()=>{
 const a=visit(landing);a.api.setConsent({analytics:true});a.api.setConsent({analytics:false});a.api.flush();assert.equal(a.sent.length,0);assert.equal(a.storage.has('wroc-analytics-attribution'),false);
});
test('expanded tag batches stay below the collector limit without dropping queued events',()=>{
 const tags=new URLSearchParams({utm_source:'f'.repeat(100),utm_medium:'m'.repeat(100),utm_campaign:'c'.repeat(100),utm_id:'1'.repeat(100),utm_content:'p'.repeat(100)});
 const a=visit('https://wroc-love.com/?'+tags);a.api.setConsent({analytics:true});
 for(let i=0;i<40;i++)a.api.track('place_open',{canonical_place_id:'a'.repeat(100)});
 for(let i=0;i<20;i++)a.api.flush();
 assert.equal(a.sent.reduce((n,b)=>n+b.events.length,0),41);assert.ok(a.sent.every(b=>JSON.stringify(b).length<16000));
});
test('Google ad click markers are not counted as proven organic search or retained',()=>{
 const a=visit(map+'&gclid=PRIVATE-CLICK',{referrer:'https://www.google.com/'});a.api.setConsent({analytics:true});a.api.flush();assert.equal(a.api.context().arrival_source,'google');assert.equal(a.api.context().arrival_medium,'unknown');assert.ok(!JSON.stringify(a.sent).includes('PRIVATE-CLICK'));
});
test('an inherited campaign also expires after inactivity on an already-open map',()=>{
 const a=visit(landing);a.api.setConsent({analytics:true});
 const b=visit(map,{storage:a.storage,referrer:'https://wroc-love.com/',now:a.clock.now+1000});b.api.setConsent({analytics:true});
 assert.equal(b.api.context().utm_campaign,'wang_en');
 b.clock.now+=1800001;b.api.track('place_open',{canonical_place_id:'opera'});b.api.flush();
 const e=b.sent.flatMap(batch=>batch.events).filter(e=>e.event==='place_open').at(-1);
 assert.equal(e.utm_campaign,undefined);assert.equal(e.arrival_basis,'direct_or_unknown');
});
test('an initial declined consent clears any attribution left from an earlier page',()=>{
 const a=visit(landing);a.api.setConsent({analytics:true});assert.ok(a.storage.has('wroc-analytics-attribution'));
 const b=visit(map,{storage:a.storage});b.api.setConsent({analytics:false});
 assert.equal(b.storage.has('wroc-analytics-attribution'),false);b.api.flush();assert.equal(b.sent.length,0);
});

for (const lang of ['he','en','pl','de','cs']) test(`first consent on a map recovers only the public homepage campaign (${lang})`,()=>{
 const home=`https://wroc-love.com/?lang=${lang}&utm_source=youtube&utm_medium=paid_video&utm_campaign=wroc_winter_20261223&utm_content=video_${lang}&gclid=DO-NOT-COPY&email=private%40example.com`;
 const a=visit(map.replace('lang=en',`lang=${lang}`),{referrer:home});
 assert.equal(a.clock.referrerReads,0);assert.equal(a.storage.size,0);assert.equal(a.scripts.length,0);assert.equal(a.sent.length,0);
 a.api.setConsent({analytics:true});a.api.setConsent({analytics:true});a.api.flush();
 const events=a.sent.flatMap(b=>b.events);assert.deepEqual(events.map(e=>e.event),['page_view','map_open']);
 assert.equal(events[1].utm_content,`video_${lang}`);assert.equal(events[1].arrival_basis,'utm');assert.equal(events[1].site_language,lang);
 const config=Array.from(a.window.dataLayer,e=>Array.from(e)).find(e=>e[0]==='config')[2];
 assert.equal(config.campaign_source,'youtube');assert.equal(config.campaign_medium,'paid_video');assert.equal(config.campaign_content,`video_${lang}`);
 assert.equal(new URL(config.page_location).searchParams.has('utm_content'),false);
 assert.ok(!/DO-NOT-COPY|private@|email=/.test(JSON.stringify([events,config,[...a.storage]])));
});

test('homepage fallback requires an exact origin and known map route',()=>{
 for(const referrer of [landing.replace('wroc-love.com','www.wroc-love.com'),landing.replace('https:','http:'),landing.replace('wroc-love.com','wroc-love.com:8443'),landing.replace('https://','https://name:secret@'),landing.replace('/?','/admin/?'),landing.replace('/?','/products/interactive-maps/map.html?'),'https://wroc-love.com.evil.test/?utm_source=youtube']) {
  const a=visit(map,{referrer});a.api.setConsent({analytics:true});assert.equal(a.api.context().utm_campaign,undefined,referrer);
 }
 for(const path of ['/','/personal-trip.html','/products/interactive-maps/unknown.html','/products/interactive-maps/nested/guides.html']) {
  const a=visit('https://wroc-love.com'+path,{referrer:landing});a.api.setConsent({analytics:true});assert.equal(a.api.context().utm_campaign,undefined,path);
 }
 const index=visit(map,{referrer:landing.replace('/?','/index.html?')});index.api.setConsent({analytics:true});assert.equal(index.api.context().utm_campaign,'wang_en');
});

test('current and stored campaigns take priority without merging homepage fields',()=>{
 const current=visit(map+'&utm_source=ig&utm_campaign=new',{referrer:landing});current.api.setConsent({analytics:true});assert.equal(current.api.context().utm_campaign,'new');assert.equal(current.api.context().utm_id,undefined);
 const first=visit(landing.replace('wang_en','stored'));first.api.setConsent({analytics:true});
 const stored=visit(map,{storage:first.storage,referrer:landing});stored.api.setConsent({analytics:true});assert.equal(stored.api.context().utm_campaign,'stored');
 for(const raw of ['broken-json','null',JSON.stringify({values:{utm_campaign:'stale'},lastSeen:1})]) {
  const a=visit(map,{storage:new Map([['wroc-analytics-attribution',raw]]),referrer:landing});a.api.setConsent({analytics:true});assert.equal(a.api.context().utm_campaign,undefined);
 }
});

test('the homepage cannot revive a campaign after inactivity, refusal, or withdrawal',()=>{
 for(const mode of ['expired','delayed-consent','refused','withdrawn','clock-reversed']) {
  const a=visit(map,{referrer:landing,storageThrows:mode==='expired'});
  if(mode==='delayed-consent')a.clock.now+=1800000;
  if(mode==='clock-reversed')a.clock.now--;
  if(mode==='refused')a.api.setConsent({analytics:false});
  if(mode==='withdrawn'){a.api.setConsent({analytics:true});a.api.setConsent({analytics:false});}
  a.api.setConsent({analytics:true});
  if(mode==='expired'){assert.equal(a.api.context().utm_campaign,'wang_en');a.clock.now+=1800000;}
  assert.equal(a.api.context().utm_campaign,undefined,mode);
 }
});

test('storage failure preserves first-consent attribution while explicit QA exclusion prevents all sends',()=>{
 const a=visit(map,{referrer:landing,storageThrows:true});a.api.setConsent({analytics:true});a.api.flush();assert.equal(a.sent[0].events.find(e=>e.event==='map_open').utm_campaign,'wang_en');
 const excluded=visit(map+'&analytics_exclude=1',{referrer:landing,storageThrows:true});excluded.api.setConsent({analytics:true,marketing:true});excluded.api.track('map_open');excluded.api.flush();assert.equal(excluded.sent.length,0);assert.equal(excluded.scripts.length,0);assert.equal(excluded.window.dataLayer,undefined);assert.equal(excluded.clock.referrerReads,0);
});
