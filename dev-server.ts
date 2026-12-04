import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import apiApp from './src/server/app.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const app = express();
app.use(apiApp);

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production' || process.argv.includes('--prod');
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.use((_req, res) => res.sendFile(path.join(distDir, 'index.html')));
  }
  app.use((_req, res) => res.status(404).json({ error: 'Not found.' }));
  app.listen(PORT, '0.0.0.0', () => {
    console.log('Egress local server listening on http://0.0.0.0:' + PORT + ' (mode=' + (isProd ? 'prod' : 'dev') + ')');
  });
}
startServer().catch((error) => {
  console.error('[egress] Failed to start local server:', error);
  process.exitCode = 1;
});
