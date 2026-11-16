/**
 * gerar_ppt.js — Gerador de apresentação PPT para o Tracker
 * Uso: node gerar_ppt.js '<json_config>' '<output_path>'
 */

'use strict';
const pptxgen = require('pptxgenjs');
const path = require('path');

// argv[2] pode ser JSON string ou caminho de arquivo .json (wrapper do Flask)
let _raw = process.argv[2] || '{}';
if (_raw.trim().startsWith('{') || _raw.trim().startsWith('[')) {
  // JSON direto
} else if (require('fs').existsSync(_raw)) {
  _raw = require('fs').readFileSync(_raw, 'utf8');
}
const cfg  = JSON.parse(_raw);
const OUT  = process.argv[3] || path.join(__dirname, 'kit', 'apresentacao.pptx');

const {
  project_id = null,
  sprint     = null,
  team_name  = '',
  slides     = ['capa','overview','concluido','andamento','bloqueios','backlog'],
  slide_opts = {},
  items      = [],
  projects   = [],
  mapa_cards = [],
} = cfg;

// Helper: lê opts de um slide específico
function sOpt(id, key, def) {
  return (slide_opts[id] && slide_opts[id][key] !== undefined) ? slide_opts[id][key] : def;
}

let itens = items.filter(i => {
  if (project_id && i.project_id !== project_id) return false;
  if (sprint && (i.sprint || '') !== sprint) return false;
  return true;
});

const project  = projects.find(p => p.id === project_id) || {};
const projNome = project.name || project.nome || project_id || 'Tracker';

// ── Paleta (apenas 6 dígitos hex) ────────────────────────────────────────────
const C = {
  bg:     '111827',
  bg2:    '1F2937',
  bg3:    '374151',
  accent: '06B6D4',
  purple: '818CF8',
  green:  '22C55E',
  red:    'EF4444',
  yellow: 'FBBF24',
  white:  'F9FAFB',
  muted:  '9CA3AF',
  text:   'F3F4F6',
  border: '4B5563',
};

// ── Helpers ───────────────────────────────────────────────────────────────────
function addSectionBar(sld) {
  sld.addShape('rect', { x: 0, y: 0, w: 0.12, h: '100%', fill: { color: C.accent } });
  sld.addShape('rect', { x: 0.12, y: 0, w: 0.06, h: '100%', fill: { color: C.purple } });
}

function titleSlide(prs, title, sub) {
  const sld = prs.addSlide();
  sld.background = { color: C.bg };
  addSectionBar(sld);
  sld.addText(title, { x: 0.5, y: 1.8, w: 9, h: 1.4, fontSize: 40, bold: true, color: C.white, fontFace: 'Calibri', margin: 0 });
  if (sub) sld.addText(sub, { x: 0.5, y: 3.3, w: 9, h: 0.5, fontSize: 16, color: C.muted, fontFace: 'Calibri', margin: 0 });
  const dateStr = new Date().toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' });
  sld.addText((team_name ? team_name + '  ·  ' : '') + dateStr, { x: 0.5, y: 4.9, w: 9, h: 0.3, fontSize: 11, color: C.muted, fontFace: 'Calibri', margin: 0 });
}

function sectionHeader(prs, emoji, title, subtitle) {
  const sld = prs.addSlide();
  sld.background = { color: C.bg };
  addSectionBar(sld);
  sld.addText(emoji, { x: 0.5, y: 1.5, w: 2, h: 1.2, fontSize: 60, margin: 0 });
  sld.addText(title, { x: 0.5, y: 2.8, w: 9, h: 0.9, fontSize: 32, bold: true, color: C.white, fontFace: 'Calibri', margin: 0 });
  if (subtitle) sld.addText(subtitle, { x: 0.5, y: 3.7, w: 9, h: 0.4, fontSize: 14, color: C.muted, fontFace: 'Calibri', margin: 0 });
}

function addSlideTitle(sld, emoji, label) {
  sld.addText(emoji + '  ' + label, { x: 0.4, y: 0.18, w: 9.2, h: 0.45, fontSize: 18, bold: true, color: C.white, fontFace: 'Calibri', margin: 0 });
  sld.addShape('rect', { x: 0.4, y: 0.62, w: 9.2, h: 0.025, fill: { color: C.bg3 } });
}

