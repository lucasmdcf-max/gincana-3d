// Gincana 3D - PWA
// Lógica baseada no app original: 10 baús (marcadores), pergunta por baú,
// +100 pontos por acerto, cronômetro, baú já respondido não conta de novo.

const VERSAO_APP = 21; // subir junto com VERSAO em sw.js
const PONTOS_ACERTO = 100;
const NUM_BAUS = 10;
const MIN_PADRAO = 5;
const MIN_MAXIMO = 60;
const $ = (id) => document.getElementById(id);
const TOQUE = matchMedia('(pointer: coarse)');
const EM_PE = matchMedia('(orientation: portrait) and (pointer: coarse)'); // mesma regra de .gire no CSS

const estado = {
  temas: [],
  tema: null,
  respondidos: {},   // { nBau: 'acertou' | 'errou' }
  pontos: 0,
  inicio: 0,
  duracao: MIN_PADRAO * 60, // segundos da partida (contagem regressiva)
  pronto: false,     // o tempo só corre depois que dá para escanear o primeiro baú
  jogador: '',
  timer: null,
  modalAberto: false,
  ultimaLeitura: 0,
  mind: null,
  geracaoAR: 0,      // muda a cada câmera ligada/desligada; descarta aberturas antigas
  peloNumero: false, // a pergunta atual foi aberta pela grade de números
  abertos: {},       // baús cuja animação já tocou nesta partida
  cancelarAnim: null, // função enquanto a animação do baú está tocando
  paradoDesde: 0,     // cronômetro parado (animação do baú ou celular em pé)
  retomarCamera: false, // câmera desligada porque o celular ficou em pé
};

// O Safari (todo navegador de iPhone/iPad) toca WebM mas ignora a transparência:
// nele usamos o vídeo de fundo verde e removemos o verde num canvas.
const UA = navigator.userAgent;
const E_WEBKIT = /iP(hone|ad|od)/.test(UA) || (/Macintosh/.test(UA) && navigator.maxTouchPoints > 1) ||
  (/AppleWebKit/.test(UA) && !/Chrome|Chromium|Android/.test(UA));
const USA_CHROMA = E_WEBKIT || !document.createElement('video').canPlayType('video/webm; codecs="vp9,opus"');
const VIDEO_BAU = USA_CHROMA ? 'assets/bau/bau-abrindo-chroma.mp4' : 'assets/bau/bau-abrindo-transparente.webm';

const MSG_SEM_CAMERA = 'Não conseguimos acessar a câmera. Você pode jogar tocando no número do baú.';
const MSG_PEDIR_CAMERA = 'Para reconhecer os baús, o jogo precisa da câmera. Nenhuma imagem é gravada ou enviada. Toque em "Ligar câmera" e depois em "Permitir".';

