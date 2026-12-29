/**
 * Генератор пастельных иконок «Ремонтик» без внешних зависимостей.
 * Рисует крупный домик с сердечком: в обычных иконках он занимает ~80% ширины,
 * а в maskable — всю безопасную зону (круг 80%), чтобы на Android домик был «на всю иконку».
 * PNG кодируется вручную (zlib + CRC32), favicon.svg строится из тех же координат.
 *
 * ВАЖНО: при изменении рисунка увеличьте ICON_VERSION — иконки кладутся в /icons/<версия>/,
 * чтобы браузеры и ОС не показывали старый кэш по прежним URL.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '../web/public');
const ICON_VERSION = 'v2';
const OUT_DIR = path.join(PUBLIC_DIR, 'icons', ICON_VERSION);
fs.mkdirSync(OUT_DIR, { recursive: true });

// Убираем иконки прошлой версии из public, чтобы Vite не копировал их в сборку.
for (const legacy of [
  'favicon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/apple-touch-icon.png',
  'icons/favicon-32.png',
  'icons/icon-96.png',
]) {
  fs.rmSync(path.join(PUBLIC_DIR, legacy), { force: true });
}
for (const file of fs.readdirSync(OUT_DIR)) {
  if (/\.(png|svg)$/i.test(file)) fs.rmSync(path.join(OUT_DIR, file));
}

/* ------------------------------- PNG ---------------------------------- */

const crcTable = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * stride] = 0;
    Buffer.from(rgba.buffer, rgba.byteOffset + y * width * 4, width * 4).copy(raw, y * stride + 1);
  }
  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([signature, chunk('IHDR', ihdr), chunk('IDAT', compressed), chunk('IEND', Buffer.alloc(0))]);
}

/* ---------------------------- Растеризатор ---------------------------- */

function hex(color) {
  const c = color.replace('#', '');
  return [parseInt(c.slice(0, 2), 16), parseInt(c.slice(2, 4), 16), parseInt(c.slice(4, 6), 16)];
}

function mix(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

class Raster {
  constructor(size, ss) {
    this.size = size;
    this.ss = ss;
    this.w = size * ss;
    this.buf = new Float32Array(this.w * this.w * 4); // r,g,b,a в 0..255, alpha 0..1
  }

  blend(px, py, rgb, alpha) {
    if (px < 0 || py < 0 || px >= this.w || py >= this.w || alpha <= 0) return;
    const i = (py * this.w + px) * 4;
    const sa = Math.min(1, alpha);
    const da = this.buf[i + 3];
    const oa = sa + da * (1 - sa);
    if (oa <= 0) return;
    this.buf[i] = (rgb[0] * sa + this.buf[i] * da * (1 - sa)) / oa;
    this.buf[i + 1] = (rgb[1] * sa + this.buf[i + 1] * da * (1 - sa)) / oa;
    this.buf[i + 2] = (rgb[2] * sa + this.buf[i + 2] * da * (1 - sa)) / oa;
    this.buf[i + 3] = oa;
  }

  /** Заливка по функции inside(x, y) -> цвет [r,g,b] | null; координаты в сетке 512. */
  fill(inside, alpha = 1) {
    // this.w уже включает суперсэмплинг (size * ss), поэтому шаг сетки — 512 / w.
    const s = 512 / this.w;
    for (let py = 0; py < this.w; py += 1) {
      const y = (py + 0.5) * s;
      for (let px = 0; px < this.w; px += 1) {
        const x = (px + 0.5) * s;
        const rgb = inside(x, y);
        if (rgb) this.blend(px, py, rgb, alpha);
      }
    }
  }

  toRgba() {
    const { size, ss, w, buf } = this;
    const out = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        let r = 0;
        let g = 0;
        let b = 0;
        let a = 0;
        for (let oy = 0; oy < ss; oy += 1) {
          for (let ox = 0; ox < ss; ox += 1) {
            const i = ((y * ss + oy) * w + (x * ss + ox)) * 4;
            const pa = buf[i + 3];
            r += buf[i] * pa;
            g += buf[i + 1] * pa;
            b += buf[i + 2] * pa;
            a += pa;
          }
        }
        const n = ss * ss;
        const o = (y * size + x) * 4;
        if (a > 0) {
          out[o] = Math.round(r / a);
          out[o + 1] = Math.round(g / a);
          out[o + 2] = Math.round(b / a);
          out[o + 3] = Math.round((a / n) * 255);
        }
      }
    }
    return out;
  }
}

