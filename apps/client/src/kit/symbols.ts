export const symbols = {
  home: { sfSymbol: 'house', drawable: 'symbol_home' },
  books: { sfSymbol: 'books.vertical', drawable: 'symbol_book_2' },
  shows: { sfSymbol: 'tv', drawable: 'symbol_tv_gen' },
  movies: { sfSymbol: 'film', drawable: 'symbol_movie' },
  search: { sfSymbol: 'magnifyingglass', drawable: 'symbol_search' },
  servers: { sfSymbol: 'server.rack', drawable: 'symbol_dns' },
  settings: { sfSymbol: 'gearshape', drawable: 'symbol_settings' },
  account: { sfSymbol: 'person.crop.circle', drawable: 'symbol_account_circle' },
} as const;

export type AppSymbol = (typeof symbols)[keyof typeof symbols];
