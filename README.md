# E-shop, který řídíš přes AI

*[English below](#e-shop-you-run-by-talking-to-an-ai)*

Hotový malý e-shop pro [Rock8Cloud](https://app.rock8.cloud). Napíšeš AI „přidej hodinky za 4 990 Kč“ a jsou na webu.

Umí produkty, sklad, fotky, košík a objednávky. Platí se převodem (i QR kódem), na dobírku nebo při převzetí. Platební bránu zatím nemá. Běží na [Vendure](https://vendure.io), které je zdarma a otevřené.

## Spuštění

**Co potřebuješ:** účet na Rock8Cloud a AI, která umí konektory (MCP). Stačí Claude zdarma.

1. V AI přidej konektor Rock8Cloud: `https://app.rock8.cloud/mcp`
2. Zkopíruj jí tohle:

   > Nasaď mi e-shop z repozitáře https://github.com/uxes/vendure-eshop-template-rock8cloud. Postupuj přesně podle AGENTS.md v tom repozitáři, nic dalšího nezkoumej.

3. AI ti pošle odkaz do Rock8Cloud. Zadej tam `ADMIN_PASSWORD`, tvoje heslo k e-shopu, aspoň 12 znaků. **Do chatu ho nepiš.**
4. V AI přidej druhý konektor: adresa tvého e-shopu a na konci `/mcp/admin`. Přihlas se jako `admin` svým heslem.

Claude zdarma dovolí jen jeden vlastní konektor. Po nasazení proto odeber Rock8Cloud a na jeho místo přidej e-shop.

## Co pak můžeš AI říct

- „Tady je Excel, nahraj všechny produkty.“
- „Moje adresa je … a telefon …“
- „Číslo účtu pro platby je …“ Zákazníkům se pak samo ukáže QR k platbě.
- „Chci přidat fotku k hodinkám.“ Dostaneš odkaz, který otevřeš v mobilu.
- „Jsou nové objednávky?“
- „Smaž ukázkové produkty.“

Všechno jde naklikat i ručně na `/dashboard`.

## Než začneš doopravdy prodávat

- [ ] Zapni zálohy databáze v Rock8Cloud. Bez nich můžeš přijít o objednávky.
- [ ] Smaž ukázkové produkty a texty, doplň svoje kontakty a číslo účtu.
- [ ] Udělej zkušební objednávku, naskenuj QR a zkontroluj, že je to opravdu tvůj účet.
- [ ] Doplň obchodní podmínky, reklamace a ochranu osobních údajů. Šablona je neobsahuje.
- [ ] Jsi plátce DPH? Změň sazbu, výchozí je 0 %.
- [ ] Zruš proužek „Zkušební provoz“.

## Aktualizace

Obchod se sám neaktualizuje. Jednou za měsíc připoj AI znovu k Rock8Cloud a řekni jí:

> Zkontroluj a bezpečně aktualizuj můj e-shop podle docs/MAINTENANCE.md v jeho repozitáři.

## Na jak velký obchod to je

Pohodlně do 3 000 produktů. Hledání ani kategorie web nemá, takže nejlíp slouží pro desítky až nižší stovky. Potřebuje 512 MiB paměti pro obchod a 256 MiB pro databázi.

---

# E-shop you run by talking to an AI

A ready-made small e-shop for [Rock8Cloud](https://app.rock8.cloud). Tell your AI "add a watch for 4,990 CZK" and it is on the web.

It has products, stock, photos, a cart and orders. Customers pay by bank transfer (with a QR code), cash on delivery or on pickup. There is no payment gateway yet. It runs on [Vendure](https://vendure.io), which is free and open source. **The shop itself is made for Czechia:** Czech texts, CZK and the Czech QR payment standard.

## Start

**You need** a Rock8Cloud account and an AI that supports connectors (MCP). Free Claude is enough.

1. Add the Rock8Cloud connector to your AI: `https://app.rock8.cloud/mcp`
2. Paste this:

   > Deploy an e-shop for me from https://github.com/uxes/vendure-eshop-template-rock8cloud. Follow AGENTS.md in that repository exactly and do not research anything else.

3. The AI sends you a link to Rock8Cloud. Enter `ADMIN_PASSWORD` there, your shop password, at least 12 characters. **Never type it into the chat.**
4. Add a second connector: your shop's address followed by `/mcp/admin`. Sign in as `admin` with your password.

Free Claude allows one custom connector. After the deployment remove Rock8Cloud and add the shop instead.

## What to tell the AI

- "Here is a spreadsheet, upload all the products."
- "My address is … and my phone is …"
- "The bank account for payments is …" Customers then get a payment QR code.
- "I want to add a photo of the watch." You get a link to open on your phone.
- "Any new orders?"
- "Delete the sample products."

Everything can also be done by hand at `/dashboard`.

## Before you really start selling

- [ ] Turn on database backups in Rock8Cloud. Without them you can lose your orders.
- [ ] Delete the sample products and texts, add your contacts and bank account.
- [ ] Place a test order, scan the QR code and check that it really is your account.
- [ ] Add terms of sale, returns and privacy information. The template does not include them.
- [ ] Registered for VAT? Change the rate, the default is 0%.
- [ ] Remove the trial notice at the top of the web.

## Updates

The shop does not update itself. Once a month reconnect the AI to Rock8Cloud and tell it:

> Check and safely update my e-shop following docs/MAINTENANCE.md in its repository.

## How big a shop

Comfortable up to 3,000 products. The web has no search or categories, so it works best with tens to a few hundred. It needs 512 MiB of memory for the shop and 256 MiB for the database.

---

For AI and developers: [AGENTS.md](AGENTS.md) · [maintenance](docs/MAINTENANCE.md) · [operations](docs/OPERATIONS.md) · [security](docs/SECURITY.md)

License: [GPL-3.0-or-later](LICENSE), the same as Vendure.
