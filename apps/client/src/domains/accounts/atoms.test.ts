import { describe, expect, it } from '@effect/vitest';
import {
  Array,
  Context,
  Deferred,
  Effect,
  Fiber,
  Layer,
  Option,
  Redacted,
  Scheduler,
  Stream,
} from 'effect';
import { AsyncResult, Atom, AtomRegistry } from 'effect/reactivity';
import { vi } from 'vitest';

import { ownSessionsAtom, revokeOwnSession } from '#src/app/accounts/(selected)/profile/index.ts';
import { ownSessionAtom } from '#src/app/accounts/(selected)/profile/sessions/[id]/index.ts';
import {
  deleteServerUser,
  revokeServerUserSession,
  revokeServerUserSessions,
  serverUserAtom,
  serverUserSessionsAtom,
} from '#src/app/accounts/(selected)/server/users/[id]/index.ts';
import { serverUserSessionAtom } from '#src/app/accounts/(selected)/server/users/[id]/sessions/[sessionId]/index.ts';
import { listUsersAtom } from '#src/app/accounts/(selected)/server/users/index.ts';
import { accountsWithActiveAccount, removeAccount } from '#src/app/accounts/index.ts';
import { MainDatabase } from '#src/database/main/index.ts';
import { accountsAtom } from '#src/domains/accounts/atoms.ts';
import type { AuthClient } from '#src/domains/accounts/auth-client/index.ts';
import { AuthClientMap } from '#src/domains/accounts/auth-client/index.ts';
import {
  AccountsSheet,
  accountsSheetAtom,
} from '#src/domains/accounts/components/auto-presenter/model.ts';
import { AccountManager } from '#src/domains/accounts/manager.ts';
import { AccountRepository } from '#src/domains/accounts/repository.ts';
import { Account, AccountKey } from '#src/domains/accounts/schema.ts';
import { accountAtom } from '#src/domains/accounts/scope.ts';
import { insertAccountFixture } from '#src/domains/accounts/testing.ts';
import { AppRuntime } from '#src/runtime/index.ts';
import { TestServerControllerClient } from '#src/testing/server-controller/client.ts';
import {
  makeClientTestLayers,
  makeServerUrl,
  makeUsername,
  setupTestServerWithUsers,
  signInTestServerUsers,
} from '#src/testing/utils.ts';

vi.mock('#src/components/form', () => ({ useAppForm: vi.fn() }));

// Route atom callbacks and service fibers through one drainable dispatcher.
// Draining runs queued work; it does not wait for SQL, network requests, or timers.
class TestScheduler extends Context.Service<TestScheduler>()(
  'voel/domains/accounts/atoms.test/TestScheduler',
  {
    make: Effect.sync(() => {
      const scheduler = new Scheduler.MixedScheduler();
      const dispatcher = scheduler.makeDispatcher();

      return {
        scheduler: {
          executionMode: scheduler.executionMode,
          shouldYield: (fiber) => scheduler.shouldYield(fiber),
          makeDispatcher: () => dispatcher,
        } satisfies Scheduler.Scheduler,
        scheduleTask: (task: () => void) => {
          let active = true;
          dispatcher.scheduleTask(() => {
            if (!active) {
              return;
            }

            active = false;
            task();
          }, 0);

          return () => {
            active = false;
          };
        },
        drainScheduler: Effect.sync(() => {
          dispatcher.flush();
        }),
      };
    }),
  }
) {
  public static readonly layer = Layer.unwrap(
    this.pipe(Effect.map(({ scheduler }) => Layer.succeed(Scheduler.Scheduler, scheduler)))
  ).pipe(Layer.provideMerge(Layer.effect(this, this.make)));
}

const TestAccountsAtomsLayer = Layer.fromBuild(
  Effect.fnUntraced(function* (memoMap, scope) {
    const services = yield* Effect.context<
      | Layer.Success<ReturnType<typeof makeClientTestLayers>>
      | Layer.Success<typeof TestScheduler.layer>
    >();
    const { scheduleTask } = yield* TestScheduler;
    const registryLayer = AtomRegistry.layerOptions({
      initialValues: [
        Atom.initialValue(AppRuntime.layer, Layer.succeedContext(services)),
        Atom.initialValue(Atom.runtime.memoMap, memoMap),
      ],
      scheduleTask,
    });

    return yield* AppRuntime.pipe(
      Atom.mount,
      Layer.effectDiscard,
      Layer.provideMerge(registryLayer),
      (layer) => Layer.buildWithMemoMap(layer, memoMap, scope)
    );
  })
);

