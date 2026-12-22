export const symbols = {
  home: { ios: 'house', android: 'symbol_home' },
  books: { ios: 'books.vertical', android: 'symbol_book_2' },
  shows: { ios: 'tv', android: 'symbol_tv_gen' },
  movies: { ios: 'film', android: 'symbol_movie' },
  search: { ios: 'magnifyingglass', android: 'symbol_search' },
  servers: { ios: 'server.rack', android: 'symbol_dns' },
  settings: { ios: 'gearshape', android: 'symbol_settings' },
  account: { ios: 'person.crop.circle', android: 'symbol_account_circle' },
} as const;

export type AppSymbol = (typeof symbols)[keyof typeof symbols];
