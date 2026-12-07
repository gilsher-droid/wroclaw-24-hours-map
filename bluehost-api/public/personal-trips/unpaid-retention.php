<?php
declare(strict_types=1);
require_once __DIR__.'/request-approval.php';
const UNPAID_RETENTION_SECONDS=48*3600;
function unpaidRetentionTime(mixed $value): ?int {
 if(!is_string($value)||!preg_match('/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:Z|\+00:00)$/D',$value))return null;
 $d=DateTimeImmutable::createFromFormat('!Y-m-d\TH:i:sP',str_replace('Z','+00:00',$value));
 return $d&&$d->format('Y-m-d\TH:i:sP')===str_replace('Z','+00:00',$value)?$d->getTimestamp():null;
}
function unpaidRetentionPaymentHold(array $q): bool {
 if(!in_array($q['state']??'', ['offered','accepted','void'],true))return true;
 foreach(['orderId','orderStartedAt','captureId','verifiedAt','verifiedMerchant','hold','providerStatus'] as $field)if(array_key_exists($field,$q))return true;
 return false;
}
function unpaidRetentionDecision(array $r,?array $q,int $now,array $protectedRefs=[],array $history=[]): array {
 $hold=static fn(string $why):array=>['eligible'=>false,'reason'=>$why];
 $ref=$r['reference']??'';
 if(!is_string($ref)||!preg_match('/^WL-[A-Z0-9]{12}$/D',$ref)||($r['source']??'')!=='website')return $hold('preserve-legacy-or-owner-request');
 if(in_array($ref,$protectedRefs,true))return $hold('existing-map-or-preserved-request');
 if(mapPayWaived($r)||approvalGranted($r))return $hold('owner-approved');
 if(array_key_exists('approval',$r)&&($r['approval']['decision']??null)!=='rejected')return $hold('approval-review');
 foreach(['production','provision','deliveryRelease','paymentWaiver'] as $field)if(array_key_exists($field,$r))return $hold('owner-approved-or-existing-work');
 if(!in_array($r['status']??'', ['pending-owner-approval','awaiting-customer-acceptance','awaiting-payment','rejected'],true))return $hold('unknown-or-protected-request-state');
 if(array_key_exists('paymentQuote',$r)&&(!$q||($r['paymentQuote']??null)!==($q['id']??null)||($q['reference']??null)!==$ref))return $hold('missing-or-mismatched-quote');
 if($q&&(($q['reference']??null)!==$ref||unpaidRetentionPaymentHold($q)))return $hold('payment-or-review');
 foreach($history as $other)if(($other['reference']??'')===$ref&&unpaidRetentionPaymentHold($other))return $hold('historical-payment-or-review');
 $received=unpaidRetentionTime($r['createdAt']??null);
 if($received===null||$received>$now)return $hold('invalid-request-time');
 $deadline=$received+UNPAID_RETENTION_SECONDS;
 if($now<$deadline)return ['eligible'=>false,'reason'=>'within-48-hours','deadline'=>$deadline];
 return ['eligible'=>true,'reason'=>'unpaid-48-hours-from-request','deadline'=>$deadline];
}
function unpaidRetentionFiles(string $dir): array {
 if(is_link($dir)||!is_dir($dir)||!is_readable($dir))throw new RuntimeException('Protection storage unavailable');
 $files=glob($dir.'/*.json');if($files===false)throw new RuntimeException('Protection storage unavailable');foreach($files as $path)if(is_link($path)||!is_readable($path))throw new RuntimeException('Unsafe storage file');return $files;
}
function unpaidRetentionContext(string $private): array {
 $refs=[];$queue=approvalDir($private);
 $validRef=static fn(mixed $ref):bool=>is_string($ref)&&preg_match('/^WL-[A-Z0-9]{12}$/D',$ref)===1;
 $legacy=approvalRead($queue.'/approval-policy.json');$baseline=approvalRead($private.'/payments/policy.json');
 if(!$legacy||!is_array($legacy['legacyBindings']??null)||!$baseline||!is_array($baseline['preservedRequests']??null)||!array_is_list($baseline['preservedRequests']))throw new RuntimeException('Protection policy unavailable');
 foreach($legacy['legacyBindings'] as $customer=>$ref){
  if(!preg_match('/^[a-f0-9]{64}$/D',(string)$customer)||!$validRef($ref))throw new RuntimeException('Invalid legacy binding');$refs[]=$ref;
 }
 foreach($baseline['preservedRequests'] as $ref){if(!$validRef($ref))throw new RuntimeException('Invalid preserved request');$refs[]=$ref;}
 foreach(unpaidRetentionFiles($private.'/routes') as $path){$ref=basename($path,'.json');if(!$validRef($ref))throw new RuntimeException('Invalid existing route identity');$refs[]=$ref;}
 foreach(unpaidRetentionFiles($private.'/users') as $path){
  $u=approvalRead($path);if(!$u||!preg_match('/^[a-f0-9]{64}$/D',basename($path,'.json')))throw new RuntimeException('Map binding unavailable');
  // A real owner-admin has no customer route. Other missing/invalid bindings are uncertain.
  if(($u['role']??'')==='owner-admin'&&(!array_key_exists('route',$u)||$u['route']===null))continue;
  if(!$validRef($u['route']??null))throw new RuntimeException('Invalid customer route binding');$refs[]=$u['route'];
 }
 $history=[];
 foreach(unpaidRetentionFiles($private.'/payments/quotes') as $path){
  $q=approvalRead($path);$id=basename($path,'.json');
  if(!$q||!preg_match('/^[a-f0-9]{32}$/D',$id)||($q['id']??null)!==$id||!$validRef($q['reference']??null)
     ||!is_string($q['createdBy']??null)||!preg_match('/^[a-f0-9]{64}$/D',$q['createdBy'])
     ||!in_array($q['state']??null,['offered','accepted','payment-created','payment-pending','paid','needs-review','void'],true))throw new RuntimeException('Quote history integrity unavailable');
  $history[]=$q;
 }
 return ['protectedRefs'=>array_values(array_unique($refs)),'history'=>$history];
}
function unpaidRetentionRecordDelivery(string $private,string $actor,string $id,string $sentAt,string $receipt): array {
 if(!preg_match('/^[a-f0-9]{64}$/D',$actor)||!preg_match('/^[a-f0-9]{32}$/D',$id)||strlen($receipt)<6||strlen($receipt)>240||preg_match('/[\x00-\x20]/',$receipt))throw new InvalidArgumentException('Verified outbound message receipt required.');
 return approvalLocked($private,function()use($private,$actor,$id,$sentAt,$receipt){
  $q=mapPayLoad($private,$id);if(!$q)throw new InvalidArgumentException('Proposal unavailable.');
  $r=mapPayActiveRequest($private,$q);$at=unpaidRetentionTime($sentAt);$created=unpaidRetentionTime($q['createdAt']??null);
  if($at===null||$created===null||$at<$created||$at>time())throw new InvalidArgumentException('Use the actual sent time in UTC, after proposal creation and not in the future.');
  if(isset($q['deliveryReceipt']))throw new InvalidArgumentException('Delivery already recorded. Resending never restarts the 48-hour clock.');
  $ctx=unpaidRetentionContext($private);
  if(in_array($r['reference'],$ctx['protectedRefs'],true)||isset($r['approval'])||isset($r['production'])||isset($r['provision'])||unpaidRetentionPaymentHold($q))throw new InvalidArgumentException('This request is protected; no retention clock was started.');
  $q['deliveryReceipt']=['sentAt'=>$sentAt,'recordedAt'=>gmdate('c'),'actor'=>$actor,'receiptHash'=>hash('sha256',$receipt)];mapPaySave($private,$q);return $q;
 });
}
function unpaidRetentionEnable(string $private,string $actor): array {
 if(!preg_match('/^[a-f0-9]{64}$/D',$actor))throw new InvalidArgumentException('Owner required.');
 return approvalLocked($private,function()use($private,$actor){
  unpaidRetentionContext($private);$path=approvalDir($private).'/unpaid-retention-policy.json';$old=approvalRead($path);
  if(($old['version']??null)===2&&($old['enabled']??false)===true)return $old;
  if(is_file($path)&&!$old)throw new RuntimeException('Policy unavailable');
  $p=['version'=>2,'enabled'=>true,'activatedAt'=>gmdate('c'),'actor'=>$actor,'seconds'=>UNPAID_RETENTION_SECONDS,'clock'=>'request-createdAt','deletion'=>'permanent'];approvalSave($path,$p);return $p;
 });
}
// Collect every active/original archived request before any writes. Archives are not backups for v2.
function unpaidRetentionInventory(string $private): array {
 $queue=approvalDir($private);$items=[];
 foreach(unpaidRetentionFiles($queue.'/requests') as $path){
  $r=approvalRead($path);$ref=$r['reference']??null;
  if(!$r||!is_string($ref)||!preg_match('/^WL-[A-Z0-9]{12}$/D',$ref))throw new RuntimeException('Request identity unavailable');
  if(isset($items[$ref]))throw new RuntimeException('Duplicate request identity');
  $items[$ref]=['record'=>$r,'paths'=>[$path],'tombstone'=>($r['status']??'')==='archived-unpaid'];
 }
 $archive=$queue.'/unpaid-archive';
 if(is_link($archive))throw new RuntimeException('Unsafe archive');
 if(is_dir($archive))foreach(unpaidRetentionFiles($archive) as $path){
  $e=approvalRead($path);$r=$e['record']??null;$ref=$r['reference']??null;
  if(!is_array($r)||!is_string($ref)||!preg_match('/^WL-[A-Z0-9]{12}$/D',$ref)||!is_string($e['sourceFile']??null)||basename($e['sourceFile'])!==$e['sourceFile']
     ||!hash_equals(hash('sha256',$e['sourceFile']),basename($path,'.json')))throw new RuntimeException('Archive identity unavailable');
  if(isset($items[$ref])){
   $i=$items[$ref];
   if($i['tombstone']){
    if(($i['record']['archiveKey']??null)!==basename($path,'.json')||basename($i['paths'][0])!==$e['sourceFile'])throw new RuntimeException('Archive binding unavailable');
    $items[$ref]['record']=$r;$items[$ref]['tombstone']=false;
   }elseif($i['record']!==$r)throw new RuntimeException('Conflicting archived request');
   $items[$ref]['paths'][]=$path;
  }else $items[$ref]=['record'=>$r,'paths'=>[$path],'tombstone'=>false];
 }
 return $items;
}
function unpaidRetentionRun(string $private,bool $apply=false,?int $now=null): array {
 $now??=time();
 return approvalLocked($private,function()use($private,$apply,$now){
  $policy=approvalRead(approvalDir($private).'/unpaid-retention-policy.json');
  $active=$policy&&($policy['enabled']??false)===true&&($policy['version']??null)===2
    &&($policy['clock']??null)==='request-createdAt'&&($policy['deletion']??null)==='permanent';
  if($apply&&!$active)throw new RuntimeException('Permanent retention v2 is not activated');
  $ctx=unpaidRetentionContext($private);$quotes=[];foreach($ctx['history'] as $q)$quotes[$q['id']]=$q;
  $inventory=unpaidRetentionInventory($private);
  $counts=['version'=>2,'clock'=>'request-createdAt','deletion'=>'permanent','scanned'=>0,'eligible'=>0,'removed'=>0,'quoteFilesRemoved'=>0,'archiveFilesRemoved'=>0,'protected'=>0,'applied'=>$apply,'active'=>(bool)$active,'at'=>gmdate('c',$now)];
  // The same lock protects intake, payment initiation/reconciliation and owner approval.
  foreach($inventory as $ref=>$item){
   $r=$item['record'];$counts['scanned']++;
   if($item['tombstone']){$counts['protected']++;continue;}
   $id=$r['paymentQuote']??null;
   $decision=unpaidRetentionDecision($r,is_string($id)?($quotes[$id]??null):null,$now,$ctx['protectedRefs'],$ctx['history']);
   if(!$decision['eligible']){$counts['protected']++;continue;}$counts['eligible']++;if(!$apply)continue;
   // Remove only definitively unpaid quote files for this exact request; no provider calls or refunds.
   // Quotes go first so a partial filesystem failure cannot leave a payable orphaned offer.
   foreach($ctx['history'] as $q)if($q['reference']===$ref){
    $path=$private.'/payments/quotes/'.$q['id'].'.json';
    if(!unlink($path))throw new RuntimeException('Unpaid quote deletion failed');$counts['quoteFilesRemoved']++;
   }
   foreach($item['paths'] as $path){
    if(!unlink($path))throw new RuntimeException('Request deletion failed');
    if(dirname($path)===approvalDir($private).'/unpaid-archive')$counts['archiveFilesRemoved']++;
   }
   $counts['removed']++;if($counts['removed']>=100)break;
  }
  // Aggregate receipt only: no names, emails, request content or recoverable copies.
  if($apply)approvalSave(approvalDir($private).'/unpaid-retention-last-run.json',$counts);
  return $counts;
 });
}
