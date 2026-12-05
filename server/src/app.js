const path = require('path');
const express = require('express');
const app = express();

// GLOBAL ERROR STATE
const startupErrors = [];

// Helper to safely require modules
const safeRequire = (name, optional = false) => {
  try {
    return require(name);
  } catch (e) {
    const msg = `Failed to load module: ${name} - ${e.message}`;
    console.error(msg);
    if (!optional) startupErrors.push(msg);
    return null;
  }
};

// 1. Load dotenv (Safe)
const fs = safeRequire('fs');
const os = safeRequire('os');
try {
  const envFile = process.env.NODE_ENV === 'production' ? '.env.production' : '.env';
  require('dotenv').config({ path: path.join(__dirname, '..', process.env.ENV_FILE || envFile) });
  // Fallback for Hostinger hbuilds deployments where secrets are stored outside ephemeral build dirs
  if (process.env.NODE_ENV !== 'test' && !process.env.DB_NAME && fs && os) {
    const sharedEnv = path.join(os.homedir(), 'domains/unicycle.digital/storage/.env.production');
    if (fs.existsSync(sharedEnv)) require('dotenv').config({ path: sharedEnv });
  }
} catch (e) {
  startupErrors.push(`Dotenv load error: ${e.message}`);
}

// 2. Load Middleware (Safe)
const helmet = safeRequire('helmet');
const cors = safeRequire('cors');
const rateLimit = safeRequire('express-rate-limit');

// 3. Initialize Global Handlers
process.on('uncaughtException', (err) => {
  console.error('CRITICAL ERROR: Uncaught Exception:', err);
});
process.on('unhandledRejection', (reason, promise) => {
  console.error('CRITICAL ERROR: Unhandled Rejection at:', promise, 'reason:', reason);
});

// 4. Configure App (Safe)
try {
  // LiteSpeed/Passenger proxies requests (one hop); needed for correct client IPs in rate limiting
  app.set('trust proxy', 1);
  if (helmet) {
    // CSP: same-origin by default. Images may be https (link previews, GIF provider); media/blob for voice notes;
    // connect-src adds the LiveKit host when voice is configured and the CAPTCHA provider when enabled.
    const connectSrc = ["'self'"];
    const frameSrc = ["'self'"];
    const scriptSrc = ["'self'"];
    if (process.env.LIVEKIT_URL) {
      try {
        const lk = new URL(process.env.LIVEKIT_URL);
        connectSrc.push(`wss://${lk.host}`, `https://${lk.host}`);
      } catch (e) { /* ignore malformed URL */ }
    }
    if (process.env.CAPTCHA_PROVIDER === 'turnstile') {
      scriptSrc.push('https://challenges.cloudflare.com'); frameSrc.push('https://challenges.cloudflare.com');
    } else if (process.env.CAPTCHA_PROVIDER === 'hcaptcha') {
      scriptSrc.push('https://hcaptcha.com', 'https://*.hcaptcha.com'); frameSrc.push('https://hcaptcha.com', 'https://*.hcaptcha.com');
      connectSrc.push('https://hcaptcha.com', 'https://*.hcaptcha.com');
    }
    if (process.env.GOOGLE_CLIENT_ID) {
      // Google Identity Services button (script + iframe + token endpoint)
      scriptSrc.push('https://accounts.google.com/gsi/client');
      frameSrc.push('https://accounts.google.com/gsi/');
      connectSrc.push('https://accounts.google.com/gsi/');
    }
    app.use(helmet({
      // allow the Google sign-in popup to talk back to this window, and send origin Referer so GSI validates the origin
      crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
      contentSecurityPolicy: {
        directives: {
          'img-src': ["'self'", 'data:', 'blob:', 'https:'],
          'media-src': ["'self'", 'blob:'],
          'connect-src': connectSrc,
          'script-src': scriptSrc,
          'frame-src': frameSrc,
        },
      },
      crossOriginEmbedderPolicy: false,
    }));
  }
  if (cors) app.use(cors());
  // gzip/brotli-negotiated compression for API + assets served by Node (LiteSpeed/CDN may also compress statics)
  const compression = safeRequire('compression', true);
  if (compression) app.use(compression({ filter: (req, res) => (req.path === '/api/realtime/poll' ? false : compression.filter(req, res)) }));
  app.use(express.json({ limit: '10mb' }));
  // API responses are per-user and live: never let a CDN or browser cache them (routes may override, e.g. media).
  app.use('/api', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

  if (rateLimit) {
    // Behind Hostinger CDN + LiteSpeed (two reverse-proxy hops), resolve the client's real IP
    // from edge headers before falling back to req.ip so users behind shared edges/CGNAT don't share one bucket.
    const clientIp = (req) => {
      const cf = req.headers['cf-connecting-ip'] || req.headers['true-client-ip'] || req.headers['x-real-ip'];
      if (typeof cf === 'string' && cf.trim()) return cf.trim();
      const xff = req.headers['x-forwarded-for'];
      if (typeof xff === 'string' && xff.trim()) return xff.split(',')[0].trim();
      return req.ip || 'unknown';
    };
    const limiter = rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 3000, // generous ceiling per user/IP across shared campus Wi-Fi & mobile CGNAT
      keyGenerator: (req) => {
        // Scope authenticated requests by user token signature fragment so shared campus Wi-Fi / CGNAT IPs don't collide
        const auth = req.headers.authorization;
        if (typeof auth === 'string' && auth.startsWith('Bearer ') && auth.length > 24) {
          return `tok:${auth.slice(-24)}`;
        }
        return `ip:${clientIp(req)}`;
      },
      skip: (req) => req.path === '/realtime/poll',
      message: { error: 'Too many requests, please try again later' },
      standardHeaders: true,
      legacyHeaders: false
    });
    app.use('/api', limiter);
  }
} catch (e) {
  startupErrors.push(`Middleware config error: ${e.message}`);
}

