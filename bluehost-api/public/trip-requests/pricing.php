<?php
declare(strict_types=1);
// Dated ECB reference snapshot: integer arithmetic, ceil only after converting the full ILS total.
const TRIP_REQUEST_PRICING_VERSION = "2026-12-03-50ils-total-v2";
const TRIP_REQUEST_RATE_DATE = "2026-12-03";
const TRIP_REQUEST_RATE_SOURCE = "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml";
function tripRequestCurrencyPrice(string $currency,int $days): array {
    $rates=['USD'=>108270,'JPY'=>17361000,'CZK'=>2433100,'DKK'=>747330,'GBP'=>83400,'HUF'=>36948000,'PLN'=>443250,'RON'=>534200,'SEK'=>1122250,'CHF'=>91870,'ISK'=>13700000,'NOK'=>1067700,'TRY'=>5509110,'AUD'=>163630,'BRL'=>608780,'CAD'=>154390,'CNY'=>720940,'HKD'=>848070,'IDR'=>1992661000,'ILS'=>353700,'INR'=>10066250,'KRW'=>143079000,'MXN'=>2127910,'MYR'=>451320,'NZD'=>200410,'PHP'=>6939600,'SGD'=>140070,'THB'=>3661200,'ZAR'=>1878060,'EUR'=>100000];
    if(!isset($rates[$currency])||$days<1||$days>10)throw new InvalidArgumentException('Invalid planning scope or currency.');
    $base=50*$days;$denominator=$rates['ILS'];$numerator=$base*$rates[$currency];
    return ['version'=>TRIP_REQUEST_PRICING_VERSION,'rateDate'=>TRIP_REQUEST_RATE_DATE,'source'=>TRIP_REQUEST_RATE_SOURCE,
      'baseDailyILS'=>50,'baseTotalILS'=>$base,'currency'=>$currency,'days'=>$days,
      'total'=>intdiv($numerator+$denominator-1,$denominator),'rateNumerator'=>$rates[$currency],
      'rateDenominator'=>$denominator,'rounding'=>'ceil-total-whole-unit'];
}
function tripRequestPrice(string $language,int $days): array {
    $currencies=['he'=>'ILS','en'=>'GBP','de'=>'EUR','pl'=>'PLN','cs'=>'CZK'];
    if(!isset($currencies[$language]))throw new InvalidArgumentException('Invalid planning language.');
    return tripRequestCurrencyPrice($currencies[$language],$days);
}
function tripRequestDelivery(string $language): string {
    $copy=[
      'he'=>'המפה הדיגיטלית מוכנה ידנית ונשלחת בתוך 24 שעות מקבלת תשלום מאומת וכל פרטי התכנון הדרושים. סבב התאמות אחד כלול.',
      'en'=>'Your digital map is prepared manually and sent within 24 hours after confirmed payment and receipt of all required planning details. One round of adjustments is included.',
      'pl'=>'Mapa cyfrowa jest przygotowywana ręcznie i wysyłana w ciągu 24 godzin od potwierdzenia płatności i otrzymania wszystkich niezbędnych informacji do planowania. Jedna runda poprawek jest wliczona w cenę.',
      'de'=>'Ihre digitale Karte wird von Hand erstellt und innerhalb von 24 Stunden nach bestätigtem Zahlungseingang und Erhalt aller erforderlichen Planungsangaben versendet. Eine Anpassungsrunde ist enthalten.',
      'cs'=>'Digitální mapa je připravena ručně a odeslána do 24 hodin od potvrzení platby a obdržení všech potřebných údajů pro plánování. Jedno kolo úprav je zahrnuto.'
    ];
    if(!isset($copy[$language]))throw new InvalidArgumentException('Invalid planning language.');
    return $copy[$language];
}
