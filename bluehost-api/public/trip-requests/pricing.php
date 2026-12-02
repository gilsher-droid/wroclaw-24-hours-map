<?php
declare(strict_types=1);
// Published fixed tariffs only; no provider, credentials or existing quotes are touched.
const TRIP_REQUEST_PRICING_VERSION = '2026-12-02-50ils-v1';
function tripRequestPrice(string $language,int $days): array {
    $rates=['he'=>['ILS',50],'en'=>['GBP',12],'de'=>['EUR',15],'pl'=>['PLN',63],'cs'=>['CZK',344]];
    if(!isset($rates[$language])||$days<1||$days>10)throw new InvalidArgumentException('Invalid planning scope.');
    [$currency,$daily]=$rates[$language];
    return ['version'=>TRIP_REQUEST_PRICING_VERSION,'rateDate'=>'2026-12-02','currency'=>$currency,'dailyAmount'=>$daily,'days'=>$days,'total'=>$daily*$days];
}
