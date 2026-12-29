// Service worker: app shell em cache + cache em tempo de execução das bibliotecas (CDN) e do targets.mind
const VERSAO = 'gincana-v7';
const SHELL = [
  './', 'index.html', 'style.css', 'app.js', 'manifest.webmanifest',
  'data/temas.json', 'icons/icon-192.png', 'icons/icon-512.png',
  'assets/bau/bau-abrindo-transparente.webm', 'assets/bau/bau-abrindo-chroma.mp4',
  'assets/bau/efeito-sonoro-bau-abrindo.mp3',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSAO).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((ks) => Promise.all(ks.filter((k) => k !== VERSAO).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Código do app (página, scripts, estilo, perguntas): rede primeiro, para a versão nova
// chegar na mesma abertura; sem internet (ou rede muito lenta) usa o cache.
// Arquivos grandes e bibliotecas: cache primeiro, atualizando por trás.
const E_CODIGO = /\/($|[^/]+\.(html|js|css|json|webmanifest)$)/;

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || req.headers.has('range')) return;
  const url = new URL(req.url);
  const codigo = url.origin === self.location.origin && E_CODIGO.test(url.pathname);
  const rede = fetch(req, codigo ? { cache: 'no-cache' } : undefined).then((resp) => {
    if (resp && resp.status !== 206 && (resp.ok || resp.type === 'opaque')) {
      const copia = resp.clone();
      caches.open(VERSAO).then((c) => c.put(req, copia));
    }
    return resp;
  });
  e.waitUntil(rede.catch(() => {}));
  e.respondWith(caches.match(req).then((emCache) => {
    if (!emCache) return rede;
    if (!codigo) return emCache;
    const demora = new Promise((ok) => setTimeout(() => ok(emCache), 4000));
    return Promise.race([rede.then((r) => (r.ok ? r : emCache), () => emCache), demora]);
  }));
});
