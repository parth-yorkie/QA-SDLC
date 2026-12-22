import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { run } from '../src/cli.js';
import { loadConfig } from '../src/config.js';
import { startFixtureServer } from './server.js';

const here = fileURLToPath(new URL('.', import.meta.url));
const server = await startFixtureServer();

try {
  await run({ config: await loadConfig(join(here, 'demo-project.yaml')) });
} finally {
  server.close();
}
