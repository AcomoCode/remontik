import {
  STATUS_LABELS,
  formatDateForFile,
  formatDateRu,
  formatQuantityWithUnit,
  formatRub,
  pluralizeItems,
  shareStats,
  type ShareItem,
  type ShareSnapshot,
} from '@remontik/shared';

/**
 * PNG-смета рисуется напрямую через Canvas 2D: без html2canvas/foreignObject,
 * поэтому одинаково надёжно работает в Safari и в установленном PWA на iPhone.
 */

const LOGICAL_WIDTH = 720;
const PAD = 36;
const CONTENT_WIDTH = LOGICAL_WIDTH - PAD * 2;

const C = {
  bg: '#FFF8F3',
  surface: '#FFFFFF',
  soft: '#FDF0EA',
  pink: '#E7A3B4',
  pinkSoft: '#F7DCE3',
  text: '#3F3340',
  muted: '#8B7B86',
  line: '#F1E4E8',
  progressTrack: '#F5E7EC',
  mint: '#3F7658',
  mintSoft: '#DDF2E5',
};

const STATUS_COLORS: Record<ShareItem['status'], { bg: string; color: string }> = {
  want: { bg: '#EFE9F8', color: '#6F5B91' },
  ordered: { bg: '#FFE8D8', color: '#96582F' },
  delivered: { bg: '#FFF3CE', color: '#7B6218' },
  installed: { bg: '#DDF2E5', color: '#3F7658' },
};

type Ctx = CanvasRenderingContext2D;

function setFont(ctx: Ctx, weight: number, size: number, family = 'Nunito'): void {
  ctx.font = `${weight} ${size}px ${family}, "Segoe UI", Arial, sans-serif`;
  ctx.textBaseline = 'top';
}

function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function fillRoundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number, color: string): void {
  roundRect(ctx, x, y, w, h, r);
  ctx.fillStyle = color;
  ctx.fill();
}

function measure(text: string, ctx: Ctx): number {
  return ctx.measureText(text).width;
}

/** Переносит текст по словам; слишком длинные слова режет по символам. */
function wrapText(ctx: Ctx, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  const paragraphs = text.replace(/\r/g, '').split('\n');
  for (const paragraph of paragraphs) {
    if (!paragraph.trim()) {
      lines.push('');
      continue;
    }
    const words = paragraph.trim().split(/\s+/);
    let current = '';
    const pushCurrent = () => {
      if (current) {
        lines.push(current);
        current = '';
      }
    };
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (measure(candidate, ctx) <= maxWidth) {
        current = candidate;
        continue;
      }
      pushCurrent();
      if (measure(word, ctx) <= maxWidth) {
        current = word;
        continue;
      }
      // Слово длиннее строки — режем по символам.
      let chunk = '';
      for (const char of word) {
        if (measure(chunk + char, ctx) > maxWidth && chunk) {
          lines.push(chunk);
          chunk = char;
        } else {
          chunk += char;
        }
      }
      current = chunk;
    }
    pushCurrent();
  }
  return lines.length > 0 ? lines : [''];
}

function drawWrapped(
  ctx: Ctx,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
  options: { weight?: number; size?: number; color?: string; align?: CanvasTextAlign; maxLines?: number } = {},
): number {
  const { weight = 600, size = 12, color = C.text, align = 'left', maxLines } = options;
  setFont(ctx, weight, size);
  ctx.textAlign = align;
  ctx.fillStyle = color;
  let lines = wrapText(ctx, text, maxWidth);
  if (maxLines && lines.length > maxLines) {
    lines = lines.slice(0, maxLines);
    const last = lines[maxLines - 1] ?? '';
    lines[maxLines - 1] = `${last.slice(0, Math.max(0, last.length - 1))}…`;
  }
  lines.forEach((line, index) => {
    const drawX = align === 'right' ? x + maxWidth : align === 'center' ? x + maxWidth / 2 : x;
    ctx.fillText(line, drawX, y + index * lineHeight);
  });
  ctx.textAlign = 'left';
  return lines.length * lineHeight;
}

function drawChip(ctx: Ctx, x: number, y: number, label: string, bg: string, color: string): number {
  setFont(ctx, 700, 10.5);
  const textWidth = measure(label, ctx);
  const width = Math.ceil(textWidth + 16);
  const height = 24;
  fillRoundRect(ctx, x, y, width, height, 12, bg);
  ctx.fillStyle = color;
  ctx.textAlign = 'left';
  ctx.fillText(label, x + 8, y + 6.5);
  return width;
}

