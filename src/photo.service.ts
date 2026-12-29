import { Injectable } from '@nestjs/common';
import { AssetService, ID, Product, ProductService, TransactionalConnection, UserInputError } from '@vendure/core';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { Readable } from 'node:stream';
import sharp from 'sharp';
import { CatalogService } from './catalog.service';
import { publicUrl } from './env';
import { slugify } from './import.service';

export const runtime = { uploadSecret: '' };
const DAY = 24 * 3600;

/** Photo upload link for a phone: signed, for one product, valid for 24 hours. */
@Injectable()
export class PhotoService {
  constructor(private assets: AssetService, private products: ProductService, private catalog: CatalogService, private connection: TransactionalConnection) {}

  private sign(body: string) { return createHmac('sha256', runtime.uploadSecret).update('foto:' + body).digest('base64url'); }

  link(productId: ID) {
    const body = `${productId}.${Math.floor(Date.now() / 1000) + DAY}`;
    return `${publicUrl}/nahrat/${body}.${this.sign(body)}`;
  }

  async resolve(token: string) {
    const [id, exp, sig] = token.split('.');
    const want = Buffer.from(this.sign(`${id}.${exp}`)), got = Buffer.from(sig ?? '');
    if (want.length !== got.length || !timingSafeEqual(want, got) || Number(exp) < Date.now() / 1000) return undefined;
    const ctx = await this.catalog.adminCtx();
    const product = await this.products.findOne(ctx, id, ['translations', 'assets', 'featuredAsset']);
    return product ? { ctx, product } : undefined;
  }

  async add(token: string, raw: Buffer) {
    const r = await this.resolve(token);
    if (!r) throw new UserInputError('Odkaz už neplatí. Řekněte si AI o nový.');
    let jpeg: Buffer;
    try {
      const img = sharp(raw, { limitInputPixels: 50_000_000 });
      if (!['jpeg', 'png', 'webp'].includes((await img.metadata()).format ?? '')) throw new Error('format');
      // Re-encoding rotates the photo correctly, shrinks it and drops metadata including location.
      jpeg = await img.rotate().resize(2000, 2000, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 84 }).toBuffer();
    } catch {
      throw new UserInputError('Tohle nejde otevřít jako fotka. Zkuste JPG nebo PNG.');
    }
    await this.connection.withTransaction(r.ctx, async ctx => {
      // Lock, so two photos uploaded at once do not overwrite each other.
      await this.connection.getRepository(ctx, Product).createQueryBuilder('p').where('p.id = :id', { id: r.product.id }).setLock('pessimistic_write').getOne();
      const fresh = (await this.products.findOne(ctx, r.product.id, ['assets', 'featuredAsset']))!;
      if (fresh.assets.length >= 20) throw new UserInputError('Produkt už má 20 fotek, víc jich nejde přidat.');
      const asset = await this.assets.createFromFileStream(Readable.from(jpeg), `${slugify(r.product.name)}.jpg`, ctx);
      if (!('id' in asset)) throw new UserInputError('Fotku se nepodařilo uložit.');
      const ids = [...fresh.assets].sort((a, b) => a.position - b.position).map(a => a.assetId);
      await this.products.update(ctx, { id: r.product.id, assetIds: [...ids, asset.id], ...(fresh.featuredAsset ? {} : { featuredAssetId: asset.id }) });
    });
    this.catalog.invalidate();
  }
}
