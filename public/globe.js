// Realistic Earth globe drawn pixel by pixel on a 2D canvas (no WebGL needed):
// NASA Blue Marble by day, city lights by night, a live day/night line from the
// real sun position, semi-transparent nation colours, vector borders and labels.
// Imagery: NASA Visible Earth / Black Marble (public domain), served from jsDelivr.
import * as d3 from './vendor/d3-lite.js';

const TEX_DAY = 'https://cdn.jsdelivr.net/npm/three-globe@2/example/img/earth-blue-marble.jpg';
const TEX_NIGHT = 'https://cdn.jsdelivr.net/npm/three-globe@2/example/img/earth-night.jpg';
const TEX_TOPO = 'https://cdn.jsdelivr.net/npm/three-globe@2/example/img/earth-topology.png';
const TW = 2048, TH = 1024;
const RAD = Math.PI / 180;

function loadImage(url) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => res(img);
    img.onerror = rej;
    img.src = url;
  });
}
function toPixels(img) {
  const c = document.createElement('canvas');
  c.width = TW; c.height = TH;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(img, 0, 0, TW, TH);
  return new Uint32Array(x.getImageData(0, 0, TW, TH).data.buffer);
}
let texPromise = null;
function loadTextures() {
  texPromise ??= Promise.all([loadImage(TEX_DAY), loadImage(TEX_NIGHT), loadImage(TEX_TOPO).catch(() => null)])
    .then(([d, n, h]) => ({ day: toPixels(d), night: toPixels(n), topo: h ? toPixels(h) : null }))
    .catch(() => null); // the globe still works with flat colours
  return texPromise;
}

/** Sub-solar point (degrees) for a date — accurate enough for a day/night line. */
export function sunPosition(date = new Date()) {
  const start = Date.UTC(date.getUTCFullYear(), 0, 0);
  const doy = (date.getTime() - start) / 86_400_000;
  const decl = -23.44 * Math.cos(2 * Math.PI / 365 * (doy + 10));
  const hours = date.getUTCHours() + date.getUTCMinutes() / 60;
  return { lon: -(hours - 12) * 15, lat: decl };
}

