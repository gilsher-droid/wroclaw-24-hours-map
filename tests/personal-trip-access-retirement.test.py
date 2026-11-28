"""Verify completed-trip access closure through real PHP sessions with synthetic data."""
import importlib.util, pathlib, unittest, json, urllib.request, http.cookiejar, re, datetime
from urllib.parse import urlencode
spec=importlib.util.spec_from_file_location('owner_tests',pathlib.Path(__file__).with_name('personal-trip-owner-admin.test.py'))
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class Retirement(unittest.TestCase):
 setUpClass=classmethod(m.OwnerAccess.setUpClass.__func__)
 tearDownClass=classmethod(m.OwnerAccess.tearDownClass.__func__)
 key=m.OwnerAccess.key
 req=m.OwnerAccess.req
 login=m.OwnerAccess.login
 get=m.OwnerAccess.get
 def setUp(self):
  m.OwnerAccess.setUp(self)
  r=self.private/'routes/WL-000000000000.json';data=json.loads(r.read_text());data['dates']='1–2 January 2000';r.write_text(json.dumps(data))
  self.csrf=self.login(self.client,'owner');self.fingerprint=self.review()
 def review(self):
  status,page,_=self.get('?action=access-close-review');self.assertEqual(status,200)
  return re.search(('name="customer" value="'+self.alice+'"><input type="hidden" name="dateFingerprint" value="([a-f0-9]+)"').encode(),page)[1].decode()
 def close(self,**kw):
  data={'csrf':self.csrf,'customer':self.alice,'dateFingerprint':self.fingerprint,'tripEnd':'2000-01-02','datesConfirmed':'1',**kw}
  return self.req(self.client,'?action=access-close-trip',urlencode(data).encode(),{'Content-Type':'application/x-www-form-urlencoded'})
 def test_closure_invalidates_old_and_new_customer_sessions_preserves_other_customers_and_owner(self):
  old=urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()));self.login(old,'alice')
  routes={p.name:p.read_bytes() for p in (self.private/'routes').glob('*')}
  (self.private/'albums').mkdir(exist_ok=True)
  photo=self.private/'albums/retirement-photo-sentinel';photo.write_bytes(b'original synthetic image remains')
  before=json.loads((self.private/'users'/f'{self.alice}.json').read_text());other=(self.private/'users'/f'{self.bob}.json').read_bytes()
  self.assertEqual(self.close()[0],200)
  self.assertEqual(self.req(old,'?action=album-context')[0],401)
  self.assertEqual(self.req(old,'?action=route')[0],401)
  fresh=urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
  page=self.req(fresh,'')[1];csrf=re.search(b'name="csrf-token" content="([^"]+)"',page)[1].decode()
  self.assertEqual(self.req(fresh,'?action=login',urlencode({'csrf':csrf,'username':'alice','password':'synthetic-only'}).encode(),{'Content-Type':'application/x-www-form-urlencoded'})[0],401)
  self.assertEqual(self.get('?action=album-context&customer='+self.alice)[0],200)
  self.assertEqual(self.get('?action=route&customer='+self.alice)[0],200)
  bob=urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()));self.login(bob,'bob');self.assertEqual(self.req(bob,'?action=album-context')[0],200)
  after=json.loads((self.private/'users'/f'{self.alice}.json').read_text());self.assertTrue(after['disabled']);self.assertEqual(after['sessionVersion'],before['sessionVersion']+1)
  self.assertEqual(after['passwordHash'],before['passwordHash']);self.assertEqual(other,(self.private/'users'/f'{self.bob}.json').read_bytes())
  self.assertEqual(routes,{p.name:p.read_bytes() for p in (self.private/'routes').glob('*')});self.assertEqual(photo.read_bytes(),b'original synthetic image remains');photo.unlink()
 def test_retry_is_idempotent_and_receipt_is_private_without_credentials(self):
  self.assertEqual(self.close()[0],200);path=self.private/'users'/f'{self.alice}.json';before=path.read_bytes()
  self.assertEqual(self.close()[0],200);self.assertEqual(before,path.read_bytes())
  records=list((self.private/'access-retirements').glob('*.json'));self.assertTrue(records)
  rec=json.loads(records[-1].read_text());self.assertEqual(rec['state'],'closed');self.assertNotIn('passwordHash',rec);self.assertNotIn('synthetic-only',json.dumps(rec));self.assertEqual(records[-1].stat().st_mode&0o777,0o600)
 def test_csrf_unknown_owner_future_and_ambiguous_dates_are_rejected(self):
  before=(self.private/'users'/f'{self.alice}.json').read_bytes()
  for kw,code in [({'csrf':'bad'},403),({'customer':self.owner},404),({'tripEnd':'2099-01-01'},409),({'tripEnd':datetime.datetime.now().strftime('%Y-%m-%d')},409),({'tripEnd':'2000-02-31'},409),({'tripEnd':''},409),({'datesConfirmed':'0'},409),({'dateFingerprint':'0'*64},409)]:
   self.assertEqual(self.close(**kw)[0],code)
   self.assertEqual(before,(self.private/'users'/f'{self.alice}.json').read_bytes())
  self.assertEqual(self.get('?action=access-close-trip')[0],405)
 def test_customers_and_anonymous_cannot_retire_access_and_date_edits_require_review(self):
  anonymous=urllib.request.build_opener();self.assertEqual(self.req(anonymous,'?action=access-close-review')[0],403)
  customer=urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()));csrf=self.login(customer,'alice');self.assertEqual(self.req(customer,'?action=access-close-review')[0],403)
  data={'csrf':csrf,'customer':self.bob,'tripEnd':'2000-01-02','dateFingerprint':self.review(),'datesConfirmed':'1'}
  self.assertEqual(self.req(customer,'?action=access-close-trip',urlencode(data).encode(),{'Content-Type':'application/x-www-form-urlencoded'})[0],403)
  fp=self.review();path=self.private/'routes/WL-000000000000.json';r=json.loads(path.read_text());r['dates']='Future dates';path.write_text(json.dumps(r));self.assertEqual(self.close(dateFingerprint=fp)[0],409)
if __name__=='__main__':unittest.main()
