import unittest,tempfile,pathlib,json,subprocess,shutil,datetime,hashlib
from zoneinfo import ZoneInfo
ROOT=pathlib.Path(__file__).resolve().parents[1]
PHP=shutil.which('php') or '/opt/homebrew/bin/php'
@unittest.skipUnless(pathlib.Path(PHP).exists(),'PHP unavailable')
class ReportWindow(unittest.TestCase):
 def test_exact_complete_windows_preserve_files_and_default(self):
  today=datetime.datetime.now(ZoneInfo('Europe/Warsaw')).date()
  with tempfile.TemporaryDirectory() as tmp:
   directory=pathlib.Path(tmp)
   for n in range(91):
    date=(today-datetime.timedelta(days=n)).isoformat()
    day={'date':date,'firstRecordedAt':date+'T01:00:00Z','updatedAt':date+'T20:00:00Z','rows':{'fixture':{'dimensions':{'event':'map_open','site_language':'en'},'count':1}}}
    for prefix in ('','test-'):(directory/(prefix+date+'.json')).write_text(json.dumps(day))
   hashes={p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in directory.iterdir()}
   code="require $argv[1];try{$r=place_analytics_report((int)$argv[3],$argv[2],false,$argv[4]?:null);echo json_encode($r);}catch(InvalidArgumentException $e){echo json_encode(['rejected'=>true]);}"
   def report(days,end=''):
    return json.loads(subprocess.check_output([PHP,'-r',code,str(ROOT/'bluehost-api/place-analytics.php'),tmp,str(days),end]))
   end=today-datetime.timedelta(days=1)
   for days in (7,28,90):
    with self.subTest(days=days):
     result=report(days,end.isoformat());self.assertEqual(result['end'],end.isoformat());self.assertEqual(result['start'],(today-datetime.timedelta(days=days)).isoformat());self.assertEqual(result['totals']['map_open'],days);self.assertEqual(len(result['daily']),days)
   self.assertEqual(report(7)['end'],today.isoformat())
   self.assertEqual(report(7)['totals']['map_open'],7)
   for invalid in ('2026-02-30','../state',(today+datetime.timedelta(days=1)).isoformat()):self.assertTrue(report(7,invalid)['rejected'])
   self.assertEqual(hashes,{p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in directory.iterdir()})
if __name__=='__main__':unittest.main()