function statusColor(s) {
  if (['done','concluido','concluído'].includes(s))           return C.green;
  if (['doing','andamento','revisao','revisão'].includes(s))  return C.accent;
  if (['blocked','parado','bloqueado'].includes(s))           return C.red;
  return C.muted;
}

function prioColor(p) {
  if (p === 'P1') return C.red;
  if (p === 'P2') return C.yellow;
  return C.muted;
}

function renderItemCards(prs, emoji, secTitle, secSub, filtered, slideId) {
  if (!filtered || !filtered.length) return;
  const PER = sOpt(slideId || '', 'limit', 5);
  for (let pg = 0; pg < filtered.length; pg += PER) {
    const chunk = filtered.slice(pg, pg + PER);
    const sld = prs.addSlide();
    sld.background = { color: C.bg };
    const pageLabel = filtered.length > PER
      ? `${secTitle} (${pg + 1}–${Math.min(pg + PER, filtered.length)} de ${filtered.length})`
      : secTitle;
    addSlideTitle(sld, emoji, pageLabel);

    const cardH = Math.min(0.72, 4.5 / chunk.length);
    const startY = 0.75;

    chunk.forEach((it, idx) => {
      const y = startY + idx * (cardH + 0.06);
      sld.addShape('roundRect', { x: 0.4, y, w: 9.2, h: cardH, fill: { color: C.bg2 }, line: { color: C.border, width: 0.5 }, rectRadius: 0.05 });
      sld.addShape('ellipse', { x: 0.55, y: y + cardH / 2 - 0.06, w: 0.12, h: 0.12, fill: { color: statusColor(it.status) } });
      const itResp = it.responsavel || it.assignee_name || it.owner_name || '';
      sld.addText(it.titulo || it.title || '(sem título)', {
        x: 0.78, y: y + 0.04, w: 5.5, h: cardH - 0.08,
        fontSize: 11, bold: true, color: C.text, fontFace: 'Calibri', margin: 0, valign: 'middle',
      });
      const showDesc = sOpt(slideId || '', 'show_desc', false);
      if (showDesc && it.descricao) {
        sld.addText(it.descricao.substring(0, 80) + (it.descricao.length > 80 ? '…' : ''), {
          x: 0.78, y: y + cardH * 0.55, w: 5.5, h: cardH * 0.4,
          fontSize: 9, color: C.muted, fontFace: 'Calibri', margin: 0,
        });
      }
      // badges à direita
      let bx = 9.35;
      if (it.sprint) {
        const sw = Math.max(0.6, it.sprint.length * 0.08);
        bx -= sw + 0.08;
        sld.addShape('roundRect', { x: bx, y: y + cardH / 2 - 0.12, w: sw, h: 0.24, fill: { color: C.bg3 }, rectRadius: 0.03 });
        sld.addText(it.sprint, { x: bx, y: y + cardH / 2 - 0.12, w: sw, h: 0.24, fontSize: 8, color: C.muted, fontFace: 'Calibri', align: 'center', margin: 0, valign: 'middle' });
      }
      if (it.prioridade && it.prioridade !== 'P3') {
        bx -= 0.33;
        sld.addShape('roundRect', { x: bx, y: y + cardH / 2 - 0.12, w: 0.29, h: 0.24, fill: { color: C.bg3 }, rectRadius: 0.03 });
        sld.addText(it.prioridade, { x: bx, y: y + cardH / 2 - 0.12, w: 0.29, h: 0.24, fontSize: 8, bold: true, color: prioColor(it.prioridade), fontFace: 'Calibri', align: 'center', margin: 0, valign: 'middle' });
      }
      if (itResp) {
        const name = itResp.split(' ')[0];
        bx -= name.length * 0.077 + 0.1;
        sld.addText('👤 ' + name, { x: bx, y: y + cardH / 2 - 0.1, w: name.length * 0.077 + 0.08, h: 0.2, fontSize: 8, color: C.muted, fontFace: 'Calibri', margin: 0, valign: 'middle' });
      }
    });
  }
}

// ── Montar apresentação ───────────────────────────────────────────────────────
const prs = new pptxgen();
prs.layout  = 'LAYOUT_16x9';
prs.author  = team_name || 'Tracker';
prs.subject = projNome;
prs.title   = `${projNome} — Apresentação`;

