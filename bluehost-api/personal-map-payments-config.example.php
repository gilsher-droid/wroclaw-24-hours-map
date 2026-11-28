<?php
declare(strict_types=1);
// Install as personal-trips-private/payments-config.php, outside public/.
// Reuse the existing site's PayPal app. Never commit real credentials.
$existing = require dirname(__DIR__).'/config.php';
return [
    'enabled' => false, // Enable only after verifying the existing app and merchant.
    'mode' => 'live',
    'client_id' => $existing['paypal']['client_id'] ?? '',
    'client_secret' => $existing['paypal']['client_secret'] ?? '',
    'merchant_id' => 'REPLACE_WITH_VERIFIED_PAYPAL_MERCHANT_ID',
];
