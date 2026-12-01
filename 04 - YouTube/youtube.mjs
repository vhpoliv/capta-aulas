// YOUTUBE EM LOTE: vídeo, vários vídeos, playlist ou canal inteiro, salvos na mesma #CURSOS do Capta.
// Legenda primeiro (yt-dlp, sem baixar o vídeo). Primeiro pergunta quais legendas o vídeo tem e baixa só a certa:
// português; se o vídeo não for em português, a do idioma original. Sem legenda nenhuma, baixa só o áudio para
// uma pasta "T - ", e o transcritor do Capta (02 - Transcribe) transcreve no seu computador.
//
// uso:
//   node youtube.mjs <url> [outra-url ...]          vídeo, short ou playlist
//   node youtube.mjs --canal @handle --limite 20    os vídeos mais recentes de um canal
//   node youtube.mjs --lista urls.txt               um endereço por linha
//   node youtube.mjs ... --audio                    ignora a legenda e baixa o áudio
// Pula o que já está salvo.
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = join(dirname(fileURLToPath(import.meta.url)), '..', '#CURSOS', 'YouTube');
const argv = process.argv.slice(2);
const opcao = (n) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : undefined; };
const LIMITE = Number(opcao('limite') || 30);
const SO_AUDIO = argv.includes('--audio');
const COMUM = ['--no-update', '--js-runtimes', 'node'];
// Duas formas de consultar o YouTube: às vezes uma responde sem a legenda e a outra responde com ela.
const CLIENTE = ['--extractor-args', 'youtube:player_client=android,web'];
const CLIENTES = [CLIENTE, [], CLIENTE];

