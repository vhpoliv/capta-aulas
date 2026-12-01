// Converte o JSON exportado do navegador em uma transcricao.md por aula, no formato de #CURSOS/.
// Uso: node scripts/legendas-de-curso/vtt-para-md.mjs <lista.json> <vtts.json> <pasta-do-curso> <nome-do-curso> [url-base-das-aulas]
//   lista.json: saída do hotmart-listar-aulas.js · vtts.json: saída do bloco EXPORTAR do LEIA.md ({ "cap-n": "WEBVTT..." })
//   url-base: ex. https://hotmart.com/pt-BR/club/<slug>/products/<produto>/content
import { readFileSync, writeFileSync, mkdirSync } from 'fs';
import { join } from 'path';
const [listaPath, vttsPath, dest, curso, urlBase = ''] = process.argv.slice(2);
if (!curso) { console.log('Uso: <lista.json> <vtts.json> <pasta-do-curso> <nome-do-curso> [url-base]'); process.exit(0); }
const lista = JSON.parse(readFileSync(listaPath, 'utf8'));
const vtts = JSON.parse(readFileSync(vttsPath, 'utf8'));
const slug = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/^v[ií]deo\s*[\d.]+\s*\|\s*/i, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
const hoje = new Date().toISOString().slice(0, 10);
mkdirSync(join(dest, '_vtt'), { recursive: true });
let ok = 0; const sem = [], falta = [];
for (const a of lista) {
  const key = `${a.cap}-${a.n}`, v = vtts[key];
  if (!v) { falta.push(key); continue; }
  if (/^SEM_/.test(v)) { sem.push(`${key} ${a.nome}`); continue; }
  writeFileSync(join(dest, '_vtt', key + '.vtt'), v);
  const cues = v.split(/\n\n+/).map(b => b.split('\n')).filter(l => l[0].includes('-->')).map(l => ({ h: l[0].slice(0, 8), txt: l.slice(1).join(' ') }));
  let corpo = '', bloco = -1;
  for (const c of cues) {
    const b = Math.floor((+c.h.slice(0, 2) * 60 + +c.h.slice(3, 5)) / 5);
    if (b !== bloco) { bloco = b; corpo += `\n\n**[${c.h.startsWith('00:') ? c.h.slice(3, 8) : c.h}]** `; }
    corpo += c.txt + ' ';
  }
  const pasta = join(dest, `cap${a.cap}-${a.n}-${slug(a.nome)}`);
  mkdirSync(pasta, { recursive: true });
  writeFileSync(join(pasta, 'transcricao.md'), `# ${a.nome} (transcrição bruta)

**Curso:** ${curso} · **Módulo:** ${a.mod}
**Página:** ${urlBase ? `${urlBase}/${a.hash}` : a.hash}
**Método:** legenda pt-BR do player da Hotmart (trilha HLS textstream) · puxado em ${hoje}

> Transcrição automática, sem revisão: nome próprio e termo técnico podem vir torto.
> Material de estudo pessoal. Não repassar.

---
${corpo.trimEnd()}
`);
  ok++;
}
console.log(JSON.stringify({ ok, sem, falta: falta.length }, null, 1));