const makeAccountsAtomsTestLayer = () =>
  TestAccountsAtomsLayer.pipe(
    Layer.provideMerge(makeClientTestLayers()),
    Layer.provideMerge(TestScheduler.layer)
  );

const waitForSessionRequest = Effect.fnUntraced(function* (authClient: AuthClient['Service']) {
  const session = yield* authClient.getSession;
  if (!session.waiting) {
    return;
  }

  yield* authClient.sessionChanges.pipe(
    Stream.filter((state) => !state.waiting),
    Stream.runHead
  );
});

const waitForAuthenticatedSession = (authClient: AuthClient['Service']) =>
  authClient.sessionChanges.pipe(
    Stream.filter(
      (session) =>
        AsyncResult.isSuccess(session) && !session.waiting && Option.isSome(session.value)
    ),
    Stream.runHead
  );

it.layer(TestServerControllerClient.layer)('accountsAtom', (iit) => {
  iit.effect(
    'removes its captured account even if selection changes, and reports remaining accounts',
    Effect.fnUntraced(
      function* () {
        const manager = yield* AccountManager;
        const server = yield* setupTestServerWithUsers({ userCount: 2 });
        const [firstAccount, secondAccount] = yield* signInTestServerUsers(manager, server);
        const removeSecond = removeAccount({ key: secondAccount.key });
        yield* manager.setActiveAccount(firstAccount.key);

        const removeSecondResult = yield* removeSecond;
        expect(removeSecondResult).toEqual({
          accountsRemain: true,
        });
        const repository = yield* AccountRepository;
        const activeKey = yield* repository.getActiveKey;
        expect(activeKey).toMatchObject(Option.some({ userId: firstAccount.key.userId }));

        yield* manager.setActiveAccount(firstAccount.key);
        const removeFirst = removeAccount({ key: firstAccount.key });
        const removeFirstResult = yield* removeFirst;
        expect(removeFirstResult).toEqual({
          accountsRemain: false,
        });
      },
      (effect) => effect.pipe(Effect.provide(makeAccountsAtomsTestLayer()))
    )
  );

  iit.effect(
    'reacts to account table mutations',
    Effect.fnUntraced(
      function* () {
        const { drainScheduler } = yield* TestScheduler;
        const manager = yield* AccountManager;
        const accountsResult = yield* Atom.getResult(accountsAtom);
        expect(accountsResult).toEqual([]);
        const testServer = yield* setupTestServerWithUsers({ userCount: 1 });
        const [account] = yield* signInTestServerUsers(manager, testServer);

        yield* drainScheduler;
        const accountsResult2 = yield* Atom.getResult(accountsAtom);
        expect(accountsResult2).toMatchObject([
          {
            key: { serverUrl: testServer.serverUrl },
            username: account.username,
            active: true,
          },
        ]);

        yield* manager.removeAccount(account.key);

        yield* drainScheduler;
        const accountsResult3 = yield* Atom.getResult(accountsAtom);
        expect(accountsResult3).toEqual([]);
      },
      (effect) => effect.pipe(Effect.provide(makeAccountsAtomsTestLayer()))
    )
  );

  iit.effect(
    'refreshes persisted account rows through the management projection',
    Effect.fnUntraced(
      function* () {
        const manager = yield* AccountManager;
        const testServer = yield* setupTestServerWithUsers({ userCount: 2 });
        const [firstAccount, secondAccount] = yield* signInTestServerUsers(manager, testServer);

        yield* Atom.mount(accountsWithActiveAccount);
        expect(
          Option.getOrThrow((yield* Atom.getResult(accountsWithActiveAccount)).activeAccount)
        ).toMatchObject({
          key: secondAccount.key,
          hostname: new URL(testServer.serverUrl).hostname,
        });
        const accountsResult = yield* Atom.getResult(accountsAtom);
        expect(accountsResult).toMatchObject([
          {
            key: { serverUrl: testServer.serverUrl },
            username: firstAccount.username,
            active: false,
          },
          {
            key: { serverUrl: testServer.serverUrl },
            username: secondAccount.username,
            active: true,
          },
        ]);

        yield* AccountRepository.use((repository) => repository.setActive(firstAccount.key));
        yield* Atom.refresh(accountsWithActiveAccount);
        const accountsWithActiveAccountUpdate = yield* Atom.toStreamResult(
          accountsWithActiveAccount
        ).pipe(
          Stream.filter(
            ({ activeAccount }) =>
              Option.isSome(activeAccount) &&
              activeAccount.value.key.userId === firstAccount.key.userId
          ),
          Stream.runHead
        );
        const refreshed = Option.getOrThrow(accountsWithActiveAccountUpdate);
        expect(Option.getOrThrow(refreshed.activeAccount)).toMatchObject({
          key: firstAccount.key,
        });
        expect(refreshed.accounts).toMatchObject([
          { key: firstAccount.key, active: true },
          { key: secondAccount.key, active: false },
        ]);
      },
      (effect) => effect.pipe(Effect.provide(makeAccountsAtomsTestLayer()))
    )
  );
});