function ytdlp(args, cliente = CLIENTE) {
  const r = spawnSync('yt-dlp', [...COMUM, ...cliente, ...args], {
    encoding: 'utf8', maxBuffer: 128 * 1024 * 1024, env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' },
  });
  if (r.error?.code === 'ENOENT') { console.error('Não achei o yt-dlp. Instale com: winget install yt-dlp.yt-dlp'); process.exit(1); }
  return { saida: r.stdout || '', tudo: `${r.stdout || ''}${r.stderr || ''}` };
}
const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms));
const nomePasta = (s, n) => String(s || '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '-').replace(/\s+/g, ' ').slice(0, n).replace(/^[ .]+|[ .]+$/g, '') || 'sem-nome';
const ultimoErro = (tudo) => tudo.split(/\r?\n/).filter((l) => l.startsWith('ERROR')).pop()?.slice(0, 160);
// quando o YouTube pede para esperar (429), a pausa é maior
const pausa = (tudo, t) => dormir(/429/.test(tudo) ? t * 30_000 : t * 5_000);

// ids já salvos (lidos do aula.json), para pular sem perguntar nada ao YouTube
function salvos(pasta, achados = new Set()) {
  if (!existsSync(pasta)) return achados;
  for (const e of readdirSync(pasta, { withFileTypes: true })) {
    const p = join(pasta, e.name);
    if (e.isDirectory()) salvos(p, achados);
    else if (e.name === 'aula.json') {
      try { const m = JSON.parse(readFileSync(p, 'utf8')); if (m.completo) achados.add(m.video_id); } catch { /* arquivo cortado: refaz */ }
    }
  }
  return achados;
}

// Vídeo avulso: o id já está no endereço. Playlist e canal: pergunta ao YouTube, com três tentativas,
// e avisa quando a lista não vem (nunca responde "0 vídeos" como se estivesse tudo certo).
async function abrir(u) {
  const direto = u.match(/(?:[?&]v=|youtu\.be\/|\/shorts\/|\/live\/)([\w-]{11})/)?.[1];
  if (direto) return [direto];
  for (let t = 1; t <= 3; t++) {
    const r = ytdlp(['--flat-playlist', '--playlist-end', String(LIMITE), '--print', '%(id)s', u]);
    const achados = r.saida.split(/\r?\n/).map((l) => l.trim()).filter((l) => /^[\w-]{11}$/.test(l));
    if (achados.length) return achados;
    if (t < 3) await pausa(r.tudo, t);
    else {
      console.error(`Não consegui listar: ${u}\n${ultimoErro(r.tudo) || 'o YouTube não devolveu vídeos'}`);
      process.exitCode = 1;
    }
  }
  return [];
}

// Qual legenda baixar. A tradução automática fica de fora: o YouTube costuma recusar e ela distorce o texto.
function escolher(j) {
  const doAutor = Object.keys(j.subtitles || {}).filter((k) => k !== 'live_chat');
  const automaticas = Object.keys(j.automatic_captions || {});
  const original = automaticas.find((k) => k.endsWith('-orig'));
  const idioma = (j.language || original?.replace(/-orig$/, '') || '').split('-')[0];
  const mesmo = (k) => idioma && k.split('-')[0] === idioma;
  const opcoes = [
    [doAutor.find((k) => k === 'pt-BR') || doAutor.find((k) => /^pt(-|$)/.test(k)), false],
    [automaticas.find((k) => /^pt(-\w+)?-orig$/.test(k)), true],
    [doAutor.find(mesmo), false],
    [original, true],
    [automaticas.find((k) => k === idioma), true],
    [doAutor[0], false],
    [automaticas.find((k) => k === 'en') || automaticas[0], true], // último recurso: qualquer legenda é melhor que nenhuma
  ];
  const achada = opcoes.find(([lingua]) => lingua);
  return { legenda: achada ? { lingua: achada[0], automatica: achada[1] } : null, idioma };
}

// Título, canal, data e a legenda escolhida. Uma resposta sem legenda não basta para concluir que o vídeo não
// tem: consulta de novo, da outra forma.
async function consultar(url) {
  let info = null, erro = 'o YouTube não entregou os dados do vídeo';
  for (const [t, cliente] of CLIENTES.entries()) {
    const r = ytdlp(['-J', '--skip-download', '--ignore-no-formats-error', url], cliente);
    try {
      const j = JSON.parse(r.saida);
      if (j.title) info = { titulo: j.title, canal: j.channel || j.uploader || 'canal', dia: j.upload_date || '', ...escolher(j) };
    } catch { erro = ultimoErro(r.tudo) || erro; }
    if (info?.legenda) break;
    if (t < CLIENTES.length - 1) await pausa(r.tudo, info ? 1 : t + 1);
  }
  return info || { erro };
}

async function baixarLegenda(pasta, url, { lingua, automatica }) {
  const destino = join(pasta, `legenda.${lingua}.vtt`);
  let erro = 'a legenda não baixou';
  for (const [t, cliente] of CLIENTES.entries()) {
    const r = ytdlp(['--skip-download', '--ignore-no-formats-error', automatica ? '--write-auto-subs' : '--write-subs',
      '--sub-langs', lingua, '--sub-format', 'vtt', '-o', join(pasta, 'legenda.%(ext)s'), url], cliente);
    if (existsSync(destino)) return { vtt: destino };
    erro = ultimoErro(r.tudo) || erro;
    if (t < CLIENTES.length - 1) await pausa(r.tudo, t + 1);
  }
  return { erro };
}

// parágrafos limpos: sem tempos, sem marcação e sem a linha repetida da legenda automática
function vttParaTexto(vtt) {
  const linhas = [];
  for (let l of vtt.split(/\r?\n/)) {
    l = l.trim();
    if (!l || /^(WEBVTT|Kind:|Language:|NOTE)/.test(l) || l.includes('-->') || /^\d+$/.test(l)) continue;
    l = l.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').trim();
    if (l && linhas[linhas.length - 1] !== l) linhas.push(l);
  }
  return linhas.join(' ').replace(/\s+/g, ' ').trim();
}

const entradas = argv.filter((a) => /^https?:\/\//.test(a));
if (opcao('lista')) entradas.push(...readFileSync(opcao('lista'), 'utf8').split(/\r?\n/).map((l) => l.trim()).filter(Boolean));
if (opcao('canal')) entradas.push(`https://www.youtube.com/${opcao('canal').replace(/^@?/, '@')}/videos`);
if (!entradas.length) {
  console.error('uso: node youtube.mjs <url ...> | --canal @handle [--limite N] | --lista arquivo.txt   [--audio]');
  process.exit(1);
}

const todos = [];
for (const u of entradas) todos.push(...await abrir(u));
const ids = [...new Set(todos)];
const ja = salvos(BASE);
const fila = ids.filter((id) => !ja.has(id));
console.log(`${ids.length} vídeos · ${ids.length - fila.length} já salvos · ${fila.length} por fazer`);

const falhas = [];
for (const [i, id] of fila.entries()) {
  const url = `https://www.youtube.com/watch?v=${id}`;
  const falhou = (motivo) => { falhas.push(`${url}  ${motivo}`); console.log(`  FALHOU: ${motivo}`); };
  const info = await consultar(url);
  console.log(`[${i + 1}/${fila.length}] ${info.titulo || url}`);
  if (info.erro) { falhou(info.erro); continue; }
  const data = /^\d{8}$/.test(info.dia) ? `${info.dia.slice(0, 4)}-${info.dia.slice(4, 6)}-${info.dia.slice(6)}` : '';
  const nome = nomePasta(data ? `${data} - ${info.titulo}` : info.titulo, 55);
  const canalPasta = join(BASE, nomePasta(info.canal, 40));
  // "idioma" é o que o transcritor usa quando o vídeo não tem legenda ('auto' = ele descobre)
  const meta = { plataforma: 'youtube', idioma: info.idioma || 'auto', secao: info.canal, trilha: '', titulo: info.titulo, data, url, video_id: id };
  const gravaMeta = (onde) => writeFileSync(join(onde, 'aula.json'), JSON.stringify({ ...meta, completo: true }, null, 1), 'utf8');

  if (info.legenda && !SO_AUDIO) {
    const pasta = join(canalPasta, nome);
    mkdirSync(pasta, { recursive: true });
    const r = await baixarLegenda(pasta, url, info.legenda);
    if (r.erro) { rmSync(pasta, { recursive: true, force: true }); falhou(`a legenda ${info.legenda.lingua} existe, mas não baixou (${r.erro})`); continue; }
    const bruto = readFileSync(r.vtt, 'utf8');
    const arq = nomePasta(info.titulo, 45);
    rmSync(r.vtt);
    writeFileSync(join(pasta, `${arq}.vtt`), bruto, 'utf8');
    writeFileSync(join(pasta, `${arq}.txt`), `${vttParaTexto(bruto)}\n`, 'utf8');
    gravaMeta(pasta);
    console.log(`  ok pela legenda (${info.legenda.lingua}, ${info.legenda.automatica ? 'automática' : 'do autor'})`);
    continue;
  }

  // sem legenda: só o áudio, numa pasta "T - " que o transcritor do Capta reconhece
  const pastaT = join(canalPasta, `T - ${nome}`);
  mkdirSync(pastaT, { recursive: true });
  const audio = join(pastaT, 'audio.m4a');
  let erro = 'o áudio não baixou';
  for (const [t, cliente] of CLIENTES.entries()) {
    const r = ytdlp(['-f', 'bestaudio/best', '-x', '--audio-format', 'm4a', '-o', join(pastaT, 'audio.%(ext)s'), url], cliente);
    if (existsSync(audio)) break;
    erro = ultimoErro(r.tudo) || erro;
    if (t < CLIENTES.length - 1) await pausa(r.tudo, t + 1);
  }
  if (existsSync(audio)) { gravaMeta(pastaT); console.log(`  ${SO_AUDIO ? 'áudio' : 'sem legenda: áudio'} salvo para transcrever`); }
  else { rmSync(pastaT, { recursive: true, force: true }); falhou(erro); }
}

console.log(`\nFim: ${fila.length - falhas.length} salvos, ${falhas.length} falhas. Pasta: ${BASE}`);
if (falhas.length) { console.log(`${falhas.join('\n')}\nRodar de novo tenta só o que faltou.`); process.exitCode = 1; }
