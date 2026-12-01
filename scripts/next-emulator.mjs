// Runs `next <args>` with .env.emulator loaded (Next's workers reject node's --env-file flag).
import { spawn } from 'node:child_process';

process.loadEnvFile(new URL('../.env.emulator', import.meta.url));
spawn(process.execPath, ['node_modules/next/dist/bin/next', ...process.argv.slice(2)], { stdio: 'inherit' }).on('exit', (c) => process.exit(c ?? 1));
