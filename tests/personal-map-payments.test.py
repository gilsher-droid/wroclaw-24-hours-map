"""Real PHP routes and sessions with a synthetic provider transport. No external calls or charges."""
import importlib.util, pathlib, json, shutil, re, unittest, http.cookiejar, urllib.request, time
from urllib.parse import urlencode
spec=importlib.util.spec_from_file_location('approval',pathlib.Path(__file__).with_name('personal-trip-approval.test.py'))
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class Payments(unittest.TestCase):
 req=m.Approval.req
 login=m.Approval.login
 key=m.Approval.key
 get=m.Approval.get
 post=m.Approval.post
 sign_owner=m.Approval.sign_owner
 tearDownClass=classmethod(m.Approval.tearDownClass.__func__)
 @classmethod
 def setUpClass(cls):
  m.Approval.setUpClass.__func__(cls)
  (cls.root/'public/trip-requests').mkdir(exist_ok=True)
  shutil.copy(m.m.module.ROOT/'bluehost-api/public/trip-requests/pricing.php',cls.root/'public/trip-requests/pricing.php')
  path=cls.root/'public/personal-trips/payments.php';s=path.read_text()
  start=s.index('function mapPayApi(');end=s.index('\nfunction mapPayToken(',start)
  # Replace only the network adapter in the isolated test copy. Production has fixed PayPal HTTPS origins.
  s=s[:start]+'''function mapPayApi(array $c,string $method,string $path,array|object|null $body=null,string $idempotency=''): array {
    $file=dirname(__DIR__,2).'/provider.json';$v=json_decode(file_get_contents($file),true);
    $v['calls'][]=[$method,$path,$idempotency];
    if($method==='GET'&&str_starts_with($path,'/v2/checkout/orders/')&&isset($v['getFailure'])){
        file_put_contents($file,json_encode($v));
        if($v['getFailure']==='missing')throw new MapPayOrderUnavailable('Synthetic inaccessible order.');
        throw new RuntimeException('Synthetic provider failure.');
    }
    if(str_ends_with($path,'/webhooks')){$out=$method==='GET'?['webhooks'=>[]]:['id'=>'WEBHOOK12345']+$body;}
    elseif(str_ends_with($path,'/verify-webhook-signature')){$out=['verification_status'=>$v['signature']??'FAILURE'];}
    elseif($path==='/v2/checkout/orders'&&$method==='POST'){
        if(!isset($v['order']))$v['order']=['id'=>'TESTORDER12345','status'=>'CREATED','purchase_units'=>$body['purchase_units'],'links'=>[['rel'=>'payer-action','href'=>'https://'.($c['mode']==='live'?'www.paypal.com':'www.sandbox.paypal.com').'/checkoutnow?token=TESTORDER12345','method'=>'GET']]];
        $v['createBody']=$body;
        $out=$v['order'];
    }elseif(str_ends_with($path,'/capture')){
        $v['captures']=($v['captures']??0)+1;
        $u=$v['order']['purchase_units'][0];
        $v['order']['status']='COMPLETED';
        $v['order']['purchase_units'][0]['payments']['captures']=[['id'=>'CAPTURE12345','status'=>$v['captureStatus']??'COMPLETED','final_capture'=>true,'amount'=>$u['amount']]];
        $out=$v['order'];
    }else {$out=$v['order'];}
    file_put_contents($file,json_encode($v));
    if($method==='POST'&&$path==='/v2/checkout/orders'&&($v['createTimeout']??false))throw new RuntimeException('Synthetic timeout after provider created order.');
    if(str_ends_with($path,'/capture')&&($v['timeout']??false))throw new RuntimeException('Synthetic timeout after provider completed capture.');
    return $out;
}'''+s[end:];path.write_text(s)
  # Base starts its server to test readiness; restart after replacing the transport.
  import subprocess, socket
  cls.server.terminate();cls.server.wait()
  port=int(cls.base.split(':')[2].split('/')[0])
  cls.server=subprocess.Popen([m.m.module.PHP,'-d','opcache.enable_cli=0','-d','display_errors=0','-S',f'127.0.0.1:{port}','-t',str(cls.root/'public')],stdout=cls.log,stderr=cls.log)
  for _ in range(60):
   try:urllib.request.urlopen(cls.base,timeout=.5);break
   except Exception:time.sleep(.1)
 def setUp(self):
  m.Approval.setUp(self)
  request=json.loads(self.path.read_text());request['details']['days']=3;request['createdAt']=time.strftime('%Y-%m-%dT%H:%M:%SZ',time.gmtime());self.path.write_text(json.dumps(request))
  shutil.rmtree(self.private/'payments',ignore_errors=True)
  self.cfg={'enabled':True,'mode':'live','client_id':'synthetic-client-id-long-enough','client_secret':'synthetic-secret-long-enough','merchant_id':'MERCHANT12345','webhook_id':'WEBHOOK12345'}
  (self.private/'payments-config.php').write_text('<?php return '+self.php_array(self.cfg)+';')
  (self.root/'provider.json').write_text(json.dumps({'calls':[]}))
  self.sign_owner()
  self.post('request-decision',decision='approved')
 def php_array(self,d):return '['+','.join(json.dumps(k)+'=>'+('true' if v is True else 'false' if v is False else json.dumps(v)) for k,v in d.items())+']'
 def pay(self,action,**kw):return self.req(self.client,'?action='+action,urlencode({'csrf':self.csrf,**kw}).encode(),{'Content-Type':'application/x-www-form-urlencoded'})
 def quote(self):
  if not (self.private/'payments/policy.json').exists():self.assertEqual(self.pay('pay-activate')[0],200)
  args={'reference':self.ref,'prices':'EUR 43\nPLN 188.00\nGBP 36.00\nUSD 46.00','scope':'Synthetic planning scope','delivery':'Synthetic delivery and revisions','cancellation':'Synthetic cancellation and refund terms','validDays':'2','termsLanguageConfirmed':'1'}
  result=self.pay('pay-create',**args);self.assertEqual(result[0],200,result[1])
  active=json.loads(self.path.read_text())['paymentQuote']
  q=json.loads((self.private/'payments/quotes'/f'{active}.json').read_text())
  body=self.get('?action=pay-owner')[1].decode();token=re.search(r'action=pay-quote&amp;token=('+q['id']+r'\.[a-f0-9]+)',body)[1]
  self.q=q;self.token=token;return q
 def test_proposal_validity_is_capped_at_initial_request_deadline(self):
  request=json.loads(self.path.read_text());received=int(time.time())-86400;request['createdAt']=time.strftime('%Y-%m-%dT%H:%M:%SZ',time.gmtime(received));self.path.write_text(json.dumps(request))
  q=self.quote();self.assertEqual(q['expiresAt'],received+172800)
 def test_expired_request_cannot_receive_new_proposal(self):
  self.assertEqual(self.pay('pay-activate')[0],200)
  request=json.loads(self.path.read_text());request['createdAt']=time.strftime('%Y-%m-%dT%H:%M:%SZ',time.gmtime(time.time()-172801));self.path.write_text(json.dumps(request))
  result=self.pay('pay-create',reference=self.ref,prices='GBP 36',scope='Synthetic scope',delivery='Synthetic delivery',cancellation='Synthetic terms',validDays='2',termsLanguageConfirmed='1')
  self.assertEqual(result[0],409);self.assertNotIn('paymentQuote',json.loads(self.path.read_text()))
 def test_new_quote_locks_four_currency_totals_and_short_terms_without_altering_existing_quote(self):
  q=self.quote()
  self.assertEqual(q['prices'],{'EUR':'43.00','PLN':'188.00','GBP':'36.00','USD':'46.00'})
  self.assertEqual(q['pricing']['EUR']['baseTotalILS'],150)
  self.assertEqual(q['pricing']['EUR']['rateDenominator'],353700)
  self.assertEqual(q['pricing']['EUR']['rounding'],'ceil-total-whole-unit')
  self.assertEqual(q['deliveryPolicy']['version'],'preparation-status-v2');self.assertNotIn('hours',q['deliveryPolicy'])
  self.assertIn('verified payment',q['terms']['delivery'])
  self.assertIn('team approval',q['terms']['delivery']);self.assertNotIn('24',q['terms']['delivery'])
  # Existing stored proposals remain authoritative even after a later pricing deployment.
  path=self.private/'payments/quotes'/f'{q["id"]}.json'
  legacy=dict(q);legacy.pop('pricing');legacy.pop('deliveryPolicy')
  legacy['prices']={'GBP':'36.00'};legacy['terms']=dict(q['terms'],delivery='Existing agreed delivery before arrival')
  path.write_text(json.dumps(legacy));before=path.read_bytes()
  body=self.get('?action=pay-quote&token='+self.token)[1].decode()
  self.assertIn('Existing agreed delivery before arrival',body)
  self.assertNotIn('within 24 hours',body)
  self.assertEqual(path.read_bytes(),before)
 def test_new_quote_rejects_daily_rounded_or_forged_total_without_creating_quote(self):
  self.assertEqual(self.pay('pay-activate')[0],200)
  for prices in ['EUR 45','GBP 1','PLN 189','ILS 149']:
   with self.subTest(prices=prices):
    result=self.pay('pay-create',reference=self.ref,prices=prices,scope='Synthetic scope',delivery='Synthetic delivery',cancellation='Synthetic terms',validDays='2',termsLanguageConfirmed='1')
    self.assertEqual(result[0],409)
    self.assertNotIn('paymentQuote',json.loads(self.path.read_text()))
  self.assertFalse(any(call[1]=='/v2/checkout/orders' for call in json.loads((self.root/'provider.json').read_text())['calls']))
 def special_quote_args(self,**changes):
  return {'reference':self.ref,'prices':'GBP 36','specialPrices':'GBP 5.00','specialPriceConfirmed':'1','specialPriceReason':'Synthetic owner instruction: special total GBP 5 for this request','scope':'Synthetic special-price map scope','delivery':'Synthetic delivery','cancellation':'Synthetic written cancellation terms','validDays':'2','termsLanguageConfirmed':'1',**changes}
 def test_special_price_is_audited_and_checkout_uses_the_exact_approved_total(self):
  self.assertEqual(self.pay('pay-activate')[0],200)
  result=self.pay('pay-create',**self.special_quote_args());self.assertEqual(result[0],200,result[1])
  active=json.loads(self.path.read_text())['paymentQuote'];self.q=json.loads((self.private/'payments/quotes'/f'{active}.json').read_text())
  body=self.get('?action=pay-owner')[1].decode();self.token=re.search(r'action=pay-quote&amp;token=('+self.q['id']+r'\.[a-f0-9]+)',body)[1]
  self.assertEqual(self.q['prices'],{'GBP':'5.00'})
  audit=self.q['priceOverride'];self.assertEqual(audit['approvedBy'],self.key('owner'));self.assertEqual(audit['quotedPrices'],{'GBP':'5.00'});self.assertEqual(audit['standardPricing']['GBP']['total'],36)
  self.assertIn('Synthetic owner instruction',audit['reason']);self.assertNotIn('24 hours',self.q['terms']['delivery'])
  self.assertFalse(any(c[1]=='/v2/checkout/orders' for c in json.loads((self.root/'provider.json').read_text())['calls']))
  self.new_customer();self.assertIn(b'5.00',self.get('?action=pay-quote&token='+self.token)[1]);self.accept('GBP');self.order()
  self.assertEqual(json.loads((self.root/'provider.json').read_text())['order']['purchase_units'][0]['amount'],{'currency_code':'GBP','value':'5.00'})
  self.assertNotIn('production',json.loads(self.path.read_text()))
 def test_special_price_requires_confirmation_reason_correct_currency_and_positive_amount(self):
  self.assertEqual(self.pay('pay-activate')[0],200)
  for change in [{'specialPriceConfirmed':'0'},{'specialPriceReason':''},{'specialPriceReason':'short'},{'specialPrices':'EUR 5.00'},{'specialPrices':'GBP 0'},{'specialPrices':'GBP -5'},{'specialPrices':'GBP 5\nEUR 5'},{'csrf':'bad'}]:
   with self.subTest(change=change):
    before=self.path.read_bytes();result=self.pay('pay-create',**self.special_quote_args(**change));self.assertIn(result[0],[403,409]);self.assertEqual(self.path.read_bytes(),before)
  self.assertFalse(list((self.private/'payments/quotes').glob('*.json')))
 def test_customer_cannot_create_special_price_proposals(self):
  self.assertEqual(self.pay('pay-activate')[0],200);self.csrf=self.login(self.client,'alice')
  self.assertEqual(self.pay('pay-create',**self.special_quote_args())[0],403);self.assertNotIn('paymentQuote',json.loads(self.path.read_text()))
 def new_customer(self):
  self.client=urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
  status,body,_=self.get('?action=pay-quote&token='+self.token);self.assertEqual(status,200)
  self.csrf=re.search(b'name="csrf-token" content="([^"]+)"',body)[1].decode()
 def accept(self,currency='EUR'):
  result=self.pay('pay-accept',token=self.token,accept='1',currency=currency);self.assertEqual(result[0],200,result[1])
 def order(self):
  result=self.pay('pay-order',token=self.token);self.assertEqual(result[0],200,result[1]);return json.loads(result[1])['orderId']
 def provider(self,change):
  p=self.root/'provider.json';v=json.loads(p.read_text());change(v);p.write_text(json.dumps(v))
 def qread(self):return json.loads((self.private/'payments/quotes'/f'{self.q["id"]}.json').read_text())
 def capture(self,**kw):return self.pay('pay-capture',token=self.token,orderId='TESTORDER12345',**kw)
 def prep(self):self.client=urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()));self.sign_owner();return self.post('request-start')
 def ready_order(self):self.quote();self.new_customer();self.accept();self.order();self.provider(lambda v:v['order'].update(status='APPROVED'))
 def retention_quote(self):
  value=json.loads(self.path.read_text());value.pop('approval',None);value['status']='pending-owner-approval';self.path.write_text(json.dumps(value));return self.quote()
 def test_retention_scheduled_cli_removes_only_synthetic_eligible_request_and_preserves_maps(self):
  import subprocess
  self.retention_quote();quote=self.qread();old=int(time.time())-172900
  quote['createdAt']=time.strftime('%Y-%m-%dT%H:%M:%SZ',time.gmtime(old-60));quote['expiresAt']=old+172800
  (self.private/'payments/quotes'/f'{self.q["id"]}.json').write_text(json.dumps(quote))
  args={'id':self.q['id'],'sentAt':time.strftime('%Y-%m-%dT%H:%M:%SZ',time.gmtime(old)),'receipt':'synthetic-message-cron','deliveryConfirmed':'1'}
  self.assertEqual(self.pay('pay-record-delivery',**args)[0],200)
  request=json.loads(self.path.read_text());request['createdAt']=time.strftime('%Y-%m-%dT%H:%M:%SZ',time.gmtime(old));self.path.write_text(json.dumps(request))
  self.assertEqual(self.pay('pay-retention-enable')[0],200)
  before={str(p):p.read_bytes() for folder in ['users','routes','albums'] if (self.private/folder).exists() for p in (self.private/folder).rglob('*') if p.is_file()}
  quote_bytes=(self.private/'payments/quotes'/f'{self.q["id"]}.json').read_bytes();calls=(self.root/'provider.json').read_bytes()
  cli=self.root/'tools/unpaid-request-retention.php';cli.parent.mkdir(exist_ok=True);shutil.copy(m.m.module.ROOT/'bluehost-api/tools/unpaid-request-retention.php',cli)
  def run(mode):
   v=subprocess.run([m.m.module.PHP,str(cli),mode,str(self.private)],capture_output=True);self.assertEqual(v.returncode,0,v.stderr);return json.loads(v.stdout)
  preview=run('dry-run');self.assertEqual(preview['eligible'],1);self.assertEqual(preview['removed'],0)
  result=run('apply');self.assertEqual(result['removed'],1)
  self.assertFalse(self.path.exists());self.assertFalse((self.queue/'unpaid-archive').exists())
  self.assertEqual(run('apply')['removed'],0)
  for path,content in before.items():self.assertEqual(pathlib.Path(path).read_bytes(),content)
  self.assertFalse((self.private/'payments/quotes'/f'{self.q["id"]}.json').exists());self.assertEqual((self.root/'provider.json').read_bytes(),calls)

 def test_visible_paypal_section_is_localized_and_does_not_create_order(self):
  self.quote()
  for lang in ['he','en','pl','de','cs']:
   q=self.qread();q['language']=lang;(self.private/'payments/quotes'/f'{self.q["id"]}.json').write_text(json.dumps(q))
   status,body,_=self.get('?action=pay-quote&token='+self.token)
   self.assertEqual(status,200);self.assertIn(('lang="'+lang+'"').encode(),body)
   self.assertIn(b'id="payment-area"',body);self.assertIn(b'id="paypal-buttons" hidden',body)
   self.assertEqual(body.count(('href="https://wroc-love.com/?lang='+lang+'"').encode()),2)
   self.assertNotIn(self.cfg['client_secret'].encode(),body)
   self.assertNotIn(self.cfg['client_id'].encode(),body)
  self.assertFalse(any(call[1]=='/v2/checkout/orders' for call in json.loads((self.root/'provider.json').read_text())['calls']))
  missing=self.get('?action=pay-quote')[1]
  self.assertEqual(missing.count(b'href="https://wroc-love.com/?lang=en"'),2)
  owner=self.get('?action=pay-owner')[1]
  self.assertIn(b'Receiving merchant:',owner);self.assertIn(b'MERCHANT12345',owner)
  self.assertNotIn(self.cfg['client_secret'].encode(),owner);self.assertNotIn(self.cfg['client_id'].encode(),owner)

 def test_retention_owner_recorded_delivery_requires_csrf_receipt_and_cannot_restart_clock(self):
  self.retention_quote()
  args={'id':self.q['id'],'sentAt':time.strftime('%Y-%m-%dT%H:%M:%SZ',time.gmtime()),'receipt':'synthetic-message-123','deliveryConfirmed':'1'}
  self.assertEqual(self.pay('pay-record-delivery',**{**args,'csrf':'bad'})[0],403)
  self.assertEqual(self.pay('pay-record-delivery',**{**args,'deliveryConfirmed':'0'})[0],409)
  self.assertEqual(self.pay('pay-record-delivery',**{**args,'sentAt':'2099-01-01T00:00:00Z'})[0],409)
  self.assertNotIn('deliveryReceipt',self.qread())
  self.assertEqual(self.pay('pay-record-delivery',**args)[0],200)
  saved=self.qread()['deliveryReceipt'];self.assertEqual(saved['actor'],self.key('owner'));self.assertNotIn('receipt',saved)
  self.assertEqual(self.pay('pay-record-delivery',**args)[0],409);self.assertEqual(self.qread()['deliveryReceipt'],saved)
  self.new_customer();self.assertEqual(self.pay('pay-record-delivery',**args)[0],403)
  self.assertEqual(self.pay('pay-retention-enable')[0],403)
 def test_retention_protects_owner_approved_requests_even_without_map(self):
  self.quote();args={'id':self.q['id'],'sentAt':time.strftime('%Y-%m-%dT%H:%M:%SZ',time.gmtime()),'receipt':'synthetic-message-456','deliveryConfirmed':'1'}
  self.assertEqual(self.pay('pay-record-delivery',**args)[0],409)
  self.assertNotIn('deliveryReceipt',self.qread())
 def test_retention_rejects_new_longer_validity_without_changing_existing_quotes(self):
  self.quote();before=self.qread();old={**before,'expiresAt':int(time.time())+7*86400};(self.private/'payments/quotes'/f'{self.q["id"]}.json').write_text(json.dumps(old))
  self.assertEqual(self.get('?action=pay-owner')[0],200);self.assertEqual(self.qread(),old)
  self.assertEqual(self.pay('pay-void',id=self.q['id'])[0],200)
  result=self.pay('pay-create',reference=self.ref,prices='GBP 12',scope='Synthetic scope',delivery='Synthetic delivery',cancellation='Synthetic terms',validDays='7',termsLanguageConfirmed='1')
  self.assertEqual(result[0],409)
 def test_retention_tombstone_cannot_create_order_or_be_approved_or_quoted(self):
  self.retention_quote();self.new_customer();self.accept()
  value=json.loads(self.path.read_text());self.path.write_text(json.dumps({'reference':self.ref,'source':'website','status':'archived-unpaid','approvalRequired':True,'archiveKey':'0'*64}))
  self.assertEqual(self.pay('pay-order',token=self.token)[0],409)
  expired=self.get('?action=pay-quote&token='+self.token);self.assertEqual(expired[0],200);self.assertNotIn(b'id="proposal"',expired[1]);self.assertNotIn(b'Synthetic planning scope',expired[1])
  self.assertEqual(json.loads((self.root/'provider.json').read_text())['calls'][-1][1],'/v1/notifications/webhooks')
  self.client=urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()));self.sign_owner()
  self.assertEqual(self.post('request-decision',decision='approved',withoutPayment='1',paymentReason='synthetic')[0],409)
  body=self.get('?action=requests')[1].decode();self.assertNotIn(self.ref,body)

 def test_paid_flow_is_owner_approved_accepted_exact_currency_and_idempotent(self):
  self.ready_order();self.assertEqual(self.capture()[0],200);self.assertEqual(self.capture()[0],200)
  self.assertEqual(self.qread()['state'],'paid');self.assertEqual(json.loads((self.root/'provider.json').read_text())['captures'],1)
  self.assertEqual(self.prep()[0],200)
  self.assertEqual(self.post('request-provision',username='newcustomer',route=json.dumps(self.route))[0],200)
 def test_payment_gate_preserves_existing_maps_and_blocks_new_preparation(self):
  self.assertEqual(self.pay('pay-activate')[0],200)
  self.assertEqual(self.post('request-start')[0],409)
  fresh=urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
  self.assertTrue(self.login(fresh,'alice'));self.assertEqual(self.req(fresh,'?action=album')[0],200)
 def test_explicit_acceptance_and_offered_currency_required(self):
  self.quote();self.new_customer()
  self.assertEqual(self.pay('pay-order',token=self.token)[0],409)
  self.assertEqual(self.pay('pay-accept',token=self.token,accept='1',currency='CZK')[0],409)
  self.assertEqual(self.pay('pay-accept',token=self.token,accept='0',currency='EUR')[0],409)
  self.accept('PLN');self.assertEqual(self.pay('pay-accept',token=self.token,accept='1',currency='EUR')[0],409)
  self.assertEqual(self.order(),'TESTORDER12345')
  self.assertEqual(json.loads((self.root/'provider.json').read_text())['order']['purchase_units'][0]['amount'],{'currency_code':'PLN','value':'188.00'})
 def test_forged_token_bad_csrf_and_customer_owner_actions_rejected(self):
  self.quote();self.new_customer()
  self.assertEqual(self.pay('pay-accept',token=self.token[:-1]+'z',accept='1',currency='EUR')[0],409)
  self.assertEqual(self.pay('pay-accept',token=self.token,csrf='wrong',accept='1',currency='EUR')[0],403)
  self.assertEqual(self.pay('pay-activate')[0],403)
  self.assertEqual(self.get('?action=pay-owner')[0],403)
 def test_pending_never_authorizes_preparation(self):
  self.ready_order();self.provider(lambda v:v.update(captureStatus='PENDING'))
  self.assertEqual(self.capture()[0],200);self.assertNotEqual(self.qread()['state'],'paid');self.assertEqual(self.prep()[0],409)
 def test_wrong_amount_currency_or_merchant_never_authorizes(self):
  for field in ['value','currency_code','merchant_id','custom_id']:
   with self.subTest(field=field):
    self.setUp();self.ready_order()
    def change(v):
     u=v['order']['purchase_units'][0]
     if field=='merchant_id':u['payee'][field]='OTHER12345'
     elif field=='custom_id':u[field]='wrong'
     else:u['amount'][field]='1.00' if field=='value' else 'USD'
    self.provider(change);self.assertEqual(self.capture()[0],409);self.assertNotEqual(self.qread()['state'],'paid')
 def test_timeout_after_capture_recovers_without_second_charge(self):
  self.ready_order();self.provider(lambda v:v.update(timeout=True))
  self.assertEqual(self.capture()[0],503)
  self.assertEqual(self.pay('pay-status',token=self.token)[0],200)
  self.assertEqual(self.qread()['state'],'paid');self.assertEqual(self.capture()[0],200)
  self.assertEqual(json.loads((self.root/'provider.json').read_text())['captures'],1)
 def test_expired_quote_cannot_accept_or_create_order(self):
  self.quote();p=self.private/'payments/quotes'/f'{self.q["id"]}.json';q=self.qread();q['expiresAt']=1;p.write_text(json.dumps(q));self.new_customer()
  self.assertEqual(self.pay('pay-accept',token=self.token,accept='1',currency='EUR')[0],409)
 def test_capture_after_expiry_is_not_submitted(self):
  self.ready_order();p=self.private/'payments/quotes'/f'{self.q["id"]}.json';q=self.qread();q['expiresAt']=1;p.write_text(json.dumps(q))
  self.assertEqual(self.capture()[0],409);self.assertNotIn('captures',json.loads((self.root/'provider.json').read_text()))
 def test_quote_immutable_duplicate_prevented_and_private_details_absent(self):
  self.quote();self.assertEqual(self.pay('pay-create',reference=self.ref,prices='EUR 1.00',scope='x',delivery='x',cancellation='x',validDays=7,termsLanguageConfirmed='1')[0],409)
  self.new_customer();body=self.get('?action=pay-quote&token='+self.token)[1]
  self.assertNotIn(b'synthetic@example.invalid',body);self.assertNotIn(b'passwordHash',body);self.assertNotIn(b'synthetic-secret',body)
 def test_refund_or_reversal_holds_new_preparation(self):
  self.ready_order();self.capture()
  self.provider(lambda v:v['order']['purchase_units'][0]['payments']['captures'][0].update(status='REFUNDED'))
  self.assertEqual(self.prep()[0],409);self.assertEqual(self.qread()['state'],'needs-review')
 def test_cancellation_of_unpaid_quote_revokes_token(self):
  self.quote();self.assertEqual(self.pay('pay-void',id=self.q['id'])[0],200);self.new_customer()
  self.assertEqual(self.pay('pay-accept',token=self.token,accept='1',currency='EUR')[0],409)
 def test_new_quote_cannot_be_prepared_without_payment(self):
  self.quote();self.assertEqual(self.post('request-start')[0],409)
  self.assertEqual(self.post('request-provision',username='newcustomer',route=json.dumps(self.route))[0],409)
 def test_unsigned_webhook_does_not_change_payment(self):
  self.quote();before=self.qread()
  self.assertEqual(self.pay('pay-webhook')[0],409);self.assertEqual(self.qread(),before)
 def test_signed_reversal_is_held_and_completed_replay_does_not_clear_hold(self):
  self.ready_order();self.capture();self.provider(lambda v:v.update(signature='SUCCESS'))
  headers={'Content-Type':'application/json',**{'PAYPAL-'+k:v for k,v in {'AUTH-ALGO':'SHA256withRSA','CERT-URL':'https://api.paypal.com/v1/notifications/certs/ABC123','TRANSMISSION-ID':'EVENT12345','TRANSMISSION-SIG':'synthetic','TRANSMISSION-TIME':'2026-11-28T12:00:00Z'}.items()}}
  event={'event_type':'PAYMENT.CAPTURE.REVERSED','resource':{'id':'CAPTURE12345'}}
  self.assertEqual(self.req(self.client,'?action=pay-webhook',json.dumps(event).encode(),headers)[0],200);self.assertEqual(self.qread()['state'],'needs-review')
  event['event_type']='PAYMENT.CAPTURE.COMPLETED'
  self.assertEqual(self.req(self.client,'?action=pay-webhook',json.dumps(event).encode(),headers)[0],200);self.assertEqual(self.qread()['state'],'needs-review')
 def test_all_five_customer_languages_and_currency_precision(self):
  self.quote()
  p=self.private/'payments/quotes'/f'{self.q["id"]}.json'
  for lang,title in [('he','הצעת המחיר'),('en','personal map proposal'),('de','persönliche Karte'),('pl','osobistej mapy'),('cs','osobní mapy')]:
   q=self.qread();q['language']=lang;p.write_text(json.dumps(q));self.assertIn(title,self.get('?action=pay-quote&token='+self.token)[1].decode())
  self.assertEqual(self.pay('pay-create',reference=self.ref,prices='JPY 10.50',scope='x',delivery='x',cancellation='x',validDays=7,termsLanguageConfirmed='1')[0],409)
 def test_checkout_uses_sdk_nonce_and_private_headers(self):
  self.quote();status,body,headers=self.get('?action=pay-quote&token='+self.token)
  nonce=re.search(b'name="csp-nonce" content="([^"]+)"',body)[1].decode()
  self.assertIn('nonce-'+nonce,headers['Content-Security-Policy'])
  self.assertNotIn("unsafe-inline",headers['Content-Security-Policy'])
  self.assertIn('no-store',headers['Cache-Control']);self.assertEqual(headers['Referrer-Policy'],'no-referrer')
  self.assertIn('noindex',headers['X-Robots-Tag'])
 def test_client_cannot_mark_itself_paid_or_substitute_an_order(self):
  self.quote();self.new_customer()
  self.assertEqual(self.pay('pay-accept',token=self.token,accept='1',currency='EUR',state='paid',amount='1')[0],200)
  self.assertEqual(self.qread()['state'],'accepted');self.assertEqual(self.qread()['prices']['EUR'],'43.00')
  self.order();self.assertEqual(self.pay('pay-capture',token=self.token,orderId='ANOTHERORDER123')[0],409)
  self.assertNotIn('captures',json.loads((self.root/'provider.json').read_text()))
 def unapprove(self):
  r=json.loads(self.path.read_text());r.pop('approval',None);r['status']='pending-owner-approval';self.path.write_text(json.dumps(r))
 def test_customer_can_pay_before_owner_preparation_approval(self):
  self.unapprove();self.quote()
  self.assertNotIn('approval',json.loads(self.path.read_text()))
  self.new_customer();self.accept();self.order();self.provider(lambda v:v['order'].update(status='APPROVED'))
  self.assertEqual(self.capture()[0],200);self.assertEqual(self.qread()['state'],'paid')
  self.assertEqual(self.prep()[0],409) # payment does not grant preparation or access
  page=self.get('?action=requests')[1]
  self.assertIn(b'Paid and verified',page);self.assertIn(b'Paid \xc2\xb7 awaiting your approval',page)
  self.assertIn(b'EUR 43.00',page)
  self.assertEqual(self.post('request-decision',decision='approved')[0],200)
  self.assertEqual(self.post('request-start')[0],200)
 def test_unpaid_standard_approval_is_rejected_without_request_writes(self):
  self.assertEqual(self.pay('pay-activate')[0],200);self.unapprove();before=self.path.read_bytes()
  self.assertEqual(self.post('request-decision',decision='approved')[0],409)
  self.assertEqual(self.path.read_bytes(),before)
  page=self.get('?action=requests')[1]
  self.assertIn(b'Not paid',page);self.assertIn(b'no payment link yet',page)
  self.assertIn(b'value="approved" disabled',page)
  self.assertIn(b'Prepare proposal and payment link',page)
  self.assertIn(b'Approve without payment',page)
 def test_explicit_owner_exception_requires_reason_and_does_not_fabricate_payment(self):
  self.assertEqual(self.pay('pay-activate')[0],200);self.unapprove()
  self.assertEqual(self.post('request-decision',decision='approved',withoutPayment='1',paymentReason='')[0],409)
  self.assertNotIn('approval',json.loads(self.path.read_text()))
  args={'decision':'approved','withoutPayment':'1','paymentReason':'Complimentary planning for this customer'}
  self.assertEqual(self.post('request-decision',**args)[0],200)
  first=self.path.read_bytes();self.assertEqual(self.post('request-decision',**args)[0],200);self.assertEqual(self.path.read_bytes(),first)
  r=json.loads(first);self.assertEqual(r['paymentWaiver']['actor'],self.owner);self.assertEqual(r['paymentWaiver']['reference'],self.ref)
  page=self.get('?action=requests')[1];self.assertIn(b'Approved without payment',page);self.assertNotIn(b'Paid and verified',page)
  self.assertEqual(self.post('request-start')[0],200)
  self.assertEqual(self.post('request-provision',username='newcustomer',route=json.dumps(self.route))[0],200)
  provider=json.loads((self.root/'provider.json').read_text());self.assertNotIn('order',provider);self.assertNotIn('captures',provider)
 def test_live_proposal_must_be_cancelled_before_unpaid_exception_or_decline(self):
  self.unapprove();self.quote();before=self.path.read_bytes()
  self.assertEqual(self.post('request-decision',decision='approved',withoutPayment='1',paymentReason='Free')[0],409)
  self.assertEqual(self.post('request-decision',decision='rejected')[0],409);self.assertEqual(self.path.read_bytes(),before)
  self.assertEqual(self.pay('pay-void',id=self.q['id'])[0],200)
  r=json.loads(self.path.read_text());self.assertNotIn('approval',r);self.assertEqual(r['status'],'pending-owner-approval')
  self.assertEqual(self.post('request-decision',decision='approved',withoutPayment='1',paymentReason='Free')[0],200)
 def test_customer_cannot_create_unpaid_approval_exception(self):
  self.unapprove();self.quote();self.new_customer()
  self.assertEqual(self.post('request-decision',decision='approved',withoutPayment='1',paymentReason='Forged')[0],403)
  self.assertEqual(self.pay('pay-accept',token=self.token,accept='1',currency='EUR',withoutPayment='1',paymentReason='Forged')[0],200)
  self.assertNotIn('paymentWaiver',json.loads(self.path.read_text()));self.assertNotIn('approval',json.loads(self.path.read_text()))
  self.assertEqual(self.prep()[0],409)
 def test_unverified_paid_flag_is_not_shown_as_verified_and_cannot_approve(self):
  self.unapprove();self.quote();path=self.private/'payments/quotes'/f'{self.q["id"]}.json'
  q=self.qread();q['state']='paid';path.write_text(json.dumps(q))
  page=self.get('?action=requests')[1];self.assertIn(b'Payment needs review',page);self.assertNotIn(b'Paid and verified',page)
  self.assertEqual(self.post('request-decision',decision='approved')[0],409)
 def test_missing_payment_record_is_review_not_unpaid_no_proposal(self):
  self.unapprove();self.quote();(self.private/'payments/quotes'/f'{self.q["id"]}.json').unlink()
  page=self.get('?action=requests')[1];self.assertIn(b'Payment record unavailable',page);self.assertNotIn(b'no payment link yet',page)
  self.assertEqual(self.post('request-decision',decision='approved',withoutPayment='1',paymentReason='Free')[0],409)
 def test_owner_payment_status_refresh_returns_to_request_and_never_captures(self):
  self.ready_order();self.sign_owner()
  status,page,headers=self.pay('pay-check',id=self.q['id'],returnTo='requests')
  self.assertEqual(status,200);self.assertIn(b'Personal map requests',page)
  self.assertNotIn('captures',json.loads((self.root/'provider.json').read_text()))
 def test_unreadable_payment_policy_does_not_enable_unpaid_standard_approval(self):
  self.assertEqual(self.pay('pay-activate')[0],200);self.unapprove()
  (self.private/'payments/policy.json').write_text('{invalid')
  self.assertEqual(self.post('request-decision',decision='approved')[0],409)
  self.assertNotIn('approval',json.loads(self.path.read_text()))
 def test_missing_order_is_review_not_unpaid_and_never_recreated(self):
  self.quote();self.new_customer();self.accept();self.order();before=self.qread()
  self.provider(lambda v:v.update(getFailure='missing'))
  status,body,_=self.pay('pay-status',token=self.token)
  self.assertEqual(status,200);self.assertEqual(json.loads(body)['state'],'needs-review')
  self.assertEqual(self.pay('pay-order',token=self.token)[0],409)
  self.sign_owner();self.assertEqual(self.pay('pay-check',id=self.q['id'])[0],409)
  self.assertEqual(self.pay('pay-void',id=self.q['id'])[0],409)
  self.assertEqual(self.qread(),before);self.assertIn(self.prep()[0],[409,503])
  calls=json.loads((self.root/'provider.json').read_text())['calls']
  self.assertEqual(sum(x[:2]==['POST','/v2/checkout/orders'] for x in calls),1)
  self.assertFalse(any(x[1].endswith('/capture') for x in calls))
 def test_uncertain_transport_failures_preserve_order_and_block_replacement(self):
  for failure in ['timeout','credentials','merchant-mismatch','unstructured-404']:
   with self.subTest(failure=failure):
    self.setUp();self.quote();self.new_customer();self.accept();self.order();before=self.qread()
    self.provider(lambda v:v.update(getFailure=failure))
    self.assertEqual(self.pay('pay-order',token=self.token)[0],503)
    self.sign_owner();self.assertEqual(self.pay('pay-void',id=self.q['id'])[0],503)
    self.assertEqual(self.qread(),before)
 def test_live_or_unknown_orders_cannot_be_cancelled_for_replacement(self):
  for state in ['CREATED','APPROVED','PAYER_ACTION_REQUIRED','COMPLETED','PENDING','UNKNOWN']:
   with self.subTest(state=state):
    self.setUp();self.quote();self.new_customer();self.accept();self.order()
    self.provider(lambda v:v['order'].update(status=state));self.sign_owner()
    self.assertEqual(self.pay('pay-void',id=self.q['id'])[0],409)
    self.assertEqual(self.qread()['orderId'],'TESTORDER12345')
 def test_verified_voided_order_requires_owner_cancellation_and_new_acceptance(self):
  self.quote();self.new_customer();self.accept();self.order()
  self.provider(lambda v:v['order'].update(status='VOIDED'))
  self.assertEqual(self.pay('pay-order',token=self.token)[0],409)
  self.assertEqual(self.pay('pay-void',id=self.q['id'])[0],403)
  self.sign_owner();self.assertEqual(self.pay('pay-void',csrf='wrong',id=self.q['id'])[0],403)
  old=self.qread();self.assertEqual(self.pay('pay-void',id=self.q['id'])[0],200)
  self.assertEqual(self.qread()['state'],'void');self.assertEqual(self.qread()['orderId'],old['orderId'])
  self.q=old;self.assertEqual(self.pay('pay-order',token=self.token)[0],409)
  self.quote();self.assertNotEqual(self.q['id'],old['id']);self.new_customer()
  self.assertEqual(self.pay('pay-order',token=self.token)[0],409)
 def test_voided_with_capture_or_mismatched_identity_still_blocks(self):
  for fault in ['capture','merchant','amount']:
   with self.subTest(fault=fault):
    self.setUp();self.quote();self.new_customer();self.accept();self.order()
    def change(v):
     v['order']['status']='VOIDED';u=v['order']['purchase_units'][0]
     if fault=='capture':u['payments']={'captures':[{'id':'CAPTUREOLD','status':'PENDING','amount':u['amount'],'final_capture':True}]}
     elif fault=='merchant':u['payee']['merchant_id']='OTHER12345'
     else:u['amount']['value']='1.00'
    self.provider(change);self.sign_owner();self.assertEqual(self.pay('pay-void',id=self.q['id'])[0],409)
    self.assertNotEqual(self.qread()['state'],'void')
 def test_existing_order_is_checked_before_reuse_and_expiry_blocks_reuse(self):
  self.quote();self.new_customer();self.accept();self.order();self.order()
  calls=json.loads((self.root/'provider.json').read_text())['calls']
  self.assertTrue(any(x[:2]==['GET','/v2/checkout/orders/TESTORDER12345'] for x in calls))
  q=self.qread();q['expiresAt']=1;(self.private/'payments/quotes'/f'{q["id"]}.json').write_text(json.dumps(q))
  self.assertEqual(self.pay('pay-order',token=self.token)[0],409)
 def test_creation_timeout_without_saved_order_blocks_owner_replacement(self):
  self.quote();self.new_customer();self.accept()
  self.provider(lambda v:v.update(createTimeout=True))
  self.assertEqual(self.pay('pay-order',token=self.token)[0],503)
  before=self.qread();self.assertIn('orderStartedAt',before);self.assertNotIn('orderId',before)
  self.assertEqual(self.pay('pay-order',token=self.token)[0],409)
  calls=json.loads((self.root/'provider.json').read_text())['calls']
  self.assertEqual(sum(x[:2]==['POST','/v2/checkout/orders'] for x in calls),1)
  self.sign_owner();self.assertEqual(self.pay('pay-void',id=self.q['id'])[0],409)
  self.assertEqual(self.qread(),before);self.assertEqual(self.prep()[0],409)
