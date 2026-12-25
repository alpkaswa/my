import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { weatherRouter } from './server/routes/weather';

const PORT = Number(process.env.PORT) || 3000;
const FALLBACK_SITE_ORIGIN =
  'https://ais-pre-2abxp6llb5giqpvg3t7nkx-551910090871.asia-southeast1.run.app';

interface RateBucket {
  count: number;
  resetAt: number;
}

const MAX_RATE_BUCKETS = 2000;

function createRateLimiter(options: { windowMs: number; max: number; message: string }) {
  const buckets = new Map<string, RateBucket>();

  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    const clientIp = (req.ip || req.socket.remoteAddress || 'unknown').slice(0, 80);
    const key = `${req.path}:${clientIp}`;

    let bucket = buckets.get(key);
    if (!bucket || now >= bucket.resetAt) {
      if (buckets.size >= MAX_RATE_BUCKETS) {
        for (const [k, v] of buckets) {
          if (now >= v.resetAt) buckets.delete(k);
        }
        if (buckets.size >= MAX_RATE_BUCKETS) {
          const oldestKey = buckets.keys().next().value;
          if (oldestKey) buckets.delete(oldestKey);
        }
      }
      bucket = { count: 1, resetAt: now + options.windowMs };
      buckets.set(key, bucket);
      next();
      return;
    }

    bucket.count += 1;
    if (bucket.count > options.max) {
      const retryAfterSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({ error: options.message });
      return;
    }
    next();
  };
}

function resolvePublicOrigin(): string {
  const raw = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (!raw) return FALLBACK_SITE_ORIGIN;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.origin;
    }
  } catch {
    // Keep fallback origin when APP_URL is malformed
  }
  return FALLBACK_SITE_ORIGIN;
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Baseline security headers without X-Frame-Options so iframe previews remain functional.
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), geolocation=(self), microphone=(self)');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    next();
  });

  app.use(express.json({ limit: '64kb' }));

  app.get('/healthz', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  const searchLimiter = createRateLimiter({
    windowMs: 60_000,
    max: 30,
    message: 'Bạn thao tác tìm kiếm hơi nhanh. Vui lòng đợi một chút rồi thử lại.',
  });
  const forecastLimiter = createRateLimiter({
    windowMs: 60_000,
    max: 20,
    message: 'Quá nhiều yêu cầu thời tiết trong phút này. Vui lòng thử lại sau ít giây.',
  });
  const askLimiter = createRateLimiter({
    windowMs: 60_000,
    max: 10,
    message: 'Bạn đã gửi hơi nhiều câu hỏi AI trong một phút. Vui lòng đợi một chút nhé.',
  });

  app.use('/api/weather/search', searchLimiter);
  app.use('/api/weather/forecast', forecastLimiter);
  app.use('/api/weather/ask', askLimiter);
  app.use('/api/weather', weatherRouter);
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        port: PORT,
        middlewareMode: true,
        allowedHosts: true,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    const publicOrigin = resolvePublicOrigin();
    const indexHtmlPath = path.resolve(distDir, 'index.html');
    const rawIndexHtml = fs.existsSync(indexHtmlPath)
      ? fs.readFileSync(indexHtmlPath, 'utf-8')
      : '';
    const renderedIndexHtml =
      publicOrigin === FALLBACK_SITE_ORIGIN
        ? rawIndexHtml
        : rawIndexHtml.replaceAll(FALLBACK_SITE_ORIGIN, publicOrigin);

    app.get('/robots.txt', (_req: Request, res: Response) => {
      res.type('text/plain');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.send(`User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: ${publicOrigin}/sitemap.xml\n`);
    });

    app.get('/sitemap.xml', (_req: Request, res: Response) => {
      res.type('application/xml');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      const today = new Date().toISOString().slice(0, 10);
      res.send(
        `<?xml version="1.0" encoding="UTF-8"?>\n<urlset\n  xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"\n  xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"\n>\n  <url>\n    <loc>${publicOrigin}/</loc>\n    <lastmod>${today}</lastmod>\n    <changefreq>daily</changefreq>\n    <priority>1.0</priority>\n    <image:image>\n      <image:loc>${publicOrigin}/og-cover.jpg</image:loc>\n      <image:title>Góc Riêng – My Private Space</image:title>\n    </image:image>\n  </url>\n</urlset>\n`
      );
    });

    app.use(
      '/assets',
      express.static(path.resolve(distDir, 'assets'), {
        maxAge: '1y',
        immutable: true,
      })
    );
    app.use(
      '/src/assets/images',
      express.static(path.resolve(distDir, 'src/assets/images'), {
        maxAge: '7d',
      })
    );
    app.use(
      express.static(distDir, {
        index: false,
        setHeaders(res, filePath) {
          if (filePath.endsWith('.html') || filePath.endsWith('sw.js')) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
          }
        },
      })
    );

    const STATIC_ASSET_EXT_RE =
      /\.(?:js|mjs|css|map|png|jpe?g|webp|svg|ico|woff2?|ttf|json|webmanifest)$/i;

    app.get('*', (req, res) => {
      if (req.path.startsWith('/assets/') || STATIC_ASSET_EXT_RE.test(req.path)) {
        res.status(404).type('text/plain').send('Asset not found');
        return;
      }
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      if (renderedIndexHtml) {
        res.type('html').send(renderedIndexHtml);
        return;
      }
      res.sendFile(indexHtmlPath);
    });
  }

  httpServer.keepAliveTimeout = 65000;
  httpServer.headersTimeout = 66000;
  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Góc Riêng server running on http://localhost:${PORT}`);
  });

  const shutdown = () => {
    httpServer.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

startServer();
