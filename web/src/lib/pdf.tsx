import { Document, Font, Page, StyleSheet, Text, View, pdf } from '@react-pdf/renderer';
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
  type ShareRoom,
} from '@remontik/shared';

const FONT_FAMILY = 'MPLUSRounded';

function fontUrl(file: string): string {
  // BASE_URL учитывает подпуть размещения: «/fonts/...» в корне или «/remontik/fonts/...» на GitHub Pages.
  return new URL(`${import.meta.env.BASE_URL}fonts/${file}`, window.location.origin).href;
}

Font.register({
  family: FONT_FAMILY,
  fonts: [
    { src: fontUrl('MPLUSRounded1c-Regular.ttf'), fontWeight: 400 },
    { src: fontUrl('MPLUSRounded1c-Bold.ttf'), fontWeight: 700 },
  ],
});

const COLORS = {
  bg: '#FFF8F3',
  surface: '#FFFFFF',
  soft: '#FDF0EA',
  pink: '#E7A3B4',
  pinkDeep: '#A95773',
  lavenderSoft: '#EFE9F8',
  lavenderDeep: '#6F5B91',
  text: '#3F3340',
  muted: '#8B7B86',
  line: '#F1E4E8',
  mintSoft: '#DDF2E5',
  mintDeep: '#3F7658',
};

const STATUS_STYLE: Record<ShareItem['status'], { bg: string; color: string }> = {
  want: { bg: '#EFE9F8', color: '#6F5B91' },
  ordered: { bg: '#FFE8D8', color: '#96582F' },
  delivered: { bg: '#FFF3CE', color: '#7B6218' },
  installed: { bg: '#DDF2E5', color: '#3F7658' },
};

const styles = StyleSheet.create({
  page: {
    backgroundColor: COLORS.bg,
    paddingTop: 34,
    paddingBottom: 58,
    paddingHorizontal: 36,
    fontFamily: FONT_FAMILY,
    color: COLORS.text,
    fontSize: 10,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 18,
  },
  brandRow: { flexDirection: 'row', alignItems: 'center' },
  logo: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: COLORS.pink,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  logoText: { fontSize: 17, fontWeight: 700, color: '#4A3340' },
  brandName: { fontSize: 19, fontWeight: 700, color: COLORS.text },
  brandSub: { fontSize: 9, color: COLORS.muted, marginTop: 2 },
  dateBox: { alignItems: 'flex-end' },
  dateLabel: { fontSize: 8, color: COLORS.muted, textTransform: 'uppercase', letterSpacing: 1 },
  dateValue: { fontSize: 10, fontWeight: 700, marginTop: 3 },

  summary: {
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    padding: 16,
    marginBottom: 18,
    borderWidth: 1,
    borderColor: COLORS.line,
  },
  summaryTitle: { fontSize: 9, color: COLORS.muted, marginBottom: 8, letterSpacing: 0.5 },
  summaryRow: { flexDirection: 'row', alignItems: 'flex-start' },
  summaryCell: { flex: 1 },
  summaryCellRight: { flex: 1, alignItems: 'flex-end' },
  summaryLabel: { fontSize: 8.5, color: COLORS.muted, marginBottom: 3 },
  summaryValue: { fontSize: 20, fontWeight: 700 },
  summaryValueSmall: { fontSize: 13, fontWeight: 700 },
  summaryValueBought: { color: COLORS.mintDeep },
  summarySub: { fontSize: 8.5, color: COLORS.muted, marginTop: 2 },
  progressTrack: {
    height: 7,
    borderRadius: 4,
    backgroundColor: '#F5E7EC',
    marginTop: 12,
    overflow: 'hidden',
  },
  progressFill: { height: 7, borderRadius: 4, backgroundColor: COLORS.pink },
  progressCaption: { fontSize: 8.5, color: COLORS.muted, marginTop: 6 },

  room: { marginBottom: 14 },
  roomHeader: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    paddingBottom: 6,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.line,
    marginBottom: 2,
  },
  roomNameWrap: { flex: 1, paddingRight: 10 },
  roomName: { fontSize: 14, fontWeight: 700 },
  roomMeta: { fontSize: 8.5, color: COLORS.muted, marginTop: 2 },
  roomSum: { fontSize: 13, fontWeight: 700, textAlign: 'right' },
  roomSumLabel: { fontSize: 7.5, color: COLORS.muted, textAlign: 'right', marginBottom: 2 },

  itemRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: 7,
    borderBottomWidth: 0.5,
    borderBottomColor: COLORS.line,
  },
  itemMain: { flex: 1, paddingRight: 8 },
  itemTitle: { fontSize: 10, fontWeight: 700, lineHeight: 1.25 },
  itemNote: { fontSize: 8.5, color: COLORS.muted, marginTop: 3, lineHeight: 1.3 },
  itemCalc: { width: 104, fontSize: 8.5, color: COLORS.muted, textAlign: 'right', paddingTop: 1, lineHeight: 1.3 },
  itemTotal: { width: 82, fontSize: 10, fontWeight: 700, textAlign: 'right', paddingTop: 0.5 },
  itemStatus: { width: 72, alignItems: 'flex-end', paddingTop: 0.5 },
  chip: { borderRadius: 8, paddingVertical: 3, paddingHorizontal: 7 },
  chipText: { fontSize: 7.5, fontWeight: 700 },

  emptyRoom: { fontSize: 9, color: COLORS.muted, paddingVertical: 8 },
  emptyAll: {
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    padding: 24,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.line,
  },
  emptyTitle: { fontSize: 13, fontWeight: 700, marginBottom: 4 },
  emptyText: { fontSize: 9.5, color: COLORS.muted, textAlign: 'center' },

  footer: {
    position: 'absolute',
    left: 36,
    right: 36,
    bottom: 24,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: COLORS.line,
    paddingTop: 8,
  },
  footerText: { fontSize: 8, color: COLORS.muted },
});

