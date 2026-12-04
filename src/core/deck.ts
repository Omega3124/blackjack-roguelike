import { Card, Suit, Rank } from './types.js';
import { SeededRNG } from './rng.js';

export class Deck {
  private cards: Card[];
  private rng: SeededRNG;

  constructor(seed: string | number = Date.now()) {
    this.rng = new SeededRNG(seed);
    this.cards = this.createDeck();
    this.shuffle();
  }

  private createDeck(): Card[] {
    const suits: Suit[] = ['hearts', 'diamonds', 'clubs', 'spades'];
    const ranks: Rank[] = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
    const deck: Card[] = [];
    for (const suit of suits) {
      for (const rank of ranks) {
        deck.push({ suit, rank });
      }
    }
    return deck;
  }

<<<<<<< HEAD
  shuffle(seed?: string | number): void {
    const rng = seed !== undefined ? new SeededRNG(seed) : this.rng;
    this.cards = rng.shuffle(this.cards);
=======
  shuffle(): void {
    this.cards = this.rng.shuffle(this.cards);
>>>>>>> a40c36a9f6116633fe6c94b32a45b14a80d313b1
  }

  remaining(): number {
    return this.cards.length;
  }

  reset(): void {
    this.cards = this.createDeck();
    this.shuffle();
  }

  peek(): Card | null {
    if (this.cards.length === 0) return null;
    return this.cards[this.cards.length - 1];
  }

  draw(): Card {
    if (this.cards.length === 0) {
      throw new Error('Колода пуста!');
    }
    const card = this.cards.pop();
    if (!card) {
      throw new Error('Ошибка при извлечении карты');
    }
    if (this.remaining() < 15) {
      this.reset();
    }
    return card;
  }
}