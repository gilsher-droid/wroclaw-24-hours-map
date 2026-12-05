"""Real authenticated routes, synthetic maps only; no external services."""
import unittest,importlib.util,pathlib,json,uuid,hashlib
spec=importlib.util.spec_from_file_location('owner',pathlib.Path(__file__).with_name('personal-trip-owner-admin.test.py'));m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class Actions(unittest.TestCase):
 setUpClass=classmethod(m.OwnerAccess.setUpClass.__func__)
 tearDownClass=classmethod(m.OwnerAccess.tearDownClass.__func__)
 req=m.OwnerAccess.req;login=m.OwnerAccess.login;key=m.OwnerAccess.key;get=m.OwnerAccess.get
 def setUp(self):
  m.OwnerAccess.setUp(self)
  import shutil
  shutil.rmtree(self.private/'map-activity',ignore_errors=True);shutil.rmtree(self.private/'map-usage',ignore_errors=True)
  route={'title':'Synthetic map','days':[{'stops':[{'placeId':'rynek'}],'food':[]}],'places':{'rynek':{'name':'Public example','photos':['/public.jpg'],'videos':['https://www.youtube.com/watch?v=abcdefghijk']}}}
  (self.private/'routes/WL-000000000000.json').write_text(json.dumps(route))
 def context(self,name='alice',scope=''):
  self.login(self.client,name);status,raw,_=self.get('?action=album-context'+scope);self.assertEqual(status,200);return json.loads(raw)
 def event(self,c,data=None,scope='',headers=None,method=None):
  data=data or {'type':'place_open','placeId':'rynek','eventId':str(uuid.uuid4())}
  h={'Content-Type':'application/json','X-CSRF-Token':c['csrf'],'X-Map-Open-Token':c['usageToken']};h.update(headers or {})
  return self.req(self.client,'?action=album-event'+scope,json.dumps(data).encode(),h,method)[0]
 def state(self,account):
  scope=hashlib.sha256((account+'|WL-000000000000').encode()).hexdigest();return json.loads((self.private/'map-activity'/f'{scope}.json').read_text())
 def test_authentication_csrf_context_and_map_boundaries(self):
  self.assertEqual(self.req(self.client,'?action=album-event',b'{}')[0],401)
  c=self.context();self.assertEqual(self.event(c,headers={'X-CSRF-Token':'wrong'}),403);self.assertEqual(self.event(c,headers={'X-Map-Open-Token':'wrong'}),409);self.assertEqual(self.event(c,headers={'Sec-Fetch-Site':'cross-site'}),403)
  self.assertEqual(self.event(c,scope='&customer='+self.bob),403)
  self.assertEqual(self.get('?action=album-event')[0],405)
  path=self.private/'users'/f'{self.alice}.json';r=json.loads(path.read_text());r['disabled']=True;path.write_text(json.dumps(r));self.assertNotEqual(self.event(c),200)
 def test_rejects_private_content_unknown_places_and_invalid_media(self):
  c=self.context()
  for data in [{'type':'place_open','placeId':'not-in-map'},{'type':'place_open','placeId':'rynek','note':'PRIVATE'},{'type':'day_select','day':1},{'type':'photo_view','placeId':'rynek','index':1},{'type':'view_select','view':'wrong'},{'type':'unknown'},{'type':'navigate','placeId':None}]:
   data['eventId']=str(uuid.uuid4());self.assertEqual(self.event(c,data),400,data)
  self.assertFalse(list((self.private/'map-activity').glob('*.json')) if (self.private/'map-activity').exists() else [])
 def test_deduplicates_and_separates_customer_owner_demo(self):
  c=self.context();data={'type':'photo_view','placeId':'rynek','index':0,'eventId':str(uuid.uuid4())}
  self.assertEqual(self.event(c,data),200);self.assertEqual(self.event(c,data),200);self.assertEqual(self.state(self.alice)['customer']['total'],1)
  c=self.context('owner','&customer='+self.alice);self.assertEqual(self.event(c,scope='&customer='+self.alice),200)
  s=self.state(self.alice);self.assertEqual(s['owner']['total'],1);self.assertEqual(s['customer']['total'],1)
  folder=self.private/'map-usage';folder.mkdir(exist_ok=True);scope=hashlib.sha256((self.bob+'|WL-000000000000').encode()).hexdigest();(folder/'activation.json').write_text(json.dumps({'version':1,'startedAt':1,'excluded':{scope:'test'}}))
  c=self.context('bob');self.assertEqual(self.event(c),200);s=self.state(self.bob);self.assertEqual(s['excluded']['total'],1);self.assertEqual(s['customer']['total'],0)
  self.assertEqual((self.private/'map-activity').stat().st_mode&0o777,0o700)
  for p in (self.private/'map-activity').glob('*'):self.assertEqual(p.stat().st_mode&0o777,0o600)
 def test_corrupt_activity_is_unavailable_not_zero(self):
  c=self.context();self.assertEqual(self.event(c),200)
  scope=hashlib.sha256((self.alice+'|WL-000000000000').encode()).hexdigest();path=self.private/'map-activity'/f'{scope}.json';s=json.loads(path.read_text());s['customer']['total']='broken';path.write_text(json.dumps(s))
  self.assertEqual(self.event(c),503)
  self.context('owner','&customer='+self.alice);page=self.get('?action=admin')[1];self.assertIn('Action measurement is currently unavailable'.encode(),page)
 def test_recent_history_is_bounded_and_dashboard_escapes_names(self):
  c=self.context()
  for _ in range(110):self.assertEqual(self.event(c),200)
  s=self.state(self.alice);self.assertEqual(s['customer']['total'],110);self.assertEqual(len(s['customer']['recent']),100)
  path=self.private/'routes/WL-000000000000.json';r=json.loads(path.read_text());r['places']['rynek']['name']='<script>PRIVATE</script>';path.write_text(json.dumps(r))
  self.context('owner','&customer='+self.alice);status,page,_=self.get('?action=admin');self.assertEqual(status,200);self.assertNotIn(b'<script>PRIVATE</script>',page);self.assertIn(b'&lt;script&gt;PRIVATE&lt;/script&gt;',page)
if __name__=='__main__':unittest.main()