/* ------------------------------ Фигуры -------------------------------- */

function roundedRectInside(x, y, rx, ry, rw, rh, r) {
  if (x < rx || x > rx + rw || y < ry || y > ry + rh) return false;
  const cx = Math.max(rx + r, Math.min(x, rx + rw - r));
  const cy = Math.max(ry + r, Math.min(y, ry + rh - r));
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
}

function circleInside(x, y, cx, cy, r) {
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
}

function distToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function starInside(x, y, cx, cy, r, inner = 0.32, points = 4) {
  const dx = x - cx;
  const dy = y - cy;
  const dist = Math.hypot(dx, dy);
  const angle = Math.atan2(dy, dx) + Math.PI / 2;
  const sector = (Math.PI * 2) / points;
  let a = ((angle % sector) + sector) % sector;
  a = Math.abs(a - sector / 2) / (sector / 2); // 0 в центре луча, 1 между лучами
  const bound = r * (inner + (1 - inner) * (1 - a));
  return dist <= bound;
}

function heartPoints(cx, cy, scale) {
  const pts = [];
  for (let i = 0; i < 120; i += 1) {
    const t = (i / 120) * Math.PI * 2;
    const x = 16 * Math.sin(t) ** 3;
    const y = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t));
    pts.push([cx + x * scale, cy + y * scale + 2]);
  }
  return pts;
}

