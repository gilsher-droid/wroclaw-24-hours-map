<?php
declare(strict_types=1);
// PayPal returns cross-site. Do not start a session or replace a Strict session cookie here.
// A same-origin navigation below lets the main application retain its existing cookie policy.
header('Cache-Control: no-store');header('Referrer-Policy: no-referrer');header('X-Robots-Tag: noindex, nofollow');
header('Content-Type: text/html; charset=utf-8');header('X-Content-Type-Options: nosniff');
$nonce=bin2hex(random_bytes(24));
header("Content-Security-Policy: default-src 'none'; script-src 'nonce-{$nonce}'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
$id=$_GET['id']??null;$state=$_GET['state']??null;$result=$_GET['result']??null;$order=$_GET['token']??'';
if(($_SERVER['REQUEST_METHOD']??'')!=='GET'||!is_string($id)||!preg_match('/^[a-f0-9]{32}$/D',$id)
   ||!is_string($state)||!preg_match('/^[a-f0-9]{64}$/D',$state)||!in_array($result,['approved','cancelled'],true)
   ||!is_string($order)||($result==='approved'&&!preg_match('/^[A-Z0-9]{8,40}$/D',$order))
   ||($order!==''&&!preg_match('/^[A-Z0-9]{8,40}$/D',$order))){http_response_code(400);echo 'Payment return unavailable.';exit;}
$target='/personal-trips/?'.http_build_query(['action'=>$result==='approved'?'pay-return':'pay-cancel','id'=>$id,'state'=>$state,'token'=>$order],'','&',PHP_QUERY_RFC3986);
?><!doctype html><html lang="en" dir="ltr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Returning to WROC-LOVE</title></head><body><p>Returning to your payment confirmation…</p><p><a href="<?=htmlspecialchars($target,ENT_QUOTES,'UTF-8')?>">Continue</a></p><script nonce="<?=htmlspecialchars($nonce,ENT_QUOTES,'UTF-8')?>">location.replace(<?=json_encode($target,JSON_HEX_TAG|JSON_HEX_AMP|JSON_HEX_APOS|JSON_HEX_QUOT)?>);</script></body></html>
