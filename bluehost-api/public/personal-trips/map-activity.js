(function(){
 'use strict';
 const c=window.WROC_ALBUM_CONTEXT;if(!c)return;
 const types=new Set(['day_select','place_open','photo_view','video_open','guide_open','navigate','view_select']);
 const scope=c.managedOwner?'&customer='+encodeURIComponent(c.managedOwner):'';let total=0;const recent=new Map();
 window.WROC_PERSONAL_ACTION=(type,data={})=>{
  try{if(!types.has(type)||document.visibilityState!=='visible'||total>=300)return;const signature=JSON.stringify([type,data]),now=Date.now();if(now-(recent.get(signature)||0)<750)return;recent.set(signature,now);if(recent.size>200)recent.delete(recent.keys().next().value);total++;
   const eventId=crypto.randomUUID();fetch('?action=album-event'+scope,{method:'POST',credentials:'same-origin',cache:'no-store',keepalive:true,headers:{'Content-Type':'application/json','X-CSRF-Token':c.csrf,'X-Map-Open-Token':c.usageToken},body:JSON.stringify({type,eventId,...data})}).catch(()=>{});
  }catch{}
 };
 document.addEventListener('click',e=>{const link=e.target.closest?.('[data-map-navigate]');if(link)window.WROC_PERSONAL_ACTION('navigate',{placeId:link.dataset.mapNavigate});const guide=e.target.closest?.('[data-map-guide]');if(guide)window.WROC_PERSONAL_ACTION('guide_open',{placeId:guide.dataset.mapGuide});},true);
 const copy={he:'כדי לשפר את המפה אנו מודדים בחירת ימים, פתיחת מקומות ומדיה ולחיצות ניווט. מידע זה זמין רק לצוות השירות, ללא מעקב מיקום וללא תוכן האלבום הפרטי.',en:'To improve your map, we measure day selections, place and media openings, and navigation clicks. Only our service team can see these actions. We do not track your location or private album content.',pl:'Aby ulepszać mapę, mierzymy wybór dni, otwieranie miejsc i mediów oraz kliknięcia nawigacji. Dane widzi tylko nasz zespół. Nie śledzimy lokalizacji ani prywatnej zawartości albumu.',de:'Zur Verbesserung der Karte erfassen wir Tagesauswahl, geöffnete Orte und Medien sowie Navigationsklicks. Nur unser Serviceteam sieht diese Aktionen. Wir erfassen weder Ihren Standort noch private Albuminhalte.',cs:'Pro zlepšení mapy měříme výběr dnů, otevírání míst a médií a kliknutí na navigaci. Údaje vidí jen náš tým. Nesledujeme polohu ani soukromý obsah alba.'};
 const host=document.querySelector('.album-privacy-note');if(host){const p=document.createElement('p');p.textContent=copy[c.language]||copy.en;host.append(p);}
})();
