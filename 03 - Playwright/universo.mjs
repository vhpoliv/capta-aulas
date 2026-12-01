// UNIVERSO SUBIDO EM LOTE: percorre um curso (módulo por módulo, aula por aula) e entrega cada aula ao Capta.
// Pula o que o Capta já tem. Pode parar e rodar de novo.
// uso: node universo.mjs <url-do-curso> [--limite 5] [--ver]
//   <url-do-curso>: a página que lista os módulos, ex. https://www.subido.com.br/cst/<id>/conteudos/<id-do-curso>
import { abrirNavegador, exigirLogin, aulasNoCapta, enviar, lerAula, paraCapta, esperarPlayer, opcao } from './comum.mjs';

const CURSO = process.argv[2];
if (!CURSO?.startsWith('https://www.subido.com.br/')) { console.error('uso: node universo.mjs <url-do-curso no www.subido.com.br> [--limite 5]'); process.exit(1); }
exigirLogin();
const caminho = (u) => new URL(u).pathname;
const ja = new Set((await aulasNoCapta()).filter((a) => a.status !== 'erro' && a.url).map((a) => caminho(a.url)));
const LIMITE = Number(opcao('limite', 0));

const ctx = await abrirNavegador();
const page = ctx.pages()[0] || (await ctx.newPage());
async function links(url, padrao) {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForSelector(`a[href*="${padrao}"]`, { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(1500);
  if (/login|entrar/.test(caminho(page.url()))) throw new Error('o login expirou: node login.mjs https://www.subido.com.br/ptBR/login');
  return page.$$eval(`a[href*="${padrao}"]`, (as) => [...new Set(as.map((a) => a.href))]);
}

const modulos = await links(CURSO, '/modulo/');
console.log(`${modulos.length} módulos`);
let feitas = 0, puladas = 0;
const falhas = [];
for (const [m, modulo] of modulos.entries()) {
  if (LIMITE && feitas >= LIMITE) break;
  const aulas = await links(modulo, '/conteudos/aula/');
  console.log(`módulo ${m + 1}/${modulos.length}: ${aulas.length} aulas`);
  for (const url of aulas) {
    if (LIMITE && feitas >= LIMITE) break;
    if (ja.has(caminho(url))) { puladas++; continue; }
    const aula = await ctx.newPage();
    try {
      await aula.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
      const player = await esperarPlayer(aula);
      if (player?.tipo !== 'panda') throw new Error(player ? 'player diferente do Panda' : 'aula sem vídeo do Panda');
      await aula.waitForTimeout(1500);
      const info = await lerAula(aula, 'universo.js');
      await enviar(paraCapta(info));
      ja.add(caminho(url));
      feitas++;
      console.log(`  ok ${info.titulo}${info.legenda ? ' · com legenda' : ''}`);
    } catch (e) {
      falhas.push(`${url}  ${e.message.slice(0, 140)}`);
      console.log(`  FALHOU: ${e.message.slice(0, 140)}`);
    }
    await aula.close();
  }
}
await ctx.close();
console.log(`\nFim: ${feitas} enviadas ao Capta, ${puladas} já estavam lá, ${falhas.length} falhas.${falhas.length ? '\n' + falhas.join('\n') : ''}`);
