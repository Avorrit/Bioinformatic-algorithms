import * as d3 from 'd3';

const defaultFormat = (val) => {
  if (!Number.isFinite(val)) return '—';
  const rounded = Math.round(val * 10) / 10;
  const clean = Math.abs(rounded) < 1e-9 ? 0 : rounded;
  return Number.isInteger(clean) ? String(clean) : clean.toFixed(1);
};

/**
 * نمایشگر گراف/درخت نیرو-محور (D3.js v7) قابل استفاده مجدد
 * پشتیبانی از Drag & Drop، زوم/پن، بازنشانی نما، برچسب وزن یال و هایلایت متقابل از طریق EventBus
 */
export class GraphView {
  constructor({
    container,
    eventBus = null,
    format = defaultFormat,
    hintText = 'گره‌ها را بکشید (Drag) • اسکرول برای زوم',
  }) {
    this.container = container;
    this.eventBus = eventBus;
    this.format = format;
    this.savedPositions = new Map();
    this.simulation = null;
    this.lastGraph = null;
    this.lastStatus = '';
    this._unsubs = [];

    this._buildDom(hintText);
    this._initSvg();
    this._bindEvents();
  }

  _buildDom(hintText) {
    this.container.innerHTML = `
      <svg class="w-full h-full block"></svg>

      <!-- برچسب وضعیت مرحله -->
      <div class="absolute top-3 right-3 pointer-events-none flex items-center gap-2">
        <span
          data-role="status-badge"
          class="px-2.5 py-1 rounded-lg bg-slate-900/90 border border-slate-700/80 text-xs font-medium text-slate-200 backdrop-blur-sm"
        ></span>
      </div>

      <!-- دکمه مرتب‌سازی نما -->
      <button
        type="button"
        data-role="reset-view"
        class="absolute top-3 left-3 px-2.5 py-1.5 rounded-lg bg-slate-900/90 hover:bg-slate-800 border border-slate-700 text-xs font-medium text-slate-300 hover:text-white flex items-center gap-1.5 transition backdrop-blur-sm"
        title="بازنشانی زوم و چیدمان"
      >
        <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
        </svg>
        <span>مرتب‌سازی نما</span>
      </button>

      <!-- راهنمای تعامل -->
      <div class="absolute bottom-2.5 right-3 pointer-events-none text-[11px] text-slate-500">
        ${hintText}
      </div>
    `;

    this.svgEl = this.container.querySelector('svg');
    this.statusEl = this.container.querySelector('[data-role="status-badge"]');
    this.resetBtn = this.container.querySelector('[data-role="reset-view"]');
  }

  _initSvg() {
    this.svg = d3.select(this.svgEl);
    this.zoomLayer = this.svg.append('g').attr('class', 'zoom-layer');
    this.linkGroup = this.zoomLayer.append('g').attr('class', 'links');
    this.badgeGroup = this.zoomLayer.append('g').attr('class', 'badges');
    this.nodeGroup = this.zoomLayer.append('g').attr('class', 'nodes');

    this.zoomBehavior = d3
      .zoom()
      .scaleExtent([0.45, 2.5])
      .on('zoom', (event) => this.zoomLayer.attr('transform', event.transform));

    this.svg.call(this.zoomBehavior);
  }

  _bindEvents() {
    this._onResetClick = () => this.resetView();
    this.resetBtn.addEventListener('click', this._onResetClick);

    if (this.eventBus) {
      this._unsubs.push(
        this.eventBus.on('highlight:pair', (payload) => this.applyHighlight(payload))
      );
    }
  }

  _getCanvasSize() {
    const rect = this.svgEl.getBoundingClientRect();
    return { w: rect.width || 600, h: rect.height || 440 };
  }

  resetView() {
    this.svg.transition().duration(300).call(this.zoomBehavior.transform, d3.zoomIdentity);
    if (this.lastGraph) {
      this.render(this.lastGraph, { status: this.lastStatus, resetPositions: true });
    }
  }

