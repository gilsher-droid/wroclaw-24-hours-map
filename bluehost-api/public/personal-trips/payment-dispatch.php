<?php
declare(strict_types=1);
require_once __DIR__.'/payments.php';
require_once __DIR__.'/payment-page.php';
require_once __DIR__.'/payment-redirect.php';
require_once __DIR__.'/unpaid-retention.php';
function mapPayPublicStatus(array $q,array $c): array {
    $locale=['he'=>'he_IL','en'=>'en_US','de'=>'de_DE','pl'=>'pl_PL','cs'=>'cs_CZ'];
    return ['amount'=>$q['prices'][$q['currency']??'']??null,'state'=>$q['state'],'accepted'=>isset($q['acceptedAt']),'currency'=>$q['currency']??null,'expired'=>($q['expiresAt']<time()&&$q['state']!=='paid')||$q['state']==='void','clientId'=>mapPayReady($c)?$c['client_id']:'','locale'=>$locale[$q['language']],'checkoutStarted'=>isset($q['orderStartedAt']),'canStartFullPage'=>!isset($q['orderStartedAt'])||isset($q['redirectCheckout']),'billingCountry'=>$q['redirectCheckout']['country']??'','checkoutMethod'=>$q['redirectCheckout']['method']??''];
}
function mapPayPublicAction(string $private,array $q,array $c,string $action,array $input): array {
    mapPayActiveRequest($private,$q);
    if($q['state']==='void')throw new InvalidArgumentException('Quote unavailable.');
    if($action==='pay-status'){
        if(isset($q['orderId'])&&$q['state']!=='paid'&&$q['state']!=='needs-review'){
            try{$q=mapPayReconcile($private,$q,$c);}
            catch(MapPayOrderUnavailable $e){
                // A missing/inaccessible order remains attached and blocks checkout.
                $q['state']='needs-review';
            }
        }
        $result=mapPayPublicStatus($q,$c);$request=approvalFind($private,$q['reference'])['record']??[];
        $result['preparing']=$q['state']==='paid'&&approvalGranted($request)&&isset($request['production']);return $result;
    }
    if($action==='pay-finish'){
        if(!mapPayReturnValid($q,$input['state']??null)||($input['orderId']??'')!==$q['orderId'])throw new InvalidArgumentException('Payment return unavailable.');
        return mapPayPublicAction($private,$q,$c,'pay-capture',$input);
    }
    if(!mapPayReady($c)||$q['merchantId']!==$c['merchant_id']||$q['mode']!==$c['mode'])throw new RuntimeException('Payment account unavailable.');
    if($q['state']==='needs-review')throw new InvalidArgumentException('Payment needs review.');
    if($q['state']==='paid')return $action==='pay-accept'?mapPayPublicStatus($q,$c):['state'=>'paid','orderId'=>$q['orderId']];
    if($action==='pay-accept'){
        if(isset($q['acceptedAt'])){
            if(($input['currency']??'')!==$q['currency'])throw new InvalidArgumentException('Accepted proposal currency cannot be changed.');
            return mapPayPublicStatus($q,$c);
        }
        if($q['expiresAt']<time()||($input['accept']??'')!=='1'||!isset($q['prices'][$input['currency']??'']))throw new InvalidArgumentException('Accept a valid proposal and select its currency.');
        $q['acceptedAt']=gmdate('c');$q['currency']=$input['currency'];$q['state']='accepted';
        $q['acceptedTermsHash']=hash('sha256',json_encode([$q['terms'],$q['prices'],$q['expiresAt']],JSON_THROW_ON_ERROR));
        mapPaySave($private,$q);return mapPayPublicStatus($q,$c);
    }
    if(!isset($q['acceptedAt']))throw new InvalidArgumentException('Accept the proposal before payment.');
    if(in_array($action,['pay-order','pay-start'],true)){
        $redirect=$action==='pay-start';
        $country=$redirect?mapPayBillingCountry($input['country']??''):'';
        $method=$input['method']??'paypal';
        if($redirect&&!in_array($method,['card','paypal'],true))throw new InvalidArgumentException('Choose a supported payment method.');
        if($q['expiresAt']<time())throw new InvalidArgumentException('Proposal expired.');
        if(isset($q['orderId'])){
            $order=mapPayApi($c,'GET','/v2/checkout/orders/'.$q['orderId']);
            $q=mapPayReconcile($private,$q,$c,$order);
            if($q['state']==='paid')return ['orderId'=>$q['orderId'],'state'=>'paid'];
            if($redirect){
                if(!isset($q['redirectCheckout'])||$country!==($q['redirectCheckout']['country']??'')||$q['state']!=='payment-created')throw new InvalidArgumentException('Check the existing payment before continuing.');
                return ['orderId'=>$q['orderId'],'state'=>$q['state'],'redirectUrl'=>mapPayApprovalUrl($q,$order,$c)];
            }
            if($q['state']!=='payment-created'||($order['status']??'')!=='CREATED'||(isset($q['hold'])||isset($q['captureId'])))
                throw new InvalidArgumentException('The existing payment attempt needs review.');
            return ['orderId'=>$q['orderId'],'state'=>$q['state']];
        }
        if(isset($q['orderStartedAt']))throw new InvalidArgumentException('The previous payment attempt needs review.');
        if($redirect)$q['redirectCheckout']=['version'=>1,'state'=>bin2hex(random_bytes(32)),'country'=>$country,'method'=>$method];
        $q['orderStartedAt']??=time();mapPaySave($private,$q);
        $paypal=['experience_context'=>['brand_name'=>'WROC-LOVE','shipping_preference'=>'NO_SHIPPING','user_action'=>'PAY_NOW']];
        if($redirect){
            $paypal['experience_context']+=['landing_page'=>$method==='card'?'GUEST_CHECKOUT':'LOGIN','return_url'=>mapPayReturnUrl($q),'cancel_url'=>mapPayReturnUrl($q,true),'locale'=>str_replace('_','-',mapPayPublicStatus($q,$c)['locale'])];
            if($country!=='')$paypal['address']=['country_code'=>$country];
        }
        $order=mapPayApi($c,'POST','/v2/checkout/orders',[
            'intent'=>'CAPTURE','purchase_units'=>[[
                'reference_id'=>$q['id'],'custom_id'=>$q['id'],'invoice_id'=>'WROC-MAP-'.$q['id'],
                'description'=>'WROC-LOVE personal map planning',
                'payee'=>['merchant_id'=>$q['merchantId']],
                'amount'=>['currency_code'=>$q['currency'],'value'=>$q['prices'][$q['currency']]]
            ]],
            'payment_source'=>['paypal'=>$paypal]
        ],'map-create-'.$q['id']);
        if(!preg_match('/^[A-Z0-9]{8,40}$/D',(string)($order['id']??'')))throw new RuntimeException('Order unavailable.');
        $q['orderId']=$order['id'];mapPayValidateOrder($q,$order,$c);$q['state']='payment-created';mapPaySave($private,$q);
        return ['orderId'=>$q['orderId'],'state'=>$q['state']]+($redirect?['redirectUrl'=>mapPayApprovalUrl($q,$order,$c)]:[]);
    }
    if($action==='pay-capture'){
        if(!isset($q['orderId'])||($input['orderId']??'')!==$q['orderId'])throw new InvalidArgumentException('Order unavailable.');
        $order=mapPayApi($c,'GET','/v2/checkout/orders/'.$q['orderId']);
        $q=mapPayReconcile($private,$q,$c,$order);
        if($q['state']==='paid')return ['state'=>'paid'];
        if($q['expiresAt']<time())throw new InvalidArgumentException('Proposal expired.');
        if(($order['status']??'')!=='APPROVED')return ['state'=>$q['state']];
        $q['state']='payment-pending';mapPaySave($private,$q);
        // The payer has approved this exact order. A stable request id prevents duplicate captures.
        mapPayApi($c,'POST','/v2/checkout/orders/'.$q['orderId'].'/capture',(object)[],'map-capture-'.$q['id']);
        $q=mapPayReconcile($private,$q,$c);return ['state'=>$q['state']];
    }
    throw new InvalidArgumentException('Unknown payment action.');
}
function mapPayOwnerPage(string $private,string $notice=''): never {
    $c=mapPayConfig($private);$policy=approvalRead(mapPayDir($private).'/policy.json');
    $retention=approvalRead(approvalDir($private).'/unpaid-retention-policy.json');
    $retentionRun=approvalRead(approvalDir($private).'/unpaid-retention-last-run.json');
    $reference=(string)($_GET['reference']??'');
    if($reference!==''&&!preg_match('/^WL-[A-Z0-9]{12}$/D',$reference))throw new InvalidArgumentException('Invalid request reference.');
    $rows=[];foreach(glob(approvalDir($private).'/requests/*.json')?:[] as $path){
        $r=approvalRead($path);if(!$r||($reference!==''&&($r['reference']??'')!==$reference))continue;
        if(!mapPayCanQuote($private,$r)&&!isset($r['paymentQuote']))continue;$rows[]=$r;
    }
    usort($rows,fn($a,$b)=>strcmp($b['createdAt']??'',$a['createdAt']??''));
    header('Content-Type: text/html; charset=utf-8');
    ?><!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Personal map proposals | WROC-LOVE</title><link rel="stylesheet" href="./payment.css"><link rel="stylesheet" href="./request-approval.css?v=20261129-payment-status"></head><body><header><a href="?action=admin">Personal maps</a></header><main><h1>Personal map proposals and payments</h1>
    <p>Prepare the proposal and receive payment before approving map preparation. Payment alone does not authorize preparation or customer access. You can explicitly approve an unpaid request as a separate exception.</p>
    <section aria-label="Unpaid request retention"><h2>Unpaid requests: 48 hours from receipt</h2><p>Website requests without payment are permanently deleted 48 hours after the initial request was received, on the next scheduled cleanup. No proposal or sent email is required and sending one never resets the clock. Explicit owner approvals without payment and existing maps are preserved. Verified payments and unresolved payment attempts are protected until their status is known. Eligible request records, original retention archives and unpaid proposals are deleted without a recoverable copy.</p><?php if(($retention['version']??null)!==2):?><form method="post" action="?action=pay-retention-enable"><input type="hidden" name="csrf" value="<?=h($_SESSION['csrf'])?>"><button>Enable permanent deletion after 48 hours from request receipt</button></form><?php else:?><p>Policy active since <?=h((string)$retention['activatedAt'])?>. Last scheduled cleanup: <?=h((string)($retentionRun['at']??'not yet confirmed'))?>. Permanently deleted in that run: <?=h((string)($retentionRun['removed']??0))?>.</p><?php endif;?></section>
    <?php if($notice):?><p role="status"><?=h($notice)?></p><?php endif;?><p>Account connection: <?=mapPayReady($c)?h($c['mode']).' configured':'not connected'?>. Payment gate: <?=$policy?'active':'not activated'?>.</p>
    <p class="payment-recipient">Receiving merchant: <code><?=h((string)($c['merchant_id']??'not configured'))?></code>. Mode: <?=h((string)($c['mode']??'not configured'))?>.</p><p>Customers pay through their private proposal link after accepting its exact total and terms. Ready-made maps remain free.</p><details><summary>Payment account settings</summary><form method="post" action="?action=pay-activate"><input type="hidden" name="csrf" value="<?=h($_SESSION['csrf'])?>"><button>Verify live connection and activate payments for new maps</button></form><p>This verifies the existing account without creating an order or charging anyone.</p></details><p><a href="?action=requests">Review and approve requests</a></p>
    <?php foreach($rows as $r):$q=mapPayLoad($private,(string)($r['paymentQuote']??''));?><article><h2><?=h($r['reference'])?></h2><p dir="auto"><?=h((string)($r['details']['name']??''))?></p><p>Customer language: <?=h((string)($r['details']['language']??''))?></p>
    <?php mapPayStatusHtml($private,$r,'pay-owner');
    if($q&&($q['reference']??'')===$r['reference']):?><p>Private proposal link. Share only with the verified customer:</p><p><a href="?action=pay-quote&amp;token=<?=h(mapPayToken($private,$q['id']))?>">Open customer proposal</a></p><label>Private link<input readonly value="<?=h('https://api.wroc-love.com/personal-trips/?action=pay-quote&token='.mapPayToken($private,$q['id']))?>"></label>
    <?php if(isset($q['priceOverride'])):?><p>Owner-approved special price: <?=h(implode(', ',array_map(fn($currency,$amount)=>$currency.' '.$amount,array_keys($q['prices']),$q['prices'])))?>. Reason: <?=h((string)$q['priceOverride']['reason'])?></p><?php endif;?>
    <?php if(!isset($q['deliveryReceipt'])&&!unpaidRetentionPaymentHold($q)&&!isset($r['approval'])&&!isset($r['production'])&&!isset($r['provision'])):?><form method="post" action="?action=pay-record-delivery"><input type="hidden" name="csrf" value="<?=h($_SESSION['csrf'])?>"><input type="hidden" name="id" value="<?=h($q['id'])?>"><label>Actual proposal sent time (UTC, for example 2026-12-02T18:00:00Z)<input name="sentAt" required value="<?=h(gmdate('Y-m-d\TH:i:s\Z'))?>"></label><label>Verified outbound message receipt ID<input name="receipt" required minlength="6" maxlength="240"></label><label><input type="checkbox" name="deliveryConfirmed" value="1" required>I verified that this exact proposal was sent to the customer at this time.</label><button>Record proposal delivery</button></form><?php elseif(isset($q['deliveryReceipt'])):?><p>Proposal sent: <?=h((string)$q['deliveryReceipt']['sentAt'])?>. Request deletion deadline: <?=h(gmdate('c',(unpaidRetentionTime($r['createdAt']??null)??time())+UNPAID_RETENTION_SECONDS))?>. The deadline is based on the initial request, not this email. Verified payment or unresolved payment review prevents deletion.</p><?php endif;?>
    <?php if(!in_array($q['state'],['paid','needs-review'],true)):?><form method="post" action="?action=pay-void"><input type="hidden" name="csrf" value="<?=h($_SESSION['csrf'])?>"><input type="hidden" name="id" value="<?=h($q['id'])?>"><button>Cancel unpaid proposal</button></form><?php endif;
    elseif(mapPayCanQuote($private,$r)&&!isset($r['paymentQuote'])):
      try{$standardPrice=tripRequestCurrencyPrice(mapPayCustomerCurrency((string)($r['details']['language']??'')),(int)($r['details']['days']??0));}catch(InvalidArgumentException $e){$standardPrice=null;}
      if(!$standardPrice):?><p>Confirm the original customer language and 1–10 planning days before creating a proposal.</p><?php else:?><form method="post" action="?action=pay-create"><input type="hidden" name="csrf" value="<?=h($_SESSION['csrf'])?>"><input type="hidden" name="reference" value="<?=h($r['reference'])?>"><label>Final totals including all charges, one currency and amount per line<textarea name="prices" required readonly><?=h(implode("\n",array_map(fn($currency)=>$currency.' '.tripRequestCurrencyPrice($currency,(int)$standardPrice['days'])['total'],mapPayCustomerCurrencies())))?></textarea></label><fieldset><legend>Owner-approved special price (optional)</legend><p>The standard total stays unchanged unless you enter a special total and explicitly confirm the owner approval below. This applies only to this new proposal.</p><label>Special total including all charges, in the customer proposal currency<textarea name="specialPrices" maxlength="80" placeholder="<?=h($standardPrice['currency'].' 5.00')?>"></textarea></label><label>Documented reason for the special price<textarea name="specialPriceReason" minlength="6" maxlength="1000"></textarea></label><label class="check"><input type="checkbox" name="specialPriceConfirmed" value="1">The site owner explicitly approved this special total for this request.</label></fieldset><small>ILS 50 × <?=h((string)$standardPrice['days'])?> planning days. The full total is converted using ECB reference rates dated <?=h($standardPrice['rateDate'])?>, then rounded up once. This amount and rate are locked when the proposal is created. Existing proposals are unchanged.</small><?php foreach(['scope'=>'Scope and inclusions','delivery'=>'Delivery target and revisions','cancellation'=>'Cancellation and refund terms'] as $field=>$label):?><label><?=h($label)?><textarea name="<?=h($field)?>" required maxlength="6000" <?=$field==='delivery'?'readonly':''?>><?=$field==='delivery'?h(tripRequestDelivery($r['details']['language'])):''?></textarea></label><?php endforeach;?><label>Valid for days<input type="number" name="validDays" min="1" max="2" value="2" required></label><label class="check"><input type="checkbox" name="termsLanguageConfirmed" value="1" required>I wrote these terms in the customer’s original request language and verified the final totals.</label><button>Create proposal</button></form><?php endif;endif;?></article><?php endforeach;?><?php if(!$rows):?><p>No proposals or requests ready for quoting.</p><?php endif;?></main></body></html><?php exit;
}
function mapPayWebhook(string $private,array $c,string $raw): array {
    if(empty($c['webhook_id'])||strlen($raw)>262144)throw new InvalidArgumentException('Webhook unavailable.');
    $event=json_decode($raw,true);if(!is_array($event))throw new InvalidArgumentException('Invalid event.');
    $headers=[];foreach(['AUTH_ALGO','CERT_URL','TRANSMISSION_ID','TRANSMISSION_SIG','TRANSMISSION_TIME'] as $name){$v=$_SERVER['HTTP_PAYPAL_'.$name]??'';if(!is_string($v)||$v===''||strlen($v)>4096)throw new InvalidArgumentException('Invalid event.');$headers[strtolower($name)]=$v;}
    if(!preg_match('#^https://(?:api|api-m|api-m\.sandbox|api\.sandbox)\.paypal\.com/v1/notifications/certs/[A-Za-z0-9_-]+$#D',$headers['cert_url']))throw new InvalidArgumentException('Invalid certificate.');
    $verified=mapPayApi($c,'POST','/v1/notifications/verify-webhook-signature',$headers+['webhook_id'=>$c['webhook_id'],'webhook_event'=>$event]);
    if(($verified['verification_status']??'')!=='SUCCESS')throw new InvalidArgumentException('Invalid signature.');
    $related=$event['resource']['supplementary_data']['related_ids']??[];
    return approvalLocked($private,function()use($private,$c,$event,$related){
        foreach(glob(mapPayDir($private).'/quotes/*.json')?:[] as $path){
            $q=approvalRead($path);if(!$q||!isset($q['orderId']))continue;
            $matches=isset($related['order_id'])&&$related['order_id']===$q['orderId'];
            $matches=$matches||(isset($related['capture_id'],$q['captureId'])&&$related['capture_id']===$q['captureId']);
            $matches=$matches||(isset($q['captureId'])&&($event['resource']['id']??'')===$q['captureId']);
            if(!$matches)continue;
            if(in_array($event['event_type']??'',['PAYMENT.CAPTURE.REFUNDED','PAYMENT.CAPTURE.REVERSED','PAYMENT.CAPTURE.DENIED'],true)){
                $q['hold']=$event['event_type'];$q['state']='needs-review';$q['checkedAt']=gmdate('c');mapPaySave($private,$q);
            }else mapPayReconcile($private,$q,$c);
            return ['received'=>true];
        }
        return ['received'=>true];
    });
}
function mapPayDispatch(string $private,string $actor,?array $user,string $action,string $method): never {
    ini_set('display_errors','0');
    try {
        $c=mapPayConfig($private);
        if($action==='pay-webhook'){
            if($method!=='POST')jsonReply(['error'=>'POST required'],405);
            if(!rateLimit($private,'payment-webhook',120))jsonReply(['error'=>'Too many requests'],429);
            jsonReply(mapPayWebhook($private,$c,(string)file_get_contents('php://input',false,null,0,262145)));
        }
        if(in_array($action,['pay-return','pay-cancel'],true)&&$method==='GET'){
            [$q,$return]=mapPayReturnContext($private,$action,$_GET);mapPayPage($private,$q,$return);
        }
        if($action==='pay-quote'&&$method==='GET'){
            $q=mapPayFromToken($private,(string)($_GET['token']??''));
            if($q&&((approvalFind($private,$q['reference'])['record']['status']??'')==='archived-unpaid'))$q=null;
            mapPayPage($private,$q);
        }
        if(in_array($action,['pay-status','pay-accept','pay-order','pay-capture','pay-start','pay-finish'],true)){
            if($method!=='POST')jsonReply(['error'=>'POST required'],405);
            if(!csrfValid())jsonReply(['error'=>'Refresh and try again'],403);
            if(!rateLimit($private,'map-payment',90))jsonReply(['error'=>'Too many requests'],429);
            $token=(string)($_POST['token']??'');
            $result=approvalLocked($private,function()use($private,$c,$action,$token){$q=mapPayFromToken($private,$token);if(!$q)throw new InvalidArgumentException('Quote unavailable.');return mapPayPublicAction($private,$q,$c,$action,$_POST);});jsonReply($result);
        }
        if(!isOwnerAdmin($user)||($user['mustChangePassword']??true))jsonReply(['error'=>'Owner access required'],403);
        if($action==='pay-owner'&&$method==='GET')mapPayOwnerPage($private);
        if($method!=='POST')jsonReply(['error'=>'POST required'],405);
        if(!csrfValid())jsonReply(['error'=>'Refresh and try again'],403);
        if(!rateLimit($private,'owner-payments',60))jsonReply(['error'=>'Too many requests'],429);
        if($action==='pay-retention-enable'){
            unpaidRetentionEnable($private,$actor);$notice='Permanent deletion enabled: unpaid requests are deleted 48 hours after initial receipt, except owner-approved requests and protected payments or existing maps.';
        }elseif($action==='pay-record-delivery'){
            if(($_POST['deliveryConfirmed']??'')!=='1')throw new InvalidArgumentException('Confirm the verified proposal delivery.');
            unpaidRetentionRecordDelivery($private,$actor,(string)($_POST['id']??''),(string)($_POST['sentAt']??''),(string)($_POST['receipt']??''));$notice='Verified delivery recorded. No message was sent and no payment was collected.';
        }elseif($action==='pay-activate'){
            mapPayActivate($private,$actor);$notice='Live payment connection verified and new-map payment gate activated. No charge was made.';
        }elseif($action==='pay-create'){
            if(($_POST['termsLanguageConfirmed']??'')!=='1')throw new InvalidArgumentException('Confirm the customer language and final totals.');
            mapPayQuote($private,$actor,$_POST);$notice='Proposal saved. No message was sent and no payment was collected.';
        }elseif(in_array($action,['pay-check','pay-void'],true)){
            $id=(string)($_POST['id']??'');
            $checkedQuote=approvalLocked($private,function()use($private,$id,$c,$action){
                $q=mapPayLoad($private,$id);if(!$q)throw new InvalidArgumentException('Quote unavailable.');
                if(isset($q['orderId'])){
                    $order=mapPayApi($c,'GET','/v2/checkout/orders/'.$q['orderId']);
                    $q=mapPayReconcile($private,$q,$c,$order);
                    // Explicit replacement is safe only with a verified terminal order.
                    // 404, age, payer cancellation and absent capture are insufficient.
                    if($action==='pay-void'&&(($order['status']??'')!=='VOIDED'||isset($q['captureId'])
                       ||!empty($order['purchase_units'][0]['payments'])||isset($q['hold'])))
                        throw new InvalidArgumentException('The existing order must be verified voided without payments before replacing this proposal.');
                }
                if($action==='pay-void'){
                    if(!isset($q['orderId'])&&isset($q['orderStartedAt']))throw new InvalidArgumentException('The previous order creation attempt must be reviewed before replacing this proposal.');
                    if(in_array($q['state'],['paid','needs-review','payment-pending'],true))throw new InvalidArgumentException('This payment needs review and cannot be cancelled here.');
                    $q['state']='void';$q['voidedAt']=gmdate('c');mapPaySave($private,$q);
                    $found=approvalFind($private,$q['reference']);if(($found['record']['paymentQuote']??'')===$q['id']){$r=$found['record'];unset($r['paymentQuote']);$r['status']=approvalGranted($r)?'approved':'pending-owner-approval';approvalSave($found['path'],$r);}
                }
                return $q;
            });
            if($action==='pay-check'&&($_POST['returnTo']??'')==='requests'){header('Location: ?action=requests&saved='.rawurlencode($checkedQuote['reference']),true,303);exit;}
            $notice=$action==='pay-check'?'Payment status checked.':'Unpaid proposal cancelled. No refund or charge was issued.';
        }else jsonReply(['error'=>'Not found'],404);
        mapPayOwnerPage($private,$notice);
    }catch(MapPayOrderUnavailable $e){jsonReply(['error'=>'The existing order cannot be verified. Owner review is required before another payment attempt.','code'=>'payment_review_required'],409);}
     catch(InvalidArgumentException $e){jsonReply(['error'=>$e->getMessage(),'code'=>'proposal_unavailable'],409);}
     catch(Throwable $e){error_log('wroc-map-payment: operation unavailable');jsonReply(['error'=>'Payment service unavailable. Check the existing payment status before trying again.','code'=>'payment_unavailable'],503);}
}
