"""Real PHP entry redirects and first-sign-in presentation, synthetic records only."""
import hashlib, importlib.util, json, pathlib, re, unittest, urllib.request, http.cookiejar, time
from urllib.parse import urlencode
spec=importlib.util.spec_from_file_location('album_base',pathlib.Path(__file__).with_name('personal-trip-album-server.test.py'))
base=importlib.util.module_from_spec(spec);spec.loader.exec_module(base)
class LoginLanguage(unittest.TestCase):
 setUpClass=classmethod(base.PrivateAlbum.setUpClass.__func__)
 tearDownClass=classmethod(base.PrivateAlbum.tearDownClass.__func__)
 req=base.PrivateAlbum.req
 def setUp(self):
  for p in (self.private/'rate').glob('*.json'):p.unlink()
  self.client=urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
  self.path=self.private/'users'/f'{hashlib.sha256(b"alice").hexdigest()}.json'
  record=json.loads(self.path.read_text());record.update(language='cs',mustChangePassword=True,temporaryCodeExpiresAt=int(time.time())+3600)
  self.path.write_text(json.dumps(record))
 def page(self,url='?lang=cs'):return self.req(self.client,url)
 def token(self,page):return re.search(b'name="csrf(?:-token)?" (?:content|value)="([^"]+)"',page)[1].decode()
 def test_czech_login_title_labels_direction_and_form_language(self):
  status,page,_=self.page();self.assertEqual(status,200)
  for text in ['lang="cs" dir="ltr"','Vaše osobní mapa','Vítejte na své osobní mapě','Uživatelské jméno','Otevřít moji mapu','action=login&amp;lang=cs','https://wroc-love.com/?lang=cs']:self.assertIn(text.encode(),page)
  self.assertIsNone(re.search('[\u0590-\u05ff]',page.decode()))
 def test_delivery_album_link_preserves_czech_before_authentication(self):
  _,page,_=self.page('?action=album&view=map&lang=cs')
  self.assertIn(b'lang="cs" dir="ltr"',page)
 def test_invalid_login_keeps_czech_and_does_not_change_account(self):
  before=self.path.read_bytes();_,page,_=self.page()
  status,page,_=self.req(self.client,'?action=login&lang=cs',urlencode({'csrf':self.token(page),'username':'alice','password':'incorrect'}).encode(),{'Content-Type':'application/x-www-form-urlencoded'})
  self.assertEqual(status,401);self.assertIn('Přihlašovací údaje nejsou správné.'.encode(),page);self.assertEqual(before,self.path.read_bytes())
 def test_first_sign_in_uses_account_language_and_keeps_code_change_required(self):
  _,page,_=self.page('?lang=he');before=self.path.read_bytes()
  status,page,_=self.req(self.client,'?action=login&lang=he',urlencode({'csrf':self.token(page),'username':'alice','password':'synthetic-only'}).encode(),{'Content-Type':'application/x-www-form-urlencoded'})
  self.assertEqual(status,200);self.assertIn('Zvolte svůj osobní kód'.encode(),page);self.assertIn(b'lang="cs" dir="ltr"',page);self.assertIn(b'pattern="[0-9]{4}"',page)
  self.assertIsNone(re.search('[\u0590-\u05ff]',page.decode()));self.assertEqual(before,self.path.read_bytes())
 def test_csrf_failure_remains_denied_and_localized(self):
  before=self.path.read_bytes();status,raw,_=self.req(self.client,'?action=login&lang=cs',urlencode({'csrf':'wrong','username':'alice','password':'synthetic-only'}).encode(),{'Content-Type':'application/x-www-form-urlencoded'})
  self.assertEqual(status,403);self.assertEqual(json.loads(raw)['error'],'Obnovte stránku a zkuste to znovu.');self.assertEqual(before,self.path.read_bytes())
 def test_hebrew_default_and_english_fallback(self):
  for query,language,text in [('', 'he','ברוכים הבאים למפה האישית'),('?lang=de','de','Willkommen bei deiner persönlichen Karte'),('?lang[]=cs','he','ברוכים הבאים למפה האישית')]:
   _,page,_=self.page(query);self.assertIn(('lang="'+language+'"').encode(),page);self.assertIn(text.encode(),page)
 def test_polish_login_labels_and_direction(self):
  _,page,_=self.page('?lang=pl');self.assertIn('Witaj na swojej osobistej mapie'.encode(),page);self.assertIn(b'lang="pl" dir="ltr"',page);self.assertIsNone(re.search('[\u0590-\u05ff]',page.decode()))
 def test_polish_first_sign_in_preserves_account(self):
  record=json.loads(self.path.read_text());record['language']='pl';self.path.write_text(json.dumps(record));before=self.path.read_bytes();_,page,_=self.page('?lang=pl')
  status,page,_=self.req(self.client,'?action=login&lang=pl',urlencode({'csrf':self.token(page),'username':'alice','password':'synthetic-only'}).encode(),{'Content-Type':'application/x-www-form-urlencoded'})
  self.assertEqual(status,200);self.assertIn('Wybierz swój osobisty kod'.encode(),page);self.assertIn(b'lang="pl" dir="ltr"',page);self.assertEqual(before,self.path.read_bytes())
 def test_polish_invalid_login_preserves_account(self):
  _,page,_=self.page('?lang=pl');before=self.path.read_bytes()
  status,page,_=self.req(self.client,'?action=login&lang=pl',urlencode({'csrf':self.token(page),'username':'alice','password':'wrong'}).encode(),{'Content-Type':'application/x-www-form-urlencoded'})
  self.assertEqual(status,401);self.assertIn('Dane logowania są nieprawidłowe.'.encode(),page);self.assertEqual(before,self.path.read_bytes())
if __name__=='__main__':unittest.main()
