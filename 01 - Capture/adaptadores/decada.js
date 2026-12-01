// Adaptador de A Década Milionária (adecadamilionaria.com.br). Mapeado em 2026-11-02.
// Página da aula: /curso/<id do curso>/conteudos/aula/<id da aula>   (player Panda, mesma biblioteca do Subido)
//   - O site é Next.js e as aulas da lateral NÃO têm link: os dados (aulas do módulo com o vídeo do Panda,
//     descrição, partes, materiais da aula) só existem nas props do React. O mundo isolado da extensão não
//     enxerga essas props, então o background roda `dadosDecada` no mundo da página antes deste arquivo e ela
//     deixa um JSON em <html data-capta-decada> (ver background.js).
//   - A ordem dos módulos só aparece na página do curso (…/conteudos, prop `themes`): `dadosDecada` abre essa
//     página num iframe escondido uma vez por curso e guarda no localStorage do site.
//   - seção = professor: o nome só aparece na imagem do banner, então vem da tabela PROFESSORES abaixo
//     (curso novo: preencher a Seção no popup e acrescentar aqui).
//   - trilha = "Módulo NN - <módulo>"; professor com vários cursos (Samer Agi): seção "<professor> / <curso>",
//     que o servidor transforma em subpasta.
(() => {
  const T = window.__transcritor;
  if (T.adaptadores.some((a) => a.nome === 'decada-milionaria')) return;

  const PROFESSORES = { // 8 primeiros caracteres do id do curso -> pasta do professor
    '574a90ff': 'Rafael Kiso',
    'c4f40473': 'Ícaro de Carvalho',
    '30022f48': 'Carlos Busch',
    '27eeb4c9': 'Fabio Ricotta',
    '5c23f31a': 'Samer Agi', // vários cursos dentro: seção vira "Samer Agi / <curso>" (subpasta)
    'e649d30e': 'Priscila Zillo',
  };
  // trilhas numeradas como no site ("Priscila Zillo / 1 - Boas-vindas"), igual ao enviar_decada.py --numerar
  const NUMERAR = new Set(['e649d30e']);

  const dois = (n) => String(n).padStart(2, '0');
  const semNumero = (t) => String(t || '').replace(/^\s*\d+\s*\|\s*/, '') || t; // "11 | X" -> "X"
  const dados = () => {
    try { return JSON.parse(document.documentElement.dataset.captaDecada || 'null'); } catch (e) { return null; }
  };
  const idDaAula = () => (location.pathname.match(/\/conteudos\/aula\/([\w-]+)/) || [])[1];
  const textoHtml = (h) => {
    const d = document.createElement('div');
    d.innerHTML = String(h || '').replace(/<br\s*\/?>|<\/p>|<\/li>/gi, '\n');
    return (d.textContent || '').trim();
  };
  const linksHtml = (h) => {
    const d = document.createElement('div');
    d.innerHTML = String(h || '');
    return [...d.querySelectorAll('a[href]')].map((a) => ({ nome: T.texto(a) || a.href, url: a.href }));
  };

  T.adaptadores.push({
    nome: 'decada-milionaria',
    combina: (loc) => /(^|\.)adecadamilionaria\.com\.br$/.test(loc.hostname) && /\/conteudos\/aula\//.test(loc.pathname),

    async coletar() {
      const d = dados();
      if (!d || d.aid !== idDaAula()) { // página ainda montando: o background tenta de novo
        return { plataforma: 'decada-milionaria', titulo: '', secao: '', trilha: '', data: '', aulas: [] };
      }
      const pos = d.aulas.findIndex((a) => a.id === d.aid) + 1;
      const largura = d.aulas.length > 99 ? 3 : 2;
      const m = d.modulo;
      const trilha = m ? `Módulo ${dois(m.n)} - ${m.titulo}` : d.moduleName;
      const professor = PROFESSORES[d.cid.slice(0, 8)] || '';
      const tema = m && (NUMERAR.has(d.cid.slice(0, 8)) && m.temaN ? `${m.temaN} - ${String(m.tema).trim()}` : String(m.tema).trim());
      const secao = professor && m && m.nTemas > 1 ? `${professor} / ${tema}` : professor;
      const materiais = [...d.materiais];
      for (const l of linksHtml(d.aula.description)) if (!materiais.some((x) => x.url === l.url)) materiais.push(l);
      return {
        plataforma: 'decada-milionaria',
        titulo: `${String(pos).padStart(largura, '0')} - ${semNumero(d.aula.title)}`,
        secao,
        trilha,
        data: '',
        descricao: textoHtml(d.aula.description),
        aulas: d.aulas.map((a, indice) => ({
          indice,
          titulo: `${String(indice + 1).padStart(largura, '0')} - ${semNumero(a.title)}`,
          url: `${location.origin}/curso/${d.cid}/conteudos/aula/${a.id}`,
          atual: a.id === d.aid,
        })),
        materiais,
      };
    },

    // Troca de aula: clica no item da lateral (sem recarregar); senão abre o endereço da aula
    async abrirAula(item) {
      const nome = String(item?.titulo || '').replace(/^\d+\s*-\s*/, '');
      const alvo = [...document.querySelectorAll('h4,p')].find((e) => T.texto(e) === nome && e.offsetParent !== null);
      const clicavel = alvo && alvo.closest('div[class*="cursor"], div[class*="hover:"]');
      if (clicavel) { clicavel.click(); return true; }
      if (!item?.url) return false;
      location.href = item.url;
      return true;
    },
  });
})();
