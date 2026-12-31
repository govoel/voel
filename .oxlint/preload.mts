import { describe, it } from 'bun:test';

import { RuleTester } from 'oxlint/plugins-dev';

const itWithoutOnly = (title: string, run: () => void) => {
  it(title, run);
};

RuleTester.describe = describe;

RuleTester.it = itWithoutOnly;
