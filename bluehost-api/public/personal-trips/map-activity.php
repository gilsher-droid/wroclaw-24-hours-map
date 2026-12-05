<?php
declare(strict_types=1);
/** Private, bounded action aggregates. No URLs, coordinates, IPs or album content. */
final class PersonalMapActivity {
 public const TYPES=['day_select','place_open','photo_view','video_open','guide_open','navigate','view_select'];
 private string $dir;
 public function __construct(private string $private){$this->dir=$private.'/map-activity';if(!is_dir($this->dir)&&!mkdir($this->dir,0700,true)&&!is_dir($this->dir))throw new RuntimeException('storage');chmod($this->dir,0700);}
 private function transact(string $name,callable $fn):mixed {
  $path=$this->dir.'/'.$name; $lock=fopen($path.'.lock','c+');if(!$lock)throw new RuntimeException('storage');chmod($path.'.lock',0600);
  try{if(!flock($lock,LOCK_EX))throw new RuntimeException('storage');$state=null;if(is_file($path.'.json')){if(filesize($path.'.json')>524288)throw new RuntimeException('bound');$state=json_decode((string)file_get_contents($path.'.json'),true,32,JSON_THROW_ON_ERROR);if(!is_array($state)||($state['version']??null)!==1)throw new RuntimeException('state');self::validateState($name,$state);}
   [$next,$result]=$fn($state);if($next!==$state){$json=json_encode($next,JSON_THROW_ON_ERROR);if(strlen($json)>524288)throw new RuntimeException('bound');$tmp=tempnam($this->dir,'.atomic-');if(!$tmp)throw new RuntimeException('storage');try{chmod($tmp,0600);if(file_put_contents($tmp,$json)!==strlen($json)||!rename($tmp,$path.'.json'))throw new RuntimeException('storage');}finally{if(is_file($tmp))unlink($tmp);}}return $result;
  }finally{flock($lock,LOCK_UN);fclose($lock);}
 }
 private static function validateState(string $name,array $s):void {
  if($name==='activation'){if(!is_int($s['startedAt']??null)||$s['startedAt']<1)throw new RuntimeException('state');return;}
  if(!is_array($s['seen']??null)||count($s['seen'])>200)throw new RuntimeException('state');
  foreach(['customer','owner','excluded'] as $class){$b=$s[$class]??null;if(!is_array($b)||!is_int($b['total']??null)||$b['total']<0||$b['total']>1000000000)throw new RuntimeException('state');foreach(['types','places','days','recent'] as $key)if(!is_array($b[$key]??null))throw new RuntimeException('state');if(count($b['places'])>500||count($b['recent'])>100||array_diff(array_keys($b['types']),self::TYPES))throw new RuntimeException('state');foreach(['types','places','days'] as $key)foreach($b[$key] as $count)if(!is_int($count)||$count<1||$count>$b['total'])throw new RuntimeException('state');if(array_sum($b['types'])!==$b['total'])throw new RuntimeException('state');foreach($b['recent'] as $e)if(!is_array($e)||!in_array($e['type']??null,self::TYPES,true)||!is_int($e['at']??null)||$e['at']<1)throw new RuntimeException('state');}
 }
 public function activation():array{return $this->transact('activation',function($s){$s??=['version'=>1,'startedAt'=>time()];return [$s,$s];});}
 public static function event(array $input,array $route):array {
  $type=$input['type']??null;if(!is_string($type)||!in_array($type,self::TYPES,true)||!is_string($input['eventId']??null)||!preg_match('/^[a-f0-9-]{16,64}$/D',$input['eventId']))throw new InvalidArgumentException('invalid');
  $fields=match($type){'day_select'=>['day'],'view_select'=>['view'],'photo_view','video_open'=>['placeId','index'],default=>['placeId']};
  if(array_diff(array_keys($input),array_merge(['type','eventId'],$fields))||array_diff($fields,array_keys($input)))throw new InvalidArgumentException('invalid');
  if(array_key_exists('day',$input)&&(!is_int($input['day'])||$input['day']<0||$input['day']>=count($route['days'])))throw new InvalidArgumentException('invalid');
  if(array_key_exists('view',$input)&&!in_array($input['view'],['map','journal','book'],true))throw new InvalidArgumentException('invalid');
  if(array_key_exists('placeId',$input)&&(!is_string($input['placeId'])||strlen($input['placeId'])>100||!isset($route['places'][$input['placeId']])))throw new InvalidArgumentException('invalid');
  if(in_array($type,['photo_view','video_open'],true)){$list=$route['places'][$input['placeId']][$type==='photo_view'?'photos':'videos']??[];if(!is_int($input['index'])||$input['index']<0||$input['index']>=count($list))throw new InvalidArgumentException('invalid');}
  return $input;
 }
 private static function emptyState():array{$s=['version'=>1,'seen'=>[]];foreach(['customer','owner','excluded'] as $c)$s[$c]=['total'=>0,'types'=>[],'places'=>[],'days'=>[],'recent'=>[]];return $s;}
 public function record(string $account,array $mapUser,array $actor,array $route,array $input,int $now):void {
  $event=self::event($input,$route);$scope=PersonalMapUsage::scope($account,(string)$mapUser['route']);$this->activation();$old=(new PersonalMapUsage($this->private))->activation();
  $class=isOwnerAdmin($actor)?'owner':(isset($old['excluded'][$scope])?'excluded':'customer');
  $this->transact($scope,function($s)use($event,$class,$now){$s??=self::emptyState();$id=$event['eventId'];if(isset($s['seen'][$id]))return [$s,null];$b=&$s[$class];if($b['total']>=1000000000)throw new RuntimeException('bound');$b['total']++;$type=$event['type'];$b['types'][$type]=($b['types'][$type]??0)+1;
   if(isset($event['placeId'])){$p=$event['placeId'];if(count($b['places'])>=500&&!isset($b['places'][$p]))throw new RuntimeException('bound');$b['places'][$p]=($b['places'][$p]??0)+1;}
   if(isset($event['day'])){$d=(string)$event['day'];$b['days'][$d]=($b['days'][$d]??0)+1;}
   unset($event['eventId']);$b['recent'][]=$event+['at'=>$now];$b['recent']=array_slice($b['recent'],-100);$s['seen'][$id]=true;$s['seen']=array_slice($s['seen'],-200,null,true);return [$s,null];});
 }
 public function summary(string $account,string $ref):array{$a=$this->activation();return ['activation'=>$a,'counters'=>$this->transact(PersonalMapUsage::scope($account,$ref),fn($s)=>[$s,$s??self::emptyState()])];}
}
function personalActivityDispatch(string $private,string $key,array $user,array $route,string $method):never {
 if($method!=='POST')jsonReply(['error'=>'invalid'],405);
 if(!csrfValid()||($_SERVER['HTTP_SEC_FETCH_SITE']??'same-origin')==='cross-site')jsonReply(['error'=>'csrf'],403);
 if(!hash_equals(personalUsageToken($private,$key,$user),(string)($_SERVER['HTTP_X_MAP_OPEN_TOKEN']??'')))jsonReply(['error'=>'map context changed'],409);
 if(!rateLimit($private,'map-activity',240))jsonReply(['error'=>'rate'],429);
 $raw=file_get_contents('php://input',false,null,0,4097);if($raw===false||strlen($raw)>4096)jsonReply(['error'=>'invalid'],400);
 try{$input=json_decode($raw,true,8,JSON_THROW_ON_ERROR);if(!is_array($input))throw new InvalidArgumentException('invalid');(new PersonalMapActivity($private))->record($key,$user,$GLOBALS['user'],$route,$input,time());}
 catch(InvalidArgumentException|JsonException){jsonReply(['error'=>'invalid'],400);}catch(Throwable){jsonReply(['error'=>'activity unavailable'],503);}jsonReply(['ok'=>true]);
}
function personalActivityHtml(?array $summary,array $route):void {
 if($summary===null){echo '<p>Action measurement is currently unavailable.</p>';return;}
 $labels=['day_select'=>'Day selection','place_open'=>'Place opening','photo_view'=>'Photo opening','video_open'=>'Video opening','guide_open'=>'Guide opening','navigate'=>'Navigation click','view_select'=>'View change'];$stats=$summary['counters'];
 echo '<details class="map-activity"><summary>In-map actions · Customer: '.(int)$stats['customer']['total'].'</summary><p>Measured since <bdi>'.h(gmdate('Y-m-d H:i',$summary['activation']['startedAt'])).' UTC</bdi>. No past actions are reconstructed. Opening content does not prove viewing or a visit.</p>';
 foreach(['customer'=>'Customer actions','owner'=>'Owner checks — separate','excluded'=>'Demo / test maps — separate'] as $class=>$title){$b=$stats[$class];if($class!=='customer'&&!$b['total'])continue;echo '<h3>'.h($title).' · '.(int)$b['total'].'</h3>';if(!$b['total'])echo '<p>No actions measured yet.</p>';else{echo '<dl>';foreach($b['types'] as $type=>$count)echo '<dt>'.h($labels[$type]??$type).'</dt><dd>'.(int)$count.'</dd>';echo '</dl>';if($b['days']){echo '<p>Day selections: ';foreach($b['days'] as $day=>$count)echo 'Day '.((int)$day+1).' — '.(int)$count.'; ';echo '</p>';}if($b['places']){echo '<details><summary>Places opened or interacted with</summary><ul>';$places=$b['places'];arsort($places);foreach($places as $id=>$count){$name=$route['places'][$id]['name']??$id;if(is_array($name))$name=$name['en']??$name['he']??reset($name);echo '<li><bdi>'.h((string)$name).'</bdi> · '.(int)$count.' actions</li>';}echo '</ul></details>';}echo '<h4>Recent actions (up to 100)</h4><ol>';foreach(array_reverse($b['recent']) as $e){$p=$route['places'][$e['placeId']??'']??null;$name=$p['name']??($e['placeId']??'');if(is_array($name))$name=$name['en']??$name['he']??reset($name);$detail=isset($e['day'])?'Day '.($e['day']+1):(isset($e['view'])?(['map'=>'Map','journal'=>'Journal','book'=>'Album'][$e['view']]??''):(string)$name);if(isset($e['index']))$detail.=' · Item '.($e['index']+1);echo '<li><time dir="ltr">'.h(gmdate('m-d H:i',$e['at'])).' UTC</time> — '.h($labels[$e['type']]).' · <bdi>'.h($detail).'</bdi></li>';}echo '</ol>';}}
 echo '</details>';
}