function pointInPolygon(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/* ------------------------------ Геометрия ----------------------------- */
/*
 * Базовые координаты (сетка 512) рассчитаны на maskable-иконку: домик целиком помещается
 * в безопасный круг диаметром 80% (радиус ~205 от центра 256,256), но занимает его почти полностью:
 * крыша x 72..440 (72% ширины), труба и основание — до y 422.
 * Для обычных иконок рисунок дополнительно увеличивается (scale), чтобы домик был «на всю иконку».
 */

const VARIANTS = {
  rounded: { scale: 1.1 },
  maskable: { scale: 1.0 },
  apple: { scale: 1.05 },
};

function makeTransform(scale) {
  return {
    tx: (x) => 256 + (x - 256) * scale,
    ty: (y) => 256 + (y - 256) * scale,
    sc: (v) => v * scale,
  };
}

// Базовые точки рисунка (до масштабирования).
const GEO = {
  bubble: { cx: 256, cy: 266, r: 188 },
  shadow: { cx: 256, cy: 406, rx: 126, ry: 16 },
  chimney: { x: 332, y: 116, w: 44, h: 118, r: 14 },
  body: { x: 140, y: 250, w: 232, h: 154, r: 36 },
  bodyShadeFromY: 356,
  roof: [
    [96, 270],
    [256, 130],
    [416, 270],
  ],
  roofHalfWidth: 24,
  roofHighlight: [
    [142, 221],
    [226, 148],
  ],
  roofHighlightHalfWidth: 5,
  heart: { cx: 256, cy: 318, scale: 2.5 },
  heartHighlight: { cx: 232, cy: 300, r: 7.5 },
  stars: [
    { cx: 410, cy: 160, r: 22, alpha: 0.95 },
    { cx: 108, cy: 366, r: 17, alpha: 0.9 },
  ],
  dots: [
    { cx: 404, cy: 388, r: 7, alpha: 0.8 },
    { cx: 98, cy: 154, r: 6, alpha: 0.75 },
  ],
};

/* ------------------------------- Иконка ------------------------------- */

function drawIcon(size, variant) {
  const SS = 2;
  const rs = new Raster(size, SS);
  const rounded = variant === 'rounded';
  const { scale } = VARIANTS[variant] ?? VARIANTS.rounded;
  const { tx, ty, sc } = makeTransform(scale);

  const background = [hex('#FBE1E8'), hex('#E4D6F4')];
  const white = hex('#FFFDFB');
  const roof = hex('#E797AC');
  const roofLight = hex('#F2B4C3');
  const lavender = hex('#C8B4E6');
  const heart = hex('#D96F8D');
  const shadow = hex('#8A5A78');
  const bodyShade = hex('#F4E4EC');
  const sparkle = hex('#FFFFFF');

  // Фон: скруглённый квадрат для обычных иконок, на весь холст — для maskable и apple-touch.
  rs.fill((x, y) => {
    if (rounded && !roundedRectInside(x, y, 0, 0, 512, 512, 112)) return null;
    const t = Math.max(0, Math.min(1, (x * 0.55 + y * 0.75) / 512));
    let c = mix(background[0], background[1], t);
    // мягкое световое пятно сверху слева
    const glow = Math.max(0, 1 - Math.hypot(x - 120, y - 84) / 300);
    c = mix(c, [255, 255, 255], glow * 0.35);
    return c;
  });

  // Полупрозрачный светлый круг за домиком
  rs.fill((x, y) => (circleInside(x, y, tx(GEO.bubble.cx), ty(GEO.bubble.cy), sc(GEO.bubble.r)) ? [255, 255, 255] : null), 0.34);

  // Тень под домиком
  rs.fill((x, y) => {
    const dx = (x - tx(GEO.shadow.cx)) / sc(GEO.shadow.rx);
    const dy = (y - ty(GEO.shadow.cy)) / sc(GEO.shadow.ry);
    return dx * dx + dy * dy <= 1 ? shadow : null;
  }, 0.1);

  // Труба
  rs.fill((x, y) =>
    roundedRectInside(x, y, tx(GEO.chimney.x), ty(GEO.chimney.y), sc(GEO.chimney.w), sc(GEO.chimney.h), sc(GEO.chimney.r))
      ? lavender
      : null,
  );

  // Тело домика
  rs.fill((x, y) =>
    roundedRectInside(x, y, tx(GEO.body.x), ty(GEO.body.y), sc(GEO.body.w), sc(GEO.body.h), sc(GEO.body.r)) ? white : null,
  );

  // Лёгкая тень на теле домика снизу
  rs.fill((x, y) => {
    if (!roundedRectInside(x, y, tx(GEO.body.x), ty(GEO.body.y), sc(GEO.body.w), sc(GEO.body.h), sc(GEO.body.r))) return null;
    return y > ty(GEO.bodyShadeFromY) ? bodyShade : null;
  }, 0.55);

  // Крыша — толстая линия с круглыми концами и стыком
  const [roofLeft, roofApex, roofRight] = GEO.roof.map(([x, y]) => [tx(x), ty(y)]);
  rs.fill((x, y) => {
    const d1 = distToSegment(x, y, roofLeft[0], roofLeft[1], roofApex[0], roofApex[1]);
    const d2 = distToSegment(x, y, roofApex[0], roofApex[1], roofRight[0], roofRight[1]);
    return Math.min(d1, d2) <= sc(GEO.roofHalfWidth) ? roof : null;
  });
  // Блик на крыше
  const [hlA, hlB] = GEO.roofHighlight.map(([x, y]) => [tx(x), ty(y)]);
  rs.fill((x, y) => (distToSegment(x, y, hlA[0], hlA[1], hlB[0], hlB[1]) <= sc(GEO.roofHighlightHalfWidth) ? roofLight : null), 0.9);

  // Сердечко на домике
  const hp = heartPoints(tx(GEO.heart.cx), ty(GEO.heart.cy), sc(GEO.heart.scale));
  rs.fill((x, y) => (pointInPolygon(x, y, hp) ? heart : null));
  rs.fill((x, y) => (circleInside(x, y, tx(GEO.heartHighlight.cx), ty(GEO.heartHighlight.cy), sc(GEO.heartHighlight.r)) ? [255, 255, 255] : null), 0.55);

  // Искры
  for (const star of GEO.stars) {
    rs.fill((x, y) => (starInside(x, y, tx(star.cx), ty(star.cy), sc(star.r)) ? sparkle : null), star.alpha);
  }
  for (const dot of GEO.dots) {
    rs.fill((x, y) => (circleInside(x, y, tx(dot.cx), ty(dot.cy), sc(dot.r)) ? sparkle : null), dot.alpha);
  }

  const rgba = rs.toRgba();
  return encodePng(size, size, rgba);
}

/* ------------------------------ favicon.svg --------------------------- */

function starPath(cx, cy, r, inner = 0.32) {
  const pts = [];
  for (let i = 0; i < 8; i += 1) {
    const radius = i % 2 === 0 ? r : r * inner;
    const angle = -Math.PI / 2 + (i * Math.PI) / 4;
    pts.push(`${(cx + Math.cos(angle) * radius).toFixed(1)} ${(cy + Math.sin(angle) * radius).toFixed(1)}`);
  }
  return `M${pts.join('L')}Z`;
}

function buildFaviconSvg() {
  const { tx, ty, sc } = makeTransform(VARIANTS.rounded.scale);
  const f = (v) => (Math.round(v * 10) / 10).toString();
  const body = GEO.body;
  const heartPath =
    heartPoints(tx(GEO.heart.cx), ty(GEO.heart.cy), sc(GEO.heart.scale))
      .map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${f(x)} ${f(y)}`)
      .join(' ') + ' Z';
  const roofPath = GEO.roof.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${f(tx(x))} ${f(ty(y))}`).join(' ');
  const [hlA, hlB] = GEO.roofHighlight;
  const shadeY = ty(GEO.bodyShadeFromY);
  const bottomY = ty(body.y) + sc(body.h);

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#FBE1E8"/>
      <stop offset="1" stop-color="#E4D6F4"/>
    </linearGradient>
    <clipPath id="body">
      <rect x="${f(tx(body.x))}" y="${f(ty(body.y))}" width="${f(sc(body.w))}" height="${f(sc(body.h))}" rx="${f(sc(body.r))}"/>
    </clipPath>
  </defs>
  <rect width="512" height="512" rx="112" fill="url(#bg)"/>
  <circle cx="${f(tx(GEO.bubble.cx))}" cy="${f(ty(GEO.bubble.cy))}" r="${f(sc(GEO.bubble.r))}" fill="#fff" opacity=".34"/>
  <ellipse cx="${f(tx(GEO.shadow.cx))}" cy="${f(ty(GEO.shadow.cy))}" rx="${f(sc(GEO.shadow.rx))}" ry="${f(sc(GEO.shadow.ry))}" fill="#8A5A78" opacity=".1"/>
  <rect x="${f(tx(GEO.chimney.x))}" y="${f(ty(GEO.chimney.y))}" width="${f(sc(GEO.chimney.w))}" height="${f(sc(GEO.chimney.h))}" rx="${f(sc(GEO.chimney.r))}" fill="#C8B4E6"/>
  <rect x="${f(tx(body.x))}" y="${f(ty(body.y))}" width="${f(sc(body.w))}" height="${f(sc(body.h))}" rx="${f(sc(body.r))}" fill="#FFFDFB"/>
  <rect x="${f(tx(body.x))}" y="${f(shadeY)}" width="${f(sc(body.w))}" height="${f(bottomY - shadeY)}" fill="#F4E4EC" opacity=".55" clip-path="url(#body)"/>
  <path d="${roofPath}" fill="none" stroke="#E797AC" stroke-width="${f(sc(GEO.roofHalfWidth * 2))}" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M${f(tx(hlA[0]))} ${f(ty(hlA[1]))} L${f(tx(hlB[0]))} ${f(ty(hlB[1]))}" fill="none" stroke="#F2B4C3" stroke-width="${f(sc(GEO.roofHighlightHalfWidth * 2))}" stroke-linecap="round" opacity=".9"/>
  <path d="${heartPath}" fill="#D96F8D"/>
  <circle cx="${f(tx(GEO.heartHighlight.cx))}" cy="${f(ty(GEO.heartHighlight.cy))}" r="${f(sc(GEO.heartHighlight.r))}" fill="#fff" opacity=".55"/>
  ${GEO.stars.map((s) => `<path d="${starPath(tx(s.cx), ty(s.cy), sc(s.r))}" fill="#fff" opacity="${s.alpha}"/>`).join('\n  ')}
  ${GEO.dots.map((d) => `<circle cx="${f(tx(d.cx))}" cy="${f(ty(d.cy))}" r="${f(sc(d.r))}" fill="#fff" opacity="${d.alpha}"/>`).join('\n  ')}
</svg>
`;
}

/* -------------------------------- Вывод ------------------------------- */

const targets = [
  { file: 'icon-192.png', size: 192, variant: 'rounded' },
  { file: 'icon-512.png', size: 512, variant: 'rounded' },
  { file: 'icon-maskable-512.png', size: 512, variant: 'maskable' },
  { file: 'apple-touch-icon.png', size: 180, variant: 'apple' },
  { file: 'favicon-32.png', size: 32, variant: 'rounded' },
  { file: 'icon-96.png', size: 96, variant: 'rounded' },
];

for (const target of targets) {
  const png = drawIcon(target.size, target.variant);
  fs.writeFileSync(path.join(OUT_DIR, target.file), png);
  console.log(`✓ icons/${ICON_VERSION}/${target.file} (${target.size}×${target.size}, ${png.length} bytes)`);
}

fs.writeFileSync(path.join(OUT_DIR, 'favicon.svg'), buildFaviconSvg());
console.log(`✓ icons/${ICON_VERSION}/favicon.svg`);
