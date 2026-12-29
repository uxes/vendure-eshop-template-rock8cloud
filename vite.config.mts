import { vendureDashboardPlugin } from '@vendure/dashboard/vite';
import { join } from 'path';
import { defineConfig } from 'vite';
export default defineConfig({
  base: '/dashboard',
  build: { outDir: join(import.meta.dirname, 'dist/dashboard'), emptyOutDir: true },
  plugins: [vendureDashboardPlugin({ vendureConfigPath: join(import.meta.dirname, 'src/vendure-config.ts') /* must be absolute, otherwise the build loops forever */, api: { host: 'auto', port: 'auto' }, gqlOutputPath: join(import.meta.dirname, '.gql') })],
});
