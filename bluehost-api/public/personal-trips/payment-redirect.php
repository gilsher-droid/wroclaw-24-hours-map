<?php
declare(strict_types=1);
// Billing country is selected by the payer, never inferred from language or IP.
function mapPayCountries(): array {
    return explode(' ','AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW');
}
function mapPayBillingCountry(mixed $value): string {
    if(!is_string($value)||($value!==''&&!in_array($value,mapPayCountries(),true)))throw new InvalidArgumentException('Choose a valid billing country.');
    return $value;
}
function mapPayReturnUrl(array $q,bool $cancel=false): string {
    return 'https://api.wroc-love.com/personal-trips/checkout-return.php?'.http_build_query(['result'=>$cancel?'cancelled':'approved','id'=>$q['id'],'state'=>$q['redirectCheckout']['state']],'','&',PHP_QUERY_RFC3986);
}
function mapPayReturnValid(array $q,mixed $state): bool {
    return is_string($state)&&preg_match('/^[a-f0-9]{64}$/D',$state)
        &&preg_match('/^[a-f0-9]{64}$/D',(string)($q['redirectCheckout']['state']??''))
        &&hash_equals($q['redirectCheckout']['state'],$state)&&isset($q['orderId']);
}
function mapPayApprovalUrl(array $q,array $order,array $c): string {
    mapPayValidateOrder($q,$order,$c);
    if(!in_array($order['status']??'',['CREATED','PAYER_ACTION_REQUIRED'],true)||!empty($order['purchase_units'][0]['payments'])||isset($q['hold']))throw new InvalidArgumentException('Check the existing payment before continuing.');
    $host=$c['mode']==='live'?'www.paypal.com':'www.sandbox.paypal.com';
    foreach(['payer-action','approve'] as $rel)foreach($order['links']??[] as $link){
        if(($link['rel']??'')!==$rel||($link['method']??'GET')!=='GET')continue;
        $url=(string)($link['href']??'');$u=parse_url($url);$query=[];
        if(!$u||($u['scheme']??'')!=='https'||($u['host']??'')!==$host||($u['path']??'')!=='/checkoutnow'
            ||isset($u['user'])||isset($u['pass'])||isset($u['port'])||isset($u['fragment']))continue;
        parse_str($u['query']??'',$query);
        if(($query['token']??'')===$q['orderId'])return $url;
    }
    throw new RuntimeException('The existing payment link needs review.');
}
function mapPayReturnContext(string $private,string $action,array $input): array {
    $q=mapPayLoad($private,(string)($input['id']??''));
    if(!$q||!mapPayReturnValid($q,$input['state']??null))throw new InvalidArgumentException('Payment return unavailable.');
    mapPayActiveRequest($private,$q);
    if($action==='pay-return'&&($input['token']??'')!==$q['orderId'])throw new InvalidArgumentException('Payment return unavailable.');
    // GET is display-only. Approval is checked server-side by the subsequent CSRF-protected POST.
    return [$q,['cancelled'=>$action==='pay-cancel','state'=>$input['state'],'orderId'=>$q['orderId']]];
}
