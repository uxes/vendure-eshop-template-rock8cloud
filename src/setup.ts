import { INestApplicationContext } from '@nestjs/common';
import {
  ChannelService, CountryService, GlobalSettingsService, LanguageCode, Logger, NativeAuthenticationMethod, PasswordCipher, PaymentMethodService, RequestContext, RequestContextService, SettingsStoreService,
  ShippingMethodService, TaxCategoryService, TaxRateService, TransactionalConnection, User, ZoneService,
} from '@vendure/core';
import fs from 'node:fs';
import path from 'node:path';
import { CatalogService } from './catalog.service';
import { adminPassword, adminUser } from './env';
import { ImportService, Row } from './import.service';

interface Seed { shop: Record<string, string>; deliveryPriceCzk: number; codFeeCzk: number; products: Array<Row & { title?: string }> }
const cs = LanguageCode.cs;
const readSeed = (): Seed => JSON.parse(fs.readFileSync(path.join(__dirname, 'seed.json'), 'utf8'));

function addShipping(app: INestApplicationContext, ctx: RequestContext, code: string, name: string, priceCzk: number) {
  return app.get(ShippingMethodService).create(ctx, {
    code, fulfillmentHandler: 'manual-fulfillment',
    checker: { code: 'default-shipping-eligibility-checker', arguments: [{ name: 'orderMinimum', value: '0' }] },
    calculator: { code: 'default-shipping-calculator', arguments: [{ name: 'rate', value: String(Math.round(priceCzk * 100)) }, { name: 'includesTax', value: 'auto' }, { name: 'taxRate', value: '0' }] },
    translations: [{ languageCode: cs, name, description: '' }],
  });
}


/** First start: Czechia, CZK, shipping, payment, texts and sample products. All in one transaction and only once. */
export async function firstRun(app: INestApplicationContext) {
  const connection = app.get(TransactionalConnection), catalog = app.get(CatalogService);
  const outer = await catalog.adminCtx();
  await connection.withTransaction(outer, async ctx => {
    const em = connection.getRepository(ctx, User).manager;
    await em.query('select pg_advisory_xact_lock(827341)');
    const done = await em.query(`insert into app_secret values('setup_done','1') on conflict do nothing returning key`);
    if (!done.length) return;
    const seed = readSeed();

    const country = await app.get(CountryService).create(ctx, { code: 'CZ', enabled: true, translations: [{ languageCode: cs, name: 'Česko' }] });
    const zone = await app.get(ZoneService).create(ctx, { name: 'Česko', memberIds: [country.id] });
    const category = await app.get(TaxCategoryService).create(ctx, { name: 'Základní', isDefault: true });
    // Prices are entered as final. A rate of 0 fits a seller not registered for VAT; others change it in the admin.
    await app.get(TaxRateService).create(ctx, { name: 'Neplátce DPH', enabled: true, value: 0, categoryId: category.id, zoneId: zone.id });
    const channel = await app.get(ChannelService).update(ctx, {
      id: ctx.channelId, defaultCurrencyCode: 'CZK' as any, availableCurrencyCodes: ['CZK' as any], defaultLanguageCode: cs, availableLanguageCodes: [cs],
      pricesIncludeTax: true, defaultTaxZoneId: zone.id, defaultShippingZoneId: zone.id, trackInventory: true,
    } as any);
    if ('errorCode' in channel) throw new Error(JSON.stringify(channel));
    await app.get(GlobalSettingsService).updateSettings(ctx, { availableLanguages: [cs], trackInventory: true, customFields: seed.shop });
    for (const [code, name, price] of [['odber', 'Osobní odběr', 0], ['doruceni', 'Doručení po Česku', seed.deliveryPriceCzk]] as const) {
      await addShipping(app, ctx, code, name, price);
    }
    for (const [code, name] of [['prevod', 'Bankovním převodem'], ['pri-prevzeti', 'Při převzetí']]) {
      await app.get(PaymentMethodService).create(ctx, { code, enabled: true, handler: { code: 'offline', arguments: [] }, translations: [{ languageCode: cs, name, description: '' }] });
    }
  });
  // Cash on delivery was added later, so it is also added to shops that already run.
  await connection.withTransaction(await catalog.adminCtx(), async ctx => {
    const em = connection.getRepository(ctx, User).manager;
    await em.query('select pg_advisory_xact_lock(827341)');
    const done = await em.query(`insert into app_secret values('cod_done','1') on conflict do nothing returning key`);
    if (!done.length) return;
    const rate = (await app.get(ShippingMethodService).findAll(ctx)).items.find(m => m.code === 'doruceni')?.calculator.args.find(a => a.name === 'rate')?.value;
    const seed = readSeed();
    await addShipping(app, ctx, 'dobirka', 'Doručení na dobírku', (rate ? Number(rate) / 100 : seed.deliveryPriceCzk) + seed.codFeeCzk);
  });
  await connection.withTransaction(await catalog.adminCtx(), async ctx => {
    const em = connection.getRepository(ctx, User).manager;
    await em.query('select pg_advisory_xact_lock(827341)');
    const done = await em.query(`insert into app_secret values('seed_done','1') on conflict do nothing returning key`);
    if (!done.length || process.env.SEED_PRODUCTS === 'false') return;
    const seed = readSeed();
    await app.get(ImportService).run(ctx, [...seed.products].reverse(), { updateExisting: false, dryRun: false });
    Logger.info(`Sample products: ${seed.products.length}`, 'Setup');
  });
}

/** ADMIN_PASSWORD always wins. When it is missing a random one is set, so nobody can sign in. */
export async function syncAdminPassword(app: INestApplicationContext, fallback: string) {
  if (!adminPassword) Logger.warn('ADMIN_PASSWORD is missing or shorter than 12 characters. Nobody can sign in to the admin or MCP.', 'Setup');
  const password = adminPassword ?? fallback;
  const connection = app.get(TransactionalConnection), cipher = app.get(PasswordCipher);
  const user = await connection.rawConnection.getRepository(User).findOneOrFail({ where: { identifier: adminUser }, relations: { authenticationMethods: true } });
  const native = user.authenticationMethods.find((m): m is NativeAuthenticationMethod => m instanceof NativeAuthenticationMethod)!;
  const repo = connection.rawConnection.getRepository(NativeAuthenticationMethod);
  const { passwordHash } = await repo.findOneOrFail({ where: { id: native.id }, select: { id: true, passwordHash: true } as any });
  if (await cipher.check(password, passwordHash)) return;
  await repo.update(native.id, { passwordHash: await cipher.hash(password) });
  await connection.rawConnection.query('delete from session where "userId" = $1', [user.id]);
  await connection.rawConnection.query('update mcp_oauth_grant set "revokedAt" = now() where "revokedAt" is null');
  Logger.info('Owner password changed, all sessions were ended.', 'Setup');
}

/** The admin starts in English and has no build option for it, so Czech is stored as the owner's own setting. A later choice is kept. */
export async function presetAdminLanguage(app: INestApplicationContext) {
  const user = await app.get(TransactionalConnection).rawConnection.getRepository(User).findOneOrFail({ where: { identifier: adminUser }, relations: { roles: { channels: true } } });
  const ctx = await app.get(RequestContextService).create({ apiType: 'admin', user });
  const store = app.get(SettingsStoreService), key = 'vendure.dashboard.userSettings';
  if (!(await store.get(key, ctx))) await store.set(key, { displayLanguage: 'cs', displayLocale: 'CZ', contentLanguage: 'cs' }, ctx);
}
