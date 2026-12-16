// World map: a 2D political map (SVG, zoom and pan) and a 3D globe (canvas, drag to
// rotate, pinch or wheel to zoom). Boundaries: Natural Earth 1:50m (public domain) via the
// world-atlas package on jsDelivr. Small states missing at that scale are drawn as dots.
import * as d3 from './vendor/d3-lite.js';
import { GlobeRenderer } from './globe.js';

const ATLAS_URL = 'https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/countries-50m.json';

// --- minimal TopoJSON → GeoJSON decoder (spec: github.com/topojson/topojson-specification) ---
function decodeTopo(topo, objectName) {
  const tf = topo.transform;
  const arcs = topo.arcs.map(arc => {
    let x = 0, y = 0;
    return arc.map(p => {
      if (!tf) return p.slice();
      x += p[0]; y += p[1];
      return [x * tf.scale[0] + tf.translate[0], y * tf.scale[1] + tf.translate[1]];
    });
  });
  const line = (ids) => {
    const pts = [];
    ids.forEach((i, k) => {
      const a = i < 0 ? arcs[~i].slice().reverse() : arcs[i];
      a.forEach((p, j) => { if (k === 0 || j > 0) pts.push(p); });
    });
    return pts;
  };
  const geom = (g) => {
    if (g.type === 'Polygon') return { type: 'Polygon', coordinates: g.arcs.map(line) };
    if (g.type === 'MultiPolygon') return { type: 'MultiPolygon', coordinates: g.arcs.map(p => p.map(line)) };
    return null;
  };
  return topo.objects[objectName].geometries
    .map(g => ({ type: 'Feature', id: g.id, properties: g.properties ?? {}, geometry: geom(g) }))
    .filter(f => f.geometry);
}

let atlasPromise = null;
/** Downloads and decodes the boundaries once per page load. */
function loadAtlas() {
  atlasPromise ??= fetch(ATLAS_URL).then(r => { if (!r.ok) throw new Error('atlas ' + r.status); return r.json(); })
    .then(topo => decodeTopo(topo, 'countries'))
    .catch(e => { atlasPromise = null; throw e; });
  return atlasPromise;
}

// Strong, distinct political colours (warm and cool mixed) like a strategy-game map.
const NATION_COLORS = ['#c0662e', '#8f3d2e', '#b08a2a', '#5f7d2e', '#2e7d6a', '#2e5f8f', '#5a3e8f', '#8f2e6a', '#a8502e', '#6e5a2e', '#2e8a8f', '#7d2e2e', '#c08a52', '#4e6e3a'];
function hashIso(iso) { let h = 7; for (const ch of iso) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h; }
const CONT_COLORS = { AF: '#c98b3f', AS: '#b3584f', EU: '#4f7cc9', NA: '#4fa37f', SA: '#8f6cc4', OC: '#3fa7b3' };
function lerp(a, b, t) { return a + (b - a) * t; }
function mix(c1, c2, t) {
  const p = (c) => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
  const [a, b] = [p(c1), p(c2)];
  return '#' + a.map((v, i) => Math.round(lerp(v, b[i], t)).toString(16).padStart(2, '0')).join('');
}

export class WorldMap {
  constructor(el, { onSelect, onHover }) {
    this.el = el; this.onSelect = onSelect; this.onHover = onHover;
    this.mode = 'nations'; this.view = '3d'; this.selected = null; this.home = null;
    this.data = new Map(); // numeric → country
    this.features = []; this.missing = [];
    this.rotation = [-60, -25]; this.labelName = (c) => c.name;
    this.ready = this.load();
  }

  async load() {
    this.features = await loadAtlas();
    this.build();
  }

  setData(countries, homeIso) {
    this.data = new Map(countries.map(c => [c.numeric, c]));
    this.byIso = new Map(countries.map(c => [c.iso2, c]));
    this.home = homeIso;
    const have = new Set(this.features.map(f => f.id));
    this.missing = countries.filter(c => !have.has(c.numeric));
    this.redraw();
  }

  colorFor(c) {
    if (!c) return '#2a3448';
    if (this.mode.startsWith('res:')) {
      const lvl = c.endowment?.[this.mode.slice(4)] ?? 0;
      return ['#3a4458', '#8a6a2a', '#c99a3a', '#ffd166'][lvl];
    }
    if (this.mode === 'nations') return NATION_COLORS[hashIso(c.iso2) % NATION_COLORS.length];
    if (this.mode === 'continent') return CONT_COLORS[c.continent] ?? '#556';
    if (this.mode === 'members') return c.members > 0 ? mix('#2f6f73', '#e8c368', Math.min(1, Math.log10(1 + c.members) / 2)) : '#33405a';
    if (this.mode === 'stability') return mix('#b4483f', '#4fa37f', Math.max(0, Math.min(1, (c.stability - 30) / 50)));
    return mix('#25406e', '#7fc4ff', Math.max(0, Math.min(1, (c.wpi ?? 0) / 100)));
  }