describe('accountsSheetAtom', () => {
  it.effect(
    'shows onboarding and cannot be dismissed when there are no accounts',
    Effect.fnUntraced(
      function* () {
        const accountsSheetResult = yield* Atom.getResult(accountsSheetAtom);
        expect(accountsSheetResult).toEqual(AccountsSheet.Onboarding());
      },
      (effect) => effect.pipe(Effect.provide(makeAccountsAtomsTestLayer()))
    )
  );

  it.layer(TestServerControllerClient.layer)('with persisted accounts', (iit) => {
    iit.effect(
      'does not ask to pick an account when the active-key stream lags behind saved accounts',
      Effect.fnUntraced(
        function* () {
          const manager = yield* AccountManager;
          const server = yield* setupTestServerWithUsers({ userCount: 1 });
          yield* signInTestServerUsers(manager, server);

          yield* Effect.gen(function* () {
            const accountsSheetResult = yield* Atom.getResult(accountsSheetAtom);
            expect(accountsSheetResult).toEqual(AccountsSheet.Idle());
          }).pipe(
            Effect.provide(
              Layer.fresh(TestAccountsAtomsLayer).pipe(
                Layer.provideMerge(
                  Layer.succeed(AccountManager, {
                    ...manager,
                    changes: Stream.succeed(Option.none()),
                  })
                )
              )
            )
          );
        },
        (effect) => effect.pipe(Effect.provide(makeAccountsAtomsTestLayer()))
      )
    );

    iit.effect(
      'requires account selection and cannot be dismissed when no account is active',
      Effect.fnUntraced(
        function* () {
          const manager = yield* AccountManager;
          const testServer = yield* setupTestServerWithUsers({
            userCount: 1,
          });
          yield* signInTestServerUsers(manager, testServer);
          const sql = yield* MainDatabase;
          yield* sql`
            update account
            set
              active = 0
          `;

          yield* Effect.gen(function* () {
            const accountsSheetResult = yield* Atom.getResult(accountsSheetAtom);
            expect(accountsSheetResult).toEqual(AccountsSheet.MustPickAccount());
          }).pipe(
            Effect.provide(
              Layer.fresh(TestAccountsAtomsLayer).pipe(
                Layer.provideMerge(Layer.fresh(AccountManager.layerNoDeps))
              )
            )
          );
        },
        (effect) => effect.pipe(Effect.provide(makeAccountsAtomsTestLayer()))
      )
    );
  });

  describe('session states', () => {
    it.effect(
      'stays idle while the session is pending',
      Effect.fnUntraced(
        function* () {
          const services = yield* Effect.context();
          const runPromise = Effect.runPromiseWith(services);
          const { drainScheduler } = yield* TestScheduler;
          const manager = yield* AccountManager;
          const account = {
            serverUrl: AccountKey.fields.serverUrl.make('http://pending-session.example.test'),
            userId: AccountKey.fields.userId.make('pending-session-id'),
            username: Account.fields.username.make('pending-session'),
            name: Account.fields.name.make('Pending Session'),
            email: Account.fields.email.make('pending-session@example.test'),
            role: Account.fields.role.make('user'),
            profilePicture: Account.fields.profilePicture.make(null),
            active: false,
          };
          const fixtureKey = yield* insertAccountFixture(account);
          const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
            const requestUrl = input instanceof Request ? new URL(input.url) : new URL(input);
            if (requestUrl.pathname !== '/api/auth/get-session') {
              throw new Error(`Unexpected request: ${requestUrl.toString()}`);
            }

            const signal = input instanceof Request ? input.signal : init?.signal;
            if (signal === void 0) {
              throw new Error('Expected the get-session request to have an AbortSignal.');
            }

            return runPromise(
              Effect.callback<Response>((resume) => {
                const onAbort = () => {
                  resume(Effect.interrupt);
                };
                if (signal.aborted) {
                  onAbort();
                } else {
                  signal.addEventListener('abort', onAbort, { once: true });
                }
                return Effect.sync(() => {
                  signal.removeEventListener('abort', onAbort);
                });
              })
            );
          });
          yield* Effect.addFinalizer(() =>
            Effect.sync(() => {
              fetchSpy.mockRestore();
            })
          );
          yield* manager.setActiveAccount(fixtureKey);

          const state = yield* manager.state;
          const activeAccount = Option.getOrThrow(state);
          const authClient = yield* AuthClientMap.use((authClients) =>
            authClients.acquire(activeAccount)
          );
          const session = yield* authClient.getSession;
          expect(session).toMatchObject({
            _tag: 'Initial',
            waiting: true,
          });
          yield* drainScheduler;
          const accountsSheetResult = yield* Atom.getResult(accountsSheetAtom);
          expect(accountsSheetResult).toEqual(AccountsSheet.Idle());
        },
        (effect) => effect.pipe(Effect.provide(makeAccountsAtomsTestLayer()))
      )
    );

    it.effect(
      'stays idle when the app starts offline',
      Effect.fnUntraced(
        function* () {
          const services = yield* Effect.context();
          const runPromise = Effect.runPromiseWith(services);
          const { drainScheduler } = yield* TestScheduler;
          const manager = yield* AccountManager;
          const account = {
            serverUrl: AccountKey.fields.serverUrl.make('http://failed-session.example.test'),
            userId: AccountKey.fields.userId.make('failed-session-id'),
            username: Account.fields.username.make('failed-session'),
            name: Account.fields.name.make('Failed Session'),
            email: Account.fields.email.make('failed-session@example.test'),
            role: Account.fields.role.make('user'),
            profilePicture: Account.fields.profilePicture.make(null),
            active: false,
          };
          const fixtureKey = yield* insertAccountFixture(account);
          const getSessionResponse = yield* Deferred.make<Response, Error>();
          const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
            const requestUrl = input instanceof Request ? new URL(input.url) : new URL(input);
            if (requestUrl.pathname !== '/api/auth/get-session') {
              throw new Error(`Unexpected request: ${requestUrl.toString()}`);
            }

            return getSessionResponse.pipe(Deferred.await, runPromise);
          });
          yield* Effect.addFinalizer(() =>
            Effect.sync(() => {
              fetchSpy.mockRestore();
            })
          );
          yield* manager.setActiveAccount(fixtureKey);
          const state = yield* manager.state;
          const activeAccount = Option.getOrThrow(state);
          const authClient = yield* AuthClientMap.use((authClients) =>
            authClients.acquire(activeAccount)
          );

          yield* Deferred.fail(getSessionResponse, new Error('get-session request failed'));
          yield* authClient.refreshSession({ query: { disableCookieCache: true } });
          yield* waitForSessionRequest(authClient);

          const failedSession = yield* authClient.getSession;
          expect(failedSession).toMatchObject({ _tag: 'Failure', waiting: false });
          expect(Option.isSome(AsyncResult.error(failedSession))).toBe(true);

          yield* drainScheduler;
          const accountsSheetResult = yield* Atom.getResult(accountsSheetAtom);
          expect(accountsSheetResult).toEqual(AccountsSheet.Idle());
        },
        (effect) => effect.pipe(Effect.provide(makeAccountsAtomsTestLayer()))
      )
    );
  });
});

