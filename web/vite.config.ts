import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

function constantTimeEquals(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function createBasicAuthMiddleware(expectedUser: string, expectedPass: string) {
  return (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    if (!expectedUser || !expectedPass) {
      res.statusCode = 503;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.end(
        'Web kimlik doğrulama ayarları eksik. web/.env dosyasında BASIC_AUTH_USER ve BASIC_AUTH_PASSWORD tanımlayın.',
      );
      return;
    }

    const authHeader = req.headers.authorization ?? '';
    if (authHeader.startsWith('Basic ')) {
      try {
        const decoded = Buffer.from(authHeader.slice(6).trim(), 'base64').toString('utf-8');
        const sep = decoded.indexOf(':');
        if (sep >= 0) {
          const user = decoded.slice(0, sep);
          const pass = decoded.slice(sep + 1);
          if (constantTimeEquals(user, expectedUser) && constantTimeEquals(pass, expectedPass)) {
            next();
            return;
          }
        }
      } catch {
        // Geçersiz Base64 başlığı reddedilir
      }
    }

    res.statusCode = 401;
    res.setHeader('WWW-Authenticate', 'Basic realm="Wi-Fi.Lock Web", charset="UTF-8"');
    res.end('Kimlik doğrulama gerekli.');
  };
}

function basicAuthPlugin(expectedUser: string, expectedPass: string): Plugin {
  const middleware = createBasicAuthMiddleware(expectedUser, expectedPass);
  return {
    name: 'wifi-lock-basic-auth',
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
  };
}

export default defineConfig(({ mode }) => {
  // Boş prefix ('') ile sunucu tarafı gizli değişkenleri (BASIC_AUTH_*) güvenle oku;
  // VITE_ ile başlamadıkları için istemci JS paketine kesinlikle dahil edilmezler.
  const env = loadEnv(mode, process.cwd(), '');
  const apiTarget = env.API_PROXY_TARGET || 'http://localhost:5000';

  return {
    plugins: [
      react(),
      basicAuthPlugin(env.BASIC_AUTH_USER ?? '', env.BASIC_AUTH_PASSWORD ?? ''),
    ],
    server: {
      port: 5173,
      proxy: {
        '/test': { target: apiTarget, changeOrigin: true, ws: true },
        '/api': { target: apiTarget, changeOrigin: true },
        '/ws': { target: apiTarget, changeOrigin: true, ws: true },
      },
    },
    preview: {
      port: 4173,
      proxy: {
        '/test': { target: apiTarget, changeOrigin: true, ws: true },
        '/api': { target: apiTarget, changeOrigin: true },
        '/ws': { target: apiTarget, changeOrigin: true, ws: true },
      },
    },
  };
});