export class GlobeRenderer {
  constructor(canvas, features) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.features = features;
    this.rotation = [-60, -25]; // [lambda, phi] like d3.geoOrthographic().rotate()
    this.zoom = 1.55;
    this.tint = new Uint32Array(features.length + 1);   // per-feature ABGR tint (0 = none)
    this.alpha = new Float32Array(features.length + 1);
    this.selectedIdx = 0; this.homeIdx = 0;
    this.labels = []; this.markers = [];
    this.buffer = document.createElement('canvas');
    this.bctx = this.buffer.getContext('2d');
    this.proj = d3.geoOrthographic().clipAngle(90).precision(0.5);
    this.buildRaster();
    this.areas = features.map(f => d3.geoArea(f));
    this.centroids = features.map(f => d3.geoCentroid(f));
    this.tex = null;
    this.ready = loadTextures().then(t => { this.tex = t; this.draw(); });
  }

  /** Equirectangular raster of feature indices for fast colouring and hit-testing. */
  buildRaster() {
    const c = document.createElement('canvas');
    c.width = TW; c.height = TH;
    const x = c.getContext('2d', { willReadFrequently: true });
    const p = d3.geoEquirectangular().scale(TW / (2 * Math.PI)).translate([TW / 2, TH / 2]);
    const path = d3.geoPath(p, x);
    this.features.forEach((f, i) => {
      const id = i + 1;
      x.fillStyle = `rgb(${id & 255},${id >> 8},255)`;
      x.beginPath(); path(f); x.fill();
    });
    const data = x.getImageData(0, 0, TW, TH).data;
    this.raster = new Uint16Array(TW * TH);
    const n = this.features.length;
    for (let i = 0, j = 0; i < this.raster.length; i++, j += 4) {
      if (data[j + 2] !== 255) continue; // anti-aliased edge or ocean
      const id = data[j] | (data[j + 1] << 8);
      if (id <= n) this.raster[i] = id;
    }
  }

  featureAt(lon, lat) {
    const tx = Math.floor(((lon / 360 + 0.5) % 1 + 1) % 1 * TW);
    const ty = Math.min(TH - 1, Math.max(0, Math.floor((0.5 - lat / 180) * TH)));
    return this.raster[ty * TW + tx] - 1; // -1 = none
  }

  setTints(colorOf, selected, home) {
    this.features.forEach((f, i) => {
      const col = colorOf(f);
      if (!col) { this.alpha[i + 1] = 0; return; }
      const r = parseInt(col.slice(1, 3), 16), g = parseInt(col.slice(3, 5), 16), b = parseInt(col.slice(5, 7), 16);
      this.tint[i + 1] = (255 << 24) | (b << 16) | (g << 8) | r;
      this.alpha[i + 1] = f.id === selected ? 0.7 : 0.52;
    });
    this.selectedIdx = this.features.findIndex(f => f.id === selected);
    this.homeIdx = this.features.findIndex(f => f.id === home);
  }

  /** Maps screen to the current projection; also used for click hit-testing. */
  invert(px, py) {
    return this.proj.invert([px, py]);
  }

  draw(quality = 1) {
    const { canvas, ctx } = this;
    const rect = canvas.getBoundingClientRect();
    const W = Math.max(1, rect.width), H = Math.max(1, rect.height);
    const dpr = Math.min(1.5, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    }
    const r = Math.min(W, H) * 0.46 * this.zoom;
    const cx = W / 2, cy = H / 2;
    this.proj.translate([cx, cy]).scale(r).rotate([this.rotation[0], this.rotation[1], 0]);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    // atmosphere glow behind the planet
    const glow = ctx.createRadialGradient(cx, cy, r * 0.98, cx, cy, r * 1.14);
    glow.addColorStop(0, 'rgba(110,170,255,0.55)'); glow.addColorStop(0.35, 'rgba(80,140,255,0.18)'); glow.addColorStop(1, 'rgba(80,140,255,0)');
    ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(cx, cy, r * 1.14, 0, 2 * Math.PI); ctx.fill();

    // ---- per-pixel planet ----
    const q = quality * dpr;
    const bw = Math.max(1, Math.round(W * q)), bh = Math.max(1, Math.round(H * q));
    if (this.buffer.width !== bw || this.buffer.height !== bh) { this.buffer.width = bw; this.buffer.height = bh; }
    const img = this.bctx.createImageData(bw, bh);
    const out = new Uint32Array(img.data.buffer);
    const R = r * q, CX = cx * q, CY = cy * q;
    const lam = this.rotation[0] * RAD, phi = this.rotation[1] * RAD;
    const cphi = Math.cos(phi), sphi = Math.sin(phi);
    const sun = sunPosition();
    const sl = (sun.lon + this.rotation[0]) * RAD, sp = sun.lat * RAD; // sun in the pre-lambda frame
    const SX = Math.cos(sp) * Math.cos(sl), SY = Math.cos(sp) * Math.sin(sl), SZ = Math.sin(sp);
    const tex = this.tex, day = tex?.day, night = tex?.night, topo = tex?.topo;
    const raster = this.raster, tint = this.tint, alpha = this.alpha;
    const y0 = Math.max(0, Math.floor(CY - R)), y1 = Math.min(bh, Math.ceil(CY + R));
    for (let y = y0; y < y1; y++) {
      const v = (CY - y - 0.5) / R;
      const span = Math.sqrt(Math.max(0, 1 - v * v)) * R;
      const x0 = Math.max(0, Math.floor(CX - span)), x1 = Math.min(bw, Math.ceil(CX + span));
      for (let x = x0; x < x1; x++) {
        const u = (x + 0.5 - CX) / R;
        const d = u * u + v * v;
        if (d >= 1) continue;
        const zp = Math.sqrt(1 - d);
        // undo the phi tilt: (x', y', z') = (zp, u, v)
        const X = zp * cphi + v * sphi, Y = u, Z = -zp * sphi + v * cphi;
        const lat = Math.asin(Z), lonR = Math.atan2(Y, X); // lon in pre-lambda frame
        let tx = ((lonR - lam) / (2 * Math.PI) + 0.5) % 1; if (tx < 0) tx += 1;
        const ti = Math.min(TH - 1, ((0.5 - lat / Math.PI) * TH) | 0) * TW + ((tx * TW) | 0);
        const light = X * SX + Y * SY + Z * SZ; // -1..1
        let rr, gg, bb;
        if (day) {
          const dc = day[ti], nc = night[ti];
          const t = light < -0.15 ? 0 : light > 0.1 ? 1 : (light + 0.15) / 0.25; // soft twilight band
          // terrain relief from the elevation map (light from the north-west)
          let relief = 1;
          if (topo) {
            const h0 = topo[ti] & 255, hx = topo[ti + 1 < topo.length ? ti + 1 : ti] & 255, hy = topo[ti + TW < topo.length ? ti + TW : ti] & 255;
            relief = Math.max(0.72, Math.min(1.3, 1 + (h0 - hx) * 0.012 + (h0 - hy) * 0.012 + h0 * 0.0008));
          }
          const sh = (0.62 + 0.38 * Math.max(0, light)) * relief;
          const amb = 0.28 * relief; // night side keeps a faint view of the land
          const nr = (nc & 255) * 1.3, ng = ((nc >> 8) & 255) * 1.15, nb = ((nc >> 16) & 255) * 0.85;
          const dr = dc & 255, dg = (dc >> 8) & 255, db = (dc >> 16) & 255;
          rr = dr * (sh * t + amb * (1 - t)) + nr * (1 - t);
          gg = dg * (sh * t + amb * (1 - t)) + ng * (1 - t);
          bb = db * (sh * t + amb * (1 - t)) + nb * (1 - t) + 8 * (1 - t);
        } else {
          const land = raster[ti] > 0;
          const lv = 0.35 + 0.65 * Math.max(0, light);
          rr = (land ? 48 : 13) * lv; gg = (land ? 58 : 39) * lv; bb = (land ? 74 : 71) * lv;
        }
        const id = raster[ti];
        if (id) {
          const a = alpha[id];
          if (a > 0) {
            // colour the nation but keep the terrain visible underneath (luminance-preserving tint)
            const lum = Math.min(1.6, (rr * 0.3 + gg * 0.59 + bb * 0.11) / 110 + 0.25);
            const tc = tint[id];
            rr = rr * (1 - a) + (tc & 255) * lum * a; gg = gg * (1 - a) + ((tc >> 8) & 255) * lum * a; bb = bb * (1 - a) + ((tc >> 16) & 255) * lum * a;
          }
        }
        const limb = 0.7 + 0.3 * Math.pow(zp, 0.5); // darker towards the edge
        rr *= limb; gg *= limb; bb *= limb;
        out[y * bw + x] = (255 << 24) | (Math.min(255, bb) << 16) | (Math.min(255, gg) << 8) | Math.min(255, rr);
      }
    }
    this.bctx.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.buffer, 0, 0, W, H);

    // ---- vectors on top ----
    const path = d3.geoPath(this.proj, ctx);
    ctx.beginPath(); path(d3.geoGraticule10());
    ctx.strokeStyle = 'rgba(180,210,255,0.07)'; ctx.lineWidth = 0.6; ctx.stroke();
    ctx.beginPath(); for (const f of this.features) path(f);
    ctx.strokeStyle = 'rgba(255,200,110,0.16)'; ctx.lineWidth = 3.2; ctx.stroke();
    ctx.strokeStyle = 'rgba(255,224,150,0.8)'; ctx.lineWidth = 0.8; ctx.stroke();
    // bright atmospheric rim on the edge of the planet
    const rim = ctx.createRadialGradient(cx, cy, r * 0.9, cx, cy, r * 1.01);
    rim.addColorStop(0, 'rgba(160,210,255,0)'); rim.addColorStop(0.85, 'rgba(170,215,255,0.22)'); rim.addColorStop(1, 'rgba(225,240,255,0.75)');
    ctx.fillStyle = rim; ctx.beginPath(); ctx.arc(cx, cy, r * 1.01, 0, 2 * Math.PI); ctx.fill();
    if (this.homeIdx >= 0) { ctx.beginPath(); path(this.features[this.homeIdx]); ctx.strokeStyle = '#e8c368'; ctx.lineWidth = 1.6; ctx.stroke(); }
    if (this.selectedIdx >= 0) { ctx.beginPath(); path(this.features[this.selectedIdx]); ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2; ctx.stroke(); }

    const center = [-this.rotation[0], -this.rotation[1]];
    const visible = (ll) => d3.geoDistance(ll, center) < Math.PI / 2 - 0.08;
    // markers (small states, capitals with citizens)
    for (const m of this.markers) {
      if (!visible([m.lon, m.lat])) continue;
      const [px, py] = this.proj([m.lon, m.lat]);
      if (m.kind === 'dot') {
        ctx.beginPath(); ctx.arc(px, py, 3.2, 0, 2 * Math.PI);
        ctx.fillStyle = m.color; ctx.fill(); ctx.strokeStyle = m.selected ? '#fff' : 'rgba(10,20,40,.9)'; ctx.lineWidth = m.selected ? 2 : 1; ctx.stroke();
      } else {
        ctx.font = '600 11px system-ui, sans-serif';
        const w = ctx.measureText(m.text).width + 12;
        ctx.fillStyle = 'rgba(10,18,32,.85)'; ctx.strokeStyle = m.home ? '#e8c368' : 'rgba(127,196,255,.7)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.roundRect(px - w / 2, py - 9, w, 18, 9); ctx.fill(); ctx.stroke();
        ctx.fillStyle = m.home ? '#e8c368' : '#dbe8ff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(m.text, px, py + 0.5);
      }
    }
    // country name labels, bigger countries first, without overlaps
    const placed = [];
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const l of this.labels) {
      const area = this.areas[l.idx] * r * r;
      if (area < l.min) continue;
      const ll = this.centroids[l.idx];
      if (!visible(ll)) continue;
      const [px, py] = this.proj(ll);
      const size = Math.max(9, Math.min(15, Math.sqrt(area) / 9));
      ctx.font = `600 ${size}px system-ui, sans-serif`;
      const w = ctx.measureText(l.text).width;
      const box = [px - w / 2 - 3, py - size / 2 - 2, px + w / 2 + 3, py + size / 2 + 2];
      if (placed.some(b => !(box[2] < b[0] || box[0] > b[2] || box[3] < b[1] || box[1] > b[3]))) continue;
      placed.push(box);
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(5,10,20,.75)'; ctx.strokeText(l.text, px, py);
      ctx.fillStyle = 'rgba(240,236,220,.92)'; ctx.fillText(l.text, px, py);
    }
  }
}
