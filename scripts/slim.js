// Packages needed only to build the admin. They are not loaded at runtime, so the image is smaller without them.
const fs = require('fs');
for (const p of ['@lingui', '@rolldown', 'lucide-react', '@tanstack', '@base-ui', 'date-fns-jalali', '@babel', '@tailwindcss', 'tailwindcss', '@shikijs', 'shiki', 'prettier',
  '@tiptap', '@esbuild', 'esbuild', 'lightningcss', 'lightningcss-linux-x64-musl', 'lightningcss-linux-x64-gnu', 'react-dom', '@kobalte', 'recharts', 'react-day-picker', 'framer-motion',
  'motion-dom', 'rollup', '@rollup', 'eslint', 'caniuse-lite', 'vite', 'rolldown', 'typescript', '@types', '@vendure/dashboard/src', '@vendure/dashboard/node_modules']) {
  fs.rmSync(`node_modules/${p}`, { recursive: true, force: true });
}