/* ---------- utilidades ---------- */
function mostrarTela(id) {
  document.querySelectorAll('.tela').forEach((t) => t.classList.remove('ativa'));
  $(id).classList.add('ativa');
  atualizarMusica();
}
function toast(msg, ms = 2200) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.remove('oculto');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.add('oculto'), ms);
}
function fmtTempo(seg) {
  const m = String(Math.floor(seg / 60)).padStart(2, '0');
  const s = String(seg % 60).padStart(2, '0');
  return `${m}:${s}`;
}
function embaralhar(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
const lerTexto = (chave) => { try { return localStorage.getItem(chave) || ''; } catch { return ''; } };
const gravarTexto = (chave, v) => { try { localStorage.setItem(chave, v); } catch {} };
const lerRanking = () => { try { return JSON.parse(localStorage.getItem('gincana-ranking') || '{}'); } catch { return {}; } };
const salvarRanking = (r) => { try { localStorage.setItem('gincana-ranking', JSON.stringify(r)); } catch {} };

/* ---------- paisagem ---------- */
// Só funciona dentro de um toque. Onde não há suporte (iPhone), a tela "gire o celular" segura.
function deitarTela() {
  if (!TOQUE.matches) return;
  const travar = () => screen.orientation?.lock?.('landscape')?.catch(() => {});
  const el = document.documentElement;
  if (document.fullscreenElement || !el.requestFullscreen) return travar();
  el.requestFullscreen({ navigationUI: 'hide' }).then(travar).catch(() => {});
}
function mudouPosicao() {
  relogio();
  if (EM_PE.matches) {
    if (estado.mind) { pararAR(); estado.retomarCamera = true; }
  } else if (estado.retomarCamera && $('tela-jogo').classList.contains('ativa')) {
    iniciarAR();
  }
}

/* ---------- termos ---------- */
function iniciarTermos() {
  let aceitou = false;
  try { aceitou = localStorage.getItem('gincana-termos') === '1'; } catch {}
  $('aceito').checked = aceitou;
  $('btn-aceitar').disabled = !aceitou;
  $('aceito').addEventListener('change', (e) => ($('btn-aceitar').disabled = !e.target.checked));
  $('btn-aceitar').addEventListener('click', () => {
    try { localStorage.setItem('gincana-termos', '1'); } catch {}
    destravarSom();
    deitarTela();
    irParaJogador();
  });
  if (aceitou) irParaJogador();
}

/* ---------- jogador e tempo da partida ---------- */
let jogadorVeioDosTemas = false;
function irParaJogador() {
  jogadorVeioDosTemas = !!document.querySelector('#tela-temas.ativa');
  estado.jogador = lerTexto('gincana-jogador');
  $('nome-jogador').value = estado.jogador;
  mostrarTela('tela-jogador');
}
function salvarJogador(e) {
  e.preventDefault();
  const nome = $('nome-jogador').value.trim().replace(/\s+/g, ' ');
  if (!nome) return toast('Digite o nome do jogador.');
  estado.jogador = nome;
  gravarTexto('gincana-jogador', nome);
  seguirParaTemas();
}
// "Pular": joga sem registrar o nome; no ranking fica como Anônimo.
function pularJogador() {
  estado.jogador = 'Anônimo';
  seguirParaTemas();
}
function seguirParaTemas() {
  $('nome-jogador').blur();
  destravarSom();
  deitarTela();
  irParaTemas();
}
// Inteiro entre 1 e MIN_MAXIMO; texto vazio ou inválido volta para a reserva.
const limitarMinutos = (v, reserva) => {
  const n = Math.round(Number(v));
  return String(v).trim() && Number.isFinite(n) ? Math.min(MIN_MAXIMO, Math.max(1, n)) : reserva;
};
const minutosSalvos = () => limitarMinutos(lerTexto('gincana-minutos'), MIN_PADRAO);
function mostrarMinutos(n) {
  $('tempo-min').value = n;
  $('tempo-unidade').textContent = n === 1 ? 'minuto' : 'minutos';
}
/* ---------- perguntas de outro sistema (tema com "remoto": true) ---------- */
// O endereço fica em data/integracao.json; o formato está em INTEGRACAO.md.
// O que chega é dado de fora: só entra o que tiver o formato certo, e vai para a tela por textContent.
const perguntaValida = (p) => !!p && typeof p.q === 'string' && !!p.q.trim() &&
  Array.isArray(p.a) && p.a.length === 4 && p.a.every((t) => typeof t === 'string' && t.trim()) &&
  Number.isInteger(p.c) && p.c >= 0 && p.c <= 3;

async function buscarJson(url) {
  const corte = new AbortController();
  const limite = setTimeout(() => corte.abort(), 8000);
  try {
    // no-store: o sw.js deixa passar direto, para nunca servir as perguntas de outra aula
    const resp = await fetch(url, { cache: 'no-store', signal: corte.signal });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    return await resp.json();
  } finally {
    clearTimeout(limite);
  }
}

async function perguntasRemotas(tema) {
  const chave = `gincana-remoto-${tema.id}`;
  let url = '';
  try {
    url = String((await (await fetch('data/integracao.json')).json()).urlPerguntas || '').trim();
    if (!url) return [];
    const dados = await buscarJson(url);
    const lista = Array.isArray(dados) ? dados : dados?.perguntas;
    if (!Array.isArray(lista)) throw new Error('resposta sem a lista "perguntas"');
    const validas = lista.filter(perguntaValida).slice(0, NUM_BAUS);
    gravarTexto(chave, JSON.stringify({ url, perguntas: validas }));
    return validas;
  } catch (e) {
    console.info('Perguntas do outro sistema indisponíveis:', e.message);
    try { // sem internet ou servidor fora: a última resposta deste mesmo endereço
      const salvo = JSON.parse(lerTexto(chave));
      return !url || salvo.url === url ? salvo.perguntas.filter(perguntaValida) : [];
    } catch { return []; }
  }
}

let buscando = false;
async function irParaTempo(tema) {
  if (tema.remoto) {
    if (buscando) return;
    buscando = true;
    const tela = document.querySelector('.tela.ativa').id;
    toast('Buscando as perguntas…', 9000);
    const perguntas = await perguntasRemotas(tema);
    buscando = false;
    if (!$(tela).classList.contains('ativa')) return $('toast').classList.add('oculto'); // já foi para outra tela
    if (!perguntas.length) return toast('As perguntas da aula de hoje ainda não chegaram', 3500);
    $('toast').classList.add('oculto');
    tema.perguntas = perguntas;
  }
  estado.tema = tema;
  mostrarMinutos(minutosSalvos());
  mostrarTela('tela-tempo');
}
function mudarMinutos(passo) {
  mostrarMinutos(limitarMinutos(limitarMinutos($('tempo-min').value, minutosSalvos()) + passo, MIN_PADRAO));
}
function confirmarTempo(e) {
  e.preventDefault();
  const n = limitarMinutos($('tempo-min').value, minutosSalvos());
  gravarTexto('gincana-minutos', String(n));
  $('tempo-min').blur();
  estado.duracao = n * 60;
  iniciarJogo(estado.tema);
}

/* ---------- temas: carrossel em roda ---------- */
const roda = {
  pos: 0,     // posição atual (fracionária durante o giro)
  alvo: 0,    // inteiro onde a roda vai encaixar
  quadro: 0,
  passo: 200, // distância em px entre o centro e o vizinho
  cartas: [],
};
const resto = (v, n) => ((v % n) + n) % n;
const atual = () => resto(roda.alvo, roda.cartas.length);
const imagemTema = (t) => `assets/temas/tema-${t.id.normalize('NFD').replace(/[\u0300-\u036f]/g, '')}.jpg`;

function montarCarrossel() {
  roda.cartas = estado.temas.map((t, i) => {
    const b = document.createElement('button');
    b.className = 'carta';
    b.setAttribute('aria-label', t.nome);
    const img = document.createElement('img');
    img.src = imagemTema(t);
    img.alt = '';
    img.draggable = false;
    b.appendChild(img);
    b.addEventListener('click', () => (i === atual() ? irParaTempo(t) : irPara(i)));
    return b;
  });
  $('carrossel').replaceChildren(...roda.cartas);
  $('pontinhos').replaceChildren(...estado.temas.map((t, i) => {
    const p = document.createElement('button');
    p.setAttribute('aria-label', t.nome);
    p.addEventListener('click', () => irPara(i));
    return p;
  }));
  roda.pos = roda.alvo = Math.max(0, estado.temas.findIndex((t) => t.padrao));
  marcarAtual();
  arrastarCarrossel();
  $('btn-jogar-tema').addEventListener('click', () => irParaTempo(estado.temas[atual()]));
  addEventListener('keydown', (e) => {
    const passo = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!passo || !$('tela-temas').classList.contains('ativa') || document.querySelector('.painel-menu:not(.oculto), #painel-sair:not(.oculto)')) return;
    e.preventDefault();
    girar(roda.alvo + passo);
  });
}
// Gira até o tema i pelo lado mais curto (a roda dá a volta completa).
function irPara(i) {
  const n = roda.cartas.length;
  girar(roda.alvo + resto(i - atual() + Math.floor(n / 2), n) - Math.floor(n / 2));
}
function girar(alvo) {
  roda.alvo = alvo;
  marcarAtual();
  cancelAnimationFrame(roda.quadro);
  let antes = performance.now();
  const andar = (agora) => {
    const k = 1 - Math.exp(-Math.max(0, agora - antes) / 90); // freia suave ao chegar
    antes = agora;
    roda.pos += (roda.alvo - roda.pos) * k;
    if (Math.abs(roda.alvo - roda.pos) < 0.002) roda.pos = roda.alvo;
    desenharRoda();
    if (roda.pos !== roda.alvo) roda.quadro = requestAnimationFrame(andar);
  };
  roda.quadro = requestAnimationFrame(andar);
}
function marcarAtual() {
  const i = atual();
  $('tema-nome').textContent = estado.temas[i].nome;
  roda.cartas.forEach((c, k) => {
    c.classList.toggle('centro', k === i);
    c.tabIndex = k === i ? 0 : -1;
  });
  [...$('pontinhos').children].forEach((p, k) => p.setAttribute('aria-current', k === i ? 'true' : 'false'));
}
// O tamanho do card sai do espaço livre, para caber com folga em qualquer tela deitada.
function medirRoda() {
  const box = $('carrossel');
  const w = box.clientWidth;
  const h = box.clientHeight;
  if (!w || !h) return;
  const altura = Math.floor(Math.min(h * 0.94, 540, w * 0.56));
  const largura = Math.round(altura * 0.55);
  box.style.setProperty('--carta-l', `${largura}px`);
  box.style.setProperty('--carta-a', `${altura}px`);
  roda.passo = Math.min(largura * 1.02, (w - largura * 0.7) / 4);
  desenharRoda();
}
function desenharRoda() {
  const n = roda.cartas.length;
  const passando = Math.round(roda.pos);
  if (roda.ultimo !== undefined && passando !== roda.ultimo) catraca();
  roda.ultimo = passando;
  roda.cartas.forEach((c, i) => {
    const d = resto(i - roda.pos + n / 2, n) - n / 2; // de -n/2 a n/2, 0 = centro
    const a = Math.abs(d);
    const lado = Math.sign(d);
    const x = lado * roda.passo * (a <= 1 ? a * 1.08 : 1.08 + (a - 1) * 0.86);
    c.style.transform = `translate(-50%,-50%) translateX(${x}px) rotateY(${-lado * Math.min(a, 2) * 24}deg) scale(${1 - Math.min(a, 2.5) * 0.15})`;
    c.style.filter = `brightness(${1 - Math.min(a, 2) * 0.2})`;
    c.style.opacity = Math.max(0, Math.min(1, (n / 2 - a) * 2)); // some ao passar para o outro lado
    c.style.zIndex = 10 - Math.round(a * 3);
  });
}
// Dedo ou mouse: a roda acompanha e, ao soltar, encaixa no máximo um tema adiante.
function arrastarCarrossel() {
  const box = $('carrossel');
  let g = null;
  let arrastou = false;
  box.addEventListener('pointerdown', (e) => {
    if (e.button || g) return;
    cancelAnimationFrame(roda.quadro);
    arrastou = false;
    g = { id: e.pointerId, x: e.clientX, de: roda.alvo, pos: roda.pos, ux: e.clientX, ut: e.timeStamp, v: 0 };
  });
  box.addEventListener('pointermove', (e) => {
    if (!g || e.pointerId !== g.id) return;
    const dx = e.clientX - g.x;
    if (!arrastou) {
      if (Math.abs(dx) < 8) return;
      arrastou = true;
      box.setPointerCapture(e.pointerId);
    }
    if (e.timeStamp > g.ut) g.v = (e.clientX - g.ux) / (e.timeStamp - g.ut);
    g.ux = e.clientX;
    g.ut = e.timeStamp;
    roda.pos = Math.max(g.de - 1.2, Math.min(g.de + 1.2, g.pos - dx / roda.passo));
    desenharRoda();
  });
  const soltar = (e) => {
    if (!g || e.pointerId !== g.id) return;
    let alvo = g.de;
    if (arrastou) {
      const impulso = e.timeStamp - g.ut < 100 ? (-g.v * 160) / roda.passo : 0; // inércia leve
      const fim = roda.pos + impulso - g.de;
      if (Math.abs(fim) > 0.22) alvo += Math.sign(fim);
    }
    g = null;
    girar(alvo);
  };
  box.addEventListener('pointerup', soltar);
  box.addEventListener('pointercancel', soltar);
  // o clique que o navegador dispara depois de um arrasto não conta como toque no card
  box.addEventListener('click', (e) => { if (arrastou && e.detail) { e.stopPropagation(); e.preventDefault(); arrastou = false; } }, true);
}
function irParaTemas() {
  if (!roda.cartas.length) montarCarrossel();
  desenharRanking();
  mostrarTela('tela-temas');
  medirRoda();
}

