const SERVIDOR = 'http://localhost:8765';
const $ = (id) => document.getElementById(id);
let tabId = null;
let aulasDaTrilha = [];
let urlDaAula = '';
let capturadas = [];   // tudo que o servidor já viu (status, link)
let errosLista = [];
let cursoInteiro = false; // Curseduca: a "trilha" é o curso todo, cada aula com o seu módulo

const STATUS = {
  na_fila: 'na fila',
  baixando_legenda: 'buscando legenda',
  legenda: 'legenda salva ✓',
  baixando_audio: 'sem legenda, baixando áudio',
  transcrevendo: 'transcrevendo',
  baixado: 'áudio baixado ✓',
  concluido: 'transcrita ✓',
  erro: 'erro',
};

function aviso(texto, tipo = '') {
  $('aviso').hidden = !texto;
  $('aviso').textContent = texto || '';
  $('aviso').className = `aviso ${tipo}`;
}

const norm = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const FEITA = ['legenda', 'concluido', 'baixado', 'na_fila', 'baixando_legenda', 'baixando_audio', 'transcrevendo'];

function jaCapturada(titulo, url) {
  return capturadas.find((a) => a.status !== 'erro' && ((url && a.url === url) || (titulo && norm(a.titulo) === norm(titulo))));
}

function conferirJaFeito() {
  if (!capturadas.length) return;
  const t = $('titulo').value.trim();
  const feita = jaCapturada(t, urlDaAula);
  const comErro = capturadas.find((a) => a.status === 'erro' && ((urlDaAula && a.url === urlDaAula) || norm(a.titulo) === norm(t)));
  if (feita) {
    aviso(`Já capturada ✓ (${STATUS[feita.status] || feita.status}). Não precisa abrir de novo.`, 'ok');
    $('btnAula').textContent = 'Capturar de novo';
  } else if (comErro) {
    aviso('Esta aula deu erro antes. Clique em capturar pra tentar de novo.', 'erro');
  }
  if (aulasDaTrilha.length > 1) {
    const feitas = aulasDaTrilha.filter((x) => jaCapturada(x.titulo, x.url)).length;
    const faltam = aulasDaTrilha.length - feitas;
    $('qtdAulas').textContent = `${aulasDaTrilha.length} (${feitas} já capturadas, faltam ${faltam})`;
  }
}

function campos() {
  return { titulo: $('titulo').value.trim(), secao: $('secao').value.trim(),
           trilha: $('trilha').value.trim(), data: $('data').value.trim() };
}

async function carregarAula() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  tabId = tab.id;
  $('blocoAuto').hidden = !/subido\.com\.br/.test(tab.url || '');
  const info = await chrome.runtime.sendMessage({ tipo: 'coletar', tabId });
  if (!info || info.erro) {
    aviso(`Não consegui ler esta página: ${info?.erro || 'sem resposta'}`, 'erro');
    return;
  }
  $('titulo').value = info.titulo || '';
  $('secao').value = info.secao || '';
  $('trilha').value = info.trilha || '';
  $('data').value = info.data || '';
  $('adaptador').textContent = info.adaptador;
  $('stream').textContent = info.stream ? (info.panda ? 'Panda Video ✓' : 'detectado ✓') : 'não encontrado ✗';
  $('legenda').textContent = info.legenda ? `${info.legenda.idioma} ✓` : (info.panda ? 'não tem (baixa o áudio)' : '—');
  $('materiais').textContent = info.materiais?.length || 0;
  $('btnAula').disabled = !info.stream && !info.legenda;
  if (!info.stream && !info.legenda) aviso('Nenhum vídeo detectado. Dê play na aula e reabra esta janela.');

  urlDaAula = info.url;
  aulasDaTrilha = info.aulas || [];
  cursoInteiro = !!info.cursoInteiro;
  $('blocoTrilha').hidden = aulasDaTrilha.length < (cursoInteiro ? 1 : 2);
  $('qtdAulas').textContent = aulasDaTrilha.length;
  if (cursoInteiro) {
    $('explicaTrilha').textContent = `${aulasDaTrilha.length} aulas com vídeo neste curso (todos os módulos). ` +
      'Cada aula vai pra pasta do seu módulo. Pode pedir vários cursos: eles entram numa fila.';
    $('btnTrilha').textContent = 'Capturar curso inteiro';
  }
}

