(() => {
 'use strict';
 const copies=window.WROC_PAYMENT_ENTRY_COPY;
 const selected=new URLSearchParams(location.search).get('lang');
 const language=['he','en','pl','de','cs'].includes(selected)?selected:'en', copy=copies[language];
 document.documentElement.lang=language;document.documentElement.dir=language==='he'?'rtl':'ltr';document.title=copy.title+' | WROC-LOVE';
 document.querySelectorAll('[data-copy]').forEach(el=>{el.textContent=copy[el.dataset.copy];});
 document.querySelectorAll('[data-home]').forEach(el=>{el.href='/?lang='+language;});
 document.querySelector('[data-request]').href='/personal-trip.html?lang='+language+'#request';
 const selector=document.querySelector('#language');selector.value=language;
 selector.addEventListener('change',()=>{location.assign('/personal-map-payment.html?lang='+selector.value);});
 function proposalDestination(value){
  try{
   const url=new URL(value.trim());const keys=[...url.searchParams.keys()];const token=url.searchParams.get('token');
   if(url.protocol!=='https:'||url.hostname!=='api.wroc-love.com'||url.port||url.username||url.password||url.hash||url.pathname!=='/personal-trips/'||keys.length!==2||!keys.includes('action')||!keys.includes('token')||url.searchParams.get('action')!=='pay-quote'||!/^[a-f0-9]{32}\.[a-f0-9]{64}$/.test(token||''))return null;
   return 'https://api.wroc-love.com/personal-trips/?action=pay-quote&token='+token;
  }catch{return null;}
 }
 document.querySelector('#open-proposal').addEventListener('submit',event=>{
  event.preventDefault();const input=document.querySelector('#proposal-link'),destination=proposalDestination(input.value);
  if(!destination){document.querySelector('#entry-status').textContent=copy.error;input.focus();return;}
  // No storage, analytics, network lookup or public-site query string carries the private link.
  location.assign(destination);
 });
})();
