<?php
declare(strict_types=1);
require dirname(__DIR__).'/bluehost-api/public/personal-trips/unpaid-retention.php';
$checks=0;function verify(bool $ok,string $message):void{global $checks;$checks++;if(!$ok)throw new RuntimeException($message);}
$now=2000000000;$sent=$now-172800;$id=str_repeat('a',32);$actor=str_repeat('b',64);$ref='WL-123456789ABC';
$r=['reference'=>$ref,'source'=>'website','status'=>'awaiting-customer-acceptance','paymentQuote'=>$id,'details'=>['email'=>'synthetic@example.invalid'],'fingerprint'=>str_repeat('c',64)];
$q=['id'=>$id,'reference'=>$ref,'state'=>'offered','createdBy'=>$actor,'createdAt'=>gmdate('c',$sent-10),'expiresAt'=>$now-1,'deliveryReceipt'=>['sentAt'=>gmdate('c',$sent),'actor'=>$actor,'receiptHash'=>str_repeat('d',64)]];
verify(!unpaidRetentionDecision($r,$q,$now-1)['eligible'],'47:59:59 retained');verify(unpaidRetentionDecision($r,$q,$now)['eligible'],'48h eligible');
foreach(['approval','production','provision','deliveryRelease','paymentWaiver'] as $field){$copy=$r;$copy[$field]=null;verify(!unpaidRetentionDecision($copy,$q,$now)['eligible'],'any protected field retained');}
foreach(['approved','preparing','map-ready','delivered','unknown','archived-unpaid'] as $state){$copy=$r;$copy['status']=$state;verify(!unpaidRetentionDecision($copy,$q,$now)['eligible'],'request state retained');}
foreach(['paid','payment-pending','payment-created','needs-review','unknown'] as $state){$copy=$q;$copy['state']=$state;verify(!unpaidRetentionDecision($r,$copy,$now)['eligible'],'payment state retained');}
foreach(['orderId','orderStartedAt','captureId','verifiedAt','verifiedMerchant','hold','providerStatus'] as $field){foreach([null,'synthetic'] as $value){$copy=$q;$copy[$field]=$value;verify(!unpaidRetentionDecision($r,$copy,$now)['eligible'],'any attempt evidence retained');}}
foreach([null,'invalid'] as $creator){$copy=$q;$copy['createdBy']=$creator;verify(!unpaidRetentionDecision($r,$copy,$now)['eligible'],'missing or corrupt quote creator retained');}
foreach(['','2026-02-30T12:00:00Z',gmdate('c',$now+1)] as $date){$copy=$q;$copy['deliveryReceipt']['sentAt']=$date;verify(!unpaidRetentionDecision($r,$copy,$now)['eligible'],'invalid sentAt retained');}
$copy=$q;unset($copy['deliveryReceipt']);verify(!unpaidRetentionDecision($r,$copy,$now)['eligible'],'no invented sent time');
$copy=$q;$copy['expiresAt']=$now+100;verify(!unpaidRetentionDecision($r,$copy,$now)['eligible'],'existing offer validity preserved');
verify(!unpaidRetentionDecision($r,$q,$now,[$ref])['eligible'],'existing map retained');
$paid=$q;$paid['id']=str_repeat('e',32);$paid['state']='paid';verify(!unpaidRetentionDecision($r,$q,$now,[],[$paid])['eligible'],'historical paid quote retained');
$base=sys_get_temp_dir().'/wroc-retention-test-'.bin2hex(random_bytes(8));$private=$base.'/personal-trips-private';$queue=$base.'/trip-requests-private';
foreach([$private.'/users',$private.'/routes',$private.'/payments/quotes',$queue.'/requests'] as $dir)mkdir($dir,0700,true);
try{
 approvalSave($queue.'/approval-policy.json',['legacyBindings'=>[]]);approvalSave($private.'/payments/policy.json',['preservedRequests'=>[]]);
 approvalSave($queue.'/unpaid-retention-policy.json',['version'=>1,'enabled'=>true]);
 approvalSave($queue.'/requests/synthetic.json',$r);approvalSave($private.'/payments/quotes/'.$id.'.json',$q);
 file_put_contents($private.'/routes/WL-AAAAAAAAAAAA.json','{"syntheticMap":true}');file_put_contents($private.'/users/'.str_repeat('f',64).'.json','{"route":"WL-AAAAAAAAAAAA"}');
 $protected=[];foreach([$private.'/routes/WL-AAAAAAAAAAAA.json',$private.'/users/'.str_repeat('f',64).'.json',$private.'/payments/quotes/'.$id.'.json'] as $path)$protected[$path]=file_get_contents($path);
 $dry=unpaidRetentionRun($private,false,$now);verify($dry['eligible']===1&&$dry['removed']===0,'dry run no writes');verify(approvalRead($queue.'/requests/synthetic.json')===$r,'dry run original intact');
 // A payment arriving after preview is re-read under the shared lock before any removal.
 $pending=$q;$pending['orderStartedAt']=$now;approvalSave($private.'/payments/quotes/'.$id.'.json',$pending);
 verify(unpaidRetentionRun($private,true,$now)['removed']===0,'attempt between preview and apply protected');approvalSave($private.'/payments/quotes/'.$id.'.json',$q);
 $result=unpaidRetentionRun($private,true,$now);verify($result['removed']===1,'eligible active request removed');
 $t=approvalRead($queue.'/requests/synthetic.json');verify(($t['status']??'')==='archived-unpaid'&&!isset($t['details'],$t['paymentQuote']),'tombstone contains no customer details');
 $archive=approvalRead($queue.'/unpaid-archive/'.$t['archiveKey'].'.json');verify($archive['record']===$r,'exact recoverable original retained');verify((fileperms($queue.'/unpaid-archive/'.$t['archiveKey'].'.json')&0777)===0600,'private archive mode');
 verify(unpaidRetentionRun($private,true,$now)['removed']===0,'repeat idempotent');
 foreach($protected as $path=>$bytes)verify(file_get_contents($path)===$bytes,'map/account/quote byte-for-byte unchanged');
 // Orphaned existing maps and legacy bindings still protect request metadata.
 foreach(['route','user','legacy','preserved','approval','corrupt-policy','corrupt-user','corrupt-quote'] as $mode){
  approvalSave($queue.'/requests/synthetic.json',$r);approvalSave($queue.'/approval-policy.json',['legacyBindings'=>$mode==='legacy'?['owner'=>$ref]:[]]);approvalSave($private.'/payments/policy.json',['preservedRequests'=>$mode==='preserved'?[$ref]:[]]);
  if($mode==='route')file_put_contents($private.'/routes/'.$ref.'.json','{}');
  if($mode==='user')approvalSave($private.'/users/'.str_repeat('0',64).'.json',['route'=>$ref]);
  if($mode==='approval'){$copy=$r;$copy['approval']=['decision'=>'approved'];approvalSave($queue.'/requests/synthetic.json',$copy);}
  $bad=match($mode){'corrupt-policy'=>$queue.'/approval-policy.json','corrupt-user'=>$private.'/users/'.str_repeat('1',64).'.json','corrupt-quote'=>$private.'/payments/quotes/'.str_repeat('2',32).'.json',default=>null};if($bad)file_put_contents($bad,'broken');
  try{$out=unpaidRetentionRun($private,true,$now);verify($out['removed']===0,'protected existing map never removed');}catch(RuntimeException $e){verify(str_starts_with($mode,'corrupt-'),'only corruption aborts pass');}
  verify((approvalRead($queue.'/requests/synthetic.json')['status']??'')!=='archived-unpaid','protected request remains active');
  if($bad)unlink($bad);if($mode==='route')unlink($private.'/routes/'.$ref.'.json');if($mode==='user')unlink($private.'/users/'.str_repeat('0',64).'.json');
 }
 echo "$checks retention checks passed; synthetic only, no provider calls\n";
}finally{
 $it=new RecursiveIteratorIterator(new RecursiveDirectoryIterator($base,FilesystemIterator::SKIP_DOTS),RecursiveIteratorIterator::CHILD_FIRST);foreach($it as $p){if($p->isDir())rmdir($p->getPathname());else unlink($p->getPathname());}rmdir($base);
}
