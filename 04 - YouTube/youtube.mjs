// YOUTUBE EM LOTE: vídeo, vários vídeos, playlist ou canal inteiro, salvos na mesma #CURSOS do Capta.
// Legenda primeiro (yt-dlp, sem baixar o vídeo). Sem legenda, baixa só o áudio para uma pasta "T - ",
// e o transcritor do Capta (02 - Transcribe) transcreve no seu computador.
//
// O YouTube às vezes recusa por excesso de pedidos (erro 429): o script espera e tenta de novo.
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
const TENTATIVAS = 4;
const COMUM = ['--no-update', '--js-runtimes', 'node'];
// Duas formas de consultar o YouTube: às vezes uma responde sem a legenda e a outra responde com ela.
const CLIENTE = ['--extractor-args', 'youtube:player_client=android,web'];

function ytdlp(args, cliente = CLIENTE) {
  const r = spawnSync('yt-dlp', [...COMUM, ...cliente, ...args], {
    encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' },
  });
  if (r.error) { console.error('Não achei o yt-dlp. Instale com: winget install yt-dlp.yt-dlp'); process.exit(1); }
  return { saida: r.stdout || '', tudo: `${r.stdout || ''}${r.stderr || ''}` };
}
const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms));
const nomePasta = (s, n) => String(s || '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '-').replace(/\s+/g, ' ').slice(0, n).replace(/^[ .]+|[ .]+$/g, '') || 'sem-nome';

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

const entradas = argv.filter((a) => /^https?:\/\//.test(a));
if (opcao('lista')) entradas.push(...readFileSync(opcao('lista'), 'utf8').split(/\r?\n/).map((l) => l.trim()).filter(Boolean));
if (opcao('canal')) entradas.push(`https://www.youtube.com/${opcao('canal').replace(/^@?/, '@')}/videos`);
if (!entradas.length) {
  console.error('uso: node youtube.mjs <url ...> | --canal @handle [--limite N] | --lista arquivo.txt   [--audio]');
  process.exit(1);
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
    if (t < 3) await dormir(t * 10_000);
    else {
      console.error(`Não consegui listar: ${u}\n${r.tudo.split(/\r?\n/).filter((l) => l.startsWith('ERROR')).pop() || 'o YouTube não devolveu vídeos'}`);
      process.exitCode = 1;
    }
  }
  return [];
}

const achados = [];
for (const u of entradas) achados.push(...await abrir(u));
const ids = [...new Set(achados)];
const ja = salvos(BASE);
const fila = ids.filter((id) => !ja.has(id));
console.log(`${ids.length} vídeos · ${ids.length - fila.length} já salvos · ${fila.length} por fazer`);

// parágrafos limpos: sem tempos, sem marcação e sem a linha repetida da legenda automática
function vttParaTexto(vtt) {
  const linhas = [];
  for (let l of vtt.split(/\r?\n/)) {
    l = l.trim();
    if (!l || /^(WEBVTT|Kind:|Language:|NOTE)/.test(l) || l.includes('-->') || /^\d+$/.test(l)) continue;
    l = l.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').trim();
    if (l && linhas[linhas.length - 1] !== l) linhas.push(l);
  }
  return linhas.join(' ').replace(/\s+/g, ' ').trim();
}

async function comEspera(args, pronto) {
  for (let t = 1; t <= TENTATIVAS; t++) {
    const { tudo } = ytdlp(args);
    const achado = pronto();
    if (achado) return achado;
    if (!/429|HTTP Error 403/.test(tudo) || t === TENTATIVAS) return null;
    console.log(`  o YouTube pediu para esperar; tento de novo em ${t * 40} s`);
    await dormir(t * 40_000);
  }
  return null;
}

// título, canal e data. O YouTube falha de vez em quando sem motivo: tenta três vezes.
async function dados(url) {
  let erro = 'o YouTube não entregou os dados do vídeo';
  for (let t = 1; t <= 3; t++) {
    const r = ytdlp(['--skip-download', '--print', '%(title)s', '--print', '%(channel)s', '--print', '%(upload_date)s', url]);
    const [titulo, canal, dia] = r.saida.split(/\r?\n/);
    if (titulo) return { titulo, canal, dia };
    erro = r.tudo.split(/\r?\n/).filter((l) => l.startsWith('ERROR')).pop()?.slice(0, 160) || erro;
    if (t < 3) await dormir(t * 10_000);
  }
  return { erro };
}

// Legenda do autor quando existe; senão a automática (pt-orig é a automática do áudio em português).
// Uma resposta sem legenda não basta para concluir que o vídeo não tem: tenta três vezes.
// Devolve { vtt }, {} (sem legenda) ou { erro } (existe ou pode existir, mas o download falhou).
async function legenda(pasta, url) {
  let erro = null;
  for (const [t, cliente] of [CLIENTE, [], CLIENTE].entries()) {
    const { tudo } = ytdlp(['--skip-download', '--write-subs', '--write-auto-subs', '--sub-langs', 'pt-BR,pt-orig,pt', '--sub-format', 'vtt', '-o', join(pasta, 'legenda.%(ext)s'), url], cliente);
    const vtt = ['pt-BR', 'pt-orig', 'pt'].map((l) => join(pasta, `legenda.${l}.vtt`)).find((a) => existsSync(a));
    if (vtt) return { vtt };
    const limite = /429|HTTP Error 403/.test(tudo);
    if (limite || /Unable to download video subtitles|^ERROR/m.test(tudo)) {
      erro = tudo.split(/\r?\n/).filter((l) => /ERROR|subtitles/.test(l)).pop()?.slice(0, 160) || 'a legenda não baixou';
    }
    if (t < 2) await dormir(limite ? (t + 1) * 40_000 : 5_000);
  }
  return erro ? { erro } : {};
}

const falhas = [];
for (const [i, id] of fila.entries()) {
  const url = `https://www.youtube.com/watch?v=${id}`;
  const { titulo, canal, dia, erro } = await dados(url);
  if (!titulo) { falhas.push(`${url}  ${erro}`); console.log(`[${i + 1}/${fila.length}] FALHOU ${url}: ${erro}`); continue; }
  const data = /^\d{8}$/.test(dia) ? `${dia.slice(0, 4)}-${dia.slice(4, 6)}-${dia.slice(6)}` : '';
  const nome = nomePasta(data ? `${data} - ${titulo}` : titulo, 55);
  const canalPasta = join(BASE, nomePasta(canal, 40));
  let pasta = join(canalPasta, nome);
  mkdirSync(pasta, { recursive: true });
  console.log(`[${i + 1}/${fila.length}] ${titulo}`);
  const meta = { plataforma: 'youtube', secao: canal, trilha: '', titulo, data, url, video_id: id };
  const gravaMeta = (onde, completo) => writeFileSync(join(onde, 'aula.json'), JSON.stringify({ ...meta, completo }, null, 1), 'utf8');

  if (!SO_AUDIO) {
    const r = await legenda(pasta, url);
    if (r.erro) {
      rmSync(pasta, { recursive: true, force: true });
      falhas.push(`${url}  ${r.erro}`);
      console.log(`  FALHOU a legenda: ${r.erro}`);
      continue;
    }
    if (r.vtt) {
      const bruto = readFileSync(r.vtt, 'utf8');
      const arq = nomePasta(titulo, 45);
      writeFileSync(join(pasta, `${arq}.vtt`), bruto, 'utf8');
      writeFileSync(join(pasta, `${arq}.txt`), `${vttParaTexto(bruto)}\n`, 'utf8');
      for (const f of readdirSync(pasta).filter((f) => /^legenda\..*\.vtt$/.test(f))) rmSync(join(pasta, f));
      gravaMeta(pasta, true);
      console.log('  ok pela legenda');
      continue;
    }
  }

  // sem legenda: só o áudio, numa pasta "T - " que o transcritor do Capta reconhece
  const pastaT = join(canalPasta, `T - ${nome}`);
  rmSync(pasta, { recursive: true, force: true });
  mkdirSync(pastaT, { recursive: true });
  const audio = join(pastaT, 'audio.m4a');
  const veio = await comEspera(['-f', 'bestaudio/best', '-x', '--audio-format', 'm4a', '-o', join(pastaT, 'audio.%(ext)s'), url],
    () => existsSync(audio) && audio);
  if (veio) { gravaMeta(pastaT, true); console.log('  sem legenda: áudio salvo para transcrever'); }
  else { gravaMeta(pastaT, false); falhas.push(`${url}  sem legenda e o áudio não baixou`); console.log('  FALHOU'); }
}

console.log(`\nFim: ${fila.length - falhas.length} salvos, ${falhas.length} falhas. Pasta: ${BASE}`);
if (falhas.length) console.log(`${falhas.join('\n')}\nRodar de novo tenta só o que faltou.`);