it.layer(TestServerControllerClient.layer)('accountsSheetAtom valid sessions', (iit) => {
  iit.effect(
    'stays idle when the session is valid',
    Effect.fnUntraced(
      function* () {
        const { drainScheduler } = yield* TestScheduler;
        const manager = yield* AccountManager;
        const serverUrl = yield* makeServerUrl;
        const username = yield* makeUsername('test.admin');

        yield* manager.setupServerWithAccount({
          serverUrl,
          name: 'Test Admin',
          email: `${username}@voel.app`,
          username,
          password: Redacted.make('ha!niceTry'),
        });

        const state = yield* manager.state;
        const activeAccount = Option.getOrThrow(state);
        const authClient = yield* AuthClientMap.use((authClients) =>
          authClients.acquire(activeAccount)
        );
        yield* waitForAuthenticatedSession(authClient);
        const validSession = yield* authClient.getSession;
        expect(validSession).toMatchObject({ _tag: 'Success', waiting: false });
        expect(Option.isSome(Option.flatten(AsyncResult.value(validSession)))).toBe(true);

        yield* drainScheduler;
        const accountsSheetResult = yield* Atom.getResult(accountsSheetAtom);
        expect(accountsSheetResult).toEqual(AccountsSheet.Idle());
      },
      (effect) => effect.pipe(Effect.provide(makeAccountsAtomsTestLayer()))
    )
  );

  iit.effect(
    'shows an invalid session after session revocation',
    Effect.fnUntraced(
      function* () {
        const { drainScheduler } = yield* TestScheduler;
        const manager = yield* AccountManager;
        const serverUrl = yield* makeServerUrl;
        const username = yield* makeUsername('test.admin');

        yield* manager.setupServerWithAccount({
          serverUrl,
          name: 'Test Admin',
          email: `${username}@voel.app`,
          username,
          password: Redacted.make('ha!niceTry'),
        });
        const state = yield* manager.state;
        const activeAccount = Option.getOrThrow(state);
        const authClient = yield* AuthClientMap.use((authClients) =>
          authClients.acquire(activeAccount)
        );
        yield* Atom.mount(accountsSheetAtom);
        yield* waitForAuthenticatedSession(authClient);
        yield* drainScheduler;
        const accountsSheetResult = yield* Atom.getResult(accountsSheetAtom);
        expect(accountsSheetResult).toEqual(AccountsSheet.Idle());

        const invalidSessionFiber = yield* authClient.sessionChanges.pipe(
          Stream.filter(
            (session) =>
              AsyncResult.isSuccess(session) && !session.waiting && Option.isNone(session.value)
          ),
          Stream.runHead,
          Effect.forkChild
        );
        const revokeResult = yield* authClient.signOut;
        expect(revokeResult).toBe(void 0);

        yield* authClient.refreshSession({ query: { disableCookieCache: true } });
        yield* Fiber.join(invalidSessionFiber);

        const accountsSheetUpdate = yield* Atom.toStreamResult(accountsSheetAtom).pipe(
          Stream.filter(AccountsSheet.$is('InvalidSession')),
          Stream.runHead
        );
        expect(accountsSheetUpdate).toEqual(Option.some(AccountsSheet.InvalidSession()));
      },
      (effect) => effect.pipe(Effect.provide(makeAccountsAtomsTestLayer()))
    )
  );

  iit.effect(
    'observes the session of the newly active account after switching accounts',
    Effect.fnUntraced(
      function* () {
        const authClients = yield* AuthClientMap;
        const { drainScheduler } = yield* TestScheduler;
        const manager = yield* AccountManager;
        const testServer = yield* setupTestServerWithUsers({ userCount: 2 });
        const [firstAccount, secondAccount] = yield* signInTestServerUsers(manager, testServer);

        yield* manager.setActiveAccount(firstAccount.key);
        const state = yield* manager.state;
        const firstClient = yield* authClients.acquire(Option.getOrThrow(state));
        yield* waitForAuthenticatedSession(firstClient);

        yield* Atom.mount(accountsSheetAtom);
        yield* drainScheduler;
        const accountsSheetResult = yield* Atom.getResult(accountsSheetAtom);
        expect(accountsSheetResult).toEqual(AccountsSheet.Idle());

        yield* manager.setActiveAccount(secondAccount.key);
        const state2 = yield* manager.state;
        const secondClient = yield* authClients.acquire(Option.getOrThrow(state2));
        yield* waitForAuthenticatedSession(secondClient);
        yield* secondClient.signOut;
        yield* secondClient.refreshSession({ query: { disableCookieCache: true } });

        const accountsSheetUpdate = yield* Atom.toStreamResult(accountsSheetAtom).pipe(
          Stream.filter(AccountsSheet.$is('InvalidSession')),
          Stream.runHead
        );
        expect(accountsSheetUpdate).toEqual(Option.some(AccountsSheet.InvalidSession()));
      },
      (effect) => effect.pipe(Effect.provide(makeAccountsAtomsTestLayer()))
    )
  );

  iit.effect(
    'keeps using the same session when the active account is reselected',
    Effect.fnUntraced(
      function* () {
        const authClients = yield* AuthClientMap;
        const { drainScheduler } = yield* TestScheduler;
        const manager = yield* AccountManager;
        const testServer = yield* setupTestServerWithUsers({ userCount: 1 });
        const [account] = yield* signInTestServerUsers(manager, testServer);
        const state = yield* manager.state;
        const client = yield* authClients.acquire(Option.getOrThrow(state));
        yield* waitForAuthenticatedSession(client);

        yield* Atom.mount(accountsSheetAtom);
        yield* manager.setActiveAccount(account.key);

        yield* drainScheduler;
        const accountsSheetResult = yield* Atom.getResult(accountsSheetAtom);
        expect(accountsSheetResult).toEqual(AccountsSheet.Idle());
        const state2 = yield* manager.state;
        const activeClient = yield* authClients.acquire(Option.getOrThrow(state2));
        expect(activeClient).toBe(client);
      },
      (effect) => effect.pipe(Effect.provide(makeAccountsAtomsTestLayer()))
    )
  );
});

