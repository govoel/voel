import { Schema } from 'effect';

export const BookId = Schema.NonEmptyString.pipe(Schema.brand('@repo/client/domain/ids/BookId'));
export const ShowId = Schema.NonEmptyString.pipe(Schema.brand('@repo/client/domain/ids/ShowId'));
export const MovieId = Schema.NonEmptyString.pipe(Schema.brand('@repo/client/domain/ids/MovieId'));
