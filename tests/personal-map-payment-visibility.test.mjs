import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
const copySource=read('personal-map-payment-copy.js');
function portal(lang){
 const elements=new Map();const element=()=>({dataset:{},textContent:'',value:'',listeners:{},addEventListener(k,f){this.listeners[k]=f;},focus(){this.focused=true;}});
 const keys=['title','intro','label','open','privacy','noOffer','request','free','error','home','language'];
 const localized=keys.map(k=>Object.assign(element(),{dataset:{copy:k}})),home=[element(),element()];
 for(const id of ['#language','#open-proposal','#proposal-link','#entry-status','[data-request]'])elements.set(id,element());
 const location={search:'?lang='+lang,assigned:null,assign(url){this.assigned=url;}};
 const document={documentElement:{},querySelector:s=>elements.get(s),querySelectorAll:s=>s==='[data-copy]'?localized:home};
 const window={};runInNewContext(copySource,{window});runInNewContext(read('personal-map-payment.js'),{window,document,location,URLSearchParams,URL});
 const submit=value=>{elements.get('#proposal-link').value=value;location.assigned=null;elements.get('#open-proposal').listeners.submit({preventDefault(){}});return location.assigned;};
 return {submit,elements,location,document,localized,copy:window.WROC_PAYMENT_ENTRY_COPY[lang]};
}
const token='a'.repeat(32)+'.'+'b'.repeat(64),valid='https://api.wroc-love.com/personal-trips/?action=pay-quote&token='+token;
for(const lang of ['he','en','pl','de','cs'])test('private link gateway: '+lang,()=>{
 const p=portal(lang);assert.equal(p.document.documentElement.lang,lang);assert.equal(p.submit(valid),valid);
 for(const invalid of ['',valid+'&redirect=https://evil.test',valid+'&token='+token,valid.replace('api.wroc-love.com','api.wroc-love.com.evil.test'),valid.replace('https:','http:'),valid.replace('https://','https://user:pass@'),valid.replace('pay-quote','pay-order'),valid+'#fragment',valid.replace('/personal-trips/','/api/paypal/orders'),valid.replace(token,'a'.repeat(31)+'.'+'b'.repeat(64)),valid.replace('https://','javascript:')])assert.equal(p.submit(invalid),null,invalid);
 assert.equal(p.elements.get('#entry-status').textContent,p.copy.error);assert.equal(p.elements.get('[data-request]').href,'/personal-trip.html?lang='+lang+'#request');
 if(lang!=='he')for(const e of p.localized)assert.doesNotMatch(e.textContent,/[א-ת]/);
});
test('unknown and prototype language keys use the English fallback',()=>{
 for(const lang of ['unknown','constructor','__proto__','toString']){const p=portal(lang);assert.equal(p.document.documentElement.lang,'en');assert.equal(p.elements.get('[data-request]').href,'/personal-trip.html?lang=en#request');assert.equal(p.localized[0].textContent,'Pay for your personal map');}
});
test('gateway cannot store or transmit private link on the public origin',()=>{
 const html=read('personal-map-payment.html'),script=read('personal-map-payment.js');
 assert.match(html,/connect-src 'none'; form-action 'none'/);assert.match(html,/name="referrer" content="no-referrer"/);
 const input=html.match(/<input id="proposal-link"[^>]*>/)[0];assert.doesNotMatch(input,/\bname=/);assert.match(input,/autocomplete="off"/);
 for(const s of [html,script])assert.doesNotMatch(s,/fetch\(|XMLHttpRequest|localStorage|sessionStorage|sendBeacon|analytics\.js|telemetry|mailto:|gtag\(|fbq\(/);
});
async function checkout(state,lang,options={}){
 const text={paid:'paid',expired:'expired',pending:'pending',review:'review',before:'before',loading:'loading',accepted:'accepted',unavailable:'unavailable',error:'error'};
 const current={state,accepted:state!=='offered',currency:'EUR',expired:false,clientId:'synthetic-public-client',locale:{he:'he_IL',en:'en_US',pl:'pl_PL',de:'de_DE',cs:'cs_CZ'}[lang],...options};
 const events={},currency={selectedOptions:[{dataset:{amount:'50.00'}}],value:'EUR',addEventListener(){}};
 const button={},form={elements:{currency},querySelector:()=>button,addEventListener(k,f){events[k]=f;},reportValidity:()=>true};
 const nodes={'#payment-area':{},'#payment-confirmation':{focus(){}},'#paid-total':{},'#paid-next':{},'#proposal':form,'#payment-copy':{textContent:JSON.stringify(text)},'#payment-status':{},'#total':{},'#accept':{},'#paypal-buttons':{},'#payment-refresh':{addEventListener(){}},'meta[name="csrf-token"]':{content:'synthetic'},'meta[name="csp-nonce"]':{content:'synthetic'}};
 if(options.legacyMarkup) { delete nodes['#payment-confirmation']; delete nodes['#paid-total']; delete nodes['#paid-next']; }
 const calls=[],scripts=[],rendered=[];
 const document={querySelector:s=>nodes[s],createElement:()=>({setAttribute(){}}),head:{append(s){scripts.push(s);s.onload();}}};
 const window={paypal:{Buttons(cfg){return {async render(selector){rendered.push({selector,cfg});}}}}};
 const fetch=async(url,opts)=>{calls.push(url);return {ok:true,json:async()=>current};};
 runInNewContext(read('bluehost-api/public/personal-trips/payment-checkout.js'),{document,window,location:{search:'?token='+token},URL,URLSearchParams,fetch});
 await new Promise(r=>setImmediate(r));return {nodes,calls,scripts,rendered,current};
}
for(const lang of ['he','en','pl','de','cs'])test('SDK rendering and nonpayment guard states: '+lang,async()=>{
 for(const state of ['offered','payment-pending','needs-review','paid']){
  const p=await checkout(state,lang);assert.equal(p.rendered.length,0,state);assert.equal(p.scripts.length,0,state);assert.equal(p.nodes['#paypal-buttons'].hidden,true,state);assert.deepEqual(p.calls,['?action=pay-status']);
 }
 for(const state of ['accepted','payment-created']){
  const p=await checkout(state,lang);assert.equal(p.rendered.length,1);assert.equal(p.nodes['#paypal-buttons'].hidden,false);assert.equal(p.nodes['#payment-status'].textContent,'accepted');
  const sdk=new URL(p.scripts[0].src);assert.equal(sdk.hostname,'www.paypal.com');assert.equal(sdk.searchParams.get('locale'),p.current.locale);assert.equal(sdk.searchParams.get('currency'),'EUR');assert.deepEqual(p.calls,['?action=pay-status']);
 }
 const expired=await checkout('accepted',lang,{expired:true});assert.equal(expired.rendered.length,0);assert.equal(expired.nodes['#paypal-buttons'].hidden,true);
 const review=await checkout('needs-review',lang,{expired:true});assert.equal(review.nodes['#payment-status'].textContent,'review');
});

test('payment completion is prominent, paid-only and independent of preparation approval',async()=>{
 for(const preparing of [false,true]){
  const p=await checkout('paid','en',{amount:'5.00',currency:'GBP',preparing});
  assert.equal(p.nodes['#payment-confirmation'].hidden,false);assert.equal(p.nodes['#payment-area'].hidden,true);
  assert.equal(p.nodes['#paid-total'].textContent,'5.00 GBP');assert.equal(p.nodes['#proposal'].hidden,true);
  assert.equal(p.rendered.length,0);assert.deepEqual(p.calls,['?action=pay-status']);
 }
 const p=await checkout('payment-pending','en');assert.equal(p.nodes['#payment-confirmation'].hidden,true);
});

test('new checkout script also works while an already-open legacy page is refreshed',async()=>{
 for(const state of ['accepted','paid']){
  const p=await checkout(state,'en',{legacyMarkup:true});
  assert.equal(p.nodes['#payment-area'].hidden,false);
  assert.equal(p.nodes['#payment-status'].textContent,state==='paid'?'paid':'accepted');
  assert.deepEqual(p.calls,['?action=pay-status']);
 }
});
