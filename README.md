# E-shop ovládaný přes AI

*[English version](#an-e-shop-run-through-ai)*

Malý český e-shop pro [Rock8Cloud](https://app.rock8.cloud). Stačí napsat AI „přidej hodinky za 4 990 Kč“ a zboží je na webu.

![Katalog s kategoriemi](docs/img/katalog.jpg)

- Produkty s fotkami, variantami, kategoriemi a hledáním
- Hlídání skladu, takže se poslední kus neprodá dvakrát
- Platba převodem, QR kódem, na dobírku nebo při převzetí
- Obchodní podmínky, ochrana osobních údajů a formulář pro odstoupení od smlouvy
- Administrace v češtině

Základem je [Vendure](https://vendure.io), otevřený software, který je zdarma. Platba kartou zatím chybí.

| Detail produktu | Administrace |
|---|---|
| ![Detail produktu](docs/img/produkt.jpg) | ![Administrace](docs/img/administrace.jpg) |

## Spuštění

Potřebný je účet na Rock8Cloud a AI, která podporuje konektory (MCP) a umí spouštět příkazy, například Claude. S bezplatnou verzí Claude zatím postup není vyzkoušený.

1. Připojte k AI konektor Rock8Cloud: `https://app.rock8.cloud/mcp`
2. Napište jí:

   > Nasaď mi e-shop podle https://github.com/uxes/vendure-eshop-template-rock8cloud

3. AI pošle odkaz, kde se nastavuje heslo do administrace. **Do chatu heslo nepatří.**
4. Připojte k AI hotový e-shop. Adresu konektoru AI pošle, uživatelské jméno je `admin`.
5. Napište: „Připrav obchod k prodeji.“ AI se zeptá na název, kontakty a číslo účtu a nahradí ukázkový obsah.

Bezplatný Claude dovoluje jen jeden vlastní konektor. Ve čtvrtém kroku proto e-shop nahradí Rock8Cloud.

## Běžný provoz

Několik příkladů, co jde AI napsat:

- „Tady je Excel, nahraj všechny produkty.“
- „Chci přidat fotku k hodinkám.“ AI pošle odkaz pro nahrání z mobilu.
- „Jsou nové objednávky?“
- „Zdraž dopravu na 120 Kč.“

Totéž jde naklikat v administraci na adrese `/dashboard`.

## Před zahájením prodeje

- **Obchodní podmínky** jsou v šabloně jako návrh. Doplní se do nich údaje prodávajícího a měl by je zkontrolovat právník.
- **E-mailová schránka** je nutná, protože zákon vyžaduje potvrdit objednávku i odstoupení od smlouvy. S nastavením pomůže AI.
- **Zálohy** e-shop sám nevytváří.

---

# An e-shop run through AI

A small e-shop for [Rock8Cloud](https://app.rock8.cloud). Tell your AI "add this watch to the shop" and it is on the web.

> **Czech only for now.** Texts, currency, payment QR code and legal pages are made for shops in Czechia.

- Products with photos, variants, categories and search
- Stock control that never sells the last piece twice
- Bank transfer, QR code, cash on delivery or payment on pickup
- Terms of sale, privacy information and a contract withdrawal form
- An admin for those who prefer clicking

It is built on [Vendure](https://vendure.io), which is free and open source. Card payments are not included yet.

## Getting started

You need a Rock8Cloud account and an AI that supports connectors (MCP) and can run commands, such as Claude. The steps have not been tried with free Claude yet.

1. Connect your AI to Rock8Cloud: `https://app.rock8.cloud/mcp`
2. Tell it:

   > Deploy an e-shop for me from https://github.com/uxes/vendure-eshop-template-rock8cloud

3. The AI sends a link for setting the admin password. **Keep the password out of the chat.**
4. Connect the AI to the finished shop. It gives you the connector address, the user name is `admin`.
5. Say "Get the shop ready to sell." The AI asks for the name, contacts and bank account, and replaces the sample content.

Free Claude allows one custom connector, so in step 4 the shop replaces Rock8Cloud.

## Before selling

- **The terms of sale** are a draft for Czech law. Fill in the seller and have a lawyer check them.
- **A mailbox** is required: the law asks for a confirmation of every order and withdrawal. The AI helps set it up.
- **Backups** are not made by the shop.

---

For AI and developers: [AGENTS.md](AGENTS.md) · [maintenance](docs/MAINTENANCE.md) · [operations](docs/OPERATIONS.md) · [security](docs/SECURITY.md)

License: [GPL-3.0-or-later](LICENSE), the same as Vendure. The paintings in the screenshots are in the public domain (George Inness, Wassily Kandinsky, Egon Schiele).
