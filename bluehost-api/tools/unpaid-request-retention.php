<?php
declare(strict_types=1);
// Install outside the document root. Cron uses the existing private storage and shared request lock.
if(PHP_SAPI!=='cli')exit(1);
require_once dirname(__DIR__).'/public/personal-trips/unpaid-retention.php';
try {
 $mode=$argv[1]??'';$private=realpath($argv[2]??'');
 if(!in_array($mode,['dry-run','apply'],true)||!$private||!is_file($private.'/server-key'))throw new RuntimeException('Invalid arguments');
 echo json_encode(unpaidRetentionRun($private,$mode==='apply'),JSON_THROW_ON_ERROR)."\n";
}catch(Throwable $e){fwrite(STDERR,"Protected retention refused or could not finish; records requiring review were not removed.\n");exit(1);}
