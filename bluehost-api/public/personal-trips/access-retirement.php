<?php
declare(strict_types=1);
// Closing customer access never deletes a route, album, photograph or owner access.
function retiredTripFingerprint(array $entry): string {
 return hash('sha256',json_encode([(string)$entry['record']['route'],(string)($entry['route']['dates']??'')],JSON_THROW_ON_ERROR|JSON_UNESCAPED_UNICODE));
}
function retireTripAccess(string $private,string $actor,string $customer,array $input): array {
 $end=(string)($input['tripEnd']??'');$tz=new DateTimeZone('Europe/Warsaw');
 $date=DateTimeImmutable::createFromFormat('!Y-m-d',$end,$tz);
 if(!$date||$date->format('Y-m-d')!==$end||$date>=new DateTimeImmutable('today',$tz)||($input['datesConfirmed']??'')!=='1')throw new InvalidArgumentException('Confirm an exact trip end date before today in Poland.');
 return accessLocked($private,$customer,function()use($private,$actor,$customer,$input,$end){
  $entry=ownerCustomer($private,$customer);if(!$entry)throw new InvalidArgumentException('Customer map unavailable.');
  $fingerprint=retiredTripFingerprint($entry);
  if(!hash_equals($fingerprint,(string)($input['dateFingerprint']??'')))throw new InvalidArgumentException('Trip details changed. Review the current dates first.');
  $record=$entry['record'];$dir=$private.'/access-retirements';
  if(!is_dir($dir)&&!mkdir($dir,0700,true)&&!is_dir($dir))throw new RuntimeException('Storage unavailable');
  $id=hash('sha256',$customer.'|'.$record['route'].'|'.$end.'|'.$fingerprint);$path=$dir.'/'.$id.'.json';$event=readRecord($path);
  if(($record['accessRetirementId']??'')===$id&&($record['disabled']??false)){if($event&&($event['state']??'')!=='closed'){$event['state']='closed';saveRecord($path,$event);}return $event??['id'=>$id,'state'=>'closed','customer'=>$customer];}
  if($record['disabled']??false)throw new InvalidArgumentException('This customer access is already closed.');
  if(!$event){
   $event=['id'=>$id,'state'=>'prepared','actor'=>$actor,'customer'=>$customer,'route'=>$record['route'],'tripEnd'=>$end,'dateFingerprint'=>$fingerprint,'at'=>gmdate('c'),'previousDisabled'=>$record['disabled']??false,'previousSessionVersion'=>(int)$record['sessionVersion']];
   ownerAudit($private,$actor,$customer,'trip-ended-access-closure-requested');saveRecord($path,$event);
  }elseif((int)$record['sessionVersion']!==(int)$event['previousSessionVersion'])throw new InvalidArgumentException('Access changed. Review this customer again.');
  $record['disabled']=true;$record['sessionVersion']=(int)$record['sessionVersion']+1;
  $record['accessRetirementId']=$id;$record['accessClosedAt']=$event['at'];$record['accessClosedReason']='trip-ended';$record['tripEndedOn']=$end;
  saveRecord($private.'/users/'.$customer.'.json',$record);
  $event['state']='closed';saveRecord($path,$event);ownerAudit($private,$actor,$customer,'trip-ended-customer-access-closed');return $event;
 });
}
function retireTripPage(string $private,string $notice=''): never {
 header('Content-Type: text/html; charset=utf-8');$yesterday=(new DateTimeImmutable('yesterday',new DateTimeZone('Europe/Warsaw')))->format('Y-m-d');
 ?><!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Ended trip access | WROC-LOVE</title><link rel="stylesheet" href="./payment.css"></head><body><header><a href="?action=admin">Personal maps</a></header><main><h1>Customer access after a trip</h1><p>Close access only after verifying the trip has ended. Today and future trips, unknown dates and demonstration maps remain open. Closing access invalidates customer codes and existing sessions. All maps, albums, photographs and owner access are preserved.</p><?php if($notice):?><p role="status"><?=h($notice)?></p><?php endif;?>
 <?php foreach(glob($private.'/users/*.json')?:[] as $path):$customer=basename($path,'.json');$entry=ownerCustomer($private,$customer);if(!$entry)continue;?><article><h2 dir="auto"><?=h((string)($entry['route']['title']??''))?></h2><p dir="auto"><?=h((string)($entry['route']['dates']??''))?></p><p><?=h((string)$entry['record']['route'])?></p><?php if($entry['record']['disabled']??false):?><p>Customer access: closed. <?=h((string)($entry['record']['tripEndedOn']??''))?></p><?php else:?><p>Customer access: open.</p><form method="post" action="?action=access-close-trip"><input type="hidden" name="csrf" value="<?=h($_SESSION['csrf'])?>"><input type="hidden" name="customer" value="<?=h($customer)?>"><input type="hidden" name="dateFingerprint" value="<?=h(retiredTripFingerprint($entry))?>"><label>Verified trip end date<input type="date" name="tripEnd" max="<?=h($yesterday)?>" required></label><label class="check"><input type="checkbox" name="datesConfirmed" value="1" required>I checked the saved trip dates and confirm this is a completed customer trip.</label><button>Close customer access for this ended trip</button></form><?php endif;?><p><a href="?action=album&amp;customer=<?=h($customer)?>">Open map and album as owner</a></p></article><?php endforeach;?></main></body></html><?php exit;
}
function retireTripDispatch(string $private,string $actor,?array $user,string $action,string $method): never {
 if(!isOwnerAdmin($user)||($user['mustChangePassword']??true))jsonReply(['error'=>'Owner access required'],403);
 if($action==='access-close-review'&&$method==='GET')retireTripPage($private);
 if($action!=='access-close-trip'||$method!=='POST')jsonReply(['error'=>'POST required'],405);
 if(!csrfValid())jsonReply(['error'=>'Refresh and try again'],403);
 $customer=(string)($_POST['customer']??'');if(!ownerCustomer($private,$customer))jsonReply(['error'=>'Customer map unavailable'],404);
 try{retireTripAccess($private,$actor,$customer,$_POST);retireTripPage($private,'Customer access closed. Existing customer sessions are invalid. Owner access and all map content remain available.');}
 catch(InvalidArgumentException $e){jsonReply(['error'=>$e->getMessage()],409);}
 catch(Throwable $e){jsonReply(['error'=>'Could not complete the access update. Review its status before trying again.'],503);}
}