const doneStatuses  = ['done','concluido','concluído',...(sOpt('concluido','incl_revisao',false)?['revisao','revisão']:[])];
const doingStatuses = ['doing','andamento',...(sOpt('andamento','incl_revisao',true)?['revisao','revisão']:[])];
const done      = itens.filter(i => doneStatuses.includes(i.status));
const doing     = itens.filter(i => doingStatuses.includes(i.status));
const blocked   = itens.filter(i => ['blocked','parado','bloqueado'].includes(i.status));
const discarded = itens.filter(i => ['descartado','discarded'].includes(i.status));
const backlog   = itens.filter(i => !i.status || ['todo','backlog'].includes(i.status));

// CAPA
if (slides.includes('capa')) {
  const sub = [sprint ? `Sprint: ${sprint}` : null].filter(Boolean).join('  ·  ');
  titleSlide(prs, projNome, sub);
}

// DASHBOARD EXECUTIVO
if (slides.includes('dashboard') && itens.length) {

  // ── helpers locais ──────────────────────────────────────────────
  function _initials(name) {
    return (name||'?').split(' ').filter(Boolean).slice(0,2).map(w=>w[0].toUpperCase()).join('');
  }
  const AVATAR_COLORS = [C.accent, C.purple, '10B981', 'F59E0B', 'EC4899', '6366F1'];

  // status por categoria (tracker real)
  const stAndamento  = ['doing','andamento'];
  const stRevisao    = ['revisao','revisão'];
  const stParado     = ['blocked','parado','bloqueado'];
  const stConcluido  = ['done','concluido','concluído'];
  const stBacklog    = ['todo','backlog',''];
  const stDescartado = ['descartado','discarded'];

  function stGroup(status) {
    if (stConcluido.includes(status))  return 'concluido';
    if (stAndamento.includes(status))  return 'andamento';
    if (stRevisao.includes(status))    return 'revisao';
    if (stParado.includes(status))     return 'parado';
    if (stDescartado.includes(status)) return 'descartado';
    return 'backlog';
  }

  // ── Slide 1: KPIs + Por Especialista ───────────────────────────
  const sld = prs.addSlide();
  sld.background = { color: C.bg };
  addSectionBar(sld);

  // Título + data
  sld.addText('Dashboard', {
    x: 0.4, y: 0.1, w: 7, h: 0.42,
    fontSize: 20, bold: true, color: C.white, fontFace: 'Calibri', margin: 0,
  });
  const dateStr = new Date().toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' });
  sld.addText(dateStr, {
    x: 5.5, y: 0.15, w: 4.1, h: 0.3,
    fontSize: 10, color: C.muted, fontFace: 'Calibri', align: 'right', margin: 0,
  });

  // ── Faixa de KPIs ─────────────────────────────────────────────
  const nBacklog    = itens.filter(i => stBacklog.includes(i.status||'')).length;
  const nAndamento  = itens.filter(i => stAndamento.includes(i.status)).length;
  const nParado     = itens.filter(i => stParado.includes(i.status)).length;
  const nRevisao    = itens.filter(i => stRevisao.includes(i.status)).length;
  const nConcluido  = done.length;

  const kpis = [
    { label: 'TOTAL',        val: itens.length, color: C.muted  },
    { label: 'BACKLOG',      val: nBacklog,     color: C.muted  },
    { label: 'EM ANDAMENTO', val: nAndamento,   color: C.accent },
    { label: 'PARADO',       val: nParado,      color: 'EF4444' },
    { label: 'EM REVISÃO',   val: nRevisao,     color: C.purple },
    { label: 'CONCLUÍDOS',   val: nConcluido,   color: C.green  },
  ];

  const kW = 9.2 / kpis.length;
  const kY = 0.55;
  kpis.forEach((k, ki) => {
    const kx = 0.4 + ki * kW;
    sld.addShape('roundRect', { x: kx + 0.04, y: kY, w: kW - 0.08, h: 1.05, fill: { color: C.bg2 }, line: { color: C.bg3, width: 0.5 }, rectRadius: 0.07 });
    sld.addText(String(k.val), { x: kx + 0.04, y: kY + 0.06, w: kW - 0.08, h: 0.6, fontSize: 28, bold: true, color: k.color, fontFace: 'Calibri', align: 'center', margin: 0 });
    sld.addText(k.label, { x: kx + 0.04, y: kY + 0.68, w: kW - 0.08, h: 0.28, fontSize: 8, bold: true, color: C.muted, fontFace: 'Calibri', align: 'center', margin: 0 });
  });

  // separador
  sld.addShape('rect', { x: 0.4, y: 1.68, w: 9.2, h: 0.02, fill: { color: C.bg3 } });
  sld.addText('POR ESPECIALISTA', {
    x: 0.4, y: 1.72, w: 9.2, h: 0.25,
    fontSize: 9, bold: true, color: C.muted, fontFace: 'Calibri', margin: 0,
  });

  // ── Cards por especialista ─────────────────────────────────────
  // agrupa por responsável
  const byPerson = {};
  itens.forEach(i => {
    const name = i.assignee_name || i.owner_name || 'Sem responsável';
    if (!byPerson[name]) byPerson[name] = [];
    byPerson[name].push(i);
  });
  const people = Object.entries(byPerson).sort((a,b) => b[1].length - a[1].length);

  const CARD_H = 1.52;
  const CARD_GAP = 0.12;
  const MAX_PER_SLD = 3; // pessoas por slide
  const CARD_W = (9.2 - CARD_GAP * (MAX_PER_SLD - 1)) / MAX_PER_SLD;

  function renderPersonCard(slide, px, py, name, pitens, colorIdx) {
    const avatarColor = AVATAR_COLORS[colorIdx % AVATAR_COLORS.length];
    const pAnda  = pitens.filter(i => stAndamento.includes(i.status)).length;
    const pBack  = pitens.filter(i => stBacklog.includes(i.status||'')).length;
    const pConc  = pitens.filter(i => stConcluido.includes(i.status)).length;
    const pRev   = pitens.filter(i => stRevisao.includes(i.status)).length;

    // card bg
    slide.addShape('roundRect', { x: px, y: py, w: CARD_W, h: CARD_H, fill: { color: C.bg2 }, line: { color: C.bg3, width: 0.5 }, rectRadius: 0.08 });

    // avatar
    const av = 0.38;
    slide.addShape('ellipse', { x: px + 0.12, y: py + 0.12, w: av, h: av, fill: { color: avatarColor } });
    slide.addText(_initials(name), { x: px + 0.12, y: py + 0.12, w: av, h: av, fontSize: 11, bold: true, color: C.white, fontFace: 'Calibri', align: 'center', valign: 'middle', margin: 0 });

    // nome e total
    const firstName = name.split(' ')[0];
    const lastName  = name.split(' ').slice(1).join(' ');
    slide.addText(firstName + (lastName ? ' ' + lastName : ''), {
      x: px + 0.57, y: py + 0.12, w: CARD_W - 0.65, h: 0.24,
      fontSize: 11, bold: true, color: C.text, fontFace: 'Calibri', margin: 0,
    });
    slide.addText(pitens.length + ' itens', {
      x: px + 0.57, y: py + 0.36, w: CARD_W - 0.65, h: 0.2,
      fontSize: 9, color: C.muted, fontFace: 'Calibri', margin: 0,
    });

    // badges de status
    let bx = px + 0.1;
    const badgeY = py + 0.62;
    const badges = [
      { n: pAnda, label: 'andamento', color: C.accent, bg: '0E2233' },
      { n: pBack, label: 'backlog',   color: C.muted,  bg: '1F2937' },
      { n: pConc, label: 'concluído', color: C.green,  bg: '052E16' },
      { n: pRev,  label: 'revisão',   color: C.purple, bg: '1E1B4B' },
    ].filter(b => b.n > 0);
    badges.forEach(b => {
      const txt = `${b.n} ${b.label}`;
      const bw  = Math.max(0.7, txt.length * 0.072 + 0.12);
      slide.addShape('roundRect', { x: bx, y: badgeY, w: bw, h: 0.22, fill: { color: b.bg }, rectRadius: 0.04 });
      slide.addText(txt, { x: bx, y: badgeY, w: bw, h: 0.22, fontSize: 8, bold: true, color: b.color, fontFace: 'Calibri', align: 'center', valign: 'middle', margin: 0 });
      bx += bw + 0.05;
    });

    // lista de itens em andamento (ou todos se não tiver)
    const listaItens = pitens.filter(i => stAndamento.includes(i.status) || stRevisao.includes(i.status));
    const listaShow  = listaItens.length > 0 ? listaItens : pitens.filter(i => stBacklog.includes(i.status||''));
    const maxRows = 3;
    listaShow.slice(0, maxRows).forEach((it, ii) => {
      const iy = py + 0.9 + ii * 0.2;
      const dotColor = it.status === 'andamento' || it.status === 'doing' ? C.accent
                     : it.status === 'revisao' || it.status === 'revisão' ? C.purple : C.bg3;
      slide.addShape('ellipse', { x: px + 0.1, y: iy + 0.05, w: 0.1, h: 0.1, fill: { color: dotColor } });
      const itTitle = (it.titulo || it.title || '(sem título)').substring(0, 28);
      slide.addText(itTitle, { x: px + 0.26, y: iy, w: CARD_W - 0.5, h: 0.2, fontSize: 9, color: C.text, fontFace: 'Calibri', margin: 0 });
      // projeto (à direita)
      const proj = projects.find(p => p.id === it.project_id);
      if (proj) {
        const pname = (proj.name || proj.nome || '').substring(0, 14);
        slide.addText(pname, { x: px + CARD_W - 0.9, y: iy, w: 0.85, h: 0.2, fontSize: 7, color: C.muted, fontFace: 'Calibri', align: 'right', margin: 0 });
      }
    });
  }

  // Renderiza grupos de até MAX_PER_SLD por slide (primeiro grupo no slide atual)
  const chunks = [];
  for (let ci = 0; ci < people.length; ci += MAX_PER_SLD) chunks.push(people.slice(ci, ci + MAX_PER_SLD));

  chunks.forEach((chunk, chunkIdx) => {
    const slide = chunkIdx === 0 ? sld : (() => {
      const s = prs.addSlide();
      s.background = { color: C.bg };
      addSectionBar(s);
      s.addText('Dashboard — Por Especialista (cont.)', {
        x: 0.4, y: 0.1, w: 9.2, h: 0.42,
        fontSize: 16, bold: true, color: C.white, fontFace: 'Calibri', margin: 0,
      });
      s.addShape('rect', { x: 0.4, y: 0.55, w: 9.2, h: 0.02, fill: { color: C.bg3 } });
      return s;
    })();

    const startY = chunkIdx === 0 ? 2.0 : 0.65;
    chunk.forEach(([name, pitens], ci) => {
      const px = 0.4 + ci * (CARD_W + CARD_GAP);
      renderPersonCard(slide, px, startY, name, pitens, Object.keys(byPerson).indexOf(name));
    });
  });
}