// 5. Health Check (CRITICAL: Must work even if everything else fails)
app.get('/health', (req, res) => {
  res.json({
    status: startupErrors.length > 0 ? 'degraded' : 'ok',
    timestamp: new Date().toISOString()
  });
});

// 6. Safe Route Loading Helper
const loadRoute = (pathStr) => {
  try {
    return require(pathStr);
  } catch (e) {
    startupErrors.push(`Route load failed: ${pathStr} - ${e.message}`);
    return express.Router().all('*', (req, res) => res.status(500).json({ error: 'Service temporarily unavailable' }));
  }
};

// 7. Load Routes (Wrapped)
try {
  // Settings middleware (must be mounted before the routes it guards)
  try {
    const { checkMaintenanceMode, checkAPIEnabled } = require('./middleware/settings');
    app.use('/api', checkAPIEnabled);
    app.use('/api', checkMaintenanceMode);
  } catch (e) {
    startupErrors.push(`Settings middleware error: ${e.message}`);
  }

  app.use('/api/auth', loadRoute('./routes/auth'));
  app.use('/api/account', loadRoute('./routes/account'));
  app.use('/api/colleges', loadRoute('./routes/colleges'));
  app.use('/api/products', loadRoute('./routes/products'));
  app.use('/api/profiles', loadRoute('./routes/profiles'));
  app.use('/api/wishlist', loadRoute('./routes/wishlist'));
  app.use('/api/analytics', loadRoute('./routes/analytics'));
  app.use('/api/reports', loadRoute('./routes/reports'));
  app.use('/api/ambassadors', loadRoute('./routes/ambassadors'));
  app.use('/api/admin', loadRoute('./routes/admin'));

  // Community & chat platform (modules/*)
  app.use('/api', loadRoute('./modules/router'));
} catch (e) {
  startupErrors.push(`Routing setup error: ${e.message}`);
}

// 8.5 Serve User Uploads (Safe)
try {
  const uploadsPath = path.join(path.resolve(__dirname, '../../uploads'));
  if (fs && fs.existsSync(uploadsPath)) {
    console.log('Serving uploads from:', uploadsPath);
    app.use('/uploads', express.static(uploadsPath));
  } else {
    console.warn('Uploads directory not found at:', uploadsPath);
  }
} catch (e) {
  console.error(`Uploads serving error: ${e.message}`);
}
// Missing upload files are a 404, not the SPA shell
app.use('/uploads', (req, res) => res.status(404).end());

// 8. Static Files (Safe)
try {
  const possiblePaths = [
    path.join(process.cwd(), 'dist'),
    path.join(__dirname, '../../dist'),
    process.cwd()
  ];

  let buildPath = possiblePaths[0];
  let found = false;

  if (fs) {
    for (const p of possiblePaths) {
      if (fs.existsSync(p) && fs.existsSync(path.join(p, 'index.html'))) {
        buildPath = p;
        found = true;
        break;
      }
    }

    // Serve static assets (JS, CSS) with cache
    // Hashed build assets never change: cache for a year.
    app.use('/assets', express.static(path.join(buildPath, 'assets'), { immutable: true, maxAge: '365d', fallthrough: true }));
    app.use(express.static(buildPath, {
      dotfiles: 'ignore',
      maxAge: '1d',
      setHeaders: (res, filePath) => {
        // Never cache HTML files
        if (filePath.endsWith('.html')) {
          res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          res.setHeader('Pragma', 'no-cache');
          res.setHeader('Expires', '0');
        }
      }
    }));

    app.get('*', (req, res) => {
      if (req.path.startsWith('/api')) return res.status(404).json({ error: 'Endpoint not found' });

      const indexPath = path.join(buildPath, 'index.html');
      if (fs.existsSync(indexPath)) {
        // Set no-cache headers for HTML
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
        res.sendFile(indexPath);
      } else {
        res.status(500).send(`
          <h1>Frontend Build Not Found</h1>
          <p>Server is running, but UI build is missing.</p>
        `);
      }
    });
  }
} catch (e) {
  startupErrors.push(`Static file setup error: ${e.message}`);
}

// 8. Global Error Handler
// Must be defined with 4 arguments to be recognized as error handler
app.use((err, req, res, next) => {
  console.error('[Global Error Handling]', err.message);

  // Handle specific Multer/Upload errors
  if (err.message && err.message.includes('Invalid file type')) {
    return res.status(400).json({ error: err.message });
  }

  if (err.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({ error: 'File too large' });
  }

  // Generic handling
  // Do not send 500 for expected errors if possible
  const statusCode = err.status || err.statusCode || (res.statusCode >= 400 ? res.statusCode : 500);
  if (!res.headersSent) {
    res.status(statusCode).json({
      error: statusCode < 500 && err.expose !== false ? (err.message || 'Bad request') : 'Internal Server Error'
    });
  }
});

app.locals.startupErrors = startupErrors;

module.exports = app;