/* ---------- música do menu, do jogo e do resultado ---------- */
// Toca por Web Audio (arquivo inteiro na memória): loop sem emenda e funciona offline pelo cache.
const FAIXAS = {
  menu: { url: 'assets/temas/musica-menu-temas.mp3', volume: 0.3 },
  jogo: { url: 'assets/temas/musica-caca-aos-baus.mp3', volume: 0.2 }, // baixo: acerto e erro têm que se ouvir
  resultado: { url: 'assets/temas/musica-resultado.mp3', volume: 0.3 },
};
const musica = { ligada: true, tocou: false, baixando: {}, no: null };
try { musica.ligada = localStorage.getItem('gincana-musica') !== '0'; } catch {}

// Faixa que a tela atual pede (null: silêncio).
function faixaAtual() {
  if (!musica.ligada || !musica.tocou || document.hidden) return null;
  if (document.querySelector('#tela-jogo.ativa')) return 'jogo';
  if (document.querySelector('#tela-final.ativa')) return 'resultado';
  return document.querySelector('#tela-jogador.ativa, #tela-temas.ativa, #tela-tempo.ativa') ? 'menu' : null;
}
// Na animação do baú o vídeo tem som próprio: a música segue muda e volta na pergunta.
const volumeDe = (faixa) => ($('tela-jogo').classList.contains('animando') ? 0.0001 : FAIXAS[faixa].volume);
function rampa(vol, alvo, segundos) {
  const t = somCtx.currentTime;
  vol.gain.cancelScheduledValues(t);
  vol.gain.setValueAtTime(vol.gain.value, t);
  vol.gain.linearRampToValueAtTime(alvo, t + segundos);
}
async function atualizarMusica() {
  if (!somCtx) return; // antes do primeiro toque não há som
  const faixa = faixaAtual();
  if (musica.no && musica.no.faixa !== faixa) pararMusica();
  if (!faixa) return;
  somCtx.resume().catch(() => {});
  if (musica.no) return rampa(musica.no.vol, volumeDe(faixa), 0.3);
  let buffer;
  try {
    musica.baixando[faixa] ||= fetch(FAIXAS[faixa].url)
      .then((r) => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
      .then((d) => new Promise((ok, falha) => somCtx.decodeAudioData(d, ok, falha)));
    buffer = await musica.baixando[faixa];
  } catch (e) { delete musica.baixando[faixa]; return console.warn(e); }
  if (musica.no || faixaAtual() !== faixa) return;
  const fonte = somCtx.createBufferSource();
  const vol = somCtx.createGain();
  fonte.buffer = buffer;
  fonte.loop = true;
  vol.gain.setValueAtTime(0.0001, somCtx.currentTime);
  vol.gain.linearRampToValueAtTime(volumeDe(faixa), somCtx.currentTime + 0.6);
  fonte.connect(vol).connect(somCtx.destination);
  fonte.start();
  musica.no = { fonte, vol, faixa };
}
function pararMusica() {
  if (!musica.no) return;
  const { fonte, vol } = musica.no;
  musica.no = null;
  rampa(vol, 0.0001, 0.35);
  fonte.stop(somCtx.currentTime + 0.36);
}
function primeiroToque() {
  musica.tocou = true;
  ligarContexto();
  atualizarMusica();
}
function desenharBotaoSom() {
  for (const id of ['btn-som', 'btn-som-jogo']) $(id).setAttribute('aria-pressed', String(musica.ligada));
}
function alternarMusica() {
  musica.ligada = !musica.ligada;
  try { localStorage.setItem('gincana-musica', musica.ligada ? '1' : '0'); } catch {}
  desenharBotaoSom();
  primeiroToque();
}

function desenharRanking() {
  const r = lerRanking();
  const box = $('ranking');
  box.innerHTML = '';
  let tem = false;
  estado.temas.forEach((t) => {
    const lista = r[t.id];
    if (!lista || !lista.length) return;
    tem = true;
    const m = lista[0];
    const d = document.createElement('div');
    const quem = document.createElement('span');
    quem.textContent = m.nome ? `${t.nome} — ${m.nome}` : t.nome; // nome é digitado: nunca via innerHTML
    const quanto = document.createElement('span');
    quanto.textContent = `${m.pontos} pts · ${fmtTempo(m.tempo)}`;
    d.append(quem, quanto);
    box.appendChild(d);
  });
  if (!tem) box.textContent = 'Nenhuma partida ainda.';
}

/* ---------- jogo ---------- */
function iniciarJogo(tema) {
  estado.cancelarAnim?.();
  destravarSom(); // sempre chamado por um toque do jogador
  deitarTela();
  estado.tema = tema;
  estado.abertos = {};
  estado.respondidos = {};
  estado.pontos = 0;
  estado.modalAberto = false;
  estado.pronto = false;
  estado.inicio = estado.paradoDesde = Date.now(); // parado até dar para escanear
  relogio();
  desenharGrade();
  desenharCasas();
  pararAR();
  $('painel-manual').classList.add('oculto');
  $('painel-ajuda').classList.add('oculto');
  $('modal-pergunta').classList.add('oculto');
  mostrarTela('tela-jogo');
  clearInterval(estado.timer);
  estado.timer = setInterval(tique, 500);
  prepararCamera();
}
function totalPerguntas() { return Math.min(NUM_BAUS, estado.tema.perguntas.length); }
function atualizarPlacar() {
  $('pontos').textContent = estado.pontos;
  $('progresso').textContent = `${Object.keys(estado.respondidos).length}/${totalPerguntas()}`;
  $('tempo').textContent = fmtTempo(Math.max(0, estado.duracao - tempoUsado()));
}
function tempoUsado() { return Math.floor(((estado.paradoDesde || Date.now()) - estado.inicio) / 1000); }
function tique() {
  atualizarPlacar();
  if (estado.paradoDesde || tempoUsado() < estado.duracao) return;
  estado.cancelarAnim?.();
  estado.modalAberto = false;
  for (const id of ['modal-pergunta', 'painel-manual', 'painel-ajuda']) $(id).classList.add('oculto');
  toast('Tempo esgotado!', 3000);
  finalizar();
}
// Câmera pronta, ou o jogador escolheu jogar pelo número: o tempo começa a correr.
function comecarTempo() {
  if (estado.pronto) return;
  estado.pronto = true;
  relogio();
}
// O tempo parado não conta no cronômetro nem no ranking.
function relogio() {
  const parado = !estado.pronto || EM_PE.matches || !!estado.cancelarAnim;
  if (parado) estado.paradoDesde ||= Date.now();
  else if (estado.paradoDesde) { estado.inicio += Date.now() - estado.paradoDesde; estado.paradoDesde = 0; }
  if (estado.tema) atualizarPlacar();
}
function desenharGrade() {
  const g = $('grade-baus');
  g.innerHTML = '';
  for (let n = 1; n <= NUM_BAUS; n++) {
    const b = document.createElement('button');
    b.textContent = n;
    b.className = estado.respondidos[n] || '';
    b.addEventListener('click', () => { $('painel-manual').classList.add('oculto'); lerBau(n, true); });
    g.appendChild(b);
  }
}

// Rodapé da tela de escanear: uma casa fixa por baú, vazia até ele ser aberto.
function desenharCasas() {
  $('casas').replaceChildren(...Array.from({ length: NUM_BAUS }, (_, i) => {
    const n = i + 1;
    const casa = document.createElement('div');
    casa.className = 'casa';
    casa.setAttribute('role', 'listitem');
    if (estado.abertos[n]) {
      const img = document.createElement('img');
      img.src = `baus/mini/bau${n}.png`;
      img.alt = `Baú ${n} aberto`;
      const num = document.createElement('b');
      num.textContent = n;
      casa.append(img, num);
    } else casa.setAttribute('aria-label', `Baú ${n} ainda não aberto`);
    return casa;
  }));
}

// Chamado quando a câmera reconhece um baú (ou quando o jogador toca no modo manual)
function lerBau(n, peloNumero = false) {
  if (estado.modalAberto || estado.cancelarAnim) return;
  const agora = Date.now();
  if (!peloNumero && agora - estado.ultimaLeitura < 1200) return;
  estado.ultimaLeitura = agora;

  if (n > estado.tema.perguntas.length) {
    return toast(`O baú ${n} não tem pergunta neste tema.`);
  }
  if (estado.respondidos[n] === 'acertou') return toast('Você já acertou este baú. Procure outro!');
  if (estado.respondidos[n] === 'errou') return toast('Você já errou este baú. Procure outro!');
  estado.peloNumero = peloNumero;
  if (estado.abertos[n]) return abrirPergunta(n);
  abrirBau(n);
}

/* ---------- animação do baú abrindo ---------- */
async function abrirBau(n) {
  const animacao = animarBau();
  relogio();
  const completa = await animacao;
  relogio();
  if (!completa) return;
  estado.abertos[n] = true;
  desenharCasas();
  abrirPergunta(n);
}

// Resolve true quando a animação termina e false se o jogador fechar no meio.
// Se o vídeo falhar, toca só o efeito sonoro e segue o jogo.
function animarBau() {
  return new Promise((pronto) => {
    const video = $('anim-video');
    const som = $('anim-som');
    const canvas = $('anim-canvas');
    let acabou = false;
    let soEfeito = false;
    let quadro = 0;
    let limite = 0;
    const encerrar = (completa) => {
      if (acabou) return;
      acabou = true;
      clearTimeout(limite);
      cancelAnimationFrame(quadro);
      video.onended = video.onerror = som.onended = null;
      video.pause();
      som.pause();
      // ao terminar, o baú fica por baixo enquanto o cartão da pergunta aparece (sem piscar)
      if (completa) estado.fimAnim = setTimeout(() => $('anim-bau').classList.add('oculto'), 260);
      else $('anim-bau').classList.add('oculto');
      $('tela-jogo').classList.remove('animando');
      atualizarMusica();
      estado.cancelarAnim = null;
      pronto(completa);
    };
    const somenteSom = () => {
      if (acabou || soEfeito) return;
      soEfeito = true;
      video.pause();
      $('anim-bau').classList.add('oculto');
      som.onended = () => encerrar(true);
      som.currentTime = 0;
      som.play().catch(() => encerrar(true));
    };
    estado.cancelarAnim = () => encerrar(false);
    limite = setTimeout(() => encerrar(true), 7000); // nunca deixa a pergunta presa

    clearTimeout(estado.fimAnim);
    $('tela-jogo').classList.add('animando');
    atualizarMusica();
    $('anim-bau').classList.remove('oculto');
    video.onended = () => encerrar(true);
    video.onerror = somenteSom;
    video.muted = false;
    video.currentTime = 0;

    if (USA_CHROMA) {
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return somenteSom();
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const desenhar = () => {
        if (acabou || soEfeito) return;
        if (video.readyState >= 2 && !video.seeking) {
          try { desenharSemVerde(ctx, video, canvas); } catch (e) { console.warn(e); return somenteSom(); }
        }
        quadro = requestAnimationFrame(desenhar);
      };
      desenhar();
    }
    video.play().catch((e) => {
      if (e.name !== 'NotAllowedError') return somenteSom();
      video.muted = true; // som bloqueado pelo navegador: mostra ao menos a animação
      video.play().catch(somenteSom);
    });
  });
}

function desenharSemVerde(ctx, video, canvas) {
  const { width: w, height: h } = canvas;
  ctx.drawImage(video, 0, 0, w, h);
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const outro = Math.max(d[i], d[i + 2]);
    const sobra = d[i + 1] - outro; // quanto o verde passa das outras cores
    if (sobra <= 20) continue;
    d[i + 3] = sobra >= 70 ? 0 : Math.round((255 * (70 - sobra)) / 50);
    d[i + 1] = outro;
  }
  ctx.putImageData(img, 0, 0);
}