  build() {
    this.el.innerHTML = '';
    const { width, height } = this.size();
    // --- 2D ---
    this.svg = d3.select(this.el).append('svg').attr('class', 'map2d').attr('viewBox', `0 0 ${width} ${height}`);
    this.proj2d = d3.geoNaturalEarth1().fitExtent([[8, 8], [width - 8, height - 8]], { type: 'Sphere' });
    const path = d3.geoPath(this.proj2d);
    const g = this.svg.append('g');
    g.append('path').attr('d', path({ type: 'Sphere' })).attr('class', 'ocean');
    g.append('path').attr('d', path(d3.geoGraticule10())).attr('class', 'graticule');
    this.paths = g.append('g').selectAll('path').data(this.features).enter().append('path')
      .attr('d', path).attr('class', 'land').attr('vector-effect', 'non-scaling-stroke');
    this.dots = g.append('g');
    this.paths.on('click', (ev, f) => this.pick(this.data.get(f.id)))
      .on('mousemove', (ev, f) => this.onHover?.(this.data.get(f.id), ev))
      .on('mouseleave', () => this.onHover?.(null));
    this.zoom2d = d3.zoom().scaleExtent([1, 40]).translateExtent([[0, 0], [width, height]])
      .on('zoom', (ev) => { g.attr('transform', ev.transform); this.k2d = ev.transform.k; this.drawDots(); });
    this.svg.call(this.zoom2d);
    this.g2d = g; this.k2d = 1;

    // --- 3D (realistic globe) ---
    this.canvas = d3.select(this.el).append('canvas').attr('class', 'globe').node();
    this.globe = new GlobeRenderer(this.canvas, this.features);
    this.globe.rotation = this.rotation;
    let last = d3.zoomIdentity;
    const z = d3.zoom().scaleExtent([0.8, 14]).on('zoom', (ev) => {
      const t = ev.transform;
      if (t.k !== last.k) this.globe.zoom = t.k;
      else {
        const s = 70 / (this.globe.proj.scale() || 300);
        this.rotation[0] += (t.x - last.x) * s;
        this.rotation[1] = Math.max(-85, Math.min(85, this.rotation[1] - (t.y - last.y) * s));
      }
      last = t;
      this.drawGlobe(true);
    });
    d3.select(this.canvas).call(z).call(z.transform, d3.zoomIdentity.scale(this.globe.zoom)).on('dblclick.zoom', null)
      .on('click', (ev) => { const c = this.hit3d(ev); if (c) this.pick(c); })
      .on('mousemove', (ev) => this.onHover?.(this.hit3d(ev), ev))
      .on('mouseleave', () => this.onHover?.(null));
    this.resizeObs = new ResizeObserver(() => this.drawGlobe());
    this.resizeObs.observe(this.el);
    this.setView(this.view);
    this.redraw();
    this.globe.ready.then(() => this.drawGlobe());
    // the day/night line moves with real time
    this.sunTimer = setInterval(() => this.drawGlobe(), 60_000);
  }

  size() { const r = this.el.getBoundingClientRect(); return { width: Math.max(320, r.width), height: Math.max(260, r.height) }; }

  pick(c) { if (!c) return; this.selected = c.iso2; this.redraw(); this.onSelect?.(c); }

  select(iso2, fly = true) {
    this.selected = iso2;
    const c = this.byIso?.get(iso2);
    if (c && fly) {
      if (this.view === '3d') this.flyTo(c.lon, c.lat);
      else {
        const { width, height } = this.size();
        const [x, y] = this.proj2d([c.lon, c.lat]);
        const k = Math.max(this.k2d, 3);
        this.svg.call(this.zoom2d.transform, d3.zoomIdentity.translate(width / 2 - x * k, height / 2 - y * k).scale(k));
      }
    }
    this.redraw();
  }

  setMode(m) { this.mode = m; this.redraw(); }

  setView(v) {
    this.view = v;
    if (!this.svg) return;
    this.svg.node().style.display = v === '2d' ? 'block' : 'none';
    this.canvas.style.display = v === '3d' ? 'block' : 'none';
    if (v === '3d') this.drawGlobe();
  }

