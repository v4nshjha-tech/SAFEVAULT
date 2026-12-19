import { spawn } from 'node:child_process';

const isWin = process.platform === 'win32';

const api = spawn(process.execPath, ['server/index.mjs'], {
  stdio: 'inherit',
  env: { ...process.env, PORT: process.env.PORT || '4100' },
});

const vite = spawn(
  isWin ? 'npx.cmd' : 'npx',
  ['vite', '--host'],
  {
    stdio: 'inherit',
    shell: isWin,
  }
);

function shutdown() {
  api.kill();
  vite.kill();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
