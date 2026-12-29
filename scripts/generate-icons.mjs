/**
 * Генератор пастельных иконок «Ремонтик» без внешних зависимостей.
 * Рисует домик с сердечком в 512-координатной сетке с суперсэмплингом
 * и кодирует PNG вручную (zlib + CRC32).
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(__dirname, '../web/public/icons');
fs.mkdirSync(OUT_DIR, { recursive: true });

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
    // this.w уже включает суперсэмплинг (size * ss), поэтому шаг сетки — 512 / w, без лишнего множителя ss.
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
  const cx = Math.max(rx + r, Math.min(x, rx + rw - r));
  const cy = Math.max(ry + r, Math.min(y, ry + rh - r));
  if (x >= rx && x <= rx + rw && y >= ry && y <= ry + rh) {
    if ((x < rx + r && y < ry + r) || (x > rx + rw - r && y < ry + r) || (x < rx + r && y > ry + rh - r) || (x > rx + rw - r && y > ry + rh - r)) {
      return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
    }
    return true;
  }
  return false;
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

/* ------------------------------- Иконка ------------------------------- */

function drawIcon(size, variant) {
  const SS = 2;
  const rs = new Raster(size, SS);
  const maskable = variant === 'maskable' || variant === 'apple';
  const rounded = variant === 'rounded';
  const scale = variant === 'maskable' ? 0.8 : variant === 'apple' ? 0.86 : 1;

  const background = [hex('#FBE1E8'), hex('#E4D6F4')];
  const white = hex('#FFFDFB');
  const roof = hex('#E797AC');
  const roofLight = hex('#F2B4C3');
  const lavender = hex('#C8B4E6');
  const heart = hex('#D96F8D');
  const heartLight = hex('#F6B5C6');
  const shadow = hex('#8A5A78');
  const sparkle = hex('#FFFFFF');

  // Фон
  rs.fill((x, y) => {
    if (rounded && !roundedRectInside(x, y, 0, 0, 512, 512, 112)) return null;
    if (!rounded && !maskable && x < 0) return null;
    const t = Math.max(0, Math.min(1, (x * 0.55 + y * 0.75) / 512));
    let c = mix(background[0], background[1], t);
    // мягкое световое пятно сверху слева
    const glow = Math.max(0, 1 - Math.hypot(x - 120, y - 84) / 300);
    c = mix(c, [255, 255, 255], glow * 0.35);
    return c;
  });

  // Всё остальное масштабируется относительно центра
  const tx = (x) => 256 + (x - 256) * scale;
  const ty = (y) => 256 + (y - 256) * scale;
  const sc = (v) => v * scale;

  // Полупрозрачный светлый круг за домиком
  rs.fill((x, y) => {
    const cx = tx(256);
    const cy = ty(262);
    const r = sc(178);
    if (circleInside(x, y, cx, cy, r)) {
      const edge = Math.max(0, Math.min(1, (r - Math.hypot(x - cx, y - cy)) / 26));
      return [255, 255, 255];
    }
    return null;
  }, 0.36);

  // Тень под домиком
  rs.fill((x, y) => {
    const dx = (x - tx(256)) / sc(112);
    const dy = (y - ty(384)) / sc(20);
    return dx * dx + dy * dy <= 1 ? shadow : null;
  }, 0.1);

  // Труба
  rs.fill((x, y) => (roundedRectInside(x, y, tx(310), ty(164), sc(34), sc(86), sc(12)) ? lavender : null));

  // Тело домика
  rs.fill((x, y) => (roundedRectInside(x, y, tx(168), ty(234), sc(176), sc(146), sc(28)) ? white : null));

  // Лёгкая тень на теле домика снизу
  rs.fill((x, y) => {
    if (!roundedRectInside(x, y, tx(168), ty(234), sc(176), sc(146), sc(28))) return null;
    return y > ty(346) ? hex('#F4E4EC') : null;
  }, 0.55);

  // Крыша — толстая линия с круглыми концами
  rs.fill((x, y) => {
    const d1 = distToSegment(x, y, tx(128), ty(256), tx(256), ty(150));
    const d2 = distToSegment(x, y, tx(256), ty(150), tx(384), ty(256));
    return Math.min(d1, d2) <= sc(21) ? roof : null;
  });
  // Блик на крыше
  rs.fill((x, y) => {
    const d = distToSegment(x, y, tx(168), ty(226), tx(242), ty(163));
    return d <= sc(5) ? roofLight : null;
  }, 0.9);

  // Сердечко на домике
  const hp = heartPoints(tx(256), ty(292), sc(1.72));
  rs.fill((x, y) => (pointInPolygon(x, y, hp) ? heart : null));
  rs.fill((x, y) => (circleInside(x, y, tx(240), ty(282), sc(8)) ? [255, 255, 255] : null), 0.55);

  // Окошко-лавандовая точка? Маленькие детали: искры
  rs.fill((x, y) => (starInside(x, y, tx(112), ty(152), sc(23)) ? sparkle : null), 0.95);
  rs.fill((x, y) => (starInside(x, y, tx(405), ty(336), sc(16)) ? sparkle : null), 0.9);
  rs.fill((x, y) => (circleInside(x, y, tx(398), ty(124), sc(7)) ? sparkle : null), 0.8);
  rs.fill((x, y) => (circleInside(x, y, tx(128), ty(360), sc(5.5)) ? sparkle : null), 0.75);

  const rgba = rs.toRgba();
  const png = encodePng(size, size, rgba);
  return png;
}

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
  console.log(`✓ ${target.file} (${target.size}×${target.size}, ${png.length} bytes)`);
}

const faviconSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#FBE1E8"/>
      <stop offset="1" stop-color="#E4D6F4"/>
    </linearGradient>
  </defs>
  <rect width="512" height="512" rx="112" fill="url(#bg)"/>
  <circle cx="256" cy="262" r="178" fill="#fff" opacity=".36"/>
  <rect x="310" y="164" width="34" height="86" rx="12" fill="#C8B4E6"/>
  <rect x="168" y="234" width="176" height="146" rx="28" fill="#FFFDFB"/>
  <path d="M128 256 256 150l128 106" fill="none" stroke="#E797AC" stroke-width="42" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M256 316c-38-25-39-62-16-72 12-5 23 2 30 13 7-11 18-18 30-13 23 10 22 47-16 72l-14 9z" fill="#D96F8D" transform="translate(0 -28)"/>
  <path d="M112 142l6 18 18 6-18 6-6 18-6-18-18-6 18-6z" fill="#fff"/>
  <path d="M405 330l5 12 12 5-12 5-5 12-5-12-12-5 12-5z" fill="#fff"/>
</svg>
`;
fs.writeFileSync(path.resolve(__dirname, '../web/public/favicon.svg'), faviconSvg);
console.log('✓ favicon.svg');
