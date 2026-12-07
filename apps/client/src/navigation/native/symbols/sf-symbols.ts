import { Schema } from 'effect';
import type { SFSymbol } from 'expo-symbols';

export const SfSymbol = Schema.Literals([
  'person.crop.circle',
  'house',
  'house.fill',
  'tv',
  'tv.fill',
  'book',
  'book.fill',
  'film',
  'film.fill',
] as const satisfies ReadonlyArray<SFSymbol>);
