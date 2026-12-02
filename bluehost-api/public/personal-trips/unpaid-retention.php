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
 foreach(['approval','production','provision','deliveryRelease','paymentWaiver'] as $field)if(array_key_exists($field,$r))return $hold('owner-approved-or-existing-work');
 if(!in_array($r['status']??'', ['pending-owner-approval','awaiting-customer-acceptance','awaiting-payment'],true))return $hold('unknown-or-protected-request-state');
 if(!$q||($r['paymentQuote']??'')!==($q['id']??null)||($q['reference']??'')!==$ref)return $hold('missing-or-mismatched-quote');
 if(!preg_match('/^[a-f0-9]{32}$/D',(string)($q['id']??''))||!preg_match('/^[a-f0-9]{64}$/D',(string)($q['createdBy']??'')))return $hold('quote-integrity-unavailable');
 if(unpaidRetentionPaymentHold($q))return $hold('payment-or-review');
 foreach($history as $other)if(($other['reference']??'')===$ref&&unpaidRetentionPaymentHold($other))return $hold('historical-payment-or-review');
 $sent=$q['deliveryReceipt']??null;
 if(!is_array($sent)||!preg_match('/^[a-f0-9]{64}$/D',(string)($sent['actor']??''))||!preg_match('/^[a-f0-9]{64}$/D',(string)($sent['receiptHash']??'')))return $hold('verified-delivery-missing');
 $at=unpaidRetentionTime($sent['sentAt']??null);$created=unpaidRetentionTime($q['createdAt']??null);
 if($at===null||$created===null||$at<$created||$at>$now)return $hold('invalid-delivery-time');
 $deadline=$at+UNPAID_RETENTION_SECONDS;
 if($now<$deadline)return ['eligible'=>false,'reason'=>'within-48-hours','deadline'=>$deadline];
 // Existing proposals keep their original promised validity. Never retire a payable offer.
 if(!is_int($q['expiresAt']??null)||$q['expiresAt']>=$now)return $hold('proposal-still-valid');
 return ['eligible'=>true,'reason'=>'expired-unpaid-no-payment-attempt','deadline'=>$deadline];
}
function unpaidRetentionContext(string $private): array {
 $refs=[];$queue=approvalDir($private);
 foreach([$queue.'/approval-policy.json'=>'legacyBindings',$private.'/payments/policy.json'=>'preservedRequests'] as $path=>$field){
  $p=approvalRead($path);if(!$p||!is_array($p[$field]??null))throw new RuntimeException('Protection policy unavailable');
  foreach($p[$field] as $ref)if(is_string($ref))$refs[]=$ref;else throw new RuntimeException('Invalid protection policy');
 }
 foreach(['users','routes'] as $dir)if(!is_dir($private.'/'.$dir)||!is_readable($private.'/'.$dir))throw new RuntimeException('Map protection unavailable');
 foreach(glob($private.'/routes/*.json')?:[] as $path)$refs[]=basename($path,'.json');
 foreach(glob($private.'/users/*.json')?:[] as $path){$u=approvalRead($path);if(!$u)throw new RuntimeException('Map binding unavailable');if(is_string($u['route']??null))$refs[]=$u['route'];}
 $history=[];
 if(!is_dir($private.'/payments/quotes'))throw new RuntimeException('Quote history unavailable');
 foreach(glob($private.'/payments/quotes/*.json')?:[] as $path){$q=approvalRead($path);if(!$q||!is_string($q['id']??null)||!is_string($q['reference']??null))throw new RuntimeException('Quote history unavailable');$history[]=$q;}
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
 return approvalLocked($private,function()use($private,$actor){unpaidRetentionContext($private);$path=approvalDir($private).'/unpaid-retention-policy.json';$old=approvalRead($path);if($old)return $old;if(is_file($path))throw new RuntimeException('Policy unavailable');$p=['version'=>1,'enabled'=>true,'activatedAt'=>gmdate('c'),'actor'=>$actor,'seconds'=>UNPAID_RETENTION_SECONDS];approvalSave($path,$p);return $p;});
}
function unpaidRetentionRun(string $private,bool $apply=false,?int $now=null): array {
 $now??=time();
 return approvalLocked($private,function()use($private,$apply,$now){
  $policy=approvalRead(approvalDir($private).'/unpaid-retention-policy.json');
  $active=$policy&&($policy['enabled']??false)===true&&($policy['version']??null)===1;
  if($apply&&!$active)throw new RuntimeException('Retention is not activated');
  $ctx=unpaidRetentionContext($private);$quotes=[];foreach($ctx['history'] as $q)$quotes[$q['id']]=$q;
  $counts=['scanned'=>0,'eligible'=>0,'removed'=>0,'protected'=>0,'applied'=>$apply,'active'=>(bool)$active,'at'=>gmdate('c',$now)];
  // All writers creating orders, recording provider results or approving maps use this same lock.
  foreach(glob(approvalDir($private).'/requests/*.json')?:[] as $path){
   if(is_link($path))throw new RuntimeException('Unexpected queue link');
   $r=approvalRead($path);$counts['scanned']++;
   if(!$r){$counts['protected']++;continue;}
   $decision=unpaidRetentionDecision($r,$quotes[$r['paymentQuote']??'']??null,$now,$ctx['protectedRefs'],$ctx['history']);
   if(!$decision['eligible']){$counts['protected']++;continue;}$counts['eligible']++;if(!$apply)continue;
   $archive=approvalDir($private).'/unpaid-archive';if(!is_dir($archive)&&!mkdir($archive,0700))throw new RuntimeException('Archive unavailable');
   if(is_link($archive)||!chmod($archive,0700))throw new RuntimeException('Archive unavailable');
   $key=hash('sha256',basename($path));$saved=$archive.'/'.$key.'.json';if(is_link($saved))throw new RuntimeException('Unexpected archive link');
   $envelope=['version'=>1,'sourceFile'=>basename($path),'removedAt'=>gmdate('c',$now),'deadline'=>gmdate('c',$decision['deadline']),'record'=>$r];
   if(is_file($saved)){$old=approvalRead($saved);if(($old['record']??null)!==$r)throw new RuntimeException('Archive conflict');}
   else approvalSave($saved,$envelope);
   if((approvalRead($saved)['record']??null)!==$r)throw new RuntimeException('Archive verification failed');
   // Atomic, recoverable logical deletion. No map, account, album or quote file is written.
   $t=['reference'=>$r['reference'],'source'=>'website','status'=>'archived-unpaid','approvalRequired'=>true,'archiveKey'=>$key,'retiredAt'=>gmdate('c',$now)];
   if(isset($r['fingerprint']))$t['fingerprint']=$r['fingerprint'];
   approvalSave($path,$t);$counts['removed']++;if($counts['removed']>=100)break;
  }
  if($apply)approvalSave(approvalDir($private).'/unpaid-retention-last-run.json',$counts);
  return $counts;
 });
}
