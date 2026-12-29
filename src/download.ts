import { AssetImportStrategy, UserInputError } from '@vendure/core';
import { assertPublicUrl } from '@vendure/core/dist/config/asset-import-strategy/assert-public-url';
import http from 'node:http';
import https from 'node:https';
import { Readable } from 'node:stream';
import { publicUrl } from './env';

const MAX_REDIRECTS = 3;

/**
 * Downloads photos from a URL. Unlike the Vendure default it identifies itself (Wikimedia and others require it)
 * and follows redirects. Every hop is checked again not to lead to an internal network, and connects to the verified IP.
 */
export class SafeDownload implements AssetImportStrategy {
  async getStreamFromPath(address: string): Promise<Readable> {
    let next = address;
    for (let i = 0; i <= MAX_REDIRECTS; i++) {
      if (!/^https?:\/\//i.test(next)) throw new UserInputError('Photos can only be downloaded from http or https URLs.');
      const { url, pinned } = await assertPublicUrl(next);
      const res = await this.get(url, pinned);
      const code = res.statusCode ?? 0;
      if (code === 200) return res;
      res.destroy();
      if (![301, 302, 303, 307, 308].includes(code) || !res.headers.location) throw new UserInputError(`${url.hostname} did not return the photo (status ${code}). Try another URL.`);
      next = new URL(res.headers.location, url).toString();
    }
    throw new UserInputError('The URL redirects too many times.');
  }

  private get(url: URL, pinned: { address: string; family: 4 | 6 } | null) {
    return new Promise<http.IncomingMessage>((resolve, reject) => {
      const secure = url.protocol === 'https:';
      const req = (secure ? https : http).get({
        host: pinned?.address ?? url.hostname, family: pinned?.family, port: url.port || (secure ? 443 : 80), path: url.pathname + url.search,
        ...(secure ? { servername: url.hostname } : {}), timeout: 10_000,
        headers: { Host: url.host, 'User-Agent': `EshopVendure/1.0 (+${publicUrl})`, Accept: 'image/jpeg,image/png,image/webp' },
      }, resolve);
      const stop = setTimeout(() => req.destroy(new Error('timeout')), 60_000);
      req.once('close', () => clearTimeout(stop));
      req.once('timeout', () => req.destroy(new Error('timeout')));
      req.once('error', () => reject(new UserInputError(`${url.hostname} does not respond.`)));
    });
  }
}