// VISÃO GERAL
if (slides.includes('overview') && itens.length) {
  const sld = prs.addSlide();
  sld.background = { color: C.bg };
  addSlideTitle(sld, '📈', 'Visão Geral');

  const stats = [
    { label: 'Total',        val: itens.length,     color: C.purple, x: 0.4 },
    { label: 'Concluídos',   val: done.length,      color: C.green,  x: 2.8 },
    { label: 'Em progresso', val: doing.length,     color: C.accent, x: 5.2 },
    { label: 'Descartados',  val: discarded.length, color: C.yellow, x: 7.6 },
  ];
  stats.forEach(s => {
    sld.addShape('roundRect', { x: s.x, y: 0.85, w: 2.1, h: 1.55, fill: { color: C.bg2 }, line: { color: s.color, width: 1 }, rectRadius: 0.08 });
    sld.addShape('rect', { x: s.x, y: 0.85, w: 2.1, h: 0.07, fill: { color: s.color } });
    sld.addText(String(s.val), { x: s.x, y: 0.97, w: 2.1, h: 0.85, fontSize: 44, bold: true, color: s.color, fontFace: 'Calibri', align: 'center', margin: 0 });
    sld.addText(s.label, { x: s.x, y: 1.82, w: 2.1, h: 0.35, fontSize: 11, color: C.muted, fontFace: 'Calibri', align: 'center', margin: 0 });
  });

  // barra de progresso
  const pct = itens.length ? done.length / itens.length : 0;
  sld.addText(`Progresso geral: ${Math.round(pct * 100)}%`, { x: 0.4, y: 2.6, w: 9.2, h: 0.3, fontSize: 13, color: C.muted, fontFace: 'Calibri', margin: 0 });
  sld.addShape('rect', { x: 0.4, y: 2.95, w: 9.2, h: 0.22, fill: { color: C.bg3 } });
  if (pct > 0) sld.addShape('rect', { x: 0.4, y: 2.95, w: 9.2 * pct, h: 0.22, fill: { color: C.green } });

  // gráfico de barras horizontais
  if (sOpt('overview', 'show_chart', true)) {
  const chartData = [{
    name: 'Itens',
    labels: ['Concluídos', 'Em progresso', 'Descartados', 'Backlog'],
    values: [done.length, doing.length, discarded.length, backlog.length],
  }];
  sld.addChart(prs.ChartType.bar, chartData, {
    x: 0.4, y: 3.3, w: 9.2, h: 2.0,
    barDir: 'bar',
    chartColors: [C.green, C.accent, C.red, C.muted],
    showValue: true, dataLabelFontSize: 10,
    catAxisLabelColor: C.muted, valAxisLabelColor: C.muted,
    showLegend: false,
  });
  } // end show_chart
}

