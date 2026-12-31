import { describe, it } from 'bun:test';

import { RuleTester } from 'oxlint/plugins-dev';

RuleTester.describe = describe;

RuleTester.it = it;