# Existing approval/access regression suites run separately against the unchanged provider adapter.

 def redirect_start(self,country='IL',method='card'):
  self.quote();self.new_customer();self.accept()
  result=self.pay('pay-start',token=self.token,country=country,method=method)
  self.assertEqual(result[0],200,result[1]);return json.loads(result[1])
 def redirect_query(self,cancel=False,state=None,order='TESTORDER12345'):
  q=self.qread();return '?'+urlencode({'action':'pay-cancel' if cancel else 'pay-return','id':q['id'],'state':state or q['redirectCheckout']['state'],'token':order})
 def test_full_page_uses_selected_country_and_locked_total_with_safe_callbacks(self):
  result=self.redirect_start('PL');q=self.qread();v=json.loads((self.root/'provider.json').read_text());body=v['createBody'];ctx=body['payment_source']['paypal']['experience_context']
  self.assertEqual(result['redirectUrl'],'https://www.paypal.com/checkoutnow?token=TESTORDER12345')
  self.assertEqual(body['purchase_units'][0]['amount'],{'currency_code':'EUR','value':'43.00'})
  self.assertEqual(body['payment_source']['paypal']['address'],{'country_code':'PL'})
  self.assertEqual(ctx['landing_page'],'GUEST_CHECKOUT');self.assertEqual(ctx['shipping_preference'],'NO_SHIPPING')
  self.assertTrue(ctx['return_url'].startswith('https://api.wroc-love.com/personal-trips/checkout-return.php?result=approved&'))
  self.assertIn(q['redirectCheckout']['state'],ctx['return_url']);self.assertIn('result=cancelled',ctx['cancel_url'])
  self.assertEqual(q['prices'],self.q['prices']);self.assertNotEqual(q['state'],'paid');self.assertNotIn('captures',v)
 def test_full_page_paypal_choice_and_blank_country_do_not_infer_residence(self):
  self.redirect_start('',method='paypal');v=json.loads((self.root/'provider.json').read_text());paypal=v['createBody']['payment_source']['paypal']
  self.assertNotIn('address',paypal);self.assertEqual(paypal['experience_context']['landing_page'],'LOGIN')
  self.assertNotIn('buyer-country',json.dumps(paypal));self.assertEqual(self.qread()['redirectCheckout']['country'],'')
 def test_full_page_return_get_is_read_only_and_post_capture_is_idempotent(self):
  self.redirect_start();self.provider(lambda v:v['order'].update(status='APPROVED'))
  before=(self.root/'provider.json').read_bytes();qbefore=self.qread()
  page=self.get(self.redirect_query());self.assertEqual(page[0],200);self.assertIn(b'payment-session',page[1])
  self.assertEqual((self.root/'provider.json').read_bytes(),before);self.assertEqual(self.qread(),qbefore)
  for _ in range(2):
   result=self.pay('pay-finish',token=self.token,state=qbefore['redirectCheckout']['state'],orderId='TESTORDER12345');self.assertEqual(result[0],200,result[1])
  self.assertEqual(self.qread()['state'],'paid');self.assertEqual(json.loads((self.root/'provider.json').read_text())['captures'],1)
 def test_full_page_forged_return_or_substituted_order_never_captures(self):
  self.redirect_start();self.provider(lambda v:v['order'].update(status='APPROVED'));before=(self.root/'provider.json').read_bytes()
  for state,order in [('0'*64,'TESTORDER12345'),(self.qread()['redirectCheckout']['state'],'OTHERORDER12345')]:
   self.assertEqual(self.get(self.redirect_query(state=state,order=order))[0],409)
   self.assertEqual(self.pay('pay-finish',token=self.token,state=state,orderId=order)[0],409)
  self.assertEqual((self.root/'provider.json').read_bytes(),before)
 def test_full_page_cancel_preserves_attempt_and_resumes_without_new_order(self):
  first=self.redirect_start();before=self.qread();provider=(self.root/'provider.json').read_bytes()
  self.assertEqual(self.get(self.redirect_query(cancel=True))[0],200);self.assertEqual(self.qread(),before);self.assertEqual((self.root/'provider.json').read_bytes(),provider)
  result=self.pay('pay-start',token=self.token,country='IL',method='card');self.assertEqual(result[0],200);self.assertEqual(json.loads(result[1])['orderId'],first['orderId'])
  calls=json.loads((self.root/'provider.json').read_text())['calls'];self.assertEqual(sum(c[0]=='POST' and c[1]=='/v2/checkout/orders' for c in calls),1)
  self.assertEqual(self.pay('pay-start',token=self.token,country='US',method='card')[0],409)
 def test_full_page_rejects_invalid_country_method_before_creating_order(self):
  self.quote();self.new_customer();self.accept();before=(self.root/'provider.json').read_bytes()
  for country,method in [('ZZ','card'),('Israel','card'),('IL\r\n','card'),('IL','crypto')]:
   self.assertEqual(self.pay('pay-start',token=self.token,country=country,method=method)[0],409)
  self.assertNotIn('orderStartedAt',self.qread());self.assertEqual((self.root/'provider.json').read_bytes(),before)
 def test_full_page_never_replaces_legacy_unknown_or_held_attempts(self):
  self.quote();self.new_customer();self.accept();self.order();before=self.qread()
  self.assertEqual(self.pay('pay-start',token=self.token,country='IL')[0],409);self.assertEqual(self.qread(),before)
  self.assertEqual(sum(c[0]=='POST' and c[1]=='/v2/checkout/orders' for c in json.loads((self.root/'provider.json').read_text())['calls']),1)
 def test_full_page_provider_redirect_is_validated_and_never_uses_client_url(self):
  self.redirect_start()
  for href in ['http://www.paypal.com/checkoutnow?token=TESTORDER12345','https://www.paypal.com.evil.test/checkoutnow?token=TESTORDER12345','https://attacker@www.paypal.com/checkoutnow?token=TESTORDER12345','https://www.paypal.com/checkoutnow?token=OTHERORDER12345','https://www.sandbox.paypal.com/checkoutnow?token=TESTORDER12345','https://www.paypal.com/login?token=TESTORDER12345']:
   self.provider(lambda v:v['order'].update(links=[{'rel':'payer-action','href':href,'method':'GET'}]))
   self.assertEqual(self.pay('pay-start',token=self.token,country='IL',redirectUrl='https://evil.test')[0],503)
  self.assertNotIn('captures',json.loads((self.root/'provider.json').read_text()))
 def test_full_page_guards_unaccepted_expired_paid_and_csrf(self):
  self.quote();self.new_customer();self.assertEqual(self.pay('pay-start',token=self.token)[0],409)
  self.accept();self.assertEqual(self.req(self.client,'?action=pay-start',urlencode({'token':self.token}).encode(),{'Content-Type':'application/x-www-form-urlencoded'})[0],403)
  q=self.qread();q['expiresAt']=1;(self.private/'payments/quotes'/f'{q["id"]}.json').write_text(json.dumps(q));self.assertEqual(self.pay('pay-start',token=self.token)[0],409)
  self.assertNotIn('orderStartedAt',self.qread())


 def test_full_page_return_bridge_preserves_strict_cookie_policy_and_cannot_redirect_offsite(self):
  self.redirect_start();q=self.qread();args=urlencode({'result':'approved','id':q['id'],'state':q['redirectCheckout']['state'],'token':'TESTORDER12345'})
  before=(self.root/'provider.json').read_bytes();status,body,headers=self.get('checkout-return.php?'+args+'&redirect=https://evil.test')
  self.assertEqual(status,200);self.assertNotIn('Set-Cookie',headers);self.assertNotIn(b'https://evil.test',body);self.assertIn(b'/personal-trips/?action=pay-return',body)
  self.assertIn('no-store',headers['Cache-Control']);self.assertEqual((self.root/'provider.json').read_bytes(),before)
  self.assertEqual(self.get('checkout-return.php?'+args.replace('TESTORDER12345','bad%22%3E%3Cscript%3E'))[0],400)
  self.assertEqual(self.get('checkout-return.php?result=approved&id[]=x')[0],400)

if __name__=='__main__':unittest.main()
