<?php
declare(strict_types=1);
// Deploy this folder beneath the existing API document root. Private data is its sibling.
header('Cache-Control: no-store, private, max-age=0');
header('Pragma: no-cache');
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: no-referrer');
header('X-Frame-Options: DENY');
header('X-Robots-Tag: noindex, nofollow, noarchive');
header("Content-Security-Policy: default-src 'none'; script-src 'self' https://unpkg.com; style-src 'self' https://unpkg.com; media-src 'self' blob:; img-src 'self' blob: https://unpkg.com https://wroc-love.com https://*.tile.openstreetmap.org https://tile.openstreetmap.org data:; connect-src 'self' https://tile.openstreetmap.org; frame-src https://www.youtube.com https://www.youtube-nocookie.com; form-action 'self'; base-uri 'none'; frame-ancestors 'none'");
$private = dirname(__DIR__, 2) . '/personal-trips-private';
if (!is_dir($private) || !is_file($private . '/server-key')) { http_response_code(503); exit('השירות טרם חובר.'); }
ini_set('session.use_strict_mode', '1');
ini_set('session.use_only_cookies', '1');
ini_set('session.use_trans_sid', '0');
ini_set('session.gc_maxlifetime', '86400');
// Never trust proxy headers supplied by a visitor. Production must terminate HTTPS here.
$localTest = PHP_SAPI === 'cli-server' && in_array($_SERVER['REMOTE_ADDR'] ?? '', ['127.0.0.1','::1'], true);
if (!$localTest && (empty($_SERVER['HTTPS']) || $_SERVER['HTTPS'] === 'off')) { http_response_code(400); exit('HTTPS required.'); }
require_once __DIR__.'/dashboard-owner.php';
$dashboardIdentity = dashboardOwnerIdentity();
session_name('wroc_personal_session');
// PHP already inspected the dashboard session; explicitly select the separate
// personal session cookie. Strict mode still rejects unknown session ids.
$personalSessionId = $_COOKIE['wroc_personal_session'] ?? '';
if (is_string($personalSessionId) && preg_match('/^[A-Za-z0-9,-]{16,128}$/D', $personalSessionId)) session_id($personalSessionId);