$('btnAula').addEventListener('click', async () => {
  $('btnAula').disabled = true;
  aviso('Enviando…');
  const r = await chrome.runtime.sendMessage({ tipo: 'enviar', tabId, campos: campos() });
  if (!r?.ok) return aviso(`Erro: ${r?.erro || 'servidor desligado?'}`, 'erro');
  const res = r.resultado?.[0];
  aviso(res?.nova === false ? 'Esta aula já foi capturada antes.' : 'Aula enviada pra fila ✓', 'ok');
  atualizarFila();
});

$('btnTrilha').addEventListener('click', async () => {
  const { secao, trilha } = campos();
  if (!cursoInteiro && (!secao || !trilha)) return aviso('Preencha Seção e Trilha antes (viram as pastas em #CURSOS).', 'erro');
  if (cursoInteiro && !secao) return aviso('A página ainda não carregou o curso. Reabra esta janela.', 'erro');
  const btn = $('btnTrilha');
  if (!btn.dataset.confirmar) {
    btn.dataset.confirmar = '1';
    btn.textContent = `Confirmar: ${aulasDaTrilha.filter((x) => !jaCapturada(x.titulo, x.url)).length || aulasDaTrilha.length} aulas que faltam de "${cursoInteiro ? secao : trilha}"`;
    aviso('Vou abrir uma aba em segundo plano e percorrer cada aula. Clique de novo para confirmar.');
    return;
  }
  aviso(cursoInteiro ? 'Curso na fila ✓. Pode fechar esta janela e pedir o próximo curso.'
    : 'Trilha em andamento. Pode fechar esta janela, a captura continua.', 'ok');
  const faltando = aulasDaTrilha.filter((x) => !jaCapturada(x.titulo, x.url));
  await chrome.runtime.sendMessage({ tipo: 'trilha', url: urlDaAula, aulas: faltando.length ? faltando : aulasDaTrilha, secao, trilha, cursoInteiro });
  $('btnTrilha').disabled = true;
});

async function atualizarTrilha() {
  const { trilha: t, trilhasNaFila: n = 0 } = await chrome.storage.session.get(['trilha', 'trilhasNaFila']);
  if (!t) return;
  const txt = t.ativo
    ? `${t.nome}: ${t.feitas}/${t.total} — ${t.atual}`
    : `Última execução (${t.nome}): ${t.feitas}/${t.total}${t.erros.length ? `. ${t.erros.length} erro(s): ${t.erros.slice(0, 3).join(' | ')}` : '. sem erros'}`;
  if ($('progressoAuto')) $('progressoAuto').textContent = txt;
  if (!cursoInteiro) $('btnTrilha').disabled = t.ativo; // curso inteiro: pode enfileirar outro
  const fila = n > 1 ? ` · ${n - 1} na fila` : '';
  $('progressoTrilha').textContent = t.ativo
    ? `${t.nome ? `${t.nome}: ` : ''}${t.feitas + 1}/${t.total} — ${t.atual}${fila}`
    : `Última trilha: ${t.feitas}/${t.total} aulas enviadas${t.erros.length ? `, ${t.erros.length} com erro` : ''}.`;
  if (t.erros.length) $('progressoTrilha').title = t.erros.join('\n');
}

let emAndamento = 0;

$('btnLigar').addEventListener('click', async () => {
  $('btnLigar').disabled = true;
  $('btnLigar').textContent = 'Ligando…';
  try {
    const r = await chrome.runtime.sendNativeMessage('capta.servidor', { acao: 'ligar' });
    if (!r?.ok) throw new Error(r?.erro || 'sem resposta');
    for (let i = 0; i < 20 && !(await atualizarFila()); i++) await new Promise((ok) => setTimeout(ok, 500));
  } catch (e) {
    aviso(`Não consegui ligar o servidor: ${e.message}. Rode o registrar.bat da pasta "01 - Capture - Servidor" (uma vez só).`, 'erro');
  }
  $('btnLigar').disabled = false;
  $('btnLigar').textContent = 'Ligar servidor';
});

