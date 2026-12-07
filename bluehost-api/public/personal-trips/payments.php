<?php
declare(strict_types=1);
require_once __DIR__.'/request-approval.php';
require_once __DIR__.'/../trip-requests/pricing.php';

// Payment credentials, quotes and provider receipts stay outside the document root.
function mapPayDir(string $private): string {
    $dir=$private.'/payments';
    foreach([$dir,$dir.'/quotes'] as $p) if(!is_dir($p)&&!mkdir($p,0700,true)) throw new RuntimeException('Payment storage unavailable');
    return $dir;
}
function mapPayConfig(string $private): array {
    $path=$private.'/payments-config.php';
    $c=is_file($path)?require $path:[];
    if(!is_array($c))return [];
    $provider=approvalRead(mapPayDir($private).'/provider.json');
    if($provider&&($provider['mode']??'')===($c['mode']??'')&&($provider['clientHash']??'')===hash('sha256',(string)($c['client_id']??'')))$c['webhook_id']=$provider['webhookId'];
    return $c;
}
function mapPayCurrencies(): array { return ['ILS','EUR','USD','GBP','PLN','CZK','AUD','CAD','CHF','DKK','HKD','HUF','JPY','MXN','NOK','NZD','PHP','SEK','SGD','THB','TWD']; }
function mapPayCustomerCurrencies(): array { return ['EUR','USD','GBP','PLN']; }
function mapPayCustomerCurrency(string $language): string { return ['he'=>'EUR','en'=>'GBP','de'=>'EUR','pl'=>'PLN','cs'=>'EUR'][$language]??'EUR'; }
function mapPayAmount(string $amount,string $currency): string {
    if(!in_array($currency,mapPayCurrencies(),true)) throw new InvalidArgumentException('Unsupported currency.');
    $zero=in_array($currency,['HUF','JPY','TWD'],true);
    if(!preg_match($zero?'/^[0-9]{1,7}$/D':'/^[0-9]{1,7}(?:\.[0-9]{1,2})?$/D',$amount)) throw new InvalidArgumentException('Enter a positive total with the correct currency precision.');
    $parts=explode('.',$amount);$whole=ltrim($parts[0],'0');$whole=$whole===''?'0':$whole;
    $value=$zero?$whole:$whole.'.'.str_pad($parts[1]??'',2,'0');
    if((float)$value<=0 || (float)$value>1000000) throw new InvalidArgumentException('Total must be positive and at most 1,000,000.');
    return $value;
}
function mapPayReady(array $c): bool {
    return ($c['enabled']??false)===true && in_array($c['mode']??'',['live','sandbox'],true)
      && preg_match('/^[A-Za-z0-9_-]{20,256}$/D',(string)($c['client_id']??''))
      && is_string($c['client_secret']??null) && strlen($c['client_secret'])>=20
      && preg_match('/^[A-Z0-9]{8,32}$/D',(string)($c['merchant_id']??''));
}
class MapPayOrderUnavailable extends RuntimeException {}
function mapPayApi(array $c,string $method,string $path,array|object|null $body=null,string $idempotency=''): array {
    if(!mapPayReady($c)||!preg_match('#^/(?:v1|v2)/[A-Za-z0-9/_-]+$#D',$path)) throw new RuntimeException('Payments are not connected.');
    $base=$c['mode']==='live'?'https://api-m.paypal.com':'https://api-m.sandbox.paypal.com';
    $ch=curl_init($base.'/v1/oauth2/token');
    curl_setopt_array($ch,[CURLOPT_RETURNTRANSFER=>true,CURLOPT_POST=>true,CURLOPT_USERPWD=>$c['client_id'].':'.$c['client_secret'],CURLOPT_POSTFIELDS=>'grant_type=client_credentials',CURLOPT_HTTPHEADER=>['Accept: application/json'],CURLOPT_CONNECTTIMEOUT=>8,CURLOPT_TIMEOUT=>20]);
    $raw=curl_exec($ch);$status=curl_getinfo($ch,CURLINFO_HTTP_CODE);unset($ch);$token=is_string($raw)?json_decode($raw,true):null;
    if($status!==200||!is_string($token['access_token']??null)) throw new RuntimeException('Could not connect to the payment provider.');
    $headers=['Authorization: Bearer '.$token['access_token'],'Content-Type: application/json','Prefer: return=representation'];
    if($idempotency!=='')$headers[]='PayPal-Request-Id: '.$idempotency;
    $ch=curl_init($base.$path);$options=[CURLOPT_RETURNTRANSFER=>true,CURLOPT_CUSTOMREQUEST=>$method,CURLOPT_HTTPHEADER=>$headers,CURLOPT_CONNECTTIMEOUT=>8,CURLOPT_TIMEOUT=>25];
    if($body!==null)$options[CURLOPT_POSTFIELDS]=json_encode($body,JSON_THROW_ON_ERROR|JSON_UNESCAPED_SLASHES);
    curl_setopt_array($ch,$options);$raw=curl_exec($ch);$status=curl_getinfo($ch,CURLINFO_HTTP_CODE);unset($ch);
    $data=is_string($raw)?json_decode($raw,true):null;
    return mapPayApiResponse($method,$path,$status,$data);
}
function mapPayApiResponse(string $method,string $path,int $status,mixed $data): array {
    // Only a structured GET-order 404 is classified; it is NOT proof of non-payment.
    if($status===404&&$method==='GET'&&preg_match('#^/v2/checkout/orders/[A-Z0-9]{8,40}$#D',$path)
       &&is_array($data)&&($data['name']??'')==='RESOURCE_NOT_FOUND')throw new MapPayOrderUnavailable('The existing order cannot be verified. Owner review is required before a new payment attempt.');
    if($status<200||$status>=300||!is_array($data)) throw new RuntimeException('Payment provider unavailable. Check the payment status before trying again.');
    return $data;
}
function mapPayToken(string $private,string $id): string {
    return $id.'.'.hash_hmac('sha256','personal-map-quote-v1|'.$id,(string)file_get_contents($private.'/server-key'));
}
function mapPayLoad(string $private,string $id): ?array {
    if(!preg_match('/^[a-f0-9]{32}$/D',$id))return null;
    return approvalRead(mapPayDir($private).'/quotes/'.$id.'.json');
}
function mapPayFromToken(string $private,string $token): ?array {
    $id=explode('.',$token)[0];
    if(!preg_match('/^[a-f0-9]{32}\.[a-f0-9]{64}$/D',$token)||!hash_equals(mapPayToken($private,$id),$token))return null;
    return mapPayLoad($private,$id);
}
function mapPaySave(string $private,array $q): void { approvalSave(mapPayDir($private).'/quotes/'.$q['id'].'.json',$q); }
function mapPayRequired(string $private,array $r): bool {
    if(isset($r['paymentQuote']))return true;
    $policy=approvalRead(mapPayDir($private).'/policy.json');
    if($policy===null&&is_file(mapPayDir($private).'/policy.json'))return true;
    return $policy!==null&&!in_array($r['reference']??'', $policy['preservedRequests']??[],true);
}
function mapPaySatisfied(string $private,array $r): bool {
    if(mapPayWaived($r))return true;
    if(!mapPayRequired($private,$r))return true;
    $q=mapPayLoad($private,(string)($r['paymentQuote']??''));
    return $q && ($q['reference']??'')===($r['reference']??'') && ($q['state']??'')==='paid'
        && isset($q['acceptedAt'],$q['captureId'],$q['verifiedAt']) && ($q['verifiedMerchant']??'')===($q['merchantId']??'');
}
function mapPayWaived(array $r): bool {
    $w=$r['paymentWaiver']??null;
    return approvalGranted($r)&&is_array($w)&&($w['reference']??'')===($r['reference']??'')
        &&preg_match('/^[a-f0-9]{64}$/D',(string)($w['actor']??''))
        &&is_string($w['at']??null)&&trim((string)($w['reason']??''))!==''
        &&($w['scope']??'')==='this-request-only';
}
function mapPayCanQuote(string $private,array $r): bool {
    $ref=(string)($r['reference']??'');$a=$r['approval']??null;
    $legacy=in_array($ref,approvalRead(approvalDir($private).'/approval-policy.json')['legacyBindings']??[],true);
    return preg_match('/^WL-[A-Z0-9]{12}$/D',$ref)&&!$legacy&&!isset($r['production'])
        &&!in_array($r['status']??'',['rejected','archived-unpaid'],true)&&(!$a||approvalGranted($r))&&!mapPayWaived($r);
}
function mapPayStatus(string $private,array $r): array {
    $q=mapPayLoad($private,(string)($r['paymentQuote']??''));
    if(mapPayWaived($r))return ['state'=>'waived','label'=>'Approved without payment','tone'=>'waived','quote'=>null];
    if(!$q){
        if(isset($r['paymentQuote']))return ['state'=>'needs-review','label'=>'Payment record unavailable · review required','tone'=>'review','quote'=>null];
        return ['state'=>mapPayRequired($private,$r)?'unpaid':'not-required','label'=>mapPayRequired($private,$r)?'Not paid · no payment link yet':'Payment not required for this request','tone'=>'unpaid','quote'=>null];
    }
    $state=(string)($q['state']??'');
    if(($q['reference']??'')!==($r['reference']??''))$state='needs-review';
    if($state==='paid'&&!mapPaySatisfied($private,$r))$state='needs-review';
    if(!in_array($state,['paid','needs-review','void'],true)&&(int)($q['expiresAt']??0)<time())$state='expired';
    $labels=['paid'=>'Paid and verified','offered'=>'Not paid · awaiting proposal acceptance','accepted'=>'Not paid · awaiting payment','payment-created'=>'Not paid · checkout started','payment-pending'=>'Payment pending · not verified','needs-review'=>'Payment needs review','void'=>'Not paid · proposal cancelled','expired'=>'Not paid · proposal expired'];
    return ['state'=>$state,'label'=>$labels[$state]??'Payment status unavailable · review required','tone'=>$state==='paid'?'paid':($state==='needs-review'?'review':'unpaid'),'quote'=>$q];
}
function mapPayStatusHtml(string $private,array $r,string $returnTo='requests'): void {
    $s=mapPayStatus($private,$r);$q=$s['quote'];
    ?><section class="request-payment" aria-label="Payment status"><p class="payment-status payment-<?=h($s['tone'])?>"><strong>Payment:</strong> <?=h($s['label'])?></p><?php
    if($q&&isset($q['currency'],$q['prices'][$q['currency']])):?><p>Quoted total: <?=h($q['currency'].' '.$q['prices'][$q['currency']])?></p><?php endif;
    if($s['state']==='paid'):?><p>Verified: <?=h((string)$q['verifiedAt'])?></p><?php elseif($s['state']==='waived'):?><p>Owner exception: <?=h((string)$r['paymentWaiver']['reason'])?><br>Recorded: <?=h((string)$r['paymentWaiver']['at'])?></p><?php endif;
    if($q&&isset($q['orderId'])):?><form method="post" action="?action=pay-check"><input type="hidden" name="csrf" value="<?=h($_SESSION['csrf'])?>"><input type="hidden" name="id" value="<?=h($q['id'])?>"><input type="hidden" name="returnTo" value="<?=h($returnTo==='requests'?'requests':'pay-owner')?>"><button>Refresh payment status</button><p role="status"></p></form><?php endif;?></section><?php
}
function mapPayRequestDeadline(array $r): ?int {
 $value=$r['createdAt']??null;
 if(!is_string($value)||!preg_match('/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:Z|\+00:00)$/D',$value))return null;
 $value=str_replace('Z','+00:00',$value);$d=DateTimeImmutable::createFromFormat('!Y-m-d\TH:i:sP',$value);
 return $d&&$d->format('Y-m-d\TH:i:sP')===$value?$d->getTimestamp()+48*3600:null;
}
function mapPayQuote(string $private,string $actor,array $input): array {
    $ref=(string)($input['reference']??'');$prices=[];
    $special=($input['specialPriceConfirmed']??'')==='1';
    $specialPrices=trim((string)($input['specialPrices']??''));
    $specialReason=trim((string)($input['specialPriceReason']??''));
    if(!$special&&($specialPrices!==''||$specialReason!==''))throw new InvalidArgumentException('Confirm the special price before creating this proposal.');
    if($special&&($specialPrices===''||strlen($specialReason)<6||strlen($specialReason)>1000||!preg_match('/^[a-f0-9]{64}$/D',$actor)))throw new InvalidArgumentException('A documented owner approval and reason are required for a special price.');
    foreach(preg_split('/[\r\n]+/',trim($special?$specialPrices:(string)($input['prices']??''))) as $line){
        if(!preg_match('/^([A-Z]{3})\s+([0-9.]+)$/D',trim($line),$m))throw new InvalidArgumentException('Enter one price per line, for example EUR 50.00.');
        if(isset($prices[$m[1]]))throw new InvalidArgumentException('List each currency once.');
        if(!in_array($m[1],mapPayCustomerCurrencies(),true))throw new InvalidArgumentException('New proposals use EUR, USD, GBP or PLN.');
        $prices[$m[1]]=mapPayAmount($m[2],$m[1]);
    }
    $terms=[];foreach(['scope','delivery','cancellation'] as $field){
        $v=trim((string)($input[$field]??''));if($v===''||strlen($v)>6000)throw new InvalidArgumentException('Scope, delivery and cancellation/refund terms are required.');$terms[$field]=$v;
    }
    $days=filter_var($input['validDays']??null,FILTER_VALIDATE_INT);if(!$days||$days<1||$days>2)throw new InvalidArgumentException('Choose a validity of 1 or 2 days; unpaid requests expire 48 hours after the initial request was received.');
    $c=mapPayConfig($private);if(!mapPayReady($c)||!approvalRead(mapPayDir($private).'/policy.json'))throw new InvalidArgumentException('Activate the verified payment account first.');
    return approvalLocked($private,function()use($private,$actor,$ref,$prices,$terms,$days,$c,$special,$specialReason){
        $found=approvalFind($private,$ref);$r=$found['record']??[];
        if(!mapPayCanQuote($private,$r))throw new InvalidArgumentException('A current request that has not entered preparation is required. Approval to prepare is a separate step after payment.');
        if(isset($r['paymentQuote']))throw new InvalidArgumentException('This request already has a quote. Cancel its unpaid quote before replacing it.');
        $deadline=mapPayRequestDeadline($r);
        if($deadline===null||$deadline<=time())throw new InvalidArgumentException('The initial request must be within its 48-hour payment window.');
        $lang=$r['details']['language']??'';if(!in_array($lang,['he','en','pl','de','cs'],true))throw new InvalidArgumentException('Original customer language required.');
        // Only new proposals use the current dated policy. Stored quotes are never recalculated.
        $planningDays=$r['details']['days']??null;
        if(!is_int($planningDays)||$planningDays<1||$planningDays>10)throw new InvalidArgumentException('Confirm 1–10 planning days before creating a proposal.');
        if($special&&(count($prices)!==1||!isset($prices[mapPayCustomerCurrency($lang)])))throw new InvalidArgumentException('A special price must use the customer proposal currency only.');
        $lockedPrices=[];
        foreach($prices as $currency=>$amount){
            $price=tripRequestCurrencyPrice($currency,$planningDays);
            if(!$special&&mapPayAmount((string)$price['total'],$currency)!==$amount)throw new InvalidArgumentException('The total must equal ILS 50 times planning days, converted and rounded up once. Refresh the proposal form.');
            $lockedPrices[$currency]=$price;
        }
        $terms['delivery']=tripRequestDelivery($lang);
        $q=['version'=>1,'pricing'=>$lockedPrices,'deliveryPolicy'=>['version'=>'preparation-status-v2','startsAfter'=>['confirmed-payment','all-required-planning-details','owner-approval']],'id'=>bin2hex(random_bytes(16)),'reference'=>$ref,'language'=>$lang,'createdAt'=>gmdate('c'),'createdBy'=>$actor,'expiresAt'=>min(time()+$days*86400,$deadline),'prices'=>$prices,'terms'=>$terms,'merchantId'=>$c['merchant_id'],'mode'=>$c['mode'],'state'=>'offered'];
        if($special)$q['priceOverride']=['version'=>1,'approvedBy'=>$actor,'approvedAt'=>$q['createdAt'],'reason'=>$specialReason,'standardPricing'=>$lockedPrices,'quotedPrices'=>$prices];
        mapPaySave($private,$q);$r['paymentQuote']=$q['id'];$r['status']='awaiting-customer-acceptance';approvalSave($found['path'],$r);return $q;
    });
}
function mapPayActiveRequest(string $private,array $q): array {
    $r=approvalFind($private,$q['reference'])['record']??[];
    if(!$r||in_array($r['status']??'',['rejected','archived-unpaid'],true)||($r['approval']['decision']??'')==='rejected'
        ||($r['paymentQuote']??'')!==$q['id']||!preg_match('/^[a-f0-9]{64}$/D',(string)($q['createdBy']??''))||mapPayWaived($r))throw new InvalidArgumentException('Quote is unavailable.');
    return $r;
}
function mapPayValidateOrder(array $q,array $order,array $c): ?array {
    if(($order['id']??'')!==($q['orderId']??''))throw new InvalidArgumentException('Payment verification failed.');
    $units=$order['purchase_units']??[];if(count($units)!==1)throw new InvalidArgumentException('Payment verification failed.');
    $u=$units[0];$currency=$q['currency']??'';$amount=$q['prices'][$currency]??'';
    if(($u['reference_id']??'')!==$q['id']||($u['custom_id']??'')!==$q['id']||($u['invoice_id']??'')!=='WROC-MAP-'.$q['id']
       ||($u['payee']['merchant_id']??'')!==$q['merchantId']||$q['merchantId']!==$c['merchant_id']
       ||($u['amount']['currency_code']??'')!==$currency||mapPayAmount((string)($u['amount']['value']??''),$currency)!==$amount)
        throw new InvalidArgumentException('Payment verification failed.');
    $captures=$u['payments']['captures']??[];
    if(count($captures)>1)throw new InvalidArgumentException('Payment needs manual review.');
    if(!$captures)return null;
    $cap=$captures[0];
    if(($cap['amount']['currency_code']??'')!==$currency||mapPayAmount((string)($cap['amount']['value']??''),$currency)!==$amount||empty($cap['id'])||($cap['final_capture']??false)!==true)throw new InvalidArgumentException('Payment verification failed.');
    return $cap;
}
function mapPayReconcile(string $private,array $q,array $c,?array $order=null): array {
    mapPayActiveRequest($private,$q);
    if(empty($q['orderId']))return $q;
    if(!mapPayReady($c)||($q['merchantId']??'')!==$c['merchant_id']||($q['mode']??'')!==$c['mode'])throw new RuntimeException('Payment account unavailable.');
    $order??=mapPayApi($c,'GET','/v2/checkout/orders/'.$q['orderId']);
    $cap=mapPayValidateOrder($q,$order,$c);
    if(!$cap){
        if($q['state']==='paid')throw new InvalidArgumentException('Payment needs review.');
        if(($order['status']??'')==='APPROVED'&&$q['state']==='payment-pending'&&!isset($q['hold'])){$q['state']='payment-created';mapPaySave($private,$q);}
        return $q;
    }
    $state=$cap['status']??'';
    $q['providerStatus']=$state;$q['checkedAt']=gmdate('c');
    if(isset($q['hold'])){$q['state']='needs-review';}
    elseif($state==='COMPLETED'&&($order['status']??'')==='COMPLETED'){
        if(empty($q['acceptedAt']))throw new InvalidArgumentException('Quote acceptance is required.');
        foreach(glob(mapPayDir($private).'/quotes/*.json')?:[] as $p){$other=approvalRead($p);if(($other['id']??'')!==$q['id']&&($other['captureId']??null)===$cap['id'])throw new InvalidArgumentException('Capture already assigned.');}
        $q['state']='paid';$q['captureId']=$cap['id'];$q['verifiedMerchant']=$order['purchase_units'][0]['payee']['merchant_id'];$q['verifiedAt']??=gmdate('c');
    }elseif(in_array($state,['REFUNDED','PARTIALLY_REFUNDED','REVERSED','DECLINED','FAILED'],true)){$q['state']='needs-review';}
    else{$q['state']='payment-pending';}
    mapPaySave($private,$q);return $q;
}
function mapPayGuard(string $private,array $r,bool $refresh=false): void {
    if($refresh&&mapPayRequired($private,$r)&&isset($r['paymentQuote'])){
        $q=mapPayLoad($private,$r['paymentQuote']);if($q&&isset($q['orderId']))mapPayReconcile($private,$q,mapPayConfig($private));
    }
    if(!mapPaySatisfied($private,$r))throw new InvalidArgumentException('An accepted quote and verified completed payment are required before preparation.');
}
function mapPayActivate(string $private,string $actor): array {
    $c=mapPayConfig($private);if(!mapPayReady($c)||$c['mode']!=='live')throw new InvalidArgumentException('Verified live payment configuration required.');
    return approvalLocked($private,function()use($private,$actor,$c){
    // Configure notifications only for this existing site app; never create an order or charge.
    $url='https://api.wroc-love.com/personal-trips/?action=pay-webhook';
    $events=['PAYMENT.CAPTURE.COMPLETED','PAYMENT.CAPTURE.PENDING','PAYMENT.CAPTURE.DENIED','PAYMENT.CAPTURE.REFUNDED','PAYMENT.CAPTURE.REVERSED'];
    $hooks=mapPayApi($c,'GET','/v1/notifications/webhooks');$hook=null;
    foreach($hooks['webhooks']??[] as $candidate)if(($candidate['url']??'')===$url){$hook=$candidate;break;}
    if(!$hook)$hook=mapPayApi($c,'POST','/v1/notifications/webhooks',['url'=>$url,'event_types'=>array_map(fn($e)=>['name'=>$e],$events)]);
    $names=array_column($hook['event_types']??[],'name');
    if(empty($hook['id'])||(($hook['url']??'')!==$url)||(!in_array('*',$names,true)&&array_diff($events,$names)))throw new InvalidArgumentException('Payment notifications need review before activation.');
    approvalSave(mapPayDir($private).'/provider.json',['webhookId'=>$hook['id'],'mode'=>$c['mode'],'clientHash'=>hash('sha256',$c['client_id']),'verifiedAt'=>gmdate('c')]);
        $path=mapPayDir($private).'/policy.json';$old=approvalRead($path);if($old)return $old;
        $preserved=[];foreach(glob(approvalDir($private).'/requests/*.json')?:[] as $p){$r=approvalRead($p);if(isset($r['production'])||($r['provision']['state']??'')==='ready')$preserved[]=$r['reference'];}
        $p=['version'=>1,'activatedAt'=>gmdate('c'),'actor'=>$actor,'preservedRequests'=>array_values(array_unique($preserved))];approvalSave($path,$p);return $p;
    });
}
