/** Shop texts and contacts. They live in Vendure settings, so both the admin and AI can change them. All are public. The labels are Czech because the owner sees them in the admin. */
export const shopFields = {
  shopName: 'Název obchodu', tagline: 'Drobný text nad hlavním nadpisem', heroTitle: 'Hlavní nadpis (*hvězdičky* = kurzíva)',
  heroText: 'Text pod hlavním nadpisem', featuredTitle: 'Nadpis výběru na úvodní stránce', introTitle: 'Nadpis představení na úvodní stránce',
  introText: 'Text představení', catalogTitle: 'Nadpis katalogu', catalogText: 'Text katalogu', aboutTitle: 'Nadpis stránky O nás',
  aboutLead: 'Úvod stránky O nás', aboutText: 'Text stránky O nás', address: 'Adresa', hours: 'Otevírací doba', phone: 'Telefon',
  email: 'E-mail, na který chodí i objednávky', bankAccount: 'Číslo účtu pro platbu převodem', seller: 'Prodávající: jméno nebo firma, sídlo, IČO a zápis v rejstříku',
  termsText: 'Obchodní podmínky (nevyplněné = návrh ze šablony)', privacyText: 'Ochrana osobních údajů (nevyplněné = návrh ze šablony)', notice: 'Oznámení v proužku nahoře (prázdné = skrýt)',
} as const;
export type ShopInfo = Record<keyof typeof shopFields, string>;