it.layer(TestServerControllerClient.layer)('listUsersAtom', (iit) => {
  iit.effect(
    'loads successive pages until all users are returned',
    Effect.fnUntraced(
      function* () {
        const manager = yield* AccountManager;
        const testServer = yield* setupTestServerWithUsers({ userCount: 12 });
        yield* manager.signInAccount({
          serverUrl: testServer.serverUrl,
          username: testServer.adminUsername,
          password: testServer.password,
        });
        const state = yield* manager.state;
        const key = Option.getOrThrow(state);
        yield* Atom.mount(listUsersAtom(key));

        const firstPage = yield* Atom.getResult(listUsersAtom(key), {
          suspendOnWaiting: true,
        });
        expect(firstPage).toMatchObject({ done: false });
        expect(firstPage.items).toHaveLength(10);

        yield* Atom.set(listUsersAtom(key), void 0);
        const allUsers = yield* Atom.getResult(listUsersAtom(key), {
          suspendOnWaiting: true,
        });
        expect(allUsers).toMatchObject({ done: false });
        expect(allUsers.items).toHaveLength(12);

        yield* Atom.set(listUsersAtom(key), void 0);
        const listUsersResult = yield* Atom.getResult(listUsersAtom(key), {
          suspendOnWaiting: true,
        });
        expect(listUsersResult).toMatchObject({ done: true, items: allUsers.items });

        const target = Option.getOrThrow(
          Array.findFirst(allUsers.items, (user) => user.username !== testServer.adminUsername)
        );
        yield* deleteServerUser({ account: key, userId: target.id });
        const { drainScheduler } = yield* TestScheduler;
        yield* drainScheduler;
        const refreshed = yield* Atom.getResult(listUsersAtom(key), { suspendOnWaiting: true });
        expect(refreshed.items).toHaveLength(10);
        expect(Array.some(refreshed.items, (user) => user.id === target.id)).toBe(false);
        yield* Atom.set(listUsersAtom(key), void 0);
        const remaining = yield* Atom.getResult(listUsersAtom(key), { suspendOnWaiting: true });
        expect(remaining.items).toHaveLength(11);
      },
      (effect) => effect.pipe(Effect.provide(makeAccountsAtomsTestLayer()))
    )
  );

  iit.effect(
    'keeps queries and mutations bound to their account after selection changes',
    Effect.fnUntraced(
      function* () {
        const manager = yield* AccountManager;
        const firstServer = yield* setupTestServerWithUsers({ userCount: 12 });
        yield* manager.signInAccount({
          serverUrl: firstServer.serverUrl,
          username: firstServer.adminUsername,
          password: firstServer.password,
        });
        const state = yield* manager.state;
        const firstKey = Option.getOrThrow(state);
        const firstUsers = listUsersAtom(firstKey);
        const page = yield* Atom.getResult(firstUsers, { suspendOnWaiting: true });
        expect(page.items).toHaveLength(10);

        const secondServer = yield* setupTestServerWithUsers({ userCount: 3 });
        yield* manager.signInAccount({
          serverUrl: secondServer.serverUrl,
          username: secondServer.adminUsername,
          password: secondServer.password,
        });
        const state2 = yield* manager.state;
        const secondKey = Option.getOrThrow(state2);
        const secondUsers = yield* Atom.getResult(listUsersAtom(secondKey), {
          suspendOnWaiting: true,
        });
        expect(Array.map(secondUsers.items, (user) => user.username).sort()).toEqual(
          [...secondServer.usernames].sort()
        );

        const victim = Option.getOrThrow(
          Array.findFirst(page.items, (user) => user.username !== firstServer.adminUsername)
        );
        yield* deleteServerUser({ account: firstKey, userId: victim.id });
        const secondClient = yield* AuthClientMap.use((clients) => clients.acquire(secondKey));
        expect((yield* secondClient.admin.listUsers({ limit: 20, offset: 0 })).users).toHaveLength(
          3
        );
        const firstClient = yield* AuthClientMap.use((clients) => clients.acquire(firstKey));
        expect((yield* firstClient.admin.listUsers({ limit: 20, offset: 0 })).users).toHaveLength(
          11
        );
        const secondSession = (yield* secondClient.readSession).session;
        const serverUserSessionResult = yield* Atom.getResult(
          serverUserSessionAtom({
            account: firstKey,
            userId: firstKey.userId,
            sessionId: secondSession.id,
          })
        );
        expect(serverUserSessionResult).toEqual(Option.none());
      },
      (effect) => effect.pipe(Effect.provide(makeAccountsAtomsTestLayer()))
    )
  );
});