session_set_cookie_params(['lifetime'=>0,'path'=>'/personal-trips/','secure'=>!$localTest,'httponly'=>true,'samesite'=>'Strict']);
session_save_path($private . '/sessions');
if (!session_start()) { http_response_code(503); exit('לא ניתן לפתוח כניסה מאובטחת כרגע.'); }
if (!isset($_SESSION['csrf'])) $_SESSION['csrf'] = bin2hex(random_bytes(32));
function h(string $value): string { return htmlspecialchars($value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8'); }
function jsonReply(array $value, int $status=200): never { http_response_code($status); header('Content-Type: application/json; charset=utf-8'); echo json_encode($value, JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES|JSON_THROW_ON_ERROR); exit; }
function readRecord(string $path): ?array { if (!is_file($path)) return null; $value=json_decode((string)file_get_contents($path),true); return is_array($value)?$value:null; }
function userKey(string $name): string { return hash('sha256', strtolower(trim($name))); }
function csrfValid(): bool { return hash_equals((string)$_SESSION['csrf'], (string)($_POST['csrf'] ?? $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '')); }
function saveRecord(string $path,array $data): void { $tmp=tempnam(dirname($path),'.atomic-'); if ($tmp===false) throw new RuntimeException('write failed'); chmod($tmp,0600); if(file_put_contents($tmp,json_encode($data,JSON_UNESCAPED_UNICODE|JSON_THROW_ON_ERROR))===false || !rename($tmp,$path)){@unlink($tmp);throw new RuntimeException('write failed');} }
function rateLimit(string $private,string $scope,int $limit): bool {
 $key=(string)file_get_contents($private.'/server-key'); $identity=hash_hmac('sha256',$scope.'|'.($_SERVER['REMOTE_ADDR']??'unknown'),$key);
 $path=$private.'/rate/'.$identity.'.json'; $file=fopen($path,'c+');if(!$file)return false;chmod($path,0600);flock($file,LOCK_EX);$state=json_decode(stream_get_contents($file),true);$now=time();if(!is_array($state)||($state['start']??0)<$now-900)$state=['start'=>$now,'count'=>0];$state['count']++;rewind($file);ftruncate($file,0);fwrite($file,json_encode($state));fflush($file);flock($file,LOCK_UN);fclose($file);return $state['count']<=$limit;
}
require_once __DIR__.'/owner-access.php';
$user=null;$key=(string)($_SESSION['user']??'');
if(preg_match('/^[a-f0-9]{64}$/',$key)){
 $candidate=readRecord($private.'/users/'.$key.'.json');
 if($candidate && accessCredentialValid($candidate) && !($candidate['disabled']??false) && (int)($candidate['sessionVersion']??0)===(int)($_SESSION['version']??-1) && (int)($_SESSION['issued']??0)>time()-((($candidate['role']??'')==='owner-admin')?86400:28800)) $user=$candidate;
}
require_once __DIR__.'/owner-admin.php';
require_once __DIR__.'/map-usage.php';
require_once __DIR__.'/owner-requests.php';
require_once __DIR__.'/payment-dispatch.php';
require_once __DIR__.'/access-retirement.php';
require_once __DIR__.'/nearby-route.php';
$isAdmin=isOwnerAdmin($user);$managedOwner='';$managedUser=null;
$action=(string)($_GET['action']??'');$method=$_SERVER['REQUEST_METHOD']??'GET';$error='';

// Bridge sessions remain dependent on the live dashboard login and saved role.
if (isset($_SESSION['dashboardOwner'])) {
 $bound = is_string($_SESSION['dashboardOwner']) && $dashboardIdentity === $_SESSION['dashboardOwner']
  && hash_equals((string)($_SESSION['dashboardSession']??''), hash('sha256',(string)($_COOKIE['__Secure-wroc_owner']??'')));
 $owner = $bound ? dashboardOwnerRecord($private,$dashboardIdentity) : null;
 if (!$owner || !$user || !isOwnerAdmin($user) || $key !== $owner['key']) {
  $_SESSION=[];session_regenerate_id(true);$_SESSION['csrf']=bin2hex(random_bytes(32));
  $user=null;$key='';$isAdmin=false;
 }
}
require_once __DIR__.'/auth-copy.php';
$authLang=personalAuthLanguage($user,$_GET['lang']??null);$authCopy=personalAuthCopy($authLang);
$authHome=$authLang==='he'?'./':'./?lang='.$authLang;
if ($action==='owner-entry') {
 if ($method!=='GET') jsonReply(['error'=>'Method not allowed'],405);
 if ($dashboardIdentity===null) {header('Location: /owner-dashboard/',true,303);exit;}
 $owner=dashboardOwnerRecord($private,$dashboardIdentity);
 if (!$owner) jsonReply(['error'=>'Existing owner access is required'],403);
 // Reopening maps in another tab must not invalidate pending owner forms.
 // Rotate only when establishing a new authenticated bridge, after validating
 // the live dashboard identity and saved owner role above.
 $sameOwnerBridge=$isAdmin && $key===$owner['key']
  && ($_SESSION['dashboardOwner']??null)===$dashboardIdentity
  && hash_equals((string)($_SESSION['dashboardSession']??''),hash('sha256',(string)$_COOKIE['__Secure-wroc_owner']));
 if(!$sameOwnerBridge){
  session_regenerate_id(true);
  $_SESSION=['csrf'=>bin2hex(random_bytes(32)),'user'=>$owner['key'],
   'version'=>(int)$owner['record']['sessionVersion'],'issued'=>time(),
   'dashboardOwner'=>$dashboardIdentity,'dashboardSession'=>hash('sha256',(string)$_COOKIE['__Secure-wroc_owner'])];
 }
 ownerAudit($private,$owner['key'],'','dashboard-owner-entry');
 $target=($_GET['target']??'')==='contributions'?'?action=community&view=review':'?action=admin';
 header('Location: '.$target,true,303);exit;
}

if(str_starts_with($action,'access-close-'))retireTripDispatch($private,$key,$user,$action,$method);
if(str_starts_with($action,'pay-'))mapPayDispatch($private,$key,$user,$action,$method);
if($user&&!$isAdmin)approvalRequireMap($private,$key,$user);
if($action==='usage-activate')personalUsageActivate($private,$key,$user,$method);
if($action==='requests'||str_starts_with($action,'request-'))approvalDispatch($private,$key,$user,$action,$method);
if(str_starts_with($action,'owner-access'))accessDispatch($private,$key,$user,$action,$method);
if($action==='community'||str_starts_with($action,'community-')){require_once __DIR__.'/community.php';communityDispatch($private,$key,$user,$action,$method);}
if(isset($_GET['customer']) && ($action==='album'||str_starts_with($action,'album-')||$action==='route'||str_starts_with($action,'nearby-'))){
 $requested=(string)$_GET['customer'];
 if(!$user && $method==='GET' && $action==='album' && preg_match('/^[a-f0-9]{64}$/D',$requested)){
  $_SESSION['ownerReturn']=$requested;header('Location: '.$authHome,true,303);exit;
 }
 if(!$isAdmin || ($user['mustChangePassword']??true))jsonReply(['error'=>'admin required'],403);
 $entry=ownerCustomer($private,$requested);if(!$entry)jsonReply(['error'=>'missing'],404);
 $managedOwner=$requested;$managedUser=$entry['record'];
 // Admin access uses the real customer's album scope, never an admin clone.
 $managedUser['mustChangePassword']=false;
 if($action==='album'||$method==='POST')ownerAudit($private,$key,$managedOwner,$action);
}
if($user && !($user['mustChangePassword']??true) && $isAdmin && $action===''){
 $return=$_SESSION['ownerReturn']??null;unset($_SESSION['ownerReturn'],$_SESSION['albumReturn']);
 if(is_string($return)&&ownerCustomer($private,$return)){header('Location: ?action=album&customer='.$return,true,303);exit;}
 header('Location: ?action=admin',true,303);exit;
}
if($action==='admin'){
 if(!$user){header('Location: '.$authHome,true,303);exit;}
 if(!$isAdmin)jsonReply(['error'=>'admin required'],403);
 if(!($user['mustChangePassword']??true)){
  if($method!=='GET')jsonReply(['error'=>'invalid'],405);
  ownerDashboard($private);
 }
}
if($action==='album'&&(!$user||($user['mustChangePassword']??true))){
 $place=(string)($_GET['place']??'');$day=max(0,min(30,(int)($_GET['day']??0)));
 $_SESSION['albumReturn']=['place'=>preg_match('/^[a-z0-9-]{1,120}$/D',$place)?$place:'','day'=>$day,'add'=>($_GET['add']??'')==='1'];
 header('Location: '.$authHome,true,303);exit;
}
if($action===''&&$user&&!($user['mustChangePassword']??true)&&isset($_SESSION['albumReturn'])){
 $next=$_SESSION['albumReturn'];unset($_SESSION['albumReturn']);header('Location: ?'.http_build_query(['action'=>'album','place'=>$next['place'],'day'=>$next['day'],'add'=>$next['add']?'1':'0']),true,303);exit;
}
if(str_starts_with($action,'nearby-'))nearbyDispatch($private,$managedOwner?:$key,$managedUser??$user,$action,$method);
if($action==='album'||str_starts_with($action,'album-')){require_once __DIR__.'/album-api.php';albumDispatch($private,$managedOwner?:$key,$managedUser??$user,$action,$method);}
if($method==='POST'){
 if(!csrfValid())jsonReply(['error'=>$authCopy['csrf']],403);
 if($action==='login'){
  if(!rateLimit($private,'login',12)){http_response_code(429);$error=$authCopy['rate'];}
  else{
   $username=(string)($_POST['username']??'');$password=(string)($_POST['password']??'');$uk=userKey($username);$record=readRecord($private.'/users/'.$uk.'.json');
   // An equal-cost dummy prevents unknown-user timing disclosure.
   $dummy='$2y$12$abcdefghijklmnopqrstuu71ZWEb9if6Eph11XL7ITDUM4RSxhyJ9S';
   $valid=strlen($password)<=256 && password_verify($password,(string)($record['passwordHash']??$dummy));
   if($valid && $record && accessCredentialValid($record) && !($record['disabled']??false)){
    if(!isOwnerAdmin($record)&&($record['mustChangePassword']??false)&&preg_match('/^[0-9]{4}$/D',$password)&&isset($record['accessResetId'])){
     $record=accessLocked($private,$uk,function()use($private,$uk,$record){$current=readRecord($private.'/users/'.$uk.'.json');if(!$current||isOwnerAdmin($current)||($current['disabled']??false)||($current['accessResetId']??'')!==($record['accessResetId']??'')||($current['sessionVersion']??-1)!==$record['sessionVersion']||!hash_equals($current['passwordHash'],$record['passwordHash'])||!accessCredentialValid($current))throw new RuntimeException('Access changed');$current['mustChangePassword']=false;$current['accessCodeMode']='issued-four-digit';unset($current['temporaryCodeExpiresAt']);saveRecord($private.'/users/'.$uk.'.json',$current);return $current;});
    }
    $authLang=personalAuthLanguage($record,null);$authHome='./?lang='.$authLang;$albumReturn=$_SESSION['albumReturn']??null;$ownerReturn=$_SESSION['ownerReturn']??null;session_regenerate_id(true);$_SESSION=['csrf'=>bin2hex(random_bytes(32)),'user'=>$uk,'version'=>(int)$record['sessionVersion'],'issued'=>time()];if(is_array($albumReturn))$_SESSION['albumReturn']=$albumReturn;if(isOwnerAdmin($record)&&is_string($ownerReturn))$_SESSION['ownerReturn']=$ownerReturn;header('Location: '.$authHome,true,303);exit;
   }
   $error=$authCopy['invalid'];http_response_code(401);
  }
 }elseif($action==='logout'){
  $_SESSION=[];session_destroy();setcookie('wroc_personal_session','',['expires'=>time()-3600,'path'=>'/personal-trips/','secure'=>!$localTest,'httponly'=>true,'samesite'=>'Strict']);header('Location: '.$authHome,true,303);exit;
 }elseif($action==='password'){
  if(!$user)jsonReply(['error'=>$authCopy['required']],401);
  if(!rateLimit($private,'password',8))jsonReply(['error'=>$authCopy['later']],429);
  $old=(string)($_POST['current']??'');$new=(string)($_POST['new']??'');
  if(strlen($old)>256||!password_verify($old,$user['passwordHash']))jsonReply(['error'=>$authCopy['oldMismatch']],400);
  if($isAdmin&&(strlen($new)<16||strlen($new)>128))jsonReply(['error'=>$authCopy['adminLength']],400);
  if(!$isAdmin&&!preg_match('/^[0-9]{4}$/D',$new))jsonReply(['error'=>$authCopy['fourDigits']],400);
  if(!hash_equals($new,(string)($_POST['confirm']??'')))jsonReply(['error'=>$authCopy['mismatch']],400);
  if(($user['mustChangePassword']??false)&&hash_equals($old,$new))jsonReply(['error'=>$authCopy['different']],400);
  try {
   $user=accessLocked($private,$key,function()use($private,$key,$user,$new){
    $current=readRecord($private.'/users/'.$key.'.json');
    if(!$current||($current['disabled']??false)||!accessCredentialValid($current)||(int)$current['sessionVersion']!==(int)$user['sessionVersion'])throw new RuntimeException('Access changed');
    $current['passwordHash']=password_hash($new,PASSWORD_DEFAULT);$current['mustChangePassword']=false;$current['sessionVersion']++;
    unset($current['temporaryCodeExpiresAt'],$current['accessResetId']);saveRecord($private.'/users/'.$key.'.json',$current);return $current;
   });
  }catch(Throwable $e){jsonReply(['error'=>$authCopy['changed']],409);}
  session_regenerate_id(true);$_SESSION['version']=$user['sessionVersion'];$_SESSION['csrf']=bin2hex(random_bytes(32));jsonReply(['ok'=>true,'csrf'=>$_SESSION['csrf']]);
 }else jsonReply(['error'=>$authCopy['unsupported']],404);
}elseif($method!=='GET'){header('Allow: GET, POST');jsonReply(['error'=>'Method not allowed'],405);}
if($action==='route'){
 if(!$user)jsonReply(['error'=>$authCopy['required']],401);
 if($user['mustChangePassword']??true)jsonReply(['error'=>$authCopy['changeFirst']],403);
 $reference=(string)($managedUser??$user)['route'];if(!preg_match('/^WL-[A-Z0-9]{12}$/',$reference))jsonReply(['error'=>$authCopy['unavailable']],500);
 $route=readRecord($private.'/routes/'.$reference.'.json');if(!$route)jsonReply(['error'=>$authCopy['unavailable']],404);jsonReply(nearbyMerge($private,$managedOwner?:$key,$route,($managedUser??$user)['language']??'he'));
}
// Old delivery links open the same trip workspace as the album links.
if($action==='' && $method==='GET' && $user && !($user['mustChangePassword']??true)){
 $query=['action'=>'album','view'=>'map'];
 $language=(string)($_GET['lang']??'');if(in_array($language,['he','en','pl','de','cs'],true))$query['lang']=$language;
 header('Location: ?'.http_build_query($query),true,303);exit;
}
header('Content-Type: text/html; charset=utf-8');
?><!doctype html><html lang="<?=h($authLang)?>" dir="<?=$authLang==='he'?'rtl':'ltr'?>"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="csrf-token" content="<?=h((string)$_SESSION['csrf'])?>"><title><?=h($authCopy['brand'])?> | WROC-LOVE</title><link rel="stylesheet" href="./app.css?v=<?=substr(hash_file('sha256',__DIR__.'/app.css'),0,12)?>"><link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" integrity="sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=" crossorigin=""><link rel="stylesheet" href="./place-panel.css"><link rel="stylesheet" href="./guide-video.css"><link rel="stylesheet" href="./place-ai.css"></head><body><header><a href="https://wroc-love.com/?lang=<?=h($authLang)?>">WROC-LOVE</a><span><?=h($authCopy['brand'])?></span><?php if($user):?><form method="post" action="?action=logout"><input type="hidden" name="csrf" value="<?=h((string)$_SESSION['csrf'])?>"><button><?=h($authCopy['logout'])?></button></form><?php endif;?></header><main>
<?php if(!$user):?><section class="login"><h1><?=h($authCopy['welcome'])?></h1><p><?=h($authCopy['intro'])?></p><?php if($error):?><p role="alert"><?=h($error)?></p><?php endif;?><form method="post" action="?action=login&amp;lang=<?=h($authLang)?>"><input type="hidden" name="csrf" value="<?=h((string)$_SESSION['csrf'])?>"><label><?=h($authCopy['username'])?><input name="username" type="text" autocomplete="username" autocapitalize="none" spellcheck="false" required maxlength="254" dir="ltr"></label><label><?=h($authCopy['password'])?><input name="password" type="password" autocomplete="current-password" required maxlength="256" dir="ltr"></label><button><?=h($authCopy['login'])?></button></form></section>
<?php elseif($user['mustChangePassword']??true):?><section class="login"><h1><?=h($authCopy['choose'])?></h1><p><?=h($authCopy['changeIntro'])?> <?= $isAdmin?$authCopy['adminCode']:$authCopy['personalCode'] ?> <?=h($authCopy['confirmIntro'])?></p><form id="password-form" data-retry-error="<?=h($authCopy['retry'])?>" data-save-error="<?=h($authCopy['saveError'])?>"><label><?=h($authCopy['temporary'])?><input name="current" type="password" autocomplete="current-password" required dir="ltr"></label><label><?= $isAdmin?$authCopy['newAdmin']:$authCopy['newCode'] ?><input name="new" type="password" autocomplete="new-password" <?= $isAdmin?'minlength="16" maxlength="128"':'inputmode="numeric" pattern="[0-9]{4}" minlength="4" maxlength="4"' ?> required dir="ltr"></label><label><?=h($authCopy['confirm'])?><input name="confirm" type="password" autocomplete="new-password" <?= $isAdmin?'minlength="16" maxlength="128"':'inputmode="numeric" pattern="[0-9]{4}" minlength="4" maxlength="4"' ?> required dir="ltr"></label><button><?=h($authCopy['save'])?></button><p id="password-result" role="status"></p></form></section><link rel="stylesheet" href="./map-tiles.css?v=20261027"><script src="./map-tiles.js?v=<?=substr(hash_file('sha256',__DIR__.'/map-tiles.js'),0,12)?>"></script><script src="./app.js?v=<?=substr(hash_file('sha256',__DIR__.'/app.js'),0,12)?>" defer></script>
<?php endif;?></main><footer><?=h($authCopy['footer'])?></footer></body></html>
