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
 ?><!doctype html><html lang="en" dir="ltr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="csrf-token" content="<?=h((string)$_SESSION['csrf'])?>"><title>Personal map management | WROC-LOVE</title><link rel="stylesheet" href="./app.css"><link rel="stylesheet" href="./owner-maps.css?v=1"><script src="./owner-maps.js?v=2" defer></script></head><body class="owner-maps"><header><a href="https://wroc-love.com/" dir="ltr">WROC-LOVE</a><span>Personal map management</span><a href="/owner-dashboard/">Site dashboard</a><form method="post" action="?action=logout"><input type="hidden" name="csrf" value="<?=h((string)$_SESSION['csrf'])?>"><button>Sign out</button></form></header><main><div class="owner-heading"><div><p class="owner-eyebrow">Management overview</p><h1>Your personal maps</h1><p>Requests, payments and traveller activity in one place.</p></div><span class="owner-total"><?=$activeCount?> active maps</span></div>
 <nav class="owner-status-grid" aria-label="Management areas">
 <a href="?action=requests"><span class="owner-status-top">New requests <strong><?=$requests?></strong></span><span>Open requests without a price proposal</span><b>Review requests →</b></a>
 <a href="?action=pay-owner"><span class="owner-status-top">Proposals and payments <strong><?=$quotes?></strong></span><span>Requests with a proposal, before map preparation · <?=$paid?> with verified payment</span><b>Manage proposals and payments →</b></a>
 <a href="?action=community&amp;view=review"><span class="owner-status-top">Traveller submissions <strong><?=$content?></strong></span><span>Submissions awaiting review and publication approval</span><b>Review submissions →</b></a>
 <a href="?action=access-close-review"><span class="owner-status-top">Completed trips <strong><?=$archiveCount?></strong></span><span>Archived maps · review trip dates and customer access</span><b>Review access after a trip →</b></a>
 </nav>
 <section class="owner-map-section" aria-labelledby="maps-heading"><div class="owner-list-heading"><h2 id="maps-heading"><?=$archiveView?'Archived maps':'Active maps'?></h2><nav class="owner-tabs" aria-label="Map views"><a <?=$archiveView?'':'aria-current="page"'?> href="?action=admin">Active <span><?=$activeCount?></span></a><a <?=$archiveView?'aria-current="page"':''?> href="?action=admin&amp;view=archive">Archive <span><?=$archiveCount?></span></a></nav></div>
 <?php if($archiveView):?><p>Completed trips with closed customer access. Maps, albums and owner access are preserved.</p><?php endif;?>
 <div class="owner-tools"><label>Search customers or maps<input id="owner-map-search" type="search" placeholder="Customer name, map title or reference" autocomplete="off"></label><label>Sort by<select id="owner-map-sort"><option value="date">Trip date</option><option value="name">Customer name</option></select></label></div><p id="owner-map-results" aria-live="polite"></p>
 <details class="owner-measurement"><summary>What do we measure?</summary><p>Openings are measured after sign-in and a successful map load. Openings of the same account within 30 minutes are combined. In-map actions are measured separately from the start of the new measurement. No past actions are reconstructed, and opening a place does not prove a visit. Owner and demo/test activity is shown separately.</p><?php if(!$usageReady):?><p>Opening measurement is unavailable.</p><?php elseif($activation):?><p>Opening measurement started: <bdi><?=h(gmdate('Y-m-d H:i',$activation['startedAt']))?> UTC</bdi></p><?php else:?><form method="post" action="?action=usage-activate" id="usage-setup"><input type="hidden" name="csrf" value="<?=h((string)$_SESSION['csrf'])?>"><p>Select any demo/test maps on their cards before activating opening measurement.</p><button>Start measuring openings</button></form><?php endif;?></details>
 <section class="owner-map-grid"><?php foreach($entries as $customer=>$entry){if(ownerMapArchived($entry)!==$archiveView)continue;$route=$entry['route'];$name=ownerCustomerName($private,$entry);$title=(string)($route['title']??'Personal map');$dates=(string)($route['dates']??'');$ref=(string)$entry['record']['route'];$summary=null;$events=null;if($usageReady)try{$summary=$usage->summary($customer,$ref);}catch(Throwable){}if($activity)try{$events=$activity->summary($customer,$ref);}catch(Throwable){}
 $request=function_exists('approvalFind')?approvalFind($private,$ref):null;$date=(string)($route['days'][0]['date']??$entry['record']['tripStartsOn']??$request['record']['details']['arrival']??'');if(!preg_match('/^\d{4}-\d{2}-\d{2}$/D',$date)){$date='';if(preg_match('/(20\d{2})-(\d{2})-(\d{2})/',$dates,$match))$date=$match[0];elseif(preg_match('/(\d{1,2})[.\/](\d{1,2})[.\/](20\d{2})/',$dates,$match))$date=sprintf('%04d-%02d-%02d',(int)$match[3],(int)$match[2],(int)$match[1]);}
 ?><article class="owner-map-card" data-customer-name="<?=h($name)?>" data-search="<?=h($name.' '.$title.' '.$dates.' '.$ref)?>" data-trip-date="<?=h($date)?>"><div class="owner-card-top"><span class="owner-chip"><?=$archiveView?'Archived':'Active'?></span><small dir="ltr"><?=h($ref)?></small></div><p class="owner-customer-name"><bdi><?=h($name==='Customer name unavailable'?'Customer name unavailable':$name)?></bdi></p><h3 dir="auto"><?=h($title)?></h3><p class="owner-card-dates" dir="auto"><?=h($dates)?></p>
 <?php if($archiveView):?><p>Customer access closed · Trip ended: <bdi><?=h((string)($entry['record']['tripEndedOn']??''))?></bdi></p><?php endif;?>
 <div class="owner-openings"><?php if(!$summary):?>Opening data is unavailable<?php elseif(!$summary['activation']):?>Opening measurement has not started<?php else:?><?php if($summary['classification']!=='customer'):?>Demo / test map · Separate openings: <?=(int)$summary['counters']['excluded']['count']?><?php else:?>Measured customer openings: <strong><?=(int)$summary['counters']['customer']['count']?></strong><?php endif;?><span>Owner openings: <?=(int)$summary['counters']['owner']['count']?></span><?php if($summary['classification']==='customer'&&$summary['counters']['customer']['count']>0):?><small>First opening: <bdi><?=h(gmdate('Y-m-d H:i',$summary['counters']['customer']['firstAt']))?> UTC</bdi> · Last opening: <bdi><?=h(gmdate('Y-m-d H:i',$summary['counters']['customer']['lastAt']))?> UTC</bdi></small><?php endif;?><?php endif;?></div>
 <?php personalActivityHtml($events,$route);if($usageReady&&$activation===null):?><label><input form="usage-setup" type="checkbox" name="excluded[]" value="<?=h($customer)?>"> Demo / test map</label><?php endif;?>
 <div class="owner-card-actions"><a class="owner-primary" href="?action=album&amp;customer=<?=h($customer)?>">Open map and album</a><a href="?action=owner-access&amp;customer=<?=h($customer)?>">Reset access and resend</a></div></article><?php }?></section><p id="owner-map-empty" hidden>No maps match your search.</p></section></main></body></html><?php exit;
}