/* ---------- sons de acerto, erro e fim de partida (gerados na hora, funcionam offline) ---------- */
let somCtx = null;
const SONS = { // [frequência em Hz, início em s, duração em s]
  acerto: { onda: 'triangle', notas: [[660, 0, .14], [880, .11, .14], [1320, .22, .4]] },
  erro: { onda: 'sawtooth', notas: [[196, 0, .22], [147, .2, .45]] },
  fim: { onda: 'triangle', notas: [[523, 0, .18], [659, .17, .18], [784, .34, .18], [1047, .51, .25],
    [784, .76, .15], [1047, .9, .9], [659, .9, .9], [523, .9, .9]] },
};
function tocarSom(nome) {
  if (!somCtx) return;
  somCtx.resume();
  const { onda, notas } = SONS[nome];
  for (const [freq, inicio, dura] of notas) {
    const t = somCtx.currentTime + inicio;
    const osc = somCtx.createOscillator();
    const vol = somCtx.createGain();
    osc.type = onda;
    osc.frequency.value = freq;
    vol.gain.setValueAtTime(0.0001, t);
    vol.gain.exponentialRampToValueAtTime(onda === 'sawtooth' ? 0.14 : 0.25, t + 0.02);
    vol.gain.exponentialRampToValueAtTime(0.0001, t + dura);
    osc.connect(vol).connect(somCtx.destination);
    osc.start(t);
    osc.stop(t + dura);
  }
}

