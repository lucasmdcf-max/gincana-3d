// Gincana 3D - PWA
// Lógica baseada no app original: 10 baús (marcadores), pergunta por baú,
// +100 pontos por acerto, cronômetro, baú já respondido não conta de novo.

const VERSAO_APP = 10; // subir junto com VERSAO em sw.js
const PONTOS_ACERTO = 100;
const NUM_BAUS = 10;
const $ = (id) => document.getElementById(id);
const TOQUE = matchMedia('(pointer: coarse)');
const EM_PE = matchMedia('(orientation: portrait) and (pointer: coarse)'); // mesma regra de .gire no CSS

const estado = {
  temas: [],
  tema: null,
  respondidos: {},   // { nBau: 'acertou' | 'errou' }
  pontos: 0,
  inicio: 0,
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
  if (aceitou) return irParaTemas();
  $('aceito').addEventListener('change', (e) => ($('btn-aceitar').disabled = !e.target.checked));
  $('btn-aceitar').addEventListener('click', () => {
    try { localStorage.setItem('gincana-termos', '1'); } catch {}
    destravarSom();
    deitarTela();
    irParaTemas();
  });
}

/* ---------- temas ---------- */
function irParaTemas() {
  const box = $('lista-temas');
  box.innerHTML = '';
  estado.temas.forEach((t) => {
    const b = document.createElement('button');
    b.className = 'tema' + (t.padrao ? ' padrao' : '');
    b.innerHTML = `<span>${t.nome}</span><small>${t.perguntas.length} perguntas</small>`;
    b.addEventListener('click', () => iniciarJogo(t));
    box.appendChild(b);
  });
  desenharRanking();
  mostrarTela('tela-temas');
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
    d.innerHTML = `<span>${t.nome}</span><span>${m.pontos} pts &middot; ${fmtTempo(m.tempo)}</span>`;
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
  estado.inicio = Date.now();
  estado.paradoDesde = 0;
  relogio();
  desenharGrade();
  desenharCasas();
  pararAR();
  $('painel-manual').classList.add('oculto');
  $('painel-ajuda').classList.add('oculto');
  $('modal-pergunta').classList.add('oculto');
  mostrarTela('tela-jogo');
  clearInterval(estado.timer);
  estado.timer = setInterval(atualizarPlacar, 500);
  prepararCamera();
}
function totalPerguntas() { return Math.min(NUM_BAUS, estado.tema.perguntas.length); }
function atualizarPlacar() {
  $('pontos').textContent = estado.pontos;
  $('progresso').textContent = `${Object.keys(estado.respondidos).length}/${totalPerguntas()}`;
  if (!estado.paradoDesde) $('tempo').textContent = fmtTempo(Math.floor((Date.now() - estado.inicio) / 1000));
}
// O tempo parado não conta no cronômetro nem no ranking.
function relogio() {
  const parado = EM_PE.matches || !!estado.cancelarAnim;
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

// iPhone só deixa tocar com som um elemento que já recebeu play() dentro de um toque.
function destravarSom() {
  try {
    somCtx ||= new (window.AudioContext || window.webkitAudioContext)();
    somCtx.resume();
  } catch (e) { console.warn(e); }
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

// Escolhe o formato do cartão (normal, alto ou largo) conforme o espaço livre, sem deformar cantos
// nem gemas, e reduz a fonte até o texto caber na área creme (se não couber, essa área rola).
function ajustarCartao() {
  if (!estado.modalAberto) return;
  const modal = $('modal-pergunta');
  const cartao = $('pergaminho');
  const area = $('perg-area');
  const conteudo = $('perg-conteudo');
  const cs = getComputedStyle(modal);
  const w = modal.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const h = modal.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
  let formato = 'normal';
  let largura = Math.min(w, h * 1.12, 680);
  let altura = largura / 1.12;
  if (altura < 540) {
    if (h > w * 1.05) {
      formato = 'alto';
      largura = Math.min(w, 560, h * 0.75);
      altura = Math.min(h, largura / 0.6);
    } else if (w > h * 1.35) {
      formato = 'largo';
      largura = Math.min(w, h * 2.1, 900);
      altura = Math.min(h, largura / 1.6);
    }
  }
  cartao.classList.toggle('alto', formato === 'alto');
  cartao.classList.toggle('largo', formato === 'largo');
  cartao.style.width = `${largura}px`;
  cartao.style.height = `${altura}px`;
  const e = formato === 'alto' ? largura / 1440 : altura / 1285; // escala da moldura
  cartao.style.padding = `${155 * e}px ${145 * e}px ${165 * e}px`;
  let fonte = Math.max(15, Math.min(22, area.clientWidth / 17, area.clientHeight / 12));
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
  const tempo = Math.floor((Date.now() - estado.inicio) / 1000);
  const acertos = Object.values(estado.respondidos).filter((x) => x === 'acertou').length;
  const r = lerRanking();
  const lista = r[estado.tema.id] || [];
  const anterior = lista[0];
  const recorde = estado.pontos > 0 && (!anterior || estado.pontos > anterior.pontos ||
    (estado.pontos === anterior.pontos && tempo < anterior.tempo));
  lista.push({ pontos: estado.pontos, tempo, data: Date.now() });
  lista.sort((a, b) => b.pontos - a.pontos || a.tempo - b.tempo);
  r[estado.tema.id] = lista.slice(0, 5);
  salvarRanking(r);
  $('final-tema').textContent = estado.tema.nome;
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
async function init() {
  const resp = await fetch('data/temas.json');
  estado.temas = (await resp.json()).temas;
  $('btn-sair').addEventListener('click', botaoFechar);
  $('btn-manual').addEventListener('click', abrirGrade);
  $('btn-sem-camera').addEventListener('click', abrirGrade);
  $('btn-ligar-camera').addEventListener('click', iniciarAR);
  $('btn-fechar-manual').addEventListener('click', () => $('painel-manual').classList.add('oculto'));
  $('btn-de-novo').addEventListener('click', () => iniciarJogo(estado.tema));
  $('btn-temas').addEventListener('click', irParaTemas);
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
