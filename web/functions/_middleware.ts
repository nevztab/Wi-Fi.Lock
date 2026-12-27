// Cloudflare Pages Functions middleware — tüm isteklerde tarayıcı HTTP Basic Auth uygular.
// Kimlik bilgileri Cloudflare Pages Dashboard -> Settings -> Environment variables (Secret)
// altındaki BASIC_AUTH_USER ve BASIC_AUTH_PASSWORD değişkenlerinden okunur.
// Koda kesinlikle şifre yazılmaz (fail-closed).

interface Env {
  BASIC_AUTH_USER?: string;
  BASIC_AUTH_PASSWORD?: string;
}

interface PagesContext {
  request: Request;
  env: Env;
  next: () => Promise<Response>;
}

async function constantTimeEquals(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [hashA, hashB] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(a)),
    crypto.subtle.digest('SHA-256', enc.encode(b)),
  ]);
  const viewA = new Uint8Array(hashA);
  const viewB = new Uint8Array(hashB);
  if (viewA.length !== viewB.length) return false;
  let diff = 0;
  for (let i = 0; i < viewA.length; i++) {
    diff |= viewA[i] ^ viewB[i];
  }
  return diff === 0;
}

export async function onRequest(context: PagesContext): Promise<Response> {
  // Service Worker ve PWA manifest istekleri tarayıcı tarafından Basic Auth başlığı olmadan çekilir (hassas veri içermez)
  const pathname = new URL(context.request.url).pathname;
  if (pathname === '/sw.js' || pathname === '/manifest.webmanifest') {
    return context.next();
  }

  const expectedUser = context.env.BASIC_AUTH_USER ?? '';
  const expectedPass = context.env.BASIC_AUTH_PASSWORD ?? '';

  if (!expectedUser || !expectedPass) {
    return new Response(
      'Cloudflare Pages ortam değişkenleri eksik: BASIC_AUTH_USER ve BASIC_AUTH_PASSWORD tanımlayın.',
      {
        status: 503,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      },
    );
  }

  const authHeader = context.request.headers.get('Authorization') ?? '';
  if (authHeader.startsWith('Basic ')) {
    try {
      const decoded = atob(authHeader.slice(6).trim());
      const sep = decoded.indexOf(':');
      if (sep >= 0) {
        const user = decoded.slice(0, sep);
        const pass = decoded.slice(sep + 1);
        const [userOk, passOk] = await Promise.all([
          constantTimeEquals(user, expectedUser),
          constantTimeEquals(pass, expectedPass),
        ]);
        if (userOk && passOk) {
          return context.next();
        }
      }
    } catch {
      // Geçersiz Base64 başlığı reddedilir
    }
  }

  return new Response('Kimlik doğrulama gerekli.', {
    status: 401,
    headers: {
      'WWW-Authenticate': 'Basic realm="Wi-Fi.Lock Web", charset="UTF-8"',
      'Content-Type': 'text/plain; charset=utf-8',
    },
  });
}
