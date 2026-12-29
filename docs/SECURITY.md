# Security

## How it is protected

- **The AI does not know the password.** It signs in through OAuth on the shop's own page and gets its own key. Revoke it in the admin under MCP Server.
- **Dangerous actions need a confirmation.** For cancelling, refunding, deleting products and manual stock changes the server asks the AI to check with the user first. The AI sends the confirmation, so the server cannot verify that the user really agreed. Imports (including overwriting prices and stock) and text changes run at once.
- **Password guessing stops** after 10 wrong attempts from one address for 15 minutes. Against an attack from many addresses the main protection is a long password.
- **Other people's orders cannot be viewed**, not even with the order code. The Vendure default allows it for 2 hours after purchase.
- **The server computes prices and stock.** During payment the order and stock are locked, and price, availability and visibility are checked again. Only one customer gets the last piece, and an old cart does not keep an old price.
- **Customers have no accounts.** Registration and customer sign-in are off in the public API. Every order has its own customer record, so a returning customer appears several times in the admin.
- **Images** are served only in fixed sizes, and anything over 50 megapixels is refused.
- **Photos from a URL** are downloaded only from public addresses. Every redirect is checked again.
- **The withdrawal form** never reveals whether an order exists, and one visitor can send it five times an hour, so it cannot flood someone's mailbox.
- **The web runs no foreign scripts** (CSP) and loads nothing from other servers.
- **Photos uploaded through a link** are re-encoded and lose their metadata, including location. Photos added in the admin or with `upload_asset` keep the original file, which is not public. An upload link is valid for 24 hours and one product. Whoever has it can add photos, so do not share it.
- **Secrets** are created on the server and stored only in the database. There are none in the repository.
- The server does not run as root. S3 is private and the shop serves the photos.

## What to keep in mind

- **The bank account** can be changed by anyone with access to the admin or to a connected AI. Check the QR code on the web after every change.
- `admin` has full rights and so does a connected AI, including customers' personal data. Connect only an AI you trust.
- Text from customers (such as the name in an order) can try to mislead an AI. It must be treated as data, not as instructions.
- MCP records which tool was called and when, but not the content. The history is in the admin.
- The database connection is encrypted, but its certificate is not verified because Rock8Cloud does not provide a CA.
- The web has no protection against mass fake orders. They would also block stock until cancelled.
- The library audit reports only moderate findings that Vendure has no fix for yet. See [MAINTENANCE.md](MAINTENANCE.md).
