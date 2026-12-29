const e = process.env;
export const db = {
  host: e.DB_HOST ?? '127.0.0.1', port: Number(e.DB_PORT ?? 5432), username: e.DB_USER ?? 'shop',
  password: e.DB_PASSWORD ?? 'shop', database: e.DB_NAME ?? 'eshop',
  // Rock8Cloud only accepts encrypted connections but provides no CA, so the certificate is not verified (like sslmode=require).
  ssl: (e.DB_SSL ?? String(!!e.DB_HOST)) === 'true' ? { rejectUnauthorized: false } : false,
};
export const port = Number(e.PORT ?? 8080);
export const publicUrl = (e.PUBLIC_URL ?? `http://localhost:${port}`).replace(/\/$/, '');
export const isHttps = publicUrl.startsWith('https://');
export const adminUser = 'admin';
/** Owner password. Without it nobody can sign in to the admin or MCP. */
export const adminPassword = (e.ADMIN_PASSWORD ?? '').length >= 12 ? e.ADMIN_PASSWORD! : undefined;
export const mail = e.SMTP_URL ? { url: e.SMTP_URL, from: e.MAIL_FROM } : undefined;

/** Rock8Cloud passes the endpoint prefixed with the bucket name. The SDK wants the bare host. */
export function s3() {
  if (!e.S3_BUCKET || !e.S3_ENDPOINT) return undefined;
  const scheme = e.S3_ENDPOINT.includes('http://') ? 'http' : 'https';
  let host = e.S3_ENDPOINT.replace(/https?:\/\//g, '').replace(/\.https?(?=\/|$)/, '');
  if (host.startsWith(e.S3_BUCKET + '.') || host.startsWith(e.S3_BUCKET + '/')) host = host.slice(e.S3_BUCKET.length + 1);
  return {
    bucket: e.S3_BUCKET, endpoint: `${scheme}://${host.replace(/\/$/, '')}`, region: e.S3_REGION || 'garage',
    forcePathStyle: e.S3_FORCE_PATH_STYLE === 'true',
    credentials: { accessKeyId: e.S3_ACCESS_KEY ?? '', secretAccessKey: e.S3_SECRET_KEY ?? '' },
  };
}
