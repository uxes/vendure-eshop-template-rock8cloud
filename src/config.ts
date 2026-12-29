import { AssetServerPlugin, configureS3AssetStorage, PresetOnlyStrategy } from '@vendure/asset-server-plugin';
import { DefaultJobQueuePlugin, DefaultLogger, DefaultSchedulerPlugin, DefaultSearchPlugin, LanguageCode, LogLevel, OrderCodeStrategy, VendureConfig } from '@vendure/core';
import { DashboardPlugin } from '@vendure/dashboard/plugin';
import { HardenPlugin } from '@vendure/harden-plugin';
import { McpPlugin } from '@vendure/mcp-plugin';
import express, { NextFunction, Request, Response } from 'express';
import { randomInt } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { SafeDownload } from './download';
import * as env from './env';
import { offlinePayment } from './payment';
import type { Secrets } from './secrets';
import { LimitedLogin, LockedActiveOrder, orderProcess, OwnOrdersOnly, SafePreview, SeparateGuests, shopApiRule } from './security';
import { ShopPlugin, webDir } from './shop.plugin';

/** Ten digits: usable as a Czech payment reference and not guessable in sequence. */
class NumericOrderCode implements OrderCodeStrategy {
  generate() { return String(randomInt(1, 10)) + String(randomInt(0, 1e9)).padStart(9, '0'); }
}

function securityHeaders(req: Request, res: Response, next: NextFunction) {
  res.removeHeader('X-Powered-By');
  res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'DENY' });
  if (env.isHttps) res.set('Strict-Transport-Security', 'max-age=31536000');
  if (!/^\/(dashboard|admin-api|shop-api|mcp|oauth|assets|\.well-known)(\/|$)/.test(req.path)) {
    res.set('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob:; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'");
  }
  next();
}

/**
 * Only previews are public, and only the preset parameter is honoured. Other parameters (format, quality, no
 * cache) and nested cache paths could overload the server or fill the storage. Originals may contain metadata.
 */
function onlyPreviews(req: Request, res: Response, next: NextFunction) {
  let p = '';
  try { p = decodeURIComponent(req.path); } catch { /* an invalid URL ends as 404 */ }
  if (!/^\/preview\/[^/\\]+\/[^/\\]+$/.test(p) || p.includes('..')) return void res.status(404).end();
  const preset = req.query.preset;
  req.url = req.path + (typeof preset === 'string' ? '?preset=' + encodeURIComponent(preset) : '');
  next();
}

export function buildConfig(secrets: Secrets): VendureConfig {
  const s3 = env.s3();
  return {
    defaultLanguageCode: LanguageCode.cs,
    logger: new DefaultLogger({ level: LogLevel.Info, timestamp: false }),
    apiOptions: {
      port: env.port, hostname: '0.0.0.0', adminApiPath: 'admin-api', shopApiPath: 'shop-api', cors: false, csrfPrevention: true, introspection: false,
      trustProxy: 'loopback, linklocal, uniquelocal', // the visitor's address comes from the last non-private proxy
      shopApiValidationRules: [shopApiRule],
      middleware: [
        { route: '/', handler: securityHeaders, beforeListen: true },
        { route: '/assets', handler: onlyPreviews, beforeListen: true },
        { route: '/mcp', handler: express.json({ limit: '1mb' }), beforeListen: true }, // a spreadsheet import does not fit the default 100 kB
        { route: '/', handler: express.static(webDir, { index: 'index.html', maxAge: 0, extensions: [] }) },
      ],
    },
    authOptions: {
      tokenMethod: ['cookie', 'bearer'], requireVerification: true, sessionDuration: '30d',
      adminAuthenticationStrategy: [new LimitedLogin()], shopAuthenticationStrategy: [new LimitedLogin()],
      cookieOptions: { secret: secrets.cookie, httpOnly: true, sameSite: 'lax', secure: env.isHttps },
      superadminCredentials: { identifier: env.adminUser, password: env.adminPassword ?? secrets.admin },
    },
    dbConnectionOptions: {
      type: 'postgres', ...env.db, synchronize: false, logging: false, extra: { max: 5 },
      migrations: [path.join(__dirname, 'migrations/*.js')],
    },
    orderOptions: { orderCodeStrategy: new NumericOrderCode(), orderByCodeAccessStrategy: new OwnOrdersOnly(),
      activeOrderStrategy: new LockedActiveOrder(), guestCheckoutStrategy: new SeparateGuests(), process: orderProcess },
    paymentOptions: { paymentMethodHandlers: [offlinePayment] },
    assetOptions: { uploadMaxFileSize: 15 * 1024 * 1024, permittedFileTypes: ['image/jpeg', 'image/png', 'image/webp'] },
    importExportOptions: { assetImportStrategy: new SafeDownload() },
    customFields: { Product: [], GlobalSettings: [] },
    plugins: [
      ShopPlugin,
      HardenPlugin.init({ apiMode: 'prod', maxQueryComplexity: 5000 }),
      AssetServerPlugin.init({
        route: 'assets', assetUploadDir: s3 ? path.join(tmpdir(), 'eshop') : path.join(__dirname, '../data/assets'), cacheHeader: { maxAge: 31536000, restriction: 'public' },
        previewStrategy: new SafePreview(),
        // Fixed sizes only. Free dimensions in the URL would let a single link crash the server.
        imageTransformStrategy: new PresetOnlyStrategy({ defaultPreset: 'large' }),
        presets: [{ name: 'karta', width: 700, height: 875, mode: 'crop' }, { name: 'detail', width: 1400, height: 1750, mode: 'resize' }, { name: 'tiny', width: 50, height: 50, mode: 'crop' }, { name: 'thumb', width: 150, height: 150, mode: 'crop' }, { name: 'small', width: 300, height: 300, mode: 'resize' }, { name: 'medium', width: 500, height: 500, mode: 'resize' }, { name: 'large', width: 800, height: 800, mode: 'resize' }],
        ...(s3 ? { storageStrategyFactory: configureS3AssetStorage({ bucket: s3.bucket, credentials: s3.credentials, nativeS3Configuration: { endpoint: s3.endpoint, region: s3.region, forcePathStyle: s3.forcePathStyle, requestChecksumCalculation: 'WHEN_REQUIRED', responseChecksumValidation: 'WHEN_REQUIRED' } }) } : {}),
      }),
      // Retry after 1, 2, 4… minutes, at most hourly, so a mail server outage does not lose order e-mails.
      DefaultJobQueuePlugin.init({ useDatabaseForBuffer: true, pollInterval: 2000, backoffStrategy: (_queue, attempts) => Math.min(60_000 * 2 ** (attempts - 1), 3_600_000) }), DefaultSchedulerPlugin.init(), DefaultSearchPlugin.init({ bufferUpdates: false }),
      McpPlugin.init({
        toolExposure: 'direct', shopAccess: 'disabled',
        dnsRebinding: { allowedHosts: [new URL(env.publicUrl).hostname], allowedOrigins: [new URL(env.publicUrl).hostname, 'claude.ai', 'claude.com', 'chatgpt.com'] }, oauth: { tokenSecret: secrets.mcp, issuer: env.publicUrl },
        rateLimits: { perTool: { create_product: { rpm: 60 }, import_products: { rpm: 20 } } },
      }),
      DashboardPlugin.init({ route: 'dashboard', appDir: path.join(__dirname, 'dashboard') }),
    ],
  };
}