it.layer(TestServerControllerClient.layer)('auth query invalidation', (iit) => {
  iit.effect(
    'revoking all user sessions refreshes the admin list and session detail projection',
    Effect.fnUntraced(
      function* () {
        const manager = yield* AccountManager;
        const server = yield* setupTestServerWithUsers({ userCount: 2 });
        const [account, target] = yield* signInTestServerUsers(manager, server);
        const { key } = account;
        const client = yield* AuthClientMap.use((clients) => clients.acquire(key));
        const { sessions } = yield* client.admin.listUserSessions({ userId: target.key.userId });
        const other = Option.getOrThrow(Array.head(sessions));
        const list = serverUserSessionsAtom({ account: key, userId: target.key.userId });
        const detail = serverUserSessionAtom({
          account: key,
          userId: target.key.userId,
          sessionId: other.id,
        });
        yield* Atom.mount(list);
        yield* Atom.mount(detail);
        const detailResult = yield* Atom.getResult(detail);
        expect(Option.getOrThrow(detailResult)).toMatchObject({
          id: other.id,
          isOtherUser: true,
        });

        yield* revokeServerUserSessions({ account: key, userId: target.key.userId });
        const { drainScheduler } = yield* TestScheduler;
        yield* drainScheduler;
        const refreshed = yield* Atom.getResult(list, { suspendOnWaiting: true });
        expect(refreshed).toEqual({ sessions: [] });
        const detailResult2 = yield* Atom.getResult(detail, { suspendOnWaiting: true });
        expect(detailResult2).toEqual(Option.none());
      },
      (effect) => effect.pipe(Effect.provide(makeAccountsAtomsTestLayer()))
    )
  );

  iit.effect(
    'refreshes user queries after successful mutations, but not failed mutations',
    Effect.fnUntraced(
      function* () {
        const manager = yield* AccountManager;
        const testServer = yield* setupTestServerWithUsers({ userCount: 2 });
        yield* manager.signInAccount({
          serverUrl: testServer.serverUrl,
          username: testServer.adminUsername,
          password: testServer.password,
        });
        const state = yield* manager.state;
        const key = Option.getOrThrow(state);
        const client = yield* AuthClientMap.use((authClients) => authClients.acquire(key));
        const users = yield* client.admin.listUsers({ limit: 10, offset: 0 });
        const target = Option.getOrThrow(
          Array.findFirst(users.users, (user) => user.username !== testServer.adminUsername)
        );
        const currentUser = (yield* client.readSession).user;
        const detail = serverUserAtom({ account: key, userId: currentUser.id });
        yield* Atom.mount(detail);
        yield* Atom.mount(listUsersAtom(key));
        yield* Atom.getResult(detail, { suspendOnWaiting: true });
        yield* Atom.getResult(listUsersAtom(key), { suspendOnWaiting: true });
        const serverUserResult = yield* Atom.getResult(
          serverUserAtom({ account: key, userId: target.id })
        );
        expect(serverUserResult).toMatchObject({ id: target.id, isOtherUser: true });
        const { drainScheduler } = yield* TestScheduler;

        yield* deleteServerUser({ account: key, userId: target.id });
        yield* drainScheduler;
        const detailResult = yield* Atom.getResult(detail, { suspendOnWaiting: true });
        expect(detailResult).toMatchObject({
          id: currentUser.id,
          isOtherUser: false,
        });
        const refreshed = yield* Atom.getResult(listUsersAtom(key), { suspendOnWaiting: true });
        expect(Array.some(refreshed.items, (user) => user.id === target.id)).toBe(false);

        yield* deleteServerUser({
          account: key,
          userId: AccountKey.fields.userId.make('missing-user'),
        }).pipe(Effect.flip);
        yield* drainScheduler;
        expect(
          (yield* Atom.getResult(listUsersAtom(key), { suspendOnWaiting: true })).items
        ).toEqual(refreshed.items);
      },
      (effect) => effect.pipe(Effect.provide(makeAccountsAtomsTestLayer()))
    )
  );

  for (const action of ['own', 'admin'] as const) {
    iit.effect(
      `revoking a device session via ${action} action refreshes own and admin queries`,
      Effect.fnUntraced(
        function* () {
          const manager = yield* AccountManager;
          const testServer = yield* setupTestServerWithUsers({ userCount: 1 });
          const [account] = yield* signInTestServerUsers(manager, testServer);
          const client = yield* AuthClientMap.use((authClients) =>
            authClients.acquire(account.key)
          );
          const { key } = account;
          const session = yield* client.readSession;
          const adminSessions = serverUserSessionsAtom({
            account: key,
            userId: account.key.userId,
          });
          yield* Atom.mount(ownSessionsAtom(key));
          yield* Atom.mount(adminSessions);
          expect(
            (yield* Atom.getResult(ownSessionsAtom(key), { suspendOnWaiting: true })).sessions
              .length
          ).toBeGreaterThan(1);
          yield* Atom.getResult(adminSessions, { suspendOnWaiting: true });
          const listSessions = yield* client.listSessions;
          const other = Option.getOrThrow(
            Array.findFirst(listSessions, (item) => item.id !== session.session.id)
          );
          const ownDetail = ownSessionAtom({ account: key, id: other.id });
          const adminDetail = serverUserSessionAtom({
            account: key,
            userId: account.key.userId,
            sessionId: other.id,
          });
          yield* Atom.mount(ownDetail);
          yield* Atom.mount(adminDetail);
          const ownDetailResult = yield* Atom.getResult(ownDetail, { suspendOnWaiting: true });
          expect(Option.getOrThrow(ownDetailResult)).toMatchObject({
            session: { id: other.id },
            isCurrent: false,
          });
          const adminDetailResult = yield* Atom.getResult(adminDetail, { suspendOnWaiting: true });
          expect(Option.getOrThrow(adminDetailResult)).toMatchObject({
            id: other.id,
            isOtherUser: false,
          });

          yield* action === 'own'
            ? revokeOwnSession({ account: key, token: other.token })
            : revokeServerUserSession({ account: key, sessionToken: other.token });
          const { drainScheduler } = yield* TestScheduler;
          yield* drainScheduler;
          const own = yield* Atom.getResult(ownSessionsAtom(key), { suspendOnWaiting: true });
          const admin = yield* Atom.getResult(
            serverUserSessionsAtom({ account: key, userId: account.key.userId }),
            { suspendOnWaiting: true }
          );
          expect(Array.some(own.sessions, (item) => item.id === other.id)).toBe(false);
          expect(Array.some(admin.sessions, (item) => item.id === other.id)).toBe(false);
          const ownSessionResult = yield* Atom.getResult(
            ownSessionAtom({ account: key, id: other.id }),
            {
              suspendOnWaiting: true,
            }
          );
          expect(ownSessionResult).toEqual(Option.none());
          const serverUserSessionResult = yield* Atom.getResult(
            serverUserSessionAtom({
              account: key,
              userId: account.key.userId,
              sessionId: other.id,
            }),
            { suspendOnWaiting: true }
          );
          expect(serverUserSessionResult).toEqual(Option.none());
        },
        (effect) => effect.pipe(Effect.provide(makeAccountsAtomsTestLayer()))
      )
    );
  }
});

