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
 const text={paid:'paid',expired:'expired',pending:'pending',review:'review',before:'before',loading:'loading',accepted:'accepted',unavailable:'unavailable',error:'error',refreshPage:'refresh-page',countryInvalid:'choose-country',returnChecking:'checking',cancelled:'cancelled'};
 const current={state,accepted:state!=='offered',currency:'EUR',expired:false,canStartFullPage:true,locale:{he:'he_IL',en:'en_US',pl:'pl_PL',de:'de_DE',cs:'cs_CZ'}[lang],...options};
 const events={},currency={selectedOptions:[{dataset:{amount:'50.00'}}],value:'EUR',addEventListener(){}};
 const button={},form={elements:{currency},querySelector:()=>button,addEventListener(k,f){events[k]=f;},reportValidity:()=>true};
 const country={value:'',setCustomValidity(v){this.validation=v;},addEventListener(){}};
 const buttons=[{value:'card'},{value:'paypal'}];const redirectEvents={};
 const redirect={querySelector:()=>buttons[0],querySelectorAll:()=>buttons,addEventListener(k,f){redirectEvents[k]=f;},reportValidity:()=>!country.validation};
 const config={token,countries:['IL','GB','PL','DE','US'],return:options.return||{}};
 const nodes={'#payment-area':{},'#payment-confirmation':{focus(){}},'#paid-total':{},'#paid-next':{},'#proposal':form,'#payment-copy':{textContent:JSON.stringify(text)},'#payment-status':{},'#total':{},'#accept':{},'#paypal-buttons':{},'#payment-refresh':{addEventListener(){}},'meta[name="csrf-token"]':{content:'synthetic'},'#redirect-payment':redirect,'#billing-country':country,'#billing-countries':{options:[],append(o){this.options.push(o);}},'#payment-session':{textContent:JSON.stringify(config)}};
 if(options.legacyMarkup) { delete nodes['#payment-confirmation']; delete nodes['#paid-total']; delete nodes['#paid-next']; delete nodes['#redirect-payment']; }
 const calls=[],bodies=[],scripts=[],rendered=[];
 const document={documentElement:{lang},querySelector:s=>nodes[s],createElement:()=>({}),head:{append(s){scripts.push(s);throw new Error('No external SDK allowed');}}};
 const window={};const location={search:'?token='+token,assigned:null,assign(v){this.assigned=v;}};
 const fetch=async(url,opts)=>{calls.push(url);bodies.push(Object.fromEntries(opts.body)); if(url==='?action=pay-start')return {ok:true,json:async()=>({state:'payment-created',orderId:'TESTORDER12345',redirectUrl:options.redirectUrl||'https://www.paypal.com/checkoutnow?token=TESTORDER12345'})};if(url==='?action=pay-finish')current.state='paid';return {ok:true,json:async()=>current};};
 runInNewContext(read('bluehost-api/public/personal-trips/payment-checkout.js'),{document,window,location,URL,URLSearchParams,fetch,Intl});
 await new Promise(r=>setImmediate(r));return {nodes,calls,bodies,scripts,rendered,current,location,country,buttons,submit:async(value)=>{country.value=value;await redirectEvents.submit({preventDefault(){},submitter:buttons[0]});}};
}
for(const lang of ['he','en','pl','de','cs'])test('full-page checkout guards and localized named-country list: '+lang,async()=>{
 for(const state of ['offered','payment-pending','needs-review','paid']){
  const p=await checkout(state,lang);assert.equal(p.nodes['#redirect-payment'].hidden,true,state);assert.equal(p.scripts.length,0);assert.deepEqual(p.calls,['?action=pay-status']);
 }
 const p=await checkout('accepted',lang);assert.equal(p.nodes['#redirect-payment'].hidden,false);assert.equal(p.nodes['#billing-countries'].options.length,5);assert.deepEqual(p.calls,['?action=pay-status']);
 if(lang!=='he')for(const o of p.nodes['#billing-countries'].options)assert.doesNotMatch(o.value,/[א-ת]/);
 const expired=await checkout('accepted',lang,{expired:true});assert.equal(expired.nodes['#redirect-payment'].hidden,true);
 const legacyOrder=await checkout('payment-created',lang,{canStartFullPage:false});assert.equal(legacyOrder.nodes['#redirect-payment'].hidden,true);
});
test('selected named country is sent explicitly and checkout uses same-tab navigation only',async()=>{
 const p=await checkout('accepted','en');await p.submit('Israel (IL)');assert.equal(p.bodies.at(-1).country,'IL');assert.equal(p.bodies.at(-1).method,'card');assert.equal(p.location.assigned,'https://www.paypal.com/checkoutnow?token=TESTORDER12345');assert.equal(p.scripts.length,0);
 const bad=await checkout('accepted','en');await bad.submit('not a country');assert.deepEqual(bad.calls,['?action=pay-status']);assert.equal(bad.country.validation,'choose-country');
 for(const url of ['https://evil.test/checkoutnow?token=TESTORDER12345','https://www.paypal.com/checkoutnow?token=OTHER12345']){const q=await checkout('accepted','en',{redirectUrl:url});await q.submit('');assert.equal(q.location.assigned,null);}
});
test('payment completion stays paid-only and return confirmation is a bounded POST',async()=>{
 const p=await checkout('paid','en',{amount:'5.00',currency:'GBP',preparing:true});assert.equal(p.nodes['#payment-confirmation'].hidden,false);assert.equal(p.nodes['#paid-total'].textContent,'5.00 GBP');assert.deepEqual(p.calls,['?action=pay-status']);
 const ret=await checkout('payment-created','en',{return:{state:'c'.repeat(64),orderId:'TESTORDER12345'}});assert.deepEqual(ret.calls,['?action=pay-finish','?action=pay-status']);assert.equal(ret.bodies[0].orderId,'TESTORDER12345');
 const cancel=await checkout('payment-created','en',{return:{state:'c'.repeat(64),orderId:'TESTORDER12345',cancelled:true}});assert.deepEqual(cancel.calls,['?action=pay-status']);assert.equal(cancel.nodes['#payment-status'].textContent,'cancelled');
});
test('already-open legacy markup asks for refresh without loading a popup SDK or charging',async()=>{
 for(const state of ['accepted','paid']){const p=await checkout(state,'en',{legacyMarkup:true});assert.equal(p.nodes['#payment-status'].textContent,state==='paid'?'paid':'refresh-page');assert.equal(p.scripts.length,0);assert.deepEqual(p.calls,['?action=pay-status']);}
});