function drawBackground(ctx: Ctx, totalHeight: number): void {
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, LOGICAL_WIDTH, totalHeight);

  // Мягкие пастельные пятна в шапке.
  const gradient1 = ctx.createRadialGradient(LOGICAL_WIDTH - 40, 20, 10, LOGICAL_WIDTH - 40, 20, 260);
  gradient1.addColorStop(0, 'rgba(231, 163, 180, 0.28)');
  gradient1.addColorStop(1, 'rgba(231, 163, 180, 0)');
  ctx.fillStyle = gradient1;
  ctx.fillRect(0, 0, LOGICAL_WIDTH, 300);

  const gradient2 = ctx.createRadialGradient(40, 140, 10, 40, 140, 220);
  gradient2.addColorStop(0, 'rgba(205, 187, 232, 0.30)');
  gradient2.addColorStop(1, 'rgba(205, 187, 232, 0)');
  ctx.fillStyle = gradient2;
  ctx.fillRect(0, 0, LOGICAL_WIDTH, 360);
}

function drawHeader(ctx: Ctx, snapshot: ShareSnapshot, y: number): number {
  // Логотип
  fillRoundRect(ctx, PAD, y, 46, 46, 23, C.pink);
  setFont(ctx, 800, 23);
  ctx.fillStyle = '#4A3340';
  ctx.textAlign = 'center';
  ctx.fillText('Р', PAD + 23, y + 10);
  ctx.textAlign = 'left';

  setFont(ctx, 800, 25);
  ctx.fillStyle = C.text;
  ctx.fillText('Ремонтик', PAD + 58, y - 1);
  setFont(ctx, 600, 13.5);
  ctx.fillStyle = C.muted;
  ctx.fillText('Смета на ремонт', PAD + 58, y + 29);

  // Дата справа
  setFont(ctx, 700, 10);
  ctx.fillStyle = C.muted;
  ctx.textAlign = 'right';
  ctx.fillText('ДАТА СМЕТЫ', LOGICAL_WIDTH - PAD, y + 4);
  setFont(ctx, 700, 13);
  ctx.fillStyle = C.text;
  ctx.fillText(formatDateRu(snapshot.createdAt), LOGICAL_WIDTH - PAD, y + 21);
  ctx.textAlign = 'left';

  return y + 46 + 26;
}

function drawSummary(ctx: Ctx, snapshot: ShareSnapshot, y: number): number {
  const stats = shareStats(snapshot);
  const percent = Math.round(stats.progress * 100);
  const cardX = PAD;
  const cardW = CONTENT_WIDTH;
  const cardH = 192;
  fillRoundRect(ctx, cardX, y, cardW, cardH, 24, C.surface);
  ctx.strokeStyle = C.line;
  ctx.lineWidth = 1;
  roundRect(ctx, cardX + 0.5, y + 0.5, cardW - 1, cardH - 1, 24);
  ctx.stroke();

  const innerX = cardX + 24;
  setFont(ctx, 800, 11);
  ctx.fillStyle = C.muted;
  ctx.fillText('ИТОГИ РЕМОНТА', innerX, y + 22);

  // План
  setFont(ctx, 600, 12.5);
  ctx.fillStyle = C.muted;
  ctx.fillText('Общий план', innerX, y + 48);
  setFont(ctx, 800, 31);
  ctx.fillStyle = C.text;
  ctx.fillText(formatRub(stats.planKopecks), innerX, y + 66);

  // Куплено
  const boughtX = innerX + 292;
  setFont(ctx, 600, 12.5);
  ctx.fillStyle = C.muted;
  ctx.fillText('Куплено', boughtX, y + 48);
  setFont(ctx, 800, 19);
  ctx.fillStyle = C.mint;
  ctx.fillText(formatRub(stats.boughtKopecks), boughtX, y + 67);
  setFont(ctx, 600, 11.5);
  ctx.fillStyle = C.muted;
  ctx.fillText(`куплено ${stats.boughtCount} из ${stats.totalCount}`, boughtX, y + 93);

  // Осталось
  setFont(ctx, 600, 12.5);
  ctx.fillStyle = C.muted;
  ctx.textAlign = 'right';
  ctx.fillText('Осталось', cardX + cardW - 24, y + 48);
  setFont(ctx, 800, 19);
  ctx.fillStyle = C.text;
  ctx.fillText(formatRub(stats.remainingKopecks), cardX + cardW - 24, y + 67);
  ctx.textAlign = 'left';

  // Прогресс-бар
  const barX = innerX;
  const barY = y + 136;
  const barW = cardW - 48;
  fillRoundRect(ctx, barX, barY, barW, 9, 5, C.progressTrack);
  if (percent > 0) {
    fillRoundRect(ctx, barX, barY, Math.max(9, (barW * percent) / 100), 9, 5, C.pink);
  }
  setFont(ctx, 600, 12);
  ctx.fillStyle = C.muted;
  ctx.fillText(`Куплено ${stats.boughtCount} из ${stats.totalCount} товаров · ${percent}%`, innerX, y + 158);

  return y + cardH + 24;
}