// CONCLUÍDOS
if (slides.includes('concluido')) {
  renderItemCards(prs, '✅', 'O que foi concluído', `${done.length} item(s) finalizado(s)`, done, 'concluido');
}

// EM PROGRESSO
if (slides.includes('andamento')) {
  renderItemCards(prs, '🔄', 'Em progresso', `${doing.length} item(s) em andamento`, doing, 'andamento');
}

// DESCARTADOS
if (slides.includes('bloqueios') && discarded.length) {
  const PER = sOpt('bloqueios', 'limit', 4);
  for (let pg = 0; pg < discarded.length; pg += PER) {
    const chunk = discarded.slice(pg, pg + PER);
    const sld = prs.addSlide();
    sld.background = { color: C.bg };
    addSlideTitle(sld, '🗑️', 'Descartados');
    const cardH = Math.min(1.0, 4.4 / chunk.length);
    chunk.forEach((it, idx) => {
      const y = 0.78 + idx * (cardH + 0.08);
      sld.addShape('roundRect', { x: 0.4, y, w: 9.2, h: cardH, fill: { color: C.bg2 }, line: { color: C.yellow, width: 1 }, rectRadius: 0.05 });
      sld.addShape('rect', { x: 0.4, y, w: 0.06, h: cardH, fill: { color: C.yellow } });
      sld.addText(it.titulo || it.title || '(sem título)', { x: 0.6, y: y + 0.06, w: 6.5, h: 0.35, fontSize: 12, bold: true, color: C.text, fontFace: 'Calibri', margin: 0 });
      const motivo = it.descricao || '';
      if (motivo && sOpt('bloqueios', 'show_desc', false)) sld.addText(motivo.substring(0, 100) + (motivo.length > 100 ? '…' : ''), { x: 0.6, y: y + 0.42, w: 8.5, h: cardH - 0.5, fontSize: 10, color: C.muted, fontFace: 'Calibri', margin: 0 });
      const bResp = it.responsavel || it.assignee_name || it.owner_name || '';
      if (bResp) sld.addText('👤 ' + bResp.split(' ')[0], { x: 7.5, y: y + 0.06, w: 2.0, h: 0.3, fontSize: 9, color: C.muted, fontFace: 'Calibri', align: 'right', margin: 0 });
    });
  }
}

