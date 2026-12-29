# Operations

## Settings

| Variable | Purpose | Required |
|---|---|---|
| `ADMIN_PASSWORD` | Owner password, at least 12 characters. The user name is always `admin`. | yes |
| `DB_*`, `S3_*`, `PUBLIC_URL` | Linked during deployment | yes |
| `SMTP_URL` | Order e-mails, for example `smtp://user%40example.com:password@smtp.example.com:587` | no |
| `MAIL_FROM` | Sender, for example `Shop <shop@example.com>` | no |
| `DB_SSL` | `false` turns off database encryption. On when `DB_HOST` is set. | no |
| `SEED_PRODUCTS` | `false` starts without sample products. Only matters on the first start. | no |

A change takes effect after a new deployment. Changing the password also signs out the admin and every connected AI.
**Change the password only here.** The next restart reverts a change made in the admin. Without `ADMIN_PASSWORD` nobody can sign in.

## Orders and payments

1. A new order has the state `PaymentAuthorized` and its goods are reserved at once.
2. When the money arrives, settle the payment in the admin. The order code is the payment reference (variabilní symbol). Incoming payments are not matched automatically.
3. After sending the goods create a fulfillment, which takes them off the stock.
4. Cancel an unpaid order to return the goods to sale. This does not happen by itself.

**The payment QR code** appears after the order once a valid bank account is set. Checksums catch a typo, not a different valid account.

**Cash on delivery** is a separate shipping method, `dobirka`, priced as delivery plus the fee. Deleting it in the admin removes it from the web. The shop only records the order; the owner arranges the parcel with the carrier.

## E-mail

Optional. Without `SMTP_URL` nothing is sent, and orders are visible in the admin and to the AI.

- `smtp://` with port 587 is encrypted when the server offers STARTTLS. `smtps://` with port 465 is encrypted from the start. Some hosting providers block outgoing 465, so try 587 first.
- In the user name write `@` as `%40`. In the password encode `@ : / # ? %` the same way.
- On start the log says `SMTP host:port works` or why it does not. `resend_order_email` tests a real message.
- A message that cannot be sent is retried for about 7 hours, then dropped. The order itself is never lost.
- Notifications go to the shop's contact e-mail, so set that to a real address first.

## Size

Measured with 0.25 CPU, 10 visitors at once and an unrestricted database:

| Products | Catalogue, median | Worst | Peak memory |
|---|---|---|---|
| 300 | 0.01 s | 0.4 s | 233 MiB |
| 1,000 | 0.01 s | 0.5 s | 256 MiB |
| 3,000 | 0.1 s | 2.5 s | 286 MiB |
| 6,000 | 3.2 s | 4.5 s | 325 MiB |
| 10,000 | 6 s | 10.6 s | 335 MiB |

The web loads the whole catalogue at once, so beyond 3,000 products it needs paging.
Large photo uploads peak around 320 MiB. The default size is 512 MiB for the shop and 256 MiB for the database. The shop has not been tested with less than 512 MiB on Rock8Cloud.

A deployment takes the shop down for about 30 seconds. Visitors see a "starting" page that reloads itself. `/health` already answers at that time.

Run a single instance only: the catalogue cache and the wrong password counter live in the memory of the process.

## Backups

Products, orders and keys are in Postgres, photos in S3. On Rock8Cloud database backups are paid and off by default. Without them the data is gone after a failure.
