import { HttpApi } from 'effect/http-api';

import { AuthApi } from '#src/domains/auth/http.ts';
import { LibraryApi } from '#src/domains/library/http.ts';

export const Api = HttpApi.make('Api').add(AuthApi, LibraryApi);
