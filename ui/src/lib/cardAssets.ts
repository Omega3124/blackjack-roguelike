import type { Card } from '../../../src/core/types';

export function getCardImageUrl(card: Card): string {
  return `/cards/${card.suit}-${card.rank}.png`;
}

export const CARD_BACK_URL = '/card-backs/default.png';

export const CARD_FALLBACK_URL = '/cards/fallback.png';

export function getTarotImageUrl(perkId: string): string {
  return `/tarot/${perkId}.png`;
}

export const skinBacks: Record<string, string> = {
  default: '/card-backs/default.png',
  red: '/card-backs/red.png',
  gold: '/card-backs/gold.png',
};

export const CARD_SIZES = {
  xs: { w: 50, h: 75 },
  sm: { w: 60, h: 88 },
  md: { w: 90, h: 130 },
  lg: { w: 110, h: 160 },
} as const;
export type CardSize = keyof typeof CARD_SIZES;

export const DEAL_ORIGIN = { x: 240, y: -180, rotate: -15 };