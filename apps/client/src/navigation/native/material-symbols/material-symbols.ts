import { Schema } from 'effect';

export const packagedMaterialSymbols = [
  'account_circle',
  'arrow_back',
  'home',
  'tv',
  'book',
  'movie',
  'explore',
] as const;

export const vendoredMaterialSymbols = [
  'home_fill',
  'tv_fill',
  'book_fill',
  'movie_fill',
  'explore_fill',
] as const;

export const MaterialSymbol = Schema.Literals([
  ...packagedMaterialSymbols,
  ...vendoredMaterialSymbols,
]);
