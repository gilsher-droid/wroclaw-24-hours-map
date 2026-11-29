(function(){
 'use strict';
 const params=new URLSearchParams(location.search),lang=['he','en','pl','de','cs'].includes(params.get('lang'))?params.get('lang'):'he',copy=window.WROC_NEARBY_COPY[lang],model=window.WROC_NEARBY_MODEL,taxonomy=window.WROC_DINING,catalog=window.WROC_CATALOG;
 const $=id=>document.getElementById(id),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),local=x=>typeof x==='string'?x:x?.[lang]||x?.en||'';
 let centre={lat:51.1097,lng:17.0310},mode='manual',accuracy=null,choose=false,results=[],selected=null,markers=new Map(),pendingCentre=null,requestAbort,geoVersion=0,explicitCentre=false;
 const version=model.coordinator();let filters=model.query();
 for(const key of ['category','venueType','cuisine','dietary'])if(params.has(key)){try{filters=model.query({...filters,[key]:params.get(key)});}catch{}}
 if(params.has('radius'))try{filters=model.query({...filters,radius:Number(params.get('radius'))});}catch{}
 // An explicit canonical place link may select a manual centre. Never treat URL coordinates as GPS.
 let linkedPlaceId=null;
 if(params.has('place')){const p=catalog.getPlace(params.get('place'));if(p&&model.publicPlace(p)){centre=model.centre(p.location.coordinates);explicitCentre=true;linkedPlaceId=p.id;}}
 document.documentElement.lang=lang;document.documentElement.dir=lang==='he'?'rtl':'ltr';document.title=copy.title+' | Wroc-love';$('nearby-home').href='/?lang='+lang;
 // A language change is the same landing, including before analytics consent.
 // Keep its public place, validated filters and campaign tokens in the URL only.
 // Do not persist attribution or forward unrelated/private query parameters.
 document.querySelectorAll('header nav[aria-label="Language"] a[href]').forEach(link=>{
  const nextLang=new URLSearchParams(link.getAttribute('href').split('?')[1]).get('lang');
  if(!['he','en','pl','de','cs'].includes(nextLang))return;
  const next=new URLSearchParams({lang:nextLang});
  if(linkedPlaceId)next.set('place',linkedPlaceId);
  for(const key of ['category','venueType','cuisine','dietary','radius'])if(params.has(key))next.set(key,String(filters[key]));
  for(const key of ['utm_source','utm_medium','utm_campaign','utm_id','utm_content','utm_term']){
   const value=params.get(key)?.trim();
   if(value&&/^[a-z0-9][a-z0-9._~-]{0,99}$/i.test(value))next.set(key,value);
  }
  for(const key of ['analytics_test','analytics_exclude'])if(['0','1'].includes(params.get(key)))next.set(key,params.get(key));
  link.href='?'+next.toString();
 });
 document.querySelectorAll('[data-copy]').forEach(el=>el.textContent=copy[el.dataset.copy]);
 for(const [key,dict] of [['category',taxonomy.quickCategories],['venueType',taxonomy.venueTypes],['cuisine',taxonomy.cuisines],['dietary',taxonomy.dietary]]){const el=$('nearby-'+key);el.innerHTML=(key==='category'?'':`<option value="all">${esc(copy.all)}</option>`)+Object.entries(dict).map(([id,label])=>`<option value="${id}">${esc(label[lang])}</option>`).join('');el.value=filters[key];}
 $('nearby-radius').value=filters.radius;
 $('nearby-options-label').textContent=copy.options;$('nearby-results-link').textContent=copy.showResults;
 $('nearby-radius-less').setAttribute('aria-label',copy.radiusLess);$('nearby-radius-more').setAttribute('aria-label',copy.radiusMore);
 const categoryPaths={all:'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18 M15 8l-2 5-5 2 2-5z',eat:'M5 3v6m3-6v6M3 3v5a3 3 0 0 0 6 0V3M6 11v10M19 21V3c-4 2-4 9 0 9',coffee:'M4 7h13v7a6 6 0 0 1-12 0V7M17 8h2a3 3 0 0 1 0 6h-2M3 21h16M8 3v1m5-1v1',drink:'M4 4h16l-8 9zM12 13v8M7 21h10M8 8h8',museums:'M3 9l9-6 9 6zM5 11v8m7-8v8m7-8v8M3 21h18',sights:'M3 8h18v12H3zM8 8l2-4h4l2 4M16 14a4 4 0 1 1-8 0 4 4 0 0 1 8 0',parks:'M12 2L5 11h4l-5 6h16l-5-6h4zM12 17v5',waterside:'M3 12h18M5 12V7m14 5V7M5 7c4 5 10 5 14 0M3 17q3-3 6 0t6 0t6 0M3 21q3-3 6 0t6 0t6 0',dwarfs:'M5 11l7-9 7 9zM5 12c0 5 3 8 7 10 4-2 7-5 7-10M10 13a2 2 0 1 0 4 0',shopping:'M4 7h16l-1 14H5zM8 8V6a4 4 0 0 1 8 0v2',heritage:'M4 21V5h4V3h3v4h2V3h3v2h4v16zM9 21v-6a3 3 0 0 1 6 0v6'};
 const categorySvg=category=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${categoryPaths[category]||categoryPaths.all}"></path></svg>`;
 $('nearby-radar-legend').textContent=taxonomy.radarLegend[lang];
 const primary=taxonomy.primaryCategories;
 for(const [group,ids]of [['nearby-quick-categories',primary],['nearby-extra-categories',Object.keys(taxonomy.quickCategories).filter(id=>!primary.includes(id))]]){
  $(group).setAttribute('aria-label',copy.category);
  $(group).innerHTML=ids.map(id=>`<button type="button" data-quick-category="${id}">${categorySvg(id)}<span>${esc(taxonomy.quickCategories[id][lang])}</span></button>`).join('');
  $(group).addEventListener('click',event=>{const b=event.target.closest('[data-quick-category]');if(!b)return;$('nearby-category').value=b.dataset.quickCategory;apply();});
 }
 function syncExtraCategory(){const extra=!primary.includes(filters.category),label=taxonomy.moreCategoriesLabel[lang];$('nearby-more-summary').textContent=label+(extra?': '+taxonomy.quickCategories[filters.category][lang]:'');if(extra)$('nearby-more-categories').open=true;}
 const map=window.L?L.map('nearby-map',{scrollWheelZoom:false}).setView([centre.lat,centre.lng],15):null;
 if(map)window.WROC_MAP_TILES.addTo(map);
 const circle=map?L.circle([centre.lat,centre.lng],{radius:filters.radius,color:'#137db0',weight:2,fillOpacity:.05,className:'nearby-radar-boundary',interactive:false}).addTo(map):null;
 const radarRings=map?[1/3,2/3].map(f=>L.circle([centre.lat,centre.lng],{radius:filters.radius*f,color:'#137db0',weight:1,opacity:.35,fill:false,interactive:false,className:'nearby-radar-ring'}).addTo(map)):[];
 const centreIcon=()=>L.divIcon({className:'nearby-centre-handle',html:`<span class="nearby-centre-dot ${mode==='device'?'device':'manual'}" data-centre-mode="${mode}" role="img" aria-label="${esc(mode==='device'?copy.deviceCentre:copy.manualCentre)}"><span class="nearby-centre-pulse"></span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">${mode==='device'?'<circle cx="12" cy="7" r="3"/><path d="M6 21v-4a6 6 0 0 1 12 0v4M12 11v10"/>':'<circle cx="12" cy="12" r="4"/><path d="M12 2v5m0 10v5M2 12h5m10 0h5"/>'}</svg></span>`,iconSize:[48,48],iconAnchor:[24,24]});
 const centreMarker=map?L.marker([centre.lat,centre.lng],{draggable:true,keyboard:true,zIndexOffset:1000,icon:centreIcon(),title:copy.manualTip}).addTo(map):null;
 let accuracyCircle;
 let spotlight,edgeMarker;
 const edgePoint=()=>({lat:centre.lat,lng:centre.lng+filters.radius/(111195*Math.cos(centre.lat*Math.PI/180))});
 function spotlightPaint(reposition=true){if(!map)return;const b=map.getBounds().pad(5),ring=Array.from({length:97},(_,i)=>{const a=i*Math.PI*2/96;return[centre.lat+filters.radius*Math.sin(a)/111195,centre.lng+filters.radius*Math.cos(a)/(111195*Math.cos(centre.lat*Math.PI/180))];});spotlight?.setLatLngs([[[b.getSouth(),b.getWest()],[b.getNorth(),b.getWest()],[b.getNorth(),b.getEast()],[b.getSouth(),b.getEast()]],ring]);if(reposition)edgeMarker?.setLatLng(edgePoint());}
 if(map){const pane=map.getPane('nearbySpotlight')||map.createPane('nearbySpotlight');pane.style.zIndex=450;pane.style.pointerEvents='none';spotlight=L.polygon([],{pane:'nearbySpotlight',stroke:false,fillColor:'#071d35',fillOpacity:.42,fillRule:'evenodd',interactive:false}).addTo(map);
 edgeMarker=L.marker(edgePoint(),{draggable:true,title:copy.radius,icon:L.divIcon({className:'nearby-radius-handle',html:'<span aria-hidden="true">↔</span>',iconSize:[36,36],iconAnchor:[18,18]}),zIndexOffset:1100}).addTo(map);
 // Keep the active Leaflet drag handler intact. setIcon in render() ends an ongoing touch drag.
 centreMarker.on('dragstart',()=>{geoVersion++;}).on('drag',()=>{geoVersion++;centre=model.centre(centreMarker.getLatLng());mode='manual';accuracy=null;choose=false;circle.setLatLng(centre);for(const ring of radarRings)ring.setLatLng(centre);spotlightPaint();}).on('dragend',render);
 edgeMarker.on('drag',()=>{filters=model.query({...filters,radius:Math.max(100,Math.min(5000,Math.round(model.distance(centre,edgeMarker.getLatLng())/100)*100))});$('nearby-radius').value=filters.radius;circle.setRadius(filters.radius);for(const [i,ring]of radarRings.entries())ring.setRadius(filters.radius*(i+1)/3);spotlightPaint(false);}).on('dragend',()=>{spotlightPaint();render();});map.on('moveend',()=>spotlightPaint());}

 const placeName=p=>{let name=window.WROC_PLACE_PANEL.name(p,lang);if(lang==='he'&&/[\u0590-\u05ff]/.test(name)&&/[A-Za-z]/.test(name))name=name.replace(/([\u0590-\u05ff][^A-Za-z]*)([A-Za-z])/,'$1\n$2').replace(/([A-Za-z][^\u0590-\u05ff]*)([\u0590-\u05ff])/,'$1\n$2');return name;};
 const stopRequest=()=>{version.invalidate();requestAbort?.abort();};
 function note(){ $('nearby-centre-note').textContent=choose?copy.manualTip:(mode==='device'?copy.deviceCentre+(accuracy!==null?' '+copy.accuracy+': '+Math.round(accuracy)+'.'+(accuracy>filters.radius/2?' '+copy.lowAccuracy:''):''):copy.manualCentre);$('nearby-manual').setAttribute('aria-pressed',String(choose)); }
 function readFilters(){return model.query(Object.fromEntries(['radius','category','venueType','cuisine','dietary'].map(k=>[k,k==='radius'?Number($('nearby-radius').value):$('nearby-'+k).value])));}
 function reason(p){const d=p.dining;return [...(d?.venueTypes||[]).map(x=>taxonomy.label(taxonomy.venueTypes,x,lang)),...(d?.cuisines||[]).map(x=>taxonomy.label(taxonomy.cuisines,x,lang)),...(d?.dietary?.venue==='vegan'?[taxonomy.label(taxonomy.dietary,'vegan-only',lang)]:d?.dietary?.venue==='vegetarian'?[taxonomy.label(taxonomy.dietary,'vegetarian-only',lang)]:d?.dietary?.veganOptions==='verified'?[taxonomy.label(taxonomy.dietary,d.dietary.venue==='mixed'?'vegan-options':'vegan',lang)]:d?.dietary?.vegetarianOptions==='verified'?[taxonomy.label(taxonomy.dietary,d.dietary.venue==='mixed'?'vegetarian-options':'vegetarian',lang)]:[])].join(' · ');}
 function prioritizeSelection(){const rows=Array.from(document.querySelectorAll('#nearby-results [data-result]'));rows.sort((a,b)=>Number(b.dataset.result===selected)-Number(a.dataset.result===selected)||results.findIndex(r=>r.id===a.dataset.result)-results.findIndex(r=>r.id===b.dataset.result));$('nearby-results').append(...rows);}
 function select(id,pan=false){if(!results.some(r=>r.id===id))return;if(selected!==id)window.WROC_ANALYTICS?.track('place_open',{canonical_place_id:id,source_surface:'nearby'});selected=id;for(const [key,marker]of markers){marker.setIcon(icon(results.findIndex(r=>r.id===key)+1,key===id));}document.querySelectorAll('#nearby-results [data-result]').forEach(el=>el.dataset.selected=String(el.dataset.result===id));prioritizeSelection();if(pan){const marker=markers.get(id);if(marker){map.setView(marker.getLatLng(),16);marker.openPopup();$('nearby-map').scrollIntoView({behavior:'auto',block:'center'});}}}
 function icon(number,active){const p=results[number-1]?.place,category=model.markerCategory(p,filters.category);const options={className:'',html:`<span data-canonical-place="${esc(p?.id||'')}" data-place-category="${category}" class="nearby-pin nearby-pin-${category}${active?' selected':''}" title="${esc(taxonomy.quickCategories[category][lang])}">${categorySvg(category)}<span class="nearby-pin-number">${number}</span></span>`,iconSize:[38,42],iconAnchor:[19,40]};return L.divIcon(window.WROC_GUIDE_VIDEO?.decorateIcon?window.WROC_GUIDE_VIDEO.decorateIcon(options,p,lang):options);}
 let lastSearch='';
 function render(){
  stopRequest();results=model.search(catalog.places,centre,filters);if(!results.some(r=>r.id===selected))selected=null;
  for(const m of markers.values())m.remove();markers.clear();
  circle?.setLatLng([centre.lat,centre.lng]).setRadius(filters.radius);centreMarker?.setLatLng([centre.lat,centre.lng]).setIcon(centreIcon());for(const [i,ring]of radarRings.entries())ring.setLatLng([centre.lat,centre.lng]).setRadius(filters.radius*(i+1)/3);
  if(accuracyCircle){accuracyCircle.remove();accuracyCircle=null;}if(mode==='device'&&accuracy!==null&&map)accuracyCircle=L.circle([centre.lat,centre.lng],{radius:accuracy,color:'#888',fillOpacity:.03,weight:1,dashArray:'4 4',interactive:false}).addTo(map);
  $('nearby-count').textContent=results.length+' '+copy.results;const stamp=JSON.stringify([centre,filters]);if(stamp!==lastSearch){lastSearch=stamp;window.WROC_ANALYTICS?.track('nearby_search',{category:filters.category,radius_band:filters.radius<=500?'up-to-500':filters.radius<=1000?'501-1000':'over-1000'});}
  $('nearby-map-count').textContent=results.length+' '+copy.within+' '+filters.radius.toLocaleString(lang)+' '+copy.metres;
  $('nearby-results').innerHTML=results.length?results.map(({id,place:p,distance},i)=>{const photo=p.media?.thumbnail||p.media?.photos?.[0],r=reason(p),evidence=p.dining?.evidence?.find(e=>filters.dietary!=='all'&&e.fields.some(f=>f.startsWith('dietary.')))||p.dining?.evidence?.[0];return `<li data-result="${esc(id)}" data-selected="${id===selected}"><div class="nearby-result-head">${photo?`<button data-place-panel-action="photos" data-place="${esc(id)}" data-language="${lang}" aria-label="${esc(placeName(p))}"><img src="${esc(photo)}" alt="" loading="lazy"></button>`:''}<div><h3>${i+1}. ${esc(placeName(p))}</h3><p class="nearby-distance">${Math.round(distance).toLocaleString(lang)} ${lang==='he'?'מטר':'m'}</p></div></div>${r?`<p class="nearby-reasons">${esc(r)}</p>`:''}${evidence?`<a href="${esc(evidence.url)}" target="_blank" rel="noopener noreferrer">${esc(copy.review)}</a>`:''}<div class="nearby-result-actions"><button data-select="${esc(id)}">${esc(copy.select)}</button>${window.WROC_PLACE_PANEL.actions(p,lang)}</div></li>`;}).join(''):`<li class="nearby-empty">${esc(copy.empty)}</li>`;
  if(selected)prioritizeSelection();
  if(map)for(const [i,r]of results.entries()){const g=r.place.location.coordinates,m=L.marker([g.lat,g.lng],{icon:icon(i+1,r.id===selected),title:placeName(r.place)+', '+taxonomy.quickCategories[model.markerCategory(r.place,filters.category)][lang]}).addTo(map).bindPopup(window.WROC_PLACE_PANEL.popup(r.place,lang),{maxWidth:330,minWidth:250});m.on('popupopen',()=>{select(r.id);if(!window.matchMedia?.('(max-width:700px)').matches)$('nearby-results').querySelector(`[data-result="${r.id}"]`)?.scrollIntoView({block:'nearest'});});markers.set(r.id,m);}
  $('nearby-radius-slider').value=filters.radius;
  $('nearby-radius-less').disabled=filters.radius<=model.MIN_RADIUS;$('nearby-radius-more').disabled=filters.radius>=model.MAX_RADIUS;
  spotlightPaint();note();syncExtraCategory();document.querySelectorAll('[data-quick-category]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.quickCategory===filters.category)));document.querySelectorAll('[data-radius]').forEach(b=>b.setAttribute('aria-pressed',String(Number(b.dataset.radius)===filters.radius)));
 }
 function apply(){try{filters=readFilters();$('nearby-error').textContent='';render();}catch{$('nearby-error').textContent=copy.invalid;}}
 for(const [id,delta]of [['nearby-radius-less',-100],['nearby-radius-more',100]])$(id).onclick=()=>{$('nearby-radius').value=Math.min(model.MAX_RADIUS,Math.max(model.MIN_RADIUS,filters.radius+delta));apply();circle&&map.fitBounds(circle.getBounds(),{padding:[25,25],maxZoom:17});};
 $('nearby-radius-slider').setAttribute('aria-label',copy.radius);
 $('nearby-radius-slider').addEventListener('input',event=>{$('nearby-radius').value=event.target.value;apply();});
 $('nearby-radius-slider').addEventListener('change',()=>{circle&&map.fitBounds(circle.getBounds(),{padding:[25,25],maxZoom:17});});
 $('nearby-radius').addEventListener('change',apply);
 $('nearby-filters').addEventListener('submit',e=>{e.preventDefault();apply();});
 for(const key of ['category','venueType','cuisine','dietary'])$('nearby-'+key).addEventListener('change',apply);
 document.querySelectorAll('[data-radius]').forEach(b=>b.onclick=()=>{$('nearby-radius').value=b.dataset.radius;apply();circle&&map.fitBounds(circle.getBounds(),{padding:[25,25],maxZoom:17});});
 $('nearby-manual').onclick=()=>{geoVersion++;choose=!choose;note();};
 function chooseManual(point){if(!choose)return;geoVersion++;centre=model.centre(point);mode='manual';accuracy=null;choose=false;render();}
 map?.on('click',event=>chooseManual(event.latlng));
 if(map)$('nearby-map').addEventListener('keydown',event=>{if(choose&&event.key==='Enter'){event.preventDefault();chooseManual(map.getCenter());}else if(choose&&event.key==='Escape'){choose=false;note();}});
 $('nearby-locate').onclick=()=>{const attempt=++geoVersion;$('nearby-locate').disabled=true;$('nearby-error').textContent='';$('nearby-centre-note').textContent=copy.locating;const done=()=>{$('nearby-locate').disabled=false;};if(!navigator.geolocation){$('nearby-error').textContent=copy.locationError;note();done();return;}navigator.geolocation.getCurrentPosition(position=>{done();if(attempt!==geoVersion)return;centre=model.centre({lat:position.coords.latitude,lng:position.coords.longitude});accuracy=Number.isFinite(position.coords.accuracy)?position.coords.accuracy:null;mode='device';choose=false;$('nearby-error').textContent='';render();circle&&map.fitBounds(circle.getBounds(),{padding:[25,25],maxZoom:17});},()=>{done();if(attempt===geoVersion){$('nearby-error').textContent=copy.locationError;note();}},{enableHighAccuracy:true,timeout:12000,maximumAge:30000});};
 document.addEventListener('click',e=>{const b=e.target.closest('[data-select]');if(b)select(b.dataset.select,true);});
 $('nearby-confirm-no').onclick=()=>{$('nearby-confirm').close();pendingCentre=null;};$('nearby-confirm-yes').onclick=()=>{if(pendingCentre&&results.some(r=>r.id===pendingCentre.id)){centre=model.centre(catalog.getPlace(pendingCentre.id).location.coordinates);filters=pendingCentre.filters;for(const k of ['radius','category','venueType','cuisine','dietary'])$('nearby-'+k).value=filters[k];mode='manual';accuracy=null;render();map?.setView([centre.lat,centre.lng],15);}$('nearby-confirm').close();pendingCentre=null;};
 function say(text){const li=document.createElement('li');li.textContent=text;$('nearby-conversation').append(li);}
 const config=window.WROC_NEARBY_CHAT_CONFIG||{},endpoint=config.endpoint||'/nearby-chat/';
 $('nearby-chat-form').addEventListener('submit',async event=>{event.preventDefault();if($('nearby-message').disabled)return;stopRequest();const stamp=version.version();requestAbort=new AbortController();const timer=setTimeout(()=>requestAbort.abort(),20000);$('nearby-send').disabled=true;try{const body=window.WROC_NEARBY_CHAT.payload($('nearby-message').value,lang,filters,results,selected);say(body.message);const raw=await window.WROC_NEARBY_CHAT.request(endpoint,body,{signal:requestAbort.signal});if(!version.isCurrent(stamp))return;const next=model.intent(raw,filters,{ids:results.slice(0,60).map(r=>r.id),selected});if(next.unsupported.length)say(copy.unsupported);if(next.action==='clarify'){say(copy.unsupported);return;}if(next.centreChange==='place'){pendingCentre={id:next.referenceId,filters:next.filters};$('nearby-confirm-name').textContent=local(catalog.getPlace(pendingCentre.id).name);$('nearby-confirm').showModal();return;}if(['photos','videos'].includes(next.action)){const trigger=document.createElement('button');trigger.dataset.placePanelAction=next.action;trigger.dataset.place=next.referenceId;trigger.dataset.language=lang;document.body.append(trigger);trigger.click();trigger.remove();return;}filters=next.filters;if(next.action==='nearest')filters.sort='distance';for(const k of ['radius','category','venueType','cuisine','dietary'])$('nearby-'+k).value=filters[k];render();if(next.action==='nearest'&&results.length)select(results[0].id,true);say(results.length+' '+copy.results);$('nearby-message').value='';}catch(error){if(version.isCurrent(stamp))say(error.message==='not_connected'?copy.offline:copy.unsupported);}finally{clearTimeout(timer);$('nearby-send').disabled=false;}});
 // No provider is activated by default. Readiness only, never submits a sample paid request.
 if(config.enabled===true)fetch(endpoint,{credentials:'omit',referrerPolicy:'no-referrer'}).then(r=>r.ok?r.json():null).then(state=>{if(state?.ready===true&&state.version===1){$('nearby-chat-state').textContent=copy.chat;$('nearby-chat-form').hidden=false;$('nearby-message').disabled=false;$('nearby-send').disabled=false;}}).catch(()=>{});
 render();
 if(linkedPlaceId)select(linkedPlaceId,true);
 // Entry from a specific public place keeps that centre. Normal entry requests GPS once.
 if(!explicitCentre)$('nearby-locate').onclick();
})();
