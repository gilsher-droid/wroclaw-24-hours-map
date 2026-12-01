"""Classify real adapter responses without a network connection or private config."""
import pathlib, subprocess, unittest
ROOT=pathlib.Path(__file__).resolve().parents[1]
class ProviderResponse(unittest.TestCase):
 def test_only_structured_get_order_404_is_special_and_never_success(self):
  code='''require $argv[1];
  $cases=[['GET','/v2/checkout/orders/TESTORDER12345',404,['name'=>'RESOURCE_NOT_FOUND'],'missing'],
   ['GET','/v2/checkout/orders/TESTORDER12345',404,null,'blocked'],
   ['GET','/v2/checkout/orders/TESTORDER12345',404,['name'=>'NOT_AUTHORIZED'],'blocked'],
   ['POST','/v2/checkout/orders',404,['name'=>'RESOURCE_NOT_FOUND'],'blocked'],
   ['POST','/v2/checkout/orders/TESTORDER12345/capture',404,['name'=>'RESOURCE_NOT_FOUND'],'blocked'],
   ['GET','/v1/oauth2/token',404,['name'=>'RESOURCE_NOT_FOUND'],'blocked']];
  foreach([401,403,422,429,500,503,0] as $status)$cases[]=['GET','/v2/checkout/orders/TESTORDER12345',$status,['name'=>'RESOURCE_NOT_FOUND'],'blocked'];
  foreach($cases as [$method,$path,$status,$body,$expected]){
   try{mapPayApiResponse($method,$path,$status,$body);$actual='success';}
   catch(MapPayOrderUnavailable $e){$actual='missing';}
   catch(RuntimeException $e){$actual='blocked';}
   if($actual!==$expected)exit(1);
  }
  if(mapPayApiResponse('GET','/v2/checkout/orders/TESTORDER12345',200,['id'=>'TESTORDER12345'])['id']!=='TESTORDER12345')exit(2);
  echo count($cases).' blocked cases and success verified';'''
  result=subprocess.run(['/opt/homebrew/bin/php','-r',code,str(ROOT/'bluehost-api/public/personal-trips/payments.php')],capture_output=True,text=True)
  self.assertEqual(result.returncode,0,result.stderr);self.assertIn('13 blocked cases',result.stdout)
if __name__=='__main__':unittest.main()
