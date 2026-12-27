import { statSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { defineConfig } from 'vite';

// Social previews need a full address. Vercel supplies it at build time.
const host = process.env.VERCEL_PROJECT_PRODUCTION_URL;

export default defineConfig({
  build: { target: 'es2022', chunkSizeWarningLimit: 900, assetsInlineLimit: 0 },
  plugins: [
    {
      // Lets scripts/crowd.html write its picture into public/. Development only.
      name: 'save-baked',
      apply: 'serve',
      configureServer(server) {
        server.middlewares.use('/__save', (req, res) => {
          const parts: Buffer[] = [];
          req.on('data', (d: Buffer) => parts.push(d));
          req.on('end', () => {
            const name = basename(req.url ?? '');
            if (req.method !== 'POST' || !/^[\w-]+\.(webp|jpg)$/.test(name)) return void res.writeHead(400).end();
            writeFileSync(`public/${name}`, Buffer.concat(parts));
            res.end('saved');
          });
        });
      },
    },
    {
      // Tells the loading page what is coming and how big it is, so its line means something.
      name: 'weights',
      transformIndexHtml: {
        order: 'post',
        handler(html, ctx) {
          const list: [string, number][] = [];
          for (const f of Object.values(ctx.bundle ?? {})) {
            const big = f.type === 'chunk' ? !f.isEntry : f.fileName.endsWith('.css') || /(anybody|archivo)-latin-standard/.test(f.fileName);
            if (big) list.push([`/${f.fileName}`, f.type === 'chunk' ? Buffer.byteLength(f.code) : f.source.length]);
          }
          if (list.length) list.push(['/crowd.webp', statSync('public/crowd.webp').size]);
          return html.replace('</body>', `<script type="application/json" id="weights">${JSON.stringify(list)}</script>\n</body>`);
        },
      },
    },
    {
      name: 'absolute-og-image',
      transformIndexHtml: (html) => (host ? html.replace('content="/og.jpg"', `content="https://${host}/og.jpg"`) : html),
    },
  ],
});
