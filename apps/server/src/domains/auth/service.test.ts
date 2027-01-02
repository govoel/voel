import { expect, it } from '@effect/vitest';
import { Array, Effect, Layer, Option, Redacted } from 'effect';
import { Reactivity } from 'effect/reactivity';
import { Assert, TestClock } from 'effect/testing';

import { Device, User } from '@repo/spec-api/domains/auth/schema.ts';

import { ApiConfig } from '#src/config.ts';
import { AuthDatabase } from '#src/domains/auth/database/index.ts';
import { AuthRepository } from '#src/domains/auth/repository.ts';
import { AuthService } from '#src/domains/auth/service.ts';
import { FastPasswordLayer } from '#src/testing/http.ts';

const testLayer = AuthService.layerNoDeps.pipe(
  Layer.provide([AuthRepository.layerNoDeps, FastPasswordLayer]),
  Layer.provide(AuthDatabase.layerNoDeps),
  Layer.provide([ApiConfig.layerTest(), Reactivity.layer])
);

const userInput = {
  username: User.fields.username.make('reader'),
  name: User.fields.name.make('Reader'),
  role: User.fields.role.make('user'),
  password: Redacted.make('reader-password'),
  deviceName: Device.fields.name.make('Phone'),
};

it.effect(
  'keeps a used session alive, and expires and hides one unused for 90 days',
  Effect.fnUntraced(function* () {
    const auth = yield* AuthService;
    const { id: userId } = yield* auth.createUser(userInput);
    const unused = yield* auth.signIn(userInput);
    const used = yield* auth.signIn(userInput);

    for (const gap of ['2 days', '88 days'] as const) {
      yield* TestClock.adjust(gap);
      yield* auth.authenticate(used.token);
    }

    const expired = yield* auth.authenticate(unused.token).pipe(Effect.flip);
    Assert.hasTag(expired, 'UnauthorizedError');

    const { items } = yield* auth.listDevices({ userId, cursor: Option.none(), limit: 10 });
    const session = yield* auth.authenticate(used.token);
    expect(Array.map(items, ({ id }) => id)).toEqual([session.id]);

    yield* TestClock.adjust('90 days');
    const expiredLater = yield* auth.authenticate(used.token).pipe(Effect.flip);
    Assert.hasTag(expiredLater, 'UnauthorizedError');
  }, Effect.provide(testLayer))
);

it.effect(
  'doesn’t record another use within an hour',
  Effect.fnUntraced(function* () {
    const auth = yield* AuthService;
    yield* auth.createUser(userInput);
    const { token } = yield* auth.signIn(userInput);

    yield* TestClock.adjust('59 minutes');
    yield* auth.authenticate(token);

    yield* TestClock.adjust('129541 minutes');
    const expired = yield* auth.authenticate(token).pipe(Effect.flip);
    Assert.hasTag(expired, 'UnauthorizedError');
  }, Effect.provide(testLayer))
);
