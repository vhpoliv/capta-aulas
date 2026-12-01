// Adaptador da Curseduca (áreas de membros <site>.curseduca.pro). Mapeado em 2026-11-04 no Comunicadores Magnéticos.
// Página da aula: /m/lessons/<slug do curso>?classId=<id da aula>
//   - Next.js: os dados (módulos e aulas do curso, com videoId e descrição) estão na prop `structure` do React,
//     que o mundo isolado da extensão não enxerga. O background roda `dadosCurseduca` no mundo da página antes
//     deste arquivo e ela deixa um JSON em <html data-capta-curseduca> (ver background.js).
//   - Vídeo: player próprio (player.curseduca.com, iframe). O endereço do iframe leva uma api_key: a extensão
//     NÃO usa o iframe; o vídeo vem do detector genérico de .m3u8 (background.js) quando o player toca.
//   - Materiais = links da descrição da aula (Notion, Drive, Whimsical).
//   - Pastas: <curso do config.json>/<professor>/<curso>/Módulo NN - <módulo>/NN - <aula>.
(() => {
  const T = window.__transcritor;
  if (T.adaptadores.some((a) => a.nome === 'curseduca')) return;

  const SITES = { // subdomínio -> plataforma (chave de "cursos" no config.json do servidor) e professor
    comunicadoresmagneticos: { plataforma: 'comunicadores-magneticos', professor: 'Giullya Becker' },
  };

  const dois = (n) => String(n).padStart(2, '0');
  const dados = () => {
    try { return JSON.parse(document.documentElement.dataset.captaCurseduca || 'null'); } catch (e) { return null; }
  };
  const textoHtml = (h) => {
    const d = document.createElement('div');
    d.innerHTML = String(h || '').replace(/<br\s*\/?>|<\/p>|<\/li>/gi, '\n');
    return (d.textContent || '').replace(/\n{3,}/g, '\n\n').trim();
  };
  // links da descrição: <a href> e endereços soltos no texto
  const linksHtml = (h) => {
    const d = document.createElement('div');
    d.innerHTML = String(h || '');
    const out = [...d.querySelectorAll('a[href]')].map((a) => ({ nome: T.texto(a) || a.href, url: a.href }));
    for (const u of (d.textContent || '').match(/https?:\/\/[^\s<>"')]+/g) || []) {
      const url = u.replace(/[.,;]+$/, '');
      if (!out.some((x) => x.url === url)) out.push({ nome: url, url });
    }
    return out.filter((x) => /^https?:/.test(x.url));
  };

  T.adaptadores.push({
    nome: 'curseduca',
    combina: (loc) => /\.curseduca\.pro$/.test(loc.hostname) && loc.pathname.startsWith('/m/lessons/'),

    async coletar() {
      const sub = location.hostname.split('.')[0];
      const site = SITES[sub] || { plataforma: `curseduca-${sub}`, professor: '' };
      const d = dados();
      const slug = location.pathname.split('/')[3];
      if (!d || d.slug !== slug || !d.atual) { // página ainda montando: o background tenta de novo
        return { plataforma: site.plataforma, titulo: '', secao: '', trilha: '', data: '', aulas: [] };
      }
      const a = d.aulas.find((x) => x.id === d.atual);
      const trilha = a.modN ? `Módulo ${dois(a.modN)} - ${a.modulo}` : '';
      const curso = String(d.curso || slug).trim();
      return {
        plataforma: site.plataforma,
        titulo: `${dois(a.pos)} - ${a.titulo}`,
        secao: site.professor ? `${site.professor} / ${curso}` : curso,
        trilha,
        data: '',
        video_id: a.videoId || null,
        descricao: textoHtml(a.descricao),
        cursoInteiro: true, // a "trilha" do popup é o curso todo (cada aula com o seu módulo)
        aulas: d.aulas.filter((x) => x.videoId).map((x, indice) => ({
          indice,
          titulo: `${dois(x.pos)} - ${x.titulo}`,
          url: `${location.origin}/m/lessons/${slug}?classId=${x.id}`,
          atual: x.id === d.atual,
        })),
        materiais: linksHtml(a.descricao),
      };
    },

    // Troca de aula: sempre recarrega pelo endereço (limpa os streams detectados da aula anterior)
    async abrirAula(item) {
      if (!item?.url) return false;
      location.href = item.url;
      return true;
    },
  });
})();
