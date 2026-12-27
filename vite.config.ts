import tailwindcss from '@tailwindcss/vite';
import { defineConfig, loadEnv } from 'vite';
import type { Plugin } from 'vite';

/** Link previews need whole addresses. Vercel says at build time where the site will be; anywhere else they stay relative. */
function linkPreview(domain: string | undefined): Plugin {
  return {
    name: 'link-preview',
    transformIndexHtml: (html) => (domain ? html.replace(/(<meta (?:property|name)="(?:og:url|og:image|twitter:image)" content=")\//g, `$1https://${domain}/`) : html),
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [tailwindcss(), linkPreview(loadEnv(mode, import.meta.dirname, 'VERCEL_')['VERCEL_PROJECT_PRODUCTION_URL'])],
  build: {
    target: 'es2022',
    outDir: 'dist',
    // Rapier's WASM is base64-inlined, so its chunk is large by design.
    chunkSizeWarningLimit: 4500,
    rolldownOptions: {
      output: {
        // Libraries change rarely; keep them cacheable across game updates.
        codeSplitting: {
          groups: [
            { name: 'rapier', test: /node_modules[\\/]@dimforge/ },
            { name: 'three', test: /node_modules[\\/]three/ },
          ],
        },
      },
    },
  },
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
  preview: { host: '127.0.0.1', port: 4173, strictPort: true },
}));