function drawRoom(ctx: Ctx, room: ShareSnapshot['rooms'][number], index: number, y: number): number {
  const roomSum = room.items.reduce((acc, item) => acc + item.lineTotalKopecks, 0);
  const titleX = PAD;
  const titleMaxW = CONTENT_WIDTH - 170;

  ctx.font = '800 19px Nunito, "Segoe UI", Arial, sans-serif';
  const titleLines = wrapText(ctx, `${index + 1}. ${room.name}`, titleMaxW);
  const titleLineHeight = 25;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  ctx.fillStyle = C.text;
  titleLines.forEach((line, lineIndex) => ctx.fillText(line, titleX, y + lineIndex * titleLineHeight));

  const metaY = y + titleLines.length * titleLineHeight + 3;
  setFont(ctx, 600, 12);
  ctx.fillStyle = C.muted;
  ctx.fillText(room.items.length > 0 ? pluralizeItems(room.items.length) : 'пока нет товаров', titleX, metaY);

  // Сумма комнаты справа
  setFont(ctx, 700, 10);
  ctx.fillStyle = C.muted;
  ctx.textAlign = 'right';
  ctx.fillText('ПЛАН КОМНАТЫ', LOGICAL_WIDTH - PAD, y + 2);
  setFont(ctx, 800, 17);
  ctx.fillStyle = C.text;
  ctx.fillText(formatRub(roomSum), LOGICAL_WIDTH - PAD, y + 17);
  ctx.textAlign = 'left';

  y = metaY + 21;
  // Разделитель под шапкой комнаты
  ctx.fillStyle = C.line;
  ctx.fillRect(PAD, y, CONTENT_WIDTH, 1);
  y += 1;

  if (room.items.length === 0) {
    setFont(ctx, 600, 12.5);
    ctx.fillStyle = C.muted;
    ctx.fillText('В этой комнате ещё нет товаров.', PAD + 2, y + 12);
    return y + 38;
  }

  // Колонки
  const mainX = PAD + 2;
  const mainW = 330;
  const calcX = mainX + mainW + 8;
  const calcW = 112;
  const statusX = LOGICAL_WIDTH - PAD - 82;
  const totalRight = statusX - 10;

  for (const item of room.items) {
    const rowTop = y + 12;

    // Название
    setFont(ctx, 700, 14);
    const titleLines = wrapText(ctx, item.title, mainW);
    ctx.fillStyle = C.text;
    ctx.textAlign = 'left';
    titleLines.forEach((line, lineIndex) => ctx.fillText(line, mainX, rowTop + lineIndex * 19));
    let leftBottom = rowTop + titleLines.length * 19;

    // Заметка
    if (item.note.trim()) {
      setFont(ctx, 600, 11.5);
      const noteLines = wrapText(ctx, item.note.trim(), mainW);
      ctx.fillStyle = C.muted;
      noteLines.forEach((line, lineIndex) => ctx.fillText(line, mainX, leftBottom + 4 + lineIndex * 16));
      leftBottom += 4 + noteLines.length * 16;
    }

    // Расчёт: количество × цена
    setFont(ctx, 600, 11);
    const calcLines = wrapText(ctx, `${formatQuantityWithUnit(item.quantity, item.unit)} × ${formatRub(item.unitPriceKopecks)}`, calcW);
    ctx.fillStyle = C.muted;
    ctx.textAlign = 'right';
    calcLines.forEach((line, lineIndex) => ctx.fillText(line, calcX + calcW, rowTop + 2 + lineIndex * 15));
    const calcBottom = rowTop + 2 + calcLines.length * 15;

    // Сумма позиции
    setFont(ctx, 800, 14);
    ctx.fillStyle = C.text;
    ctx.fillText(formatRub(item.lineTotalKopecks), totalRight, rowTop + 1);

    // Статус-чип
    drawChip(ctx, statusX, rowTop, STATUS_LABELS[item.status], STATUS_COLORS[item.status].bg, STATUS_COLORS[item.status].color);
    ctx.textAlign = 'left';

    const rowBottom = Math.max(leftBottom, calcBottom, rowTop + 24);
    y = rowBottom + 12;
    ctx.fillStyle = C.line;
    ctx.fillRect(PAD, y, CONTENT_WIDTH, 1);
    y += 1;
  }

  return y + 6;
}

