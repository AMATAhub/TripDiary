import { BedDouble, Bus, Coffee, Ellipsis, Gift, Landmark, Luggage, ShoppingBag, Ticket, UtensilsCrossed, type LucideIcon } from 'lucide-react';
import type { ExpenseCategory } from '@/domain/types';
import styles from './expenses.module.css';

export const CATEGORY_ICON: Record<ExpenseCategory, LucideIcon> = {
  교통: Bus,
  숙박: BedDouble,
  '여행 준비': Luggage,
  식사: UtensilsCrossed,
  '카페·간식': Coffee,
  관광: Landmark,
  액티비티: Ticket,
  쇼핑: ShoppingBag,
  기념품: Gift,
  기타: Ellipsis,
};

/** 분류 아이콘 동그라미 (분류마다 색 하나) */
export function CategoryIcon({ category, size = 16 }: { category: ExpenseCategory; size?: number }) {
  const IconComponent = CATEGORY_ICON[category];
  return (
    <span className={styles.catIcon} data-cat={category} aria-hidden="true">
      <IconComponent size={size} strokeWidth={1.8} />
    </span>
  );
}