it.layer(TestServerControllerClient.layer)('accountAtom', (iit) => {
  iit.effect(
    'reacts to profile updates without following account selection',
    Effect.fnUntraced(
      function* () {
        const manager = yield* AccountManager;
        const server = yield* setupTestServerWithUsers({ userCount: 2 });
        const [first, second] = yield* signInTestServerUsers(manager, server);
        const { key } = first;
        const metadata = accountAtom(key);
        yield* Atom.mount(metadata);
        const metadataResult = yield* Atom.getResult(metadata);
        const original = Option.getOrThrow(metadataResult);
        yield* manager.setActiveAccount(second.key);
        const repository = yield* AccountRepository;
        yield* repository.updateProfile({
          key: original.key,
          profile: {
            username: original.username,
            email: original.email,
            role: original.role,
            profilePicture: original.profilePicture,
            name: Account.fields.name.make('Updated profile'),
          },
        });
        const updated = yield* Atom.toStreamResult(metadata).pipe(
          Stream.filter((value) => Option.isSome(value) && value.value.name === 'Updated profile'),
          Stream.runHead
        );
        expect(Option.getOrThrow(Option.getOrThrow(updated))).toMatchObject({
          key: first.key,
          name: 'Updated profile',
        });
      },
      (effect) => effect.pipe(Effect.provide(makeAccountsAtomsTestLayer()))
    )
  );
});