function drawPoster(ctx: Ctx, snapshot: ShareSnapshot): number {
  let y = 34;
  y = drawHeader(ctx, snapshot, y);
  y = drawSummary(ctx, snapshot, y);

  if (snapshot.rooms.length === 0) {
    const boxY = y;
    fillRoundRect(ctx, PAD, boxY, CONTENT_WIDTH, 132, 24, C.surface);
    ctx.strokeStyle = C.line;
    ctx.lineWidth = 1;
    roundRect(ctx, PAD + 0.5, boxY + 0.5, CONTENT_WIDTH - 1, 131, 24);
    ctx.stroke();
    setFont(ctx, 800, 18);
    ctx.fillStyle = C.text;
    ctx.textAlign = 'center';
    ctx.fillText('Смета пока пустая', LOGICAL_WIDTH / 2, boxY + 32);
    const textH = drawWrapped(
      ctx,
      'Добавь комнаты и товары в приложении «Ремонтик» — здесь появится расчёт.',
      PAD + 30,
      boxY + 64,
      CONTENT_WIDTH - 60,
      19,
      { weight: 600, size: 13, color: C.muted, align: 'center' },
    );
    ctx.textAlign = 'left';
    y = boxY + 64 + textH + 28;
  } else {
    snapshot.rooms.forEach((room, index) => {
      y = drawRoom(ctx, room, index, y);
      y += 16;
    });
  }

  if (snapshot.rooms.length > 0 && snapshot.totals.totalCount === 0) {
    setFont(ctx, 600, 12.5);
    ctx.fillStyle = C.muted;
    ctx.textAlign = 'center';
    ctx.fillText('Товаров пока нет — добавь их в приложении, и смета посчитается сама.', LOGICAL_WIDTH / 2, y + 4);
    ctx.textAlign = 'left';
    y += 30;
  }

  // Футер
  y += 18;
  ctx.fillStyle = C.line;
  ctx.fillRect(PAD, y, CONTENT_WIDTH, 1);
  y += 14;
  setFont(ctx, 600, 11);
  ctx.fillStyle = C.muted;
  ctx.fillText('Смета составлена в приложении «Ремонтик»', PAD, y);
  ctx.textAlign = 'right';
  ctx.fillText(formatDateRu(snapshot.createdAt), LOGICAL_WIDTH - PAD, y);
  ctx.textAlign = 'left';
  y += 16 + 28;

  return Math.ceil(y);
}

async function ensureFonts(): Promise<void> {
  if (!('fonts' in document)) return;
  const sample = 'Ремонтик Смета 0123456789 ₽';
  const loads = [400, 600, 700, 800].map((weight) => document.fonts.load(`${weight} 16px Nunito`, sample).catch(() => []));
  await Promise.all(loads);
  await document.fonts.ready.catch(() => undefined);
}

export async function generateEstimatePng(snapshot: ShareSnapshot): Promise<Blob> {
  await ensureFonts();

  // Первый проход — только измерение высоты.
  const measureCanvas = document.createElement('canvas');
  measureCanvas.width = 1;
  measureCanvas.height = 1;
  const measureCtx = measureCanvas.getContext('2d');
  if (!measureCtx) throw new Error('Браузер не поддерживает Canvas.');
  const totalLogicalHeight = drawPoster(measureCtx, snapshot);

  // Подбираем масштаб: обычно 1080 px по ширине, но для длинных смет не выходим за безопасные лимиты canvas на iOS.
  const MAX_CANVAS_HEIGHT = 14000;
  const MAX_CANVAS_AREA = 13_000_000;
  const ratio = Math.max(
    0.5,
    Math.min(1.5, MAX_CANVAS_HEIGHT / totalLogicalHeight, Math.sqrt(MAX_CANVAS_AREA / (LOGICAL_WIDTH * totalLogicalHeight))),
  );

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(LOGICAL_WIDTH * ratio);
  canvas.height = Math.round(totalLogicalHeight * ratio);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Браузер не поддерживает Canvas.');

  ctx.save();
  ctx.scale(ratio, ratio);
  ctx.beginPath();
  ctx.rect(0, 0, LOGICAL_WIDTH, totalLogicalHeight);
  ctx.clip();
  drawBackground(ctx, totalLogicalHeight);
  drawPoster(ctx, snapshot);
  ctx.restore();

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Не удалось сохранить картинку.');
  return blob;
}

export function estimatePngFileName(date: Date = new Date()): string {
  return `remontik-smeta-${formatDateForFile(date)}.png`;
}
