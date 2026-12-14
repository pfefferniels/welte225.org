// Before every test (npm test imports it first): the work file kept, as the page keeps it before it
// starts (src/page/start.ts), so that the modules reading it find it.
import { readFileSync } from 'node:fs';
import { keepWork } from '../src/page/work.ts';

keepWork(JSON.parse(readFileSync(new URL('../../mpm/work.json', import.meta.url), 'utf8')) as unknown);