// Giro de catraca: três estalos curtos de ruído a cada tema que passa no carrossel.
let estalo = null;
function catraca() {
  if (somCtx?.state !== 'running') return;
  if (!estalo) {
    estalo = somCtx.createBuffer(1, Math.ceil(somCtx.sampleRate * 0.018), somCtx.sampleRate);
    const d = estalo.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 4;
  }
  for (let k = 0; k < 3; k++) {
    const fonte = somCtx.createBufferSource();
    const filtro = somCtx.createBiquadFilter();
    const vol = somCtx.createGain();
    fonte.buffer = estalo;
    filtro.type = 'bandpass';
    filtro.frequency.value = 2400 - k * 300;
    filtro.Q.value = 1.4;
    vol.gain.value = 0.9 - k * 0.15;
    fonte.connect(filtro).connect(vol).connect(somCtx.destination);
    fonte.start(somCtx.currentTime + k * 0.045);
  }
}

// iPhone só deixa tocar com som um elemento que já recebeu play() dentro de um toque.
function ligarContexto() {
  try {
    somCtx ||= new (window.AudioContext || window.webkitAudioContext)();
    somCtx.resume();
  } catch (e) { console.warn(e); }
}
function destravarSom() {
  ligarContexto();
  for (const el of [$('anim-video'), $('anim-som')]) {
    if (!el.paused) continue;
    el.muted = false;
    const p = el.play();
    el.pause();
    p?.catch(() => {});
  }
}