  redraw() {
    if (!this.paths) return;
    this.paths.attr('fill', f => this.colorFor(this.data.get(f.id)))
      .attr('class', f => {
        const c = this.data.get(f.id);
        return 'land' + (c && c.iso2 === this.selected ? ' selected' : '') + (c && c.iso2 === this.home ? ' home' : '') + (c ? '' : ' nodata');
      });
    this.drawDots();
    if (this.globe) {
      const selNum = this.byIso?.get(this.selected)?.numeric, homeNum = this.byIso?.get(this.home)?.numeric;
      this.globe.setTints(f => { const c = this.data.get(f.id); return c ? this.colorFor(c) : null; }, selNum, homeNum);
      this.globe.labels = this.features.map((f, idx) => ({ idx, c: this.data.get(f.id) }))
        .filter(l => l.c).map(l => ({ idx: l.idx, text: this.labelName(l.c), min: 900 }))
        .sort((a, b) => this.globe.areas[b.idx] - this.globe.areas[a.idx]);
      this.globe.markers = [
        ...this.missing.map(c => ({ kind: 'dot', lon: c.lon, lat: c.lat, color: this.colorFor(c) ?? '#8fa3c0', selected: c.iso2 === this.selected })),
        ...[...this.data.values()].filter(c => c.members > 0).map(c => ({ kind: 'badge', lon: c.lon, lat: c.lat, text: '👤 ' + c.members, home: c.iso2 === this.home })),
      ];
      this.drawGlobe();
    }
  }

  drawDots() {
    if (!this.dots) return;
    const k = this.k2d || 1;
    const sel = this.dots.selectAll('circle').data(this.missing, d => d.iso2);
    sel.exit().remove();
    sel.enter().append('circle').attr('class', 'dot').on('click', (ev, c) => this.pick(c))
      .on('mousemove', (ev, c) => this.onHover?.(c, ev)).on('mouseleave', () => this.onHover?.(null))
      .merge(sel)
      .attr('cx', c => this.proj2d([c.lon, c.lat])[0]).attr('cy', c => this.proj2d([c.lon, c.lat])[1])
      .attr('r', 3.2 / Math.sqrt(k)).attr('stroke-width', 1 / k)
      .attr('fill', c => this.colorFor(c))
      .attr('class', c => 'dot' + (c.iso2 === this.selected ? ' selected' : '') + (c.iso2 === this.home ? ' home' : ''));
  }

  /** fast=true during drags (half resolution), then one sharp frame when the hand stops. */
  drawGlobe(fast = false) {
    if (!this.globe || this.view !== '3d') return;
    this.globe.draw(fast ? 0.5 : 1);
    clearTimeout(this.sharpTimer);
    if (fast) this.sharpTimer = setTimeout(() => this.globe.draw(1), 160);
  }

  flyTo(lon, lat) {
    const from = [...this.rotation], to = [-lon, Math.max(-60, Math.min(60, -lat))];
    let dl = to[0] - from[0]; dl = ((dl + 540) % 360) - 180;
    const t0 = performance.now(), dur = 700;
    cancelAnimationFrame(this.flyRaf);
    const step = (now) => {
      const k = Math.min(1, (now - t0) / dur), e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      this.rotation[0] = from[0] + dl * e; this.rotation[1] = from[1] + (to[1] - from[1]) * e;
      if (k < 1) { this.globe.draw(0.5); this.flyRaf = requestAnimationFrame(step); } else this.globe.draw(1);
    };
    this.flyRaf = requestAnimationFrame(step);
  }

  hit3d(ev) {
    const [x, y] = d3.pointer(ev, this.canvas);
    const ll = this.globe.invert(x, y);
    if (!ll || d3.geoDistance(ll, [-this.rotation[0], -this.rotation[1]]) > Math.PI / 2) return null;
    for (const c of this.missing) if (d3.geoDistance(ll, [c.lon, c.lat]) < 0.025 / this.globe.zoom) return c;
    const i = this.globe.featureAt(ll[0], ll[1]);
    return i >= 0 ? this.data.get(this.features[i].id) ?? null : null;
  }

  destroy() { clearInterval(this.sunTimer); cancelAnimationFrame(this.flyRaf); this.resizeObs?.disconnect(); }
}

export function flag(iso2) {
  return String.fromCodePoint(...[...iso2.toUpperCase()].map(ch => 0x1F1E6 + ch.charCodeAt(0) - 65));
}
