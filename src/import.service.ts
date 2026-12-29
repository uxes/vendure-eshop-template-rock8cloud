import { Injectable } from '@nestjs/common';
import {
  ConfigService, ID, Product, ProductOptionGroupService, ProductOptionService, ProductService, ProductVariant, ProductVariantService,
  RequestContext, StockLevel, StockLocationService, TransactionalConnection, UserInputError,
} from '@vendure/core';
import { IsNull } from 'typeorm';
import { CatalogService } from './catalog.service';

export interface Row {
  name: string; description?: string; author?: string; technique?: string; category?: string; kind?: string; featured?: boolean;
  price_czk?: number; stock?: number; variants?: Array<{ label: string; price_czk: number; stock?: number }>; asset_ids?: Array<string | number>;
}

const accents = /[\u0300-\u036f]/g;
export const slugify = (s: string) => s.normalize('NFD').replace(accents, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'produkt';

@Injectable()
export class ImportService {
  constructor(
    private connection: TransactionalConnection, private products: ProductService, private variants: ProductVariantService,
    private groups: ProductOptionGroupService, private options: ProductOptionService, private locations: StockLocationService,
    private config: ConfigService, private catalog: CatalogService,
  ) {}

  /** Runs in the caller's transaction: an error in one row cancels the whole import. */
  async run(ctx: RequestContext, rows: Row[], opts: { updateExisting: boolean; dryRun: boolean }) {
    const problems: string[] = [];
    const seen = new Set<string>();
    rows.forEach((r, i) => {
      const at = `Row ${i + 1} (${r.name}): `;
      const key = r.name.trim().toLowerCase();
      if (seen.has(key)) problems.push(at + 'the name is in the list twice.');
      seen.add(key);
      if (!r.variants?.length && r.price_czk === undefined) problems.push(at + 'the price is missing.');
      if (r.variants?.length && r.price_czk !== undefined) problems.push(at + 'give either a price or variants, not both.');
      if (new Set(r.variants?.map(v => v.label.trim().toLowerCase())).size !== (r.variants?.length ?? 0)) problems.push(at + 'two variants have the same label.');
    });
    if (problems.length) throw new UserInputError('Nothing was saved. ' + problems.slice(0, 20).join(' '));

    const result = { dry_run: opts.dryRun, created: [] as object[], updated: [] as object[], skipped_existing: [] as string[] };
    const location = await this.locations.defaultStockLocation(ctx);
    for (const row of rows) {
      const name = row.name.trim();
      const found = await this.connection.getRepository(ctx, Product).createQueryBuilder('p').innerJoin('p.translations', 't')
        .where('p.deletedAt is null and lower(t.name) = lower(:name)', { name }).orderBy('p.id').getOne();
      if (found && !opts.updateExisting) { result.skipped_existing.push(name); continue; }
      if (opts.dryRun) { (found ? result.updated : result.created).push({ name }); continue; }
      const id = found ? await this.update(ctx, found.id, row, location.id) : await this.create(ctx, row, location.id);
      (found ? result.updated : result.created).push({ product_id: id, name });
    }
    this.catalog.invalidate();
    return result;
  }

  private base(row: Row) {
    const customFields = Object.fromEntries(Object.entries({ author: row.author, technique: row.technique, category: row.category, kind: row.kind, featured: row.featured }).filter(([, v]) => v !== undefined));
    return { customFields, ...(row.asset_ids?.length ? { assetIds: row.asset_ids, featuredAssetId: row.asset_ids[0] } : {}) };
  }
  private rowVariants(row: Row) {
    return row.variants?.length ? row.variants.map(v => ({ ...v, label: v.label.trim() })) : [{ label: '', price_czk: row.price_czk!, stock: row.stock }];
  }

  private async create(ctx: RequestContext, row: Row, locationId: ID) {
    const languageCode = this.config.defaultLanguageCode, name = row.name.trim();
    const p = await this.products.create(ctx, { enabled: true, ...this.base(row), translations: [{ languageCode, name, slug: slugify(name), description: row.description ?? '' }] });
    let groupId: ID | undefined;
    if (row.variants?.length) {
      groupId = (await this.groups.create(ctx, { code: `rozmer-${p.id}`, translations: [{ languageCode, name: 'Rozměr' }] })).id;
      await this.products.addOptionGroupToProduct(ctx, p.id, groupId);
    }
    for (const v of this.rowVariants(row)) await this.addVariant(ctx, p.id, name, v, locationId, groupId);
    return p.id;
  }

  private async addVariant(ctx: RequestContext, productId: ID, name: string, v: { label: string; price_czk: number; stock?: number }, locationId: ID, groupId?: ID) {
    const languageCode = this.config.defaultLanguageCode;
    const optionIds = groupId ? [(await this.options.create(ctx, groupId, { code: slugify(v.label), translations: [{ languageCode, name: v.label }] })).id] : [];
    await this.variants.create(ctx, [{
      productId, optionIds, sku: `P${productId}${v.label ? '-' + slugify(v.label) : ''}`, price: Math.round(v.price_czk * 100), trackInventory: 'TRUE' as any,
      stockLevels: [{ stockLocationId: locationId, stockOnHand: v.stock ?? 1 }],
      translations: [{ languageCode, name: v.label ? `${name}, ${v.label}` : name }],
    }]);
  }

  private async update(ctx: RequestContext, id: ID, row: Row, locationId: ID) {
    const languageCode = this.config.defaultLanguageCode, name = row.name.trim();
    await this.products.update(ctx, { id, ...this.base(row), ...(row.description !== undefined ? { translations: [{ languageCode, description: row.description }] } : {}) });
    const current = await this.connection.getRepository(ctx, ProductVariant).find({ where: { productId: id, deletedAt: IsNull() }, relations: { options: { translations: true, group: true } } as any });
    for (const v of this.rowVariants(row)) {
      const match = v.label ? current.find(c => c.options.some(o => o.translations.some(t => t.name.toLowerCase() === v.label.toLowerCase()))) : current.length === 1 ? current[0] : undefined;
      if (!match) {
        const groupId = current[0]?.options[0]?.groupId;
        if (!v.label || !groupId) throw new UserInputError(`"${name}" has different variants than the import. Nothing was saved.`);
        await this.addVariant(ctx, id, name, v, locationId, groupId);
        continue;
      }
      // "stock" means pieces free for sale, so pieces reserved by orders are added.
      const levels = v.stock === undefined ? [] : await this.connection.getRepository(ctx, StockLevel).find({ where: { productVariantId: match.id, stockLocationId: locationId } });
      await this.variants.update(ctx, [{
        id: match.id, price: Math.round(v.price_czk * 100),
        ...(v.stock === undefined ? {} : { stockLevels: [{ stockLocationId: locationId, stockOnHand: v.stock + (levels[0]?.stockAllocated ?? 0) }] }),
      }]);
    }
    return id;
  }
}