  applyHighlight(payload) {
    this.nodeGroup.selectAll('g.d3-node').classed('cross-hl', false);
    this.linkGroup.selectAll('line.d3-edge').classed('cross-hl', false);

    if (!payload) return;
    const nodeIds = new Set(payload.nodes ?? [payload.a, payload.b].filter(Boolean));
    const edgeIds = payload.edges ? new Set(payload.edges) : null;

    if (nodeIds.size > 0) {
      this.nodeGroup.selectAll('g.d3-node').classed('cross-hl', (d) => nodeIds.has(d.id));
    }
    if (edgeIds && edgeIds.size > 0) {
      this.linkGroup.selectAll('line.d3-edge').classed('cross-hl', (d) => edgeIds.has(d.id));
    }
  }

  render(graph, { status = '', resetPositions = false } = {}) {
    if (!graph) return;
    this.lastGraph = graph;
    this.lastStatus = status;
    this.statusEl.textContent = status;

    const { w, h } = this._getCanvasSize();
    const cx = w / 2;
    const cy = h / 2;

    if (resetPositions) this.savedPositions.clear();

    const leaves = graph.nodes.filter((n) => n.kind === 'leaf').map((n) => n.id);
    const simNodes = graph.nodes.map((n) => {
      const prev = this.savedPositions.get(n.id);
      if (prev) {
        return { ...n, x: prev.x, y: prev.y, vx: prev.vx * 0.2, vy: prev.vy * 0.2 };
      }
      if (n.kind === 'hub') return { ...n, x: cx, y: cy };
      if (n.kind === 'internal') {
        return {
          ...n,
          x: cx + (Math.random() - 0.5) * 40,
          y: cy + (Math.random() - 0.5) * 40,
        };
      }
      const idx = leaves.indexOf(n.id);
      const angle = -Math.PI / 2 + (idx * 2 * Math.PI) / Math.max(1, leaves.length);
      const rad = Math.min(w, h) * 0.32;
      return { ...n, x: cx + Math.cos(angle) * rad, y: cy + Math.sin(angle) * rad };
    });

    const simLinks = graph.links.map((l) => ({ ...l }));

    // ۱. رسم یال‌ها
    const linkSel = this.linkGroup
      .selectAll('line.d3-edge')
      .data(simLinks, (d) => d.id)
      .join(
        (enter) =>
          enter
            .append('line')
            .attr('class', 'd3-edge')
            .attr('stroke-linecap', 'round')
            .attr('opacity', 0)
            .call((el) => el.transition().duration(240).attr('opacity', 1)),
        (update) => update,
        (exit) => exit.transition().duration(180).attr('opacity', 0).remove()
      )
      .attr('stroke', (d) => {
        if (d.isWin) return '#f59e0b';
        if (d.isNew) return '#10b981';
        return d.dashed ? '#475569' : '#64748b';
      })
      .attr('stroke-width', (d) => (d.isWin || d.isNew ? 3 : d.dashed ? 1.8 : 2.5))
      .attr('stroke-dasharray', (d) => (d.dashed ? '5,5' : null));

    // ۲. رسم برچسب وزن یال‌های قطعی (دقیقاً یک badge به ازای هر یال)
    const solidLinks = simLinks.filter((l) => !l.dashed && l.weight !== null && l.weight !== undefined);
    const badgeSel = this.badgeGroup
      .selectAll('g.edge-badge')
      .data(solidLinks, (d) => d.id)
      .join(
        (enter) => {
          const g = enter.append('g').attr('class', 'edge-badge').attr('opacity', 0);
          g.append('rect')
            .attr('x', -18)
            .attr('y', -10)
            .attr('width', 36)
            .attr('height', 20)
            .attr('rx', 10)
            .attr('fill', '#0f172a')
            .attr('stroke-width', 1.3);
          g.append('text')
            .attr('text-anchor', 'middle')
            .attr('dy', '0.35em')
            .attr('font-family', 'JetBrains Mono, monospace')
            .attr('font-size', 11)
            .attr('font-weight', 700);
          return g.call((el) => el.transition().duration(240).attr('opacity', 1));
        },
        (update) => update,
        (exit) => exit.remove()
      );

    badgeSel.select('rect').attr('stroke', (d) => (d.isNew ? '#10b981' : '#334155'));
    badgeSel
      .select('text')
      .attr('fill', (d) => (d.isNew ? '#6ee7b7' : '#e2e8f0'))
      .text((d) => this.format(d.weight));

    // ۳. رسم گره‌ها
    const nodeSel = this.nodeGroup
      .selectAll('g.d3-node')
      .data(simNodes, (d) => d.id)
      .join(
        (enter) => {
          const g = enter
            .append('g')
            .attr('class', 'd3-node')
            .attr('data-id', (d) => d.id);
          g.append('circle');
          g.append('text')
            .attr('text-anchor', 'middle')
            .attr('dy', '0.35em')
            .attr('font-family', 'JetBrains Mono, monospace')
            .attr('font-weight', 700)
            .attr('pointer-events', 'none');
          return g;
        },
        (update) => update,
        (exit) => exit.transition().duration(180).attr('opacity', 0).remove()
      );

    nodeSel
      .select('circle')
      .attr('r', (d) => (d.kind === 'hub' ? 14 : d.kind === 'internal' ? 18 : 20))
      .attr('fill', (d) => {
        if (d.kind === 'hub') return '#0f172a';
        if (d.isWin || d.isNewInternal) return '#064e3b';
        return d.kind === 'leaf' ? '#312e81' : '#1e293b';
      })
      .attr('stroke', (d) => {
        if (d.kind === 'hub') return '#475569';
        if (d.isWin || d.isNewInternal) return '#10b981';
        return d.kind === 'leaf' ? '#818cf8' : '#38bdf8';
      })
      .attr('stroke-width', (d) => (d.isWin || d.isNewInternal ? 3 : 2.2))
      .attr('stroke-dasharray', (d) => (d.kind === 'hub' ? '4,3' : null));

    nodeSel
      .select('text')
      .attr('font-size', (d) => (d.kind === 'hub' ? 14 : 12.5))
      .attr('fill', (d) => (d.kind === 'hub' ? '#64748b' : '#f8fafc'))
      .text((d) => d.id);

    // قابلیت Drag & Drop گره‌ها
    nodeSel.call(
      d3
        .drag()
        .on('start', (event, d) => {
          if (!event.active && this.simulation) this.simulation.alphaTarget(0.25).restart();
          d.fx = d.x;
          d.fy = d.y;
        })
        .on('drag', (event, d) => {
          d.fx = event.x;
          d.fy = event.y;
        })
        .on('end', (event, d) => {
          if (!event.active && this.simulation) this.simulation.alphaTarget(0);
          d.fx = null;
          d.fy = null;
        })
    );

    // راه‌اندازی شبیه‌ساز نیرو
    if (this.simulation) this.simulation.stop();
    this.simulation = d3
      .forceSimulation(simNodes)
      .force(
        'link',
        d3
          .forceLink(simLinks)
          .id((d) => d.id)
          .distance((d) => (d.dashed ? 96 : 108))
          .strength(0.85)
      )
      .force('charge', d3.forceManyBody().strength(-520))
      .force('center', d3.forceCenter(cx, cy))
      .force('collide', d3.forceCollide().radius(42).iterations(2))
      .alpha(0.75)
      .alphaDecay(0.035)
      .on('tick', () => {
        linkSel
          .attr('x1', (d) => d.source.x)
          .attr('y1', (d) => d.source.y)
          .attr('x2', (d) => d.target.x)
          .attr('y2', (d) => d.target.y);

        badgeSel.attr('transform', (d) => {
          const mx = (d.source.x + d.target.x) / 2;
          const my = (d.source.y + d.target.y) / 2;
          return `translate(${mx}, ${my})`;
        });

        nodeSel.attr('transform', (d) => {
          this.savedPositions.set(d.id, { x: d.x, y: d.y, vx: d.vx || 0, vy: d.vy || 0 });
          return `translate(${d.x}, ${d.y})`;
        });
      });
  }

  destroy() {
    if (this.simulation) {
      this.simulation.stop();
      this.simulation = null;
    }
    this.resetBtn?.removeEventListener('click', this._onResetClick);
    for (const unsub of this._unsubs) unsub();
    this._unsubs = [];
    this.container.innerHTML = '';
  }
}