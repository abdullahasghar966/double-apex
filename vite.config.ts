import { defineConfig } from 'vite';

// Social previews need a full address. Vercel supplies it at build time.
const host = process.env.VERCEL_PROJECT_PRODUCTION_URL;

export default defineConfig({
  build: { target: 'es2022', chunkSizeWarningLimit: 900, assetsInlineLimit: 0 },
  plugins: [
    {
      name: 'absolute-og-image',
      transformIndexHtml: (html) => (host ? html.replace('content="/og.jpg"', `content="https://${host}/og.jpg"`) : html),
    },
  ],
});