function statusChipStyle(status: ShareItem['status']) {
  return STATUS_STYLE[status];
}

function RoomSection({ room, index }: { room: ShareRoom; index: number }) {
  const sum = room.items.reduce((acc, item) => acc + item.lineTotalKopecks, 0);
  return (
    <View style={styles.room}>
      <View style={styles.roomHeader} wrap={false} minPresenceAhead={44}>
        <View style={styles.roomNameWrap}>
          <Text style={styles.roomName}>
            {index + 1}. {room.name}
          </Text>
          <Text style={styles.roomMeta}>
            {room.items.length > 0 ? pluralizeItems(room.items.length) : 'пока нет товаров'}
          </Text>
        </View>
        <View>
          <Text style={styles.roomSumLabel}>План комнаты</Text>
          <Text style={styles.roomSum}>{formatRub(sum)}</Text>
        </View>
      </View>
      {room.items.length === 0 ? (
        <Text style={styles.emptyRoom}>В этой комнате ещё нет товаров.</Text>
      ) : (
        room.items.map((item, itemIndex) => (
          <View key={`${item.title}-${itemIndex}`} style={styles.itemRow} wrap={false}>
            <View style={styles.itemMain}>
              <Text style={styles.itemTitle}>{item.title}</Text>
              {item.note ? <Text style={styles.itemNote}>{item.note}</Text> : null}
            </View>
            <Text style={styles.itemCalc}>
              {formatQuantityWithUnit(item.quantity, item.unit)} × {formatRub(item.unitPriceKopecks)}
            </Text>
            <Text style={styles.itemTotal}>{formatRub(item.lineTotalKopecks)}</Text>
            <View style={styles.itemStatus}>
              <View style={[styles.chip, { backgroundColor: statusChipStyle(item.status).bg }]}>
                <Text style={[styles.chipText, { color: statusChipStyle(item.status).color }]}>
                  {STATUS_LABELS[item.status]}
                </Text>
              </View>
            </View>
          </View>
        ))
      )}
    </View>
  );
}

export function EstimatePdfDocument({ snapshot }: { snapshot: ShareSnapshot }) {
  const stats = shareStats(snapshot);
  const percent = Math.round(stats.progress * 100);
  const hasAnyItems = snapshot.totals.totalCount > 0;

  return (
    <Document title="Смета на ремонт — Ремонтик" author="Ремонтик" subject="Смета на ремонт" language="ru">
      <Page size="A4" style={styles.page}>
        <View style={styles.header}>
          <View style={styles.brandRow}>
            <View style={styles.logo}>
              <Text style={styles.logoText}>Р</Text>
            </View>
            <View>
              <Text style={styles.brandName}>Ремонтик</Text>
              <Text style={styles.brandSub}>Смета на ремонт</Text>
            </View>
          </View>
          <View style={styles.dateBox}>
            <Text style={styles.dateLabel}>Дата сметы</Text>
            <Text style={styles.dateValue}>{formatDateRu(snapshot.createdAt)}</Text>
          </View>
        </View>

        <View style={styles.summary}>
          <Text style={styles.summaryTitle}>ИТОГИ РЕМОНТА</Text>
          <View style={styles.summaryRow}>
            <View style={styles.summaryCell}>
              <Text style={styles.summaryLabel}>Общий план</Text>
              <Text style={styles.summaryValue}>{formatRub(stats.planKopecks)}</Text>
            </View>
            <View style={styles.summaryCell}>
              <Text style={styles.summaryLabel}>Куплено</Text>
              <Text style={[styles.summaryValueSmall, styles.summaryValueBought]}>{formatRub(stats.boughtKopecks)}</Text>
              <Text style={styles.summarySub}>куплено {stats.boughtCount} из {stats.totalCount}</Text>
            </View>
            <View style={styles.summaryCellRight}>
              <Text style={styles.summaryLabel}>Осталось</Text>
              <Text style={styles.summaryValueSmall}>{formatRub(stats.remainingKopecks)}</Text>
            </View>
          </View>
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${percent}%` }]} />
          </View>
          <Text style={styles.progressCaption}>
            Куплено {stats.boughtCount} из {stats.totalCount} товаров · {percent}%
          </Text>
        </View>

        {snapshot.rooms.length === 0 ? (
          <View style={styles.emptyAll}>
            <Text style={styles.emptyTitle}>Смета пока пустая</Text>
            <Text style={styles.emptyText}>Добавь комнаты и товары в приложении «Ремонтик» — здесь появится расчёт.</Text>
          </View>
        ) : (
          snapshot.rooms.map((room, index) => <RoomSection key={`${room.name}-${index}`} room={room} index={index} />)
        )}

        {!hasAnyItems && snapshot.rooms.length > 0 ? (
          <Text style={[styles.emptyRoom, { marginTop: 6 }]}>
            Товаров пока нет — добавь их в приложении, и смета посчитается сама.
          </Text>
        ) : null}

        <View style={styles.footer} fixed>
          <Text style={styles.footerText}>Смета составлена в приложении «Ремонтик»</Text>
          <Text
            style={styles.footerText}
            render={({ pageNumber, totalPages }) => `стр. ${pageNumber} из ${totalPages}`}
          />
        </View>
      </Page>
    </Document>
  );
}

export async function generateEstimatePdf(snapshot: ShareSnapshot): Promise<Blob> {
  return pdf(<EstimatePdfDocument snapshot={snapshot} />).toBlob();
}

export function estimatePdfFileName(date: Date = new Date()): string {
  return `remontik-smeta-${formatDateForFile(date)}.pdf`;
}