$('btnDesligar').addEventListener('click', async () => {
  const btn = $('btnDesligar');
  if (emAndamento && !btn.dataset.confirmar) {
    btn.dataset.confirmar = '1';
    btn.textContent = `Confirmar: ${emAndamento} aula(s) em andamento voltam pra fila`;
    return;
  }
  delete btn.dataset.confirmar;
  btn.textContent = 'Desligar servidor';
  await fetch(`${SERVIDOR}/desligar`, { method: 'POST' }).catch(() => {});
  setTimeout(atualizarFila, 800);
});

$('btnAuto').addEventListener('click', async () => {
  $('btnAuto').disabled = true;
  const r = await chrome.runtime.sendMessage({ tipo: 'automatizarSubido', tabIdOrigem: tabId }).catch((e) => ({ ok: false, erro: String(e) }));
  if (!r?.ok) { aviso(`Não iniciou: ${r?.erro || 'sem resposta do background'}`, 'erro'); $('btnAuto').disabled = false; return; }
  aviso('Automação do Subido PRO em andamento. Acompanhe pela fila; pode fechar esta janela.', 'ok');
});

$('btnErros').addEventListener('click', async () => {
  $('btnErros').disabled = true;
  const itens = errosLista.filter((a) => a.url).map((a) => ({ url: a.url, titulo: a.titulo, secao: a.secao, trilha: a.trilha }));
  await chrome.runtime.sendMessage({ tipo: 'porLink', itens });
  aviso(`${itens.length} aula(s) com erro em recaptura pelo link. Pode fechar esta janela.`, 'ok');
});

async function atualizarFila() {
  try {
    const r = await fetch(`${SERVIDOR}/status`).then((x) => x.json());
    $('servidor').textContent = 'servidor ligado';
    $('servidor').className = 'pill ok';
    $('btnLigar').hidden = true;
    $('btnDesligar').hidden = false;
    emAndamento = r.aulas.filter((a) => !['concluido', 'baixado', 'legenda', 'erro'].includes(a.status)).length;
    capturadas = r.aulas;
    errosLista = r.aulas.filter((a) => a.status === 'erro');
    $('blocoErros').hidden = !errosLista.length;
    $('qtdErros').textContent = `${errosLista.length} aula(s) com erro. O link de cada uma fica salvo em #CURSOS\ERROS.md.`;
    $('btnErros').disabled = false;
    conferirJaFeito();
    $('tituloFila').textContent = `Fila de captura (${r.aulas.length} vistas)`;
    const ul = $('fila');
    ul.innerHTML = '';
    if (!r.aulas.length) ul.innerHTML = '<li class="detalhes">Nenhuma aula ainda.</li>';
    const ordem = [...r.aulas.filter((a) => a.status === 'erro' || !['concluido', 'baixado', 'legenda'].includes(a.status)), ...r.aulas.filter((a) => ['concluido', 'baixado', 'legenda'].includes(a.status)).slice(0, 8)];
    for (const a of ordem) {
      const li = document.createElement('li');
      li.className = a.status;
      const andamento = ['baixando_audio', 'transcrevendo'].includes(a.status);
      li.innerHTML = `<div class="t"></div><div class="s"></div>${andamento ? `<div class="barra"><i style="width:${a.progresso}%"></i></div>` : ''}`;
      li.querySelector('.t').textContent = a.titulo || '(sem título)';
      li.querySelector('.s').textContent =
        `${a.trilha || ''} · ${STATUS[a.status] || a.status}${andamento ? ` ${a.progresso}%` : ''}${a.erro ? ` — ${a.erro}` : ''}`;
      li.title = a.pasta;
      ul.appendChild(li);
    }
    return true;
  } catch {
    $('servidor').textContent = 'servidor desligado';
    $('servidor').className = 'pill off';
    $('btnLigar').hidden = false;
    $('btnDesligar').hidden = true;
    $('fila').innerHTML = '<li class="detalhes">Clique em "Ligar servidor" acima.</li>';
    return false;
  }
}

carregarAula();
atualizarFila();
atualizarTrilha();
setInterval(() => { atualizarFila(); atualizarTrilha(); }, 2000);
