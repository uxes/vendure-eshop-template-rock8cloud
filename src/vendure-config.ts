import type { VendureConfig } from '@vendure/core';
import { buildConfig } from './config';
/** Only for building the admin and migrations. The real secrets are loaded from the database at start. */
export const config: VendureConfig = buildConfig({ cookie: 'x'.repeat(44), mcp: 'x'.repeat(44), upload: 'x'.repeat(44), admin: 'x'.repeat(44) });
