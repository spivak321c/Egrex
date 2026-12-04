import type { Request, Response } from 'express';
import app from '../src/server/app.ts';

export default function handler(req: Request, res: Response): void {
  const requestUrl = req.url || '/';
  if (!requestUrl.startsWith('/api/') && requestUrl !== '/api') {
    req.url = '/api' + (requestUrl.startsWith('/') ? requestUrl : '/' + requestUrl);
  }
  app(req, res, (error?: unknown) => {
    if (error) {
      console.error('[egress] API handler error:', error);
      if (!res.headersSent) res.status(500).json({ error: 'Internal API error.' });
      return;
    }
    if (!res.headersSent) res.status(404).json({ error: 'API route not found.' });
  });
}
