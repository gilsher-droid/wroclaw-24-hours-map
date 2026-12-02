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


## Protected unpaid-request retention

Unpaid requests leave the active queue only after 48 hours from a verified
proposal delivery receipt recorded by an authenticated owner. Creating a quote,
copying its link, receiving a request or viewing the proposal does not record
sending. Record the actual UTC sent time and outbound message receipt in the
proposal screen; the receipt is stored as a hash and resending cannot reset time.
No historical delivery timestamps are inferred. Existing proposals keep their
stored validity; a still-valid proposal is always retained. New proposals have at
most two days of validity so cleanup cannot remove a still-payable offer.

The shared request lock serializes cleanup with approval, order creation,
capture and webhook updates. Every approval/production/provision/delivery or
waiver marker protects the request, even if malformed. Existing route filenames,
user bindings, legacy bindings and preserved-payment baselines protect requests
independently. Any payment attempt or review evidence in any quote for the
request protects it indefinitely; provider 404, timeout or pending states are
never interpreted as non-payment. Missing/corrupt protection data stops cleanup.

Removal is recoverable: the original private request is verified in
`trip-requests-private/unpaid-archive/` before an atomic minimal tombstone replaces
the active record. Personal details leave the active queue; the tombstone prevents
old payment links and production actions from reviving the request. Private
quotes remain unchanged for financial audit. No user, route, album, credentials,
payment configuration or provider record is written. Do not purge the archive.
An operator can restore the original request from this private envelope only
through a separately authorized recovery operation.

Install `tools/unpaid-request-retention.php` outside the document root beside
`public/`, and the reviewed public PHP dependencies first. Run a CLI `dry-run`
against the existing private directory before enabling the policy in the owner
proposal page. Enable only after reviewing the aggregate result and protections.
Schedule the CLI `apply` mode every 15 minutes in the existing hosting cron
manager, with the existing private directory as its second argument. Cleanup is
eligible at 48 hours and executes on the next successful scheduled run; each run
removes at most 100 requests and emits aggregate counts only. Failures retain
requests and require review. The owner page shows the last successful run.

Validate `php tests/unpaid-request-retention.test.php` and
`python3 tests/personal-map-payments.test.py`. All fixtures are synthetic and
provider transport is replaced only in the isolated test copy.