// Deixa o vídeo pronto já na tela inicial (arquivo inteiro na memória, sem atraso na leitura).
async function carregarAnimacao() {
  const video = $('anim-video');
  video.classList.toggle('so-fonte', USA_CHROMA);
  $('anim-canvas').classList.toggle('oculto', !USA_CHROMA);
  video.src = VIDEO_BAU;
  try {
    const resp = await fetch(VIDEO_BAU);
    if (!resp.ok) return;
    const dados = await resp.blob();
    if (!estado.cancelarAnim) video.src = URL.createObjectURL(dados);
  } catch (e) { console.warn(e); }
}

function abrirPergunta(n) {
  const p = estado.tema.perguntas[n - 1];
  estado.modalAberto = true;
  $('aviso-ar').classList.add('oculto');
  $('q-bau').textContent = `Baú ${n}`;
  $('q-texto').textContent = p.q;
  $('q-feedback').classList.add('oculto');
  $('q-continuar').classList.add('oculto');
  const box = $('q-respostas');
  box.innerHTML = '';
  const opcoes = embaralhar(p.a.map((texto, i) => ({ texto, certa: i === p.c })));
  opcoes.forEach((o) => {
    const b = document.createElement('button');
    b.className = 'resp';
    b.textContent = o.texto;
    b.addEventListener('click', () => responder(n, o, opcoes, box));
    box.appendChild(b);
  });
  $('modal-pergunta').classList.remove('oculto');
  ajustarCartao();
  $('perg-area').scrollTop = 0;
}

// O papiro mantém a proporção da imagem: deitado ('largo') ou, em tela em pé, girado de lado ('alto').
// Depois a fonte diminui até o texto caber na área vazia (se não couber, essa área rola).
const PAPIRO_PERGUNTA = 1909 / 1041;
function ajustarCartao() {
  if (!estado.modalAberto) return;
  const modal = $('modal-pergunta');
  const cartao = $('pergaminho');
  const area = $('perg-area');
  const conteudo = $('perg-conteudo');
  modal.classList.toggle('em-pe', modal.clientHeight > modal.clientWidth); // muda as margens: antes de medir
  const emPe = modal.classList.contains('em-pe');
  const cs = getComputedStyle(modal);
  const w = modal.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const h = modal.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
  const comprido = emPe ? Math.min(h, w * PAPIRO_PERGUNTA, 900) : Math.min(w, h * PAPIRO_PERGUNTA, 1100);
  const curto = comprido / PAPIRO_PERGUNTA;
  const [largura, altura] = emPe ? [curto, comprido] : [comprido, curto];
  cartao.classList.toggle('alto', emPe);
  cartao.classList.toggle('largo', !emPe);
  cartao.style.width = `${largura}px`;
  cartao.style.height = `${altura}px`;
  cartao.style.padding = emPe
    ? `${altura * 0.15}px ${largura * 0.17}px`
    : `${altura * 0.17}px ${largura * 0.155}px ${altura * 0.16}px`;
  let fonte = Math.max(15, Math.min(24, area.clientWidth / 19, area.clientHeight / 11));
  conteudo.style.fontSize = `${fonte}px`;
  while (fonte > 14 && area.scrollHeight > area.clientHeight + 1) {
    fonte -= 0.5;
    conteudo.style.fontSize = `${fonte}px`;
  }
}

function responder(n, escolhida, opcoes, box) {
  const botoes = [...box.children];
  botoes.forEach((b, i) => {
    b.disabled = true;
    if (opcoes[i].certa) b.classList.add('certa');
  });
  const fb = $('q-feedback');
  if (escolhida.certa) {
    estado.respondidos[n] = 'acertou';
    estado.pontos += PONTOS_ACERTO;
    fb.className = 'feedback ok';
    fb.textContent = `Você acertou e ganhou mais ${PONTOS_ACERTO} Pontos!! Vá para o próximo baú`;
  } else {
    estado.respondidos[n] = 'errou';
    botoes[opcoes.indexOf(escolhida)].classList.add('errada');
    fb.className = 'feedback no';
    fb.textContent = 'Você errou e não ganhou ponto!! Vá para o próximo baú';
  }
  fb.classList.remove('oculto');
  tocarSom(escolhida.certa ? 'acerto' : 'erro');
  atualizarPlacar();
  desenharGrade();
  const fim = Object.keys(estado.respondidos).length >= totalPerguntas();
  const c = $('q-continuar');
  c.textContent = fim ? 'Ver resultado' : 'Continuar';
  c.classList.remove('oculto');
  c.onclick = () => fecharPergunta(false);
  ajustarCartao();
  c.scrollIntoView({ block: 'nearest' });
}

