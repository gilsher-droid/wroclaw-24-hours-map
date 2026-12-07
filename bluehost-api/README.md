# Bluehost API deployment

## Phase 1 public launch

All customer-facing maps currently open directly and free of charge. The
historical PayPal, access-code and admin-code routes return HTTP 410 and do not
create orders, codes, activations or customer records. Existing database tables
and historical rows are intentionally preserved for a possible future,
controlled reactivation.

This directory contains the private PHP/MySQL backend for `api.wroc-love.com`.

1. Create a MySQL database and database user in Bluehost.
2. Copy `config.example.php` to `config.php` and fill in the database and PayPal live credentials.
3. Point the `api.wroc-love.com` subdomain document root to `bluehost-api/public`.
4. Upload the folder with `config.php` one level above the public document root.
5. Verify `https://api.wroc-love.com/health` returns JSON with `ok: true`.

Never commit `config.php`. It contains production secrets.

## Bespoke personal-map proposals and payments

This is a separate payment flow; the legacy public-map checkout endpoints remain
HTTP 410. Ready-made public maps stay free, and historical customer access stays
unchanged. No subscription or general 30-day paywall is reactivated.

Deploy the personal-trips payment modules together with index.php,
request-approval.php, owner-requests.php and owner-admin.php. Back up the current
server files first and preserve the private users, routes, albums and owner
sessions. Install `personal-map-payments-config.example.php` as
`personal-trips-private/payments-config.php` with mode 0600; reuse the existing
verified site app and set its verified merchant ID. Do not put credentials in the
public tree or a public repository. PHP cURL and outbound HTTPS to PayPal are
required.

The authenticated owner opens `?action=pay-owner` from the existing personal-map
owner area and activates the connection. Activation registers/reuses this app's
payment-notification listener, validates required event subscriptions and stores
its ID privately. It does not create an order or collect money. It preserves
requests already in production and existing prepared maps; unprepared requests
then require a quote and completed payment before production. Missing provider
configuration fails closed.

For each owner-approved request, write scope, delivery/revisions and cancellation/
refund terms in the customer's original request language. Enter final totals as
`EUR 50.00`, one offered currency/total per line. Currency prices are explicit,
immutable quote amounts; there is no unapproved automatic exchange-rate markup.
The customer selects an offered currency and explicitly accepts the proposal
before the PayPal button appears. Questionnaire submission is free and cannot
approve, charge, provision or deliver a map. A preferred currency is optional in
the questionnaire.

Quotes have private high-entropy signed links. Do not publish those links or put
customer terms in public artifacts. Sharing a quote link and creating a quote do
not send a customer message. Neither action automatically starts map production.
The owner must verify the recipient and authorize delivery using the existing
workflow.

Only server-verified COMPLETED captures for the exact quote, currency, total,
invoice and merchant satisfy payment. An unknown, pending, declined, refunded or
reversed payment cannot start new production. Create/capture operations use stable
provider idempotency keys. Interrupted captures reconcile the existing order
before any retry. Signed webhooks reconcile provider state; refund/reversal holds
cannot be cleared by replaying a completed event. Production start refreshes the
provider status. No endpoint here issues refunds or changes an existing map's
customer password/access. An already delivered map is not automatically removed
following a dispute; the owner handles that separately.

Validate with `python3 tests/personal-map-payments.test.py` (PHP 8.1+). These are
real local PHP sessions with synthetic customer data and a substituted provider
transport in the temporary test copy. No production code accepts a custom API
origin or a visitor-supplied test mode. The tests do not make external calls or
charge a live account. Verify sandbox checkout and provider notifications before
a first real customer payment; do not claim a live paid transaction was tested
without an actual receipt.


## Permanent unpaid-request deletion (v2)

Owner policy: website requests expire 48 hours after their initial `createdAt`,
including requests with no proposal, no verified mail delivery or a prior decline.
Resending or creating a proposal does not reset this deadline. New proposals are
capped at the request deadline. Existing proposal validity does not delay v2 cleanup.

A v2 activation through the authenticated owner payment page is required; a v1
policy cannot silently authorize permanent deletion. Install `unpaid-retention.php`,
`payments.php` and `payment-dispatch.php` together before activation. The existing
CLI tool uses these installed files and must run every five minutes, for example:

```cron
*/5 * * * * /usr/local/bin/php /path/to/api_wroc_love/tools/unpaid-request-retention.php apply /path/to/api_wroc_love/personal-trips-private
```

Only definitively unpaid requests are eligible. Preserve explicit owner waivers,
valid owner approvals, existing maps/accounts and legacy bindings. Any paid quote,
pending/started payment, provider receipt or unresolved review in the full quote
history protects the request. Invalid timestamps, missing quotes, malformed
relationships or corrupt protection storage fail closed. No provider transaction,
refund, map creation or customer message is performed by cleanup.

Under the shared intake/payment/approval lock, deletion permanently unlinks matching
unpaid quote files, request files and any original v1 retention archive. No archive,
tombstone or backup of customer content is created. Only aggregate counters and time
are retained. Eligible records are processed at the next successful scheduled run,
up to 100 per run; dry-run mode never writes. A filesystem failure is reported, not
misrepresented as a successful cleanup.

Validate with `php tests/unpaid-request-retention.test.php` and the payment tests.
All test records are synthetic.