// MAPA DE PROCESSOS
if (slides.includes('mapa') && mapa_cards.length) {
  const cols = ['fontes','etl','cache','validacao','ia','saida'];
  const colLbl = { fontes:'Fontes', etl:'ETL / Cálculo', cache:'Base', validacao:'Validação', ia:'Mailing', saida:'Report' };
  const colW = 1.5;
  const sld = prs.addSlide();
  sld.background = { color: C.bg };
  addSlideTitle(sld, '🗺️', 'Mapa de Processos');
  cols.forEach((col, ci) => {
    const x = 0.3 + ci * (colW + 0.07);
    sld.addText(colLbl[col], { x, y: 0.75, w: colW, h: 0.28, fontSize: 9, bold: true, color: C.accent, fontFace: 'Calibri', align: 'center', margin: 0 });
    const cards = mapa_cards.filter(c => c.coluna === col && (!project_id || c.project_id === project_id));
    cards.slice(0, 6).forEach((card, ri) => {
      const y = 1.1 + ri * 0.72;
      sld.addShape('roundRect', { x, y, w: colW - 0.04, h: 0.64, fill: { color: C.bg2 }, line: { color: C.border, width: 0.5 }, rectRadius: 0.04 });
      const cardTitle = card.title || card.titulo || card.nome || '—';
      const cardBu = card.bu || (card.badges && card.badges[0] && card.badges[0].label) || '';
      sld.addText(cardTitle, { x: x + 0.05, y: y + 0.05, w: colW - 0.14, h: 0.3, fontSize: 8, bold: true, color: C.text, fontFace: 'Calibri', margin: 0 });
      if (cardBu) sld.addText(cardBu, { x: x + 0.05, y: y + 0.36, w: colW - 0.14, h: 0.2, fontSize: 7, color: C.muted, fontFace: 'Calibri', margin: 0 });
    });
  });
}

