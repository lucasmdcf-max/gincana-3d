// Service worker: app shell em cache + cache em tempo de execução das bibliotecas (CDN) e do targets.mind
const VERSAO = 'gincana-v21';
const SHELL = [
  './', 'index.html', 'style.css', 'app.js', 'manifest.webmanifest',
  'data/temas.json', 'data/integracao.json', 'icons/icon-192.png', 'icons/icon-512.png',
  'assets/bau/bau-abrindo-transparente.webm', 'assets/bau/bau-abrindo-chroma.mp4',
  'assets/bau/efeito-sonoro-bau-abrindo.mp3',
  ...Array.from({ length: 10 }, (_, i) => `baus/mini/bau${i + 1}.png`),
  'assets/temas/fundo-jerusalem-desfocado.jpg', 'assets/temas/musica-menu-temas.mp3', 'assets/temas/musica-caca-aos-baus.mp3', 'assets/temas/musica-resultado.mp3',
  ...['davi-golias', 'diversos', 'moises-1', 'moises-2', 'moises-3', 'aula-de-hoje'].map((t) => `assets/temas/tema-${t}.jpg`),
  'assets/logo-biblia3d.png', 'assets/papiro-antigo.webp', 'assets/moeda-ouro.webp', 'assets/pilha-tesouro.webp', 'assets/celular-pixar-girando-transparente.gif', 'assets/fundo-pergunta-papiro-pixar-azul.webp',
];
// Mesmo endereço do <link> de index.html.
const FONTES = 'https://fonts.googleapis.com/css2?family=Cinzel:wght@700&family=EB+Garamond:wght@500;700&display=swap';

// Guarda a folha de fontes e os arquivos que ela cita; se falhar, o jogo usa Georgia.
async function guardarFontes(c) {
  const resp = await fetch(FONTES);
  if (!resp.ok) return;
  const css = await resp.clone().text();
  await c.put(FONTES, resp);
  await c.addAll([...new Set([...css.matchAll(/url\((https:[^)]+)\)/g)].map((m) => m[1]))]); // sem repetidos: o addAll recusa
}

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSAO).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' }))).then(() => guardarFontes(c).catch(() => {}))).then(() => self.skipWaiting()));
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
  // no-store: perguntas de outro sistema (app.js guarda a última resposta)
  if (req.method !== 'GET' || req.cache === 'no-store' || req.headers.has('range')) return;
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
