// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  formatRub,
  isPurchased,
  itemTotalKopecks,
  type ShareItem,
  type Stats,
} from '@remontik/shared';
import { EstimateView, type EstimateViewRoom } from '../src/components/EstimateView';

function item(partial: Omit<ShareItem, 'lineTotalKopecks'>): ShareItem {
  return { ...partial, lineTotalKopecks: itemTotalKopecks(partial.unitPriceKopecks, partial.quantity) };
}

function makeStats(rooms: EstimateViewRoom[]): Stats {
  const items = rooms.flatMap((room) => room.items);
  let planKopecks = 0;
  let boughtKopecks = 0;
  let boughtCount = 0;
  for (const entry of items) {
    planKopecks += entry.lineTotalKopecks;
    if (isPurchased(entry.status)) {
      boughtKopecks += entry.lineTotalKopecks;
      boughtCount += 1;
    }
  }
  return {
    planKopecks,
    boughtKopecks,
    remainingKopecks: planKopecks - boughtKopecks,
    boughtCount,
    totalCount: items.length,
    progress: items.length === 0 ? 0 : boughtCount / items.length,
  };
}

const rooms: EstimateViewRoom[] = [
  {
    key: 'room-1',
    name: 'Кухня',
    items: [
      item({ title: 'Стол обеденный', quantity: 1, unit: 'шт', unitPriceKopecks: 2_500_000, status: 'ordered', note: 'Дубовый, 140 см' }),
      item({ title: 'Стул', quantity: 2, unit: 'шт', unitPriceKopecks: 800_000, status: 'want', note: '' }),
    ],
  },
  {
    key: 'room-2',
    name: 'Спальня',
    items: [item({ title: 'Кровать', quantity: 1, unit: 'шт', unitPriceKopecks: 5_000_000, status: 'installed', note: '' })],
  },
];

const stats = makeStats(rooms);

function norm(text: string | null | undefined): string {
  return (text ?? '').replace(/[\u00A0\u202F\u2009]/g, ' ').trim();
}

describe('EstimateView', () => {
  it('показывает общие итоги и разбивку по комнатам с заметками', () => {
    render(<EstimateView rooms={rooms} stats={stats} />);

    expect(norm(screen.getByTestId('estimate-plan-total').textContent)).toBe(norm(formatRub(9_100_000)));
    expect(norm(screen.getByTestId('estimate-bought-total').textContent)).toBe(norm(formatRub(7_500_000)));
    expect(norm(screen.getByTestId('estimate-remaining-total').textContent)).toBe(norm(formatRub(1_600_000)));

    expect(norm(screen.getByTestId('room-sum-0').textContent)).toBe(norm(formatRub(4_100_000)));
    expect(norm(screen.getByTestId('room-sum-1').textContent)).toBe(norm(formatRub(5_000_000)));

    expect(screen.getByText('Стол обеденный')).toBeInTheDocument();
    expect(screen.getByText('Стул')).toBeInTheDocument();
    expect(screen.getByText('Кровать')).toBeInTheDocument();
    expect(screen.getByText('Дубовый, 140 см')).toBeInTheDocument();
    expect(screen.getByText(/2 шт ×/)).toBeInTheDocument();
  });

  it('фильтр меняет список и суммы комнат, но не общие итоги', async () => {
    const user = userEvent.setup();
    render(<EstimateView rooms={rooms} stats={stats} />);

    await user.click(screen.getByRole('button', { name: 'Куплено 2' }));

    expect(screen.queryByText('Стул')).not.toBeInTheDocument();
    expect(screen.getByText('Стол обеденный')).toBeInTheDocument();
    expect(screen.getByText('Кровать')).toBeInTheDocument();
    expect(norm(screen.getByTestId('room-sum-0').textContent)).toBe(norm(formatRub(2_500_000)));
    expect(norm(screen.getByTestId('room-sum-1').textContent)).toBe(norm(formatRub(5_000_000)));
    // Общие итоги остаются прежними.
    expect(norm(screen.getByTestId('estimate-plan-total').textContent)).toBe(norm(formatRub(9_100_000)));
    expect(norm(screen.getByTestId('estimate-bought-total').textContent)).toBe(norm(formatRub(7_500_000)));
    expect(norm(screen.getByTestId('estimate-remaining-total').textContent)).toBe(norm(formatRub(1_600_000)));

    await user.click(screen.getByRole('button', { name: 'Не куплено 1' }));

    expect(screen.getByText('Стул')).toBeInTheDocument();
    expect(screen.queryByText('Стол обеденный')).not.toBeInTheDocument();
    expect(screen.queryByText('Кровать')).not.toBeInTheDocument();
    expect(norm(screen.getByTestId('room-sum-0').textContent)).toBe(norm(formatRub(1_600_000)));
    expect(norm(screen.getByTestId('room-sum-1').textContent)).toBe(norm(formatRub(0)));
    expect(screen.getByText('В этой комнате все товары уже куплены.')).toBeInTheDocument();
    expect(norm(screen.getByTestId('estimate-plan-total').textContent)).toBe(norm(formatRub(9_100_000)));

    await user.click(screen.getByRole('button', { name: 'Куплено 2' }));
    expect(screen.getByText('Стол обеденный')).toBeInTheDocument();
    expect(screen.queryByText('Стул')).not.toBeInTheDocument();
    expect(norm(screen.getByTestId('room-sum-0').textContent)).toBe(norm(formatRub(2_500_000)));
  });

  it('показывает подсказку, если по фильтру ничего нет, и возвращает все товары', async () => {
    const user = userEvent.setup();
    const onlyBought = makeStats(rooms);
    const roomsWithoutUnbought: EstimateViewRoom[] = [
      {
        key: 'room-1',
        name: 'Кухня',
        items: rooms[0]!.items.filter((entry) => isPurchased(entry.status)),
      },
    ];
    render(<EstimateView rooms={roomsWithoutUnbought} stats={{ ...onlyBought, totalCount: 1, boughtCount: 1 }} />);

    await user.click(screen.getByRole('button', { name: 'Не куплено 0' }));
    expect(screen.getByText(/Все товары уже куплены/)).toBeInTheDocument();
    expect(screen.queryByText('Стол обеденный')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Показать все' }));
    expect(screen.getByText('Стол обеденный')).toBeInTheDocument();
  });

  it('сворачивает и разворачивает комнату-аккордеон', async () => {
    const user = userEvent.setup();
    render(<EstimateView rooms={rooms} stats={stats} />);

    const kitchenHeader = screen.getByRole('button', { name: /Кухня/ });
    expect(kitchenHeader).toHaveAttribute('aria-expanded', 'true');

    await user.click(kitchenHeader);
    expect(kitchenHeader).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Стол обеденный')).not.toBeInTheDocument();
    // Соседняя комната остаётся раскрытой.
    expect(screen.getByText('Кровать')).toBeInTheDocument();
    // Сумма комнаты видна и в свёрнутом виде.
    expect(within(screen.getByRole('button', { name: /Кухня/ })).getByTestId('room-sum-0')).toBeInTheDocument();

    await user.click(kitchenHeader);
    expect(screen.getByText('Стол обеденный')).toBeInTheDocument();
  });

  it('показывает пустое состояние с действием, когда комнат нет', () => {
    render(
      <EstimateView rooms={[]} stats={makeStats([])} emptyAction={<button type="button">Добавить комнату</button>} />,
    );
    expect(screen.getByText('Смета пока пустая')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Добавить комнату' })).toBeInTheDocument();
    expect(norm(screen.getByTestId('estimate-plan-total').textContent)).toBe(norm(formatRub(0)));
  });
});