// Fecha a pergunta sem mexer no placar. Pergunta não respondida continua disponível.
function fecharPergunta(voltarParaGrade) {
  $('modal-pergunta').classList.add('oculto');
  estado.modalAberto = false;
  estado.ultimaLeitura = Date.now();
  const feitos = Object.keys(estado.respondidos).length;
  if (feitos >= totalPerguntas()) return finalizar();
  if (voltarParaGrade) return abrirGrade();
  if ($('aviso-camera').classList.contains('oculto')) {
    mostrarAviso(feitos ? 'Procure outro baú' : 'Você pode escolher qualquer baú para começar');
  }
}
function abrirGrade() {
  desenharGrade();
  $('painel-manual').classList.remove('oculto');
}
// "✕": fecha primeiro o que estiver aberto (pergunta ou grade); na tela da câmera, sai do jogo.
function botaoFechar() {
  if (!$('painel-ajuda').classList.contains('oculto')) return $('painel-ajuda').classList.add('oculto');
  if (estado.cancelarAnim) {
    estado.cancelarAnim();
    if (estado.peloNumero) abrirGrade();
    return;
  }
  if (estado.modalAberto) return fecharPergunta(estado.peloNumero);
  if (!$('painel-manual').classList.contains('oculto')) return $('painel-manual').classList.add('oculto');
  sair();
}

function finalizar() {
  tocarSom('fim');
  clearInterval(estado.timer);
  pararAR();
  const tempo = Math.min(estado.duracao, tempoUsado());
  const acertos = Object.values(estado.respondidos).filter((x) => x === 'acertou').length;
  const r = lerRanking();
  const lista = r[estado.tema.id] || [];
  const anterior = lista[0];
  const recorde = estado.pontos > 0 && (!anterior || estado.pontos > anterior.pontos ||
    (estado.pontos === anterior.pontos && tempo < anterior.tempo));
  lista.push({ pontos: estado.pontos, tempo, nome: estado.jogador, data: Date.now() });
  lista.sort((a, b) => b.pontos - a.pontos || a.tempo - b.tempo);
  r[estado.tema.id] = lista.slice(0, 5);
  salvarRanking(r);
  $('final-img').src = imagemTema(estado.tema);
  $('final-tema').textContent = estado.jogador ? `${estado.jogador} · ${estado.tema.nome}` : estado.tema.nome;
  $('final-pontos').textContent = estado.pontos;
  $('final-acertos').textContent = `${acertos}/${totalPerguntas()}`;
  $('final-tempo').textContent = fmtTempo(tempo);
  $('final-recorde').classList.toggle('oculto', !recorde);
  mostrarTela('tela-final');
}

function sair() {
  estado.cancelarAnim?.();
  clearInterval(estado.timer);
  pararAR();
  $('modal-pergunta').classList.add('oculto');
  estado.modalAberto = false;
  irParaTemas();
}

/* ---------- AR (MindAR) ---------- */
// Usa targets.mind (gerado em compilar.html a partir de baus/bau1.jpg ... bau10.jpg).
// A ordem das imagens no .mind é a ordem dos baús: índice 0 = baú 1.
function mostrarAviso(texto) {
  $('aviso-ar').textContent = texto;
  $('aviso-ar').classList.remove('oculto');
}
// Caixa no meio da tela quando a câmera não está ligada (texto null = esconder).
function caixaCamera(texto, podeLigar = false) {
  $('aviso-camera').classList.toggle('oculto', !texto);
  $('btn-manual').classList.toggle('oculto', !!texto);
  if (!texto) return;
  $('aviso-ar').classList.add('oculto');
  $('aviso-camera-txt').textContent = texto;
  $('btn-ligar-camera').classList.toggle('oculto', !podeLigar);
  $('btn-sem-camera').classList.toggle('secundario', podeLigar);
}
// Só abre a câmera direto se já houver permissão; senão explica antes de pedir.
async function prepararCamera() {
  const geracao = estado.geracaoAR;
  caixaCamera(null);
  $('aviso-ar').classList.add('oculto');
  let permissao = 'prompt';
  try { permissao = (await navigator.permissions.query({ name: 'camera' })).state; } catch {}
  if (geracao !== estado.geracaoAR) return;
  if (permissao === 'granted') iniciarAR();
  else if (permissao === 'denied' || !navigator.mediaDevices) caixaCamera(MSG_SEM_CAMERA);
  else caixaCamera(MSG_PEDIR_CAMERA, true);
}
async function iniciarAR() {
  const geracao = ++estado.geracaoAR;
  caixaCamera(null);
  $('aviso-ar').classList.add('oculto');
  if (EM_PE.matches) { estado.retomarCamera = true; return; } // começa quando deitar
  estado.retomarCamera = false;
  $('carregando').classList.remove('oculto');
  try {
    const existe = await fetch('targets.mind', { method: 'HEAD' }).then((r) => r.ok).catch(() => false);
    if (!existe) throw new Error('targets.mind indisponível');
    const { MindARThree } = await import('mindar-image-three');
    if (geracao !== estado.geracaoAR) return;
    const mind = new MindARThree({
      container: $('ar-container'),
      imageTargetSrc: 'targets.mind',
      maxTrack: 1,
      uiLoading: 'no',
      uiScanning: 'no',
      uiError: 'no',
    });
    for (let i = 0; i < NUM_BAUS; i++) {
      const anchor = mind.addAnchor(i);
      anchor.onTargetFound = () => lerBau(i + 1);
    }
    estado.mind = mind;
    await mind.start();
    if (geracao !== estado.geracaoAR) return descartarAR(mind); // saiu enquanto a câmera abria
    // Se a câmera mudar de formato (girou), o reconhecimento precisa recomeçar.
    const formato = `${mind.video.videoWidth}x${mind.video.videoHeight}`;
    mind.video.addEventListener('resize', () => {
      if (geracao === estado.geracaoAR && `${mind.video.videoWidth}x${mind.video.videoHeight}` !== formato) { pararAR(); iniciarAR(); }
    });
    $('carregando').classList.add('oculto');
    $('tela-jogo').classList.add('lendo');
    comecarTempo();
    if (!estado.modalAberto) mostrarAviso(Object.keys(estado.respondidos).length ? 'Procure outro baú' : 'Você pode escolher qualquer baú para começar');
    mind.renderer.setAnimationLoop(() => mind.renderer.render(mind.scene, mind.camera));
  } catch (e) {
    console.error(e);
    if (geracao !== estado.geracaoAR) return;
    estado.mind = null;
    $('carregando').classList.add('oculto');
    caixaCamera(MSG_SEM_CAMERA);
  }
}
function pararAR() {
  estado.geracaoAR++;
  estado.retomarCamera = false;
  $('carregando').classList.add('oculto');
  $('tela-jogo').classList.remove('lendo');
  const m = estado.mind;
  estado.mind = null;
  if (m) descartarAR(m);
  $('ar-container').innerHTML = '';
}
function descartarAR(m) {
  try { m.renderer.setAnimationLoop(null); m.stop(); } catch (e) { console.warn(e); }
}

