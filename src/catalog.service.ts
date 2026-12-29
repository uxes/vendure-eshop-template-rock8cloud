import { Injectable } from '@nestjs/common';
import { GlobalSettingsService, Product, RequestContext, RequestContextService, ShippingMethodService, StockLevel, TransactionalConnection } from '@vendure/core';
import { toIban } from './bank';
import { publicUrl } from './env';
import { fillLegal, privacy, terms } from './legal';
import { shopFields, ShopInfo } from './shop-info';

const TTL_MS = 5000;

/** Public catalogue. Kept in memory for a few seconds so visitors do not load the database. */
@Injectable()
export class CatalogService {
  private cached?: { at: number; data: Promise<unknown> };
  constructor(
    private connection: TransactionalConnection, private ctxs: RequestContextService,
    private settings: GlobalSettingsService, private shipping: ShippingMethodService,
  ) {}

  adminCtx() { return this.ctxs.create({ apiType: 'admin' }); }

  async info(ctx: RequestContext): Promise<ShopInfo> {
    const cf = ((await this.settings.getSettings(ctx)).customFields ?? {}) as Record<string, string | null>;
    return Object.fromEntries(Object.keys(shopFields).map(k => [k, cf[k] ?? ''])) as ShopInfo;
  }

  /** Terms and privacy text as shown to customers. Never edited means the template's draft, saved as empty means hidden. */
  async legal(ctx: RequestContext) {
    const cf = ((await this.settings.getSettings(ctx)).customFields ?? {}) as Record<string, string | null>, shop = await this.info(ctx);
    return { terms: fillLegal(cf.termsText ?? terms, shop, publicUrl), privacy: fillLegal(cf.privacyText ?? privacy, shop, publicUrl) };
  }

  /** Cash on delivery is its own shipping method, priced as delivery plus the fee. Without it the fee is null. */
  async prices(ctx: RequestContext) {
    const { items } = await this.shipping.findAll(ctx);
    const rate = (code: string) => { const m = items.find(x => x.code === code); return m && Number(m.calculator.args.find(a => a.name === 'rate')?.value ?? 0) / 100; };
    const deliveryPriceCzk = rate('doruceni') ?? 0, cod = rate('dobirka');
    return { deliveryPriceCzk, codFeeCzk: cod === undefined ? null : Math.round((cod - deliveryPriceCzk) * 100) / 100 };
  }

  get() {
    if (!this.cached || Date.now() - this.cached.at > TTL_MS) {
      const data = this.load();
      this.cached = { at: Date.now(), data };
      data.catch(() => (this.cached = undefined));
    }
    return this.cached.data;
  }
  invalidate() { this.cached = undefined; }

  private async load() {
    const ctx = await this.adminCtx();
    const products = await this.connection.getRepository(ctx, Product).createQueryBuilder('p')
      .innerJoinAndSelect('p.translations', 't')
      .leftJoinAndSelect('p.featuredAsset', 'fa')
      .leftJoinAndSelect('p.assets', 'pa').leftJoinAndSelect('pa.asset', 'a')
      .innerJoinAndSelect('p.variants', 'v', 'v.deletedAt is null and v.enabled = true')
      .innerJoinAndSelect('v.translations', 'vt').innerJoinAndSelect('v.productVariantPrices', 'price')
      .leftJoinAndSelect('v.options', 'o', 'o.deletedAt is null').leftJoinAndSelect('o.translations', 'ot')
      .where('p.deletedAt is null and p.enabled = true').orderBy('p.id', 'DESC').getMany();
    const free = new Map<string, number>();
    for (const s of await this.connection.getRepository(ctx, StockLevel).find()) {
      const k = String(s.productVariantId);
      free.set(k, (free.get(k) ?? 0) + s.stockOnHand - s.stockAllocated);
    }
    const url = (preview: string) => '/assets/' + preview.replace(/\\/g, '/').replace(/^\/+/, '');
    const { deliveryPriceCzk, codFeeCzk } = await this.prices(ctx), shop = await this.info(ctx);
    const { termsText: _t, privacyText: _p, ...publicShop } = shop;
    return {
      shop: publicShop, legal: await this.legal(ctx), iban: toIban(shop.bankAccount) ?? null, deliveryPriceCzk, codFeeCzk,
      products: products.map(p => {
        const t = p.translations[0], cf = p.customFields as any;
        const assets = [...(p.assets ?? [])].sort((a, b) => a.position - b.position).map(a => a.asset).filter(Boolean);
        if (p.featuredAsset) assets.sort((a, b) => Number(b.id === p.featuredAsset.id) - Number(a.id === p.featuredAsset.id));
        return {
          id: String(p.id), slug: t.slug, name: t.name, description: t.description, author: cf.author ?? '', technique: cf.technique ?? '',
          category: (cf.category ?? '').trim(), kind: cf.kind ?? '', featured: !!cf.featured, photos: assets.map(a => url(a.preview)),
          variants: p.variants.map(v => ({
            id: String(v.id), label: v.options.map(o => o.translations[0]?.name).join(' / '),
            price: (v.productVariantPrices[0]?.price ?? 0) / 100,
            available: String(v.trackInventory) === 'FALSE' ? 10 : Math.min(10, Math.max(0, free.get(String(v.id)) ?? 0)), // the exact stock is never shown on the web
          })).sort((a, b) => a.price - b.price || Number(a.id) - Number(b.id)),
        };
      }),
    };
  }
}
