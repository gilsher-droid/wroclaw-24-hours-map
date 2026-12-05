<?php
declare(strict_types=1);
require_once __DIR__.'/map-activity.php';
// Roles can only be provisioned in protected server records, never by a request.
function isOwnerAdmin(?array $user): bool {
 return $user !== null && ($user['role'] ?? '') === 'owner-admin';
}
function ownerCustomer(string $private,string $customer): ?array {
 if(!preg_match('/^[a-f0-9]{64}$/D',$customer))return null;
 $record=readRecord($private.'/users/'.$customer.'.json');
 if(!$record || isOwnerAdmin($record))return null;
 if(function_exists('approvalMapAllowed')&&!approvalMapAllowed($private,$customer,$record))return null;
 $ref=(string)($record['route']??'');
 if(!preg_match('/^WL-[A-Z0-9]{12}$/D',$ref))return null;
 $route=readRecord($private.'/routes/'.$ref.'.json');
 if(!$route || !is_array($route['places']??null) || !is_array($route['days']??null))return null;
 return ['record'=>$record,'route'=>$route];
}
function ownerAudit(string $private,string $actor,string $customer,string $action): void {
 $file=fopen($private.'/owner-access.jsonl','ab');
 if(!$file)jsonReply(['error'=>'audit unavailable'],503);
 chmod($private.'/owner-access.jsonl',0600);
 $line=json_encode(['at'=>gmdate('c'),'actor'=>$actor,'customer'=>$customer,'action'=>$action],JSON_THROW_ON_ERROR)."\n";
 try{if(!flock($file,LOCK_EX)||fwrite($file,$line)!==strlen($line)||!fflush($file))jsonReply(['error'=>'audit unavailable'],503);}finally{fclose($file);}
}
function ownerCustomerName(string $private,array $entry): string {
 $record=$entry['record'];$route=$entry['route'];
 $ref=(string)($record['route']??'');
 $request=function_exists('approvalFind')?approvalFind($private,$ref):null;
 $names=readRecord($private.'/owner-customer-names.json')??[];
 foreach([$record['name']??null,$names[$ref]??null,$request['record']['details']['name']??null,$record['customerName']??null,$route['customerName']??null,$route['customer']['name']??null] as $name){
  if(is_string($name)&&trim($name)!=='')return trim($name);
 }
 return 'Customer name unavailable';
}
function ownerMapArchived(array $entry): bool {
 return ($entry['record']['disabled']??false)===true&&($entry['record']['accessClosedReason']??'')==='trip-ended';
}
function ownerDashboard(string $private): never {
 header('Content-Type: text/html; charset=utf-8');
 $archiveView=($_GET['view']??'')==='archive';$entries=[];$activeCount=0;$archiveCount=0;
 foreach(glob($private.'/users/*.json')?:[] as $path){$customer=basename($path,'.json');$entry=ownerCustomer($private,$customer);if(!$entry)continue;$entries[$customer]=$entry;if(ownerMapArchived($entry))$archiveCount++;else $activeCount++;}
 $requests=0;$quotes=0;$paid=0;$content=0;
 foreach(glob(dirname($private).'/trip-requests-private/requests/*.json')?:[] as $path){$r=readRecord($path);if(!$r||in_array($r['status']??'',['rejected','archived-unpaid'],true)||isset($r['production'])||($r['provision']['state']??'')==='ready')continue;if(empty($r['paymentQuote']))$requests++;else $quotes++;if(function_exists('mapPayStatus')&&(mapPayStatus($private,$r)['state']??'')==='paid')$paid++;}
 foreach(glob($private.'/community/items/*/item.json')?:[] as $path){$r=readRecord($path);if(($r['status']??'')==='pending')$content++;}
 $usage=null;$activation=null;$usageReady=true;try{$usage=new PersonalMapUsage($private);$activation=$usage->activation();}catch(Throwable){$usageReady=false;}
 $activity=null;try{$activity=new PersonalMapActivity($private);$activity->activation();}catch(Throwable){}
 ?><!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="csrf-token" content="<?=h((string)$_SESSION['csrf'])?>"><title>ניהול מפות אישיות | WROC-LOVE</title><link rel="stylesheet" href="./app.css"><link rel="stylesheet" href="./owner-maps.css?v=1"><script src="./owner-maps.js?v=1" defer></script></head><body class="owner-maps"><header><a href="https://wroc-love.com/" dir="ltr">WROC-LOVE</a><span>ניהול מפות אישיות</span><a href="/owner-dashboard/">ניהול האתר</a><form method="post" action="?action=logout"><input type="hidden" name="csrf" value="<?=h((string)$_SESSION['csrf'])?>"><button>יציאה</button></form></header><main><div class="owner-heading"><div><p class="owner-eyebrow">מרכז הניהול</p><h1>המפות האישיות שלך</h1><p>בקשות, תשלומים ופעילות המטיילים במקום אחד.</p></div><span class="owner-total"><?=$activeCount?> מפות פעילות</span></div>
 <nav class="owner-status-grid" aria-label="תחומי ניהול">
 <a href="?action=requests"><span class="owner-status-top">בקשות חדשות <strong><?=$requests?></strong></span><span>בקשות פתוחות שטרם הופקה עבורן הצעת מחיר</span><b>בדיקת הבקשות ←</b></a>
 <a href="?action=pay-owner"><span class="owner-status-top">הצעות מחיר ותשלומים <strong><?=$quotes?></strong></span><span>בקשות עם הצעת מחיר, לפני הכנת המפה · <?=$paid?> עם תשלום מאומת</span><b>ניהול הצעות ותשלומים ←</b></a>
 <a href="?action=community&amp;view=review"><span class="owner-status-top">תכנים ממטיילים <strong><?=$content?></strong></span><span>תכנים הממתינים לבדיקה ואישור פרסום</span><b>בדיקת התכנים ←</b></a>
 <a href="?action=access-close-review"><span class="owner-status-top">טיולים שהסתיימו <strong><?=$archiveCount?></strong></span><span>מפות בארכיון · בדיקת מועדי סיום וסגירת גישה</span><b>בדיקת גישה לאחר טיול ←</b></a>
 </nav>
 <section class="owner-map-section" aria-labelledby="maps-heading"><div class="owner-list-heading"><h2 id="maps-heading"><?=$archiveView?'ארכיון המפות':'המפות הפעילות'?></h2><nav class="owner-tabs" aria-label="תצוגת מפות"><a <?=$archiveView?'':'aria-current="page"'?> href="?action=admin">פעילות <span><?=$activeCount?></span></a><a <?=$archiveView?'aria-current="page"':''?> href="?action=admin&amp;view=archive">ארכיון <span><?=$archiveCount?></span></a></nav></div>
 <?php if($archiveView):?><p>טיולים שהסתיימו וגישה ללקוח שנסגרה. המפה, האלבום וגישת המנהל נשמרו.</p><?php endif;?>
 <div class="owner-tools"><label>חיפוש לקוח או מפה<input id="owner-map-search" type="search" placeholder="שם לקוח, כותרת או מספר מפה" autocomplete="off"></label><label>מיון<select id="owner-map-sort"><option value="date">לפי תאריך הטיול</option><option value="name">לפי שם הלקוח</option></select></label></div><p id="owner-map-results" aria-live="polite"></p>
 <details class="owner-measurement"><summary>מה נמדד במפות?</summary><p>פתיחות נמדדות לאחר כניסה וטעינה מוצלחת של המפה; פתיחות באותו חשבון בתוך 30 דקות מאוחדות. פעולות בתוך המפה נמדדות בנפרד מהפעלת המדידה החדשה. אין שחזור היסטורי ואין להסיק שפתיחת מקום היא ביקור בפועל. בדיקות מנהל ומפות הדגמה מוצגות בנפרד.</p><?php if(!$usageReady):?><p>מדידת פתיחות אינה זמינה.</p><?php elseif($activation):?><p>מדידת פתיחות החלה: <bdi><?=h(gmdate('Y-m-d H:i',$activation['startedAt']))?> UTC</bdi></p><?php else:?><form method="post" action="?action=usage-activate" id="usage-setup"><input type="hidden" name="csrf" value="<?=h((string)$_SESSION['csrf'])?>"><p>אפשר לסמן מפות הדגמה בכרטיסים לפני הפעלת מדידת הפתיחות.</p><button>הפעלת מדידת פתיחות</button></form><?php endif;?></details>
 <section class="owner-map-grid"><?php foreach($entries as $customer=>$entry){if(ownerMapArchived($entry)!==$archiveView)continue;$route=$entry['route'];$name=ownerCustomerName($private,$entry);$title=(string)($route['title']??'מפה אישית');$dates=(string)($route['dates']??'');$ref=(string)$entry['record']['route'];$summary=null;$events=null;if($usageReady)try{$summary=$usage->summary($customer,$ref);}catch(Throwable){}if($activity)try{$events=$activity->summary($customer,$ref);}catch(Throwable){}
 $request=function_exists('approvalFind')?approvalFind($private,$ref):null;$date=(string)($route['days'][0]['date']??$entry['record']['tripStartsOn']??$request['record']['details']['arrival']??'');if(!preg_match('/^\d{4}-\d{2}-\d{2}$/D',$date)){$date='';if(preg_match('/(20\d{2})-(\d{2})-(\d{2})/',$dates,$match))$date=$match[0];elseif(preg_match('/(\d{1,2})[.\/](\d{1,2})[.\/](20\d{2})/',$dates,$match))$date=sprintf('%04d-%02d-%02d',(int)$match[3],(int)$match[2],(int)$match[1]);}
 ?><article class="owner-map-card" data-customer-name="<?=h($name)?>" data-search="<?=h($name.' '.$title.' '.$dates.' '.$ref)?>" data-trip-date="<?=h($date)?>"><div class="owner-card-top"><span class="owner-chip"><?=$archiveView?'בארכיון':'פעילה'?></span><small dir="ltr"><?=h($ref)?></small></div><p class="owner-customer-name"><bdi><?=h($name==='Customer name unavailable'?'שם לקוח חסר':$name)?></bdi></p><h3 dir="auto"><?=h($title)?></h3><p class="owner-card-dates" dir="auto"><?=h($dates)?></p>
 <?php if($archiveView):?><p>גישת הלקוח נסגרה · סיום הטיול: <bdi><?=h((string)($entry['record']['tripEndedOn']??''))?></bdi></p><?php endif;?>
 <div class="owner-openings"><?php if(!$summary):?>נתוני פתיחות אינם זמינים<?php elseif(!$summary['activation']):?>מדידת הפתיחות טרם הופעלה<?php else:?><?php if($summary['classification']!=='customer'):?>מפת הדגמה / בדיקה · פתיחות בנפרד: <?=(int)$summary['counters']['excluded']['count']?><?php else:?>פתיחות לקוח שנמדדו: <strong><?=(int)$summary['counters']['customer']['count']?></strong><?php endif;?><span>בדיקות מנהל: <?=(int)$summary['counters']['owner']['count']?></span><?php if($summary['classification']==='customer'&&$summary['counters']['customer']['count']>0):?><small>פתיחה ראשונה: <bdi><?=h(gmdate('Y-m-d H:i',$summary['counters']['customer']['firstAt']))?> UTC</bdi> · אחרונה: <bdi><?=h(gmdate('Y-m-d H:i',$summary['counters']['customer']['lastAt']))?> UTC</bdi></small><?php endif;?><?php endif;?></div>
 <?php personalActivityHtml($events,$route);if($usageReady&&$activation===null):?><label><input form="usage-setup" type="checkbox" name="excluded[]" value="<?=h($customer)?>"> מפת הדגמה / בדיקה</label><?php endif;?>
 <div class="owner-card-actions"><a class="owner-primary" href="?action=album&amp;customer=<?=h($customer)?>">פתיחת המפה והאלבום</a><a href="?action=owner-access&amp;customer=<?=h($customer)?>">איפוס גישה ושליחה מחדש</a></div></article><?php }?></section><p id="owner-map-empty" hidden>לא נמצאו מפות המתאימות לחיפוש.</p></section></main></body></html><?php exit;
}
