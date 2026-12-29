import { Controller, Get, OnApplicationBootstrap, Param, Post, Req, Res } from '@nestjs/common';
import { EventBus, LanguageCode, Logger, PluginCommonModule, ProductEvent, ProductVariantEvent, StockMovementEvent, UserInputError, VendurePlugin } from '@vendure/core';
import type { Request, Response } from 'express';
import path from 'node:path';
import { CatalogService } from './catalog.service';
import { ImportService } from './import.service';
import { MailService } from './mail.service';
import { mcpTools } from './mcp-tools';
import { PhotoService } from './photo.service';
import { shopFields } from './shop-info';
import { Withdrawal, WithdrawalService } from './withdrawal';
import { closeEarly } from './starting';

const MAX_PHOTO = 15 * 1024 * 1024;
export const webDir = path.join(__dirname, '../web');

@Controller()
export class ShopController {
  private receiving = 0;
  private processing: Promise<unknown> = Promise.resolve();
  constructor(private catalog: CatalogService, private photos: PhotoService, private withdrawals: WithdrawalService) {}

  @Post('odstoupeni')
  async withdraw(@Req() req: Request, @Res() res: Response) {
    res.set('Cache-Control', 'no-store');
    try {
      res.json(await this.withdrawals.submit(req.body, req.ip ?? ''));
    } catch (e) {
      const known = e instanceof UserInputError;
      if (!known) Logger.error(`Withdrawal not saved: ${e instanceof Error ? e.stack : e}`, 'Shop');
      res.status(known ? 400 : 500).json({ error: known ? e.message : 'Odstoupení se nepodařilo uložit. Pošlete ho prosím e-mailem na adresu obchodu.' });
    }
  }

  @Get('katalog.json')
  async list(@Res() res: Response) {
    res.set('Cache-Control', 'no-cache').json(await this.catalog.get());
  }

  @Get('nahrat/:token')
  async page(@Param('token') token: string, @Res() res: Response) {
    res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' }).status((await this.photos.resolve(token)) ? 200 : 404).sendFile(path.join(webDir, 'nahrat.html'));
  }
  @Get('nahrat/:token/info')
  async info(@Param('token') token: string, @Res() res: Response) {
    const r = await this.photos.resolve(token);
    res.set('Cache-Control', 'no-store').status(r ? 200 : 404).json(r ? { name: r.product.name } : { error: 'Odkaz už neplatí. Řekněte si AI o nový.' });
  }

  @Post('nahrat/:token')
  async upload(@Param('token') token: string, @Req() req: Request, @Res() res: Response) {
    const fail = (status: number, error: string) => void res.set('Connection', 'close').status(status).json({ error });
    if (!(await this.photos.resolve(token))) return fail(404, 'Odkaz už neplatí. Řekněte si AI o nový.');
    if (this.receiving >= 3) return fail(429, 'Nahrává se víc fotek najednou, zkuste to za chvilku.');
    this.receiving++;
    const timeout = setTimeout(() => req.destroy(), 60_000);
    try {
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const c of req) {
        // The rest of an oversized photo is discarded, so the browser still gets a readable answer.
        if ((size += c.length) > MAX_PHOTO) chunks.length = 0;
        else chunks.push(c);
        if (size > 4 * MAX_PHOTO) return void req.destroy();
      }
      if (size > MAX_PHOTO) return fail(413, 'Fotka je větší než 15 MB.');
      // Processing needs the most memory, so photos wait in a queue and go one by one.
      const job = this.processing.then(() => this.photos.add(token, Buffer.concat(chunks)));
      this.processing = job.catch(() => undefined);
      await job;
      res.json({ ok: true });
    } catch (e) {
      if (e instanceof UserInputError) return fail(400, e.message);
      if (!res.headersSent && !req.destroyed) return fail(500, 'Fotku se nepodařilo uložit, zkuste to znovu.');
    } finally {
      clearTimeout(timeout);
      this.receiving--;
    }
  }
}

const text = (name: string, label: string) => ({ name, type: 'text' as const, nullable: true, label: [{ languageCode: LanguageCode.cs, value: label }] });

@VendurePlugin({
  imports: [PluginCommonModule], controllers: [ShopController],
  providers: [CatalogService, ImportService, PhotoService, MailService, WithdrawalService, ...mcpTools], entities: [Withdrawal], exports: [CatalogService, ImportService],
  compatibility: '^3.8.0',
  configuration: config => {
    config.customFields.Product.push(
      { name: 'author', type: 'string', nullable: true, label: [{ languageCode: LanguageCode.cs, value: 'Autor / značka' }] },
      { name: 'technique', type: 'string', nullable: true, label: [{ languageCode: LanguageCode.cs, value: 'Technika / materiál' }] },
      { name: 'category', type: 'string', nullable: true, label: [{ languageCode: LanguageCode.cs, value: 'Kategorie' }] },
      { name: 'kind', type: 'string', nullable: true, label: [{ languageCode: LanguageCode.cs, value: 'Štítek' }] },
      { name: 'featured', type: 'boolean', defaultValue: false, label: [{ languageCode: LanguageCode.cs, value: 'Na úvodní stránce' }] },
    );
    config.customFields.GlobalSettings.push(...Object.entries(shopFields).map(([k, d]) => text(k, d)));
    return config;
  },
})
export class ShopPlugin implements OnApplicationBootstrap {
  onApplicationBootstrap() { return closeEarly(); }

  constructor(bus: EventBus, catalog: CatalogService) {
    for (const type of [ProductEvent, ProductVariantEvent, StockMovementEvent]) bus.ofType(type as any).subscribe(() => catalog.invalidate());
  }
}