// PRÓXIMOS PASSOS
if (slides.includes('backlog')) {
  renderItemCards(prs, '📋', 'Próximos Passos', `${backlog.length} item(s) no backlog`, backlog, 'backlog');
}

// CALENDÁRIO
if (slides.includes('calendario')) {
  const hoje = new Date();
  const fim = new Date(hoje.getFullYear(), hoje.getMonth() + 2, 0);
  const prazo = itens
    .filter(i => i.prazo && !['done','concluido','concluído','descartado'].includes(i.status))
    .map(i => ({ ...i, _d: new Date(i.prazo) }))
    .filter(i => !isNaN(i._d) && i._d >= hoje && i._d <= fim)
    .sort((a, b) => a._d - b._d);

  if (prazo.length) {
    const sld = prs.addSlide();
    sld.background = { color: C.bg };
    addSlideTitle(sld, '📅', 'Calendário de Entregas');
    prazo.slice(0, 8).forEach((it, idx) => {
      const y = 0.78 + idx * 0.56;
      sld.addShape('roundRect', { x: 0.4, y, w: 9.2, h: 0.48, fill: { color: C.bg2 }, line: { color: C.border, width: 0.5 }, rectRadius: 0.04 });
      const dateStr = it._d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' });
      const daysLeft = Math.ceil((it._d - hoje) / 86400000);
      const dColor = daysLeft <= 3 ? C.red : daysLeft <= 7 ? C.yellow : C.green;
      sld.addText(dateStr, { x: 0.5, y: y + 0.08, w: 0.9, h: 0.32, fontSize: 11, bold: true, color: dColor, fontFace: 'Calibri', align: 'center', margin: 0 });
      sld.addShape('rect', { x: 1.46, y: y + 0.12, w: 0.02, h: 0.24, fill: { color: C.bg3 } });
      sld.addText(it.titulo || it.title || '—', { x: 1.55, y: y + 0.08, w: 5.8, h: 0.32, fontSize: 11, color: C.text, fontFace: 'Calibri', margin: 0, valign: 'middle' });
      sld.addText(`${daysLeft}d`, { x: 7.5, y: y + 0.08, w: 0.5, h: 0.32, fontSize: 10, bold: true, color: dColor, fontFace: 'Calibri', align: 'right', margin: 0 });
      const calResp = it.responsavel || it.assignee_name || it.owner_name || '';
      if (calResp) sld.addText(calResp.split(' ')[0], { x: 8.1, y: y + 0.1, w: 1.4, h: 0.28, fontSize: 9, color: C.muted, fontFace: 'Calibri', align: 'right', margin: 0 });
    });
  }
}

// SLIDE FINAL
{
  const sld = prs.addSlide();
  sld.background = { color: C.bg };
  addSectionBar(sld);
  sld.addText('Obrigado!', { x: 0.5, y: 1.8, w: 9, h: 1.2, fontSize: 44, bold: true, color: C.white, fontFace: 'Calibri', margin: 0 });
  sld.addText(team_name || projNome, { x: 0.5, y: 3.1, w: 9, h: 0.4, fontSize: 15, color: C.muted, fontFace: 'Calibri', margin: 0 });
}

// ── Salvar ────────────────────────────────────────────────────────────────────
prs.writeFile({ fileName: OUT }).then(() => {
  console.log(JSON.stringify({ ok: true, path: OUT }));
}).catch(err => {
  console.error(JSON.stringify({ ok: false, error: String(err) }));
  process.exit(1);
});