/* ---------- inicialização ---------- */
function fecharApp() {
  window.close(); // o navegador quase sempre ignora
  toast('Pode fechar o aplicativo.', 4000);
}

async function init() {
  const resp = await fetch('data/temas.json');
  estado.temas = (await resp.json()).temas;
  $('btn-sair').addEventListener('click', botaoFechar);
  for (const id of ['btn-manual', 'btn-sem-camera']) $(id).addEventListener('click', () => { comecarTempo(); abrirGrade(); });
  $('btn-ligar-camera').addEventListener('click', iniciarAR);
  $('btn-fechar-manual').addEventListener('click', () => $('painel-manual').classList.add('oculto'));
  $('btn-de-novo').addEventListener('click', () => irParaTempo(estado.tema));
  $('form-jogador').addEventListener('submit', salvarJogador);
  $('form-tempo').addEventListener('submit', confirmarTempo);
  $('btn-menos').addEventListener('click', () => mudarMinutos(-1));
  $('btn-mais').addEventListener('click', () => mudarMinutos(1));
  $('tempo-min').addEventListener('change', () => mudarMinutos(0));
  $('btn-pular').addEventListener('click', pularJogador);
  $('btn-voltar-inicio').addEventListener('click', () => (jogadorVeioDosTemas ? irParaTemas() : mostrarTela('tela-termos')));
  $('btn-voltar-temas').addEventListener('click', irParaTemas);
  $('btn-voltar-jogador').addEventListener('click', irParaJogador);
  const perguntarSair = (aberto) => $('painel-sair').classList.toggle('oculto', !aberto);
  for (const id of ['btn-sair-jogador', 'btn-sair-temas']) $(id).addEventListener('click', () => { perguntarSair(true); $('btn-sair-nao').focus(); });
  $('btn-sair-nao').addEventListener('click', () => perguntarSair(false));
  $('btn-sair-sim').addEventListener('click', () => { perguntarSair(false); mostrarTela('tela-termos'); fecharApp(); }); // se não fechar, fica na abertura
  $('btn-gire-ok').addEventListener('click', () => $('gire').classList.add('dispensado')); // o toque sobe até #gire, que deita a tela
  $('btn-gire-fechar').addEventListener('click', (e) => {
    e.stopPropagation(); // fechar não deve pedir tela cheia
    fecharApp();
  });
  $('btn-final-sair').addEventListener('click', () => { irParaJogador(); fecharApp(); }); // se não fechar, fica no começo
  $('btn-ver-ranking').addEventListener('click', () => { desenharRanking(); $('painel-ranking').classList.remove('oculto'); });
  $('btn-temas').addEventListener('click', irParaTemas);
  $('btn-como').addEventListener('click', () => $('painel-como').classList.remove('oculto'));
  $('btn-ranking').addEventListener('click', () => $('painel-ranking').classList.remove('oculto'));
  document.querySelectorAll('.painel-menu').forEach((p) => p.addEventListener('click', (e) => {
    if (e.target === p || e.target.closest('.fechar')) p.classList.add('oculto');
  }));
  $('btn-som').addEventListener('click', alternarMusica);
  $('btn-som-jogo').addEventListener('click', alternarMusica);
  desenharBotaoSom();
  for (const tipo of ['pointerup', 'click', 'keydown']) addEventListener(tipo, primeiroToque, true);
  document.addEventListener('visibilitychange', atualizarMusica);
  addEventListener('resize', medirRoda);
  $('btn-limpar-ranking').addEventListener('click', () => {
    if (confirm('Apagar o ranking deste aparelho?')) { salvarRanking({}); desenharRanking(); }
  });
  $('btn-ajuda').addEventListener('click', () => $('painel-ajuda').classList.remove('oculto'));
  $('btn-fechar-ajuda').addEventListener('click', () => $('painel-ajuda').classList.add('oculto'));
  $('gire').addEventListener('click', deitarTela);
  EM_PE.addEventListener('change', mudouPosicao);
  iniciarTermos();
  carregarAnimacao();
  $('versao').textContent = `Versão ${VERSAO_APP}`;
  addEventListener('resize', ajustarCartao);
  document.fonts?.addEventListener('loadingdone', ajustarCartao);
  manterAtualizado();
}

// Procura versão nova ao abrir e sempre que o app volta para a tela; quando ela assume,
// recarrega sozinho, mas nunca no meio de uma partida.
function manterAtualizado() {
  if (!('serviceWorker' in navigator)) return;
  const sw = navigator.serviceWorker;
  const jaTinha = !!sw.controller;
  let pendente = false;
  const recarregar = () => {
    if (pendente && !$('tela-jogo').classList.contains('ativa')) { pendente = false; location.reload(); }
  };
  sw.addEventListener('controllerchange', () => { if (jaTinha) { pendente = true; recarregar(); } });
  sw.register('sw.js', { updateViaCache: 'none' }).then((reg) => {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;
      reg.update().catch(() => {});
      recarregar();
    });
  }).catch(console.warn);
  document.addEventListener('click', (e) => { if (e.target.closest('#btn-temas, #btn-sair')) setTimeout(recarregar, 0); });
}
init();
