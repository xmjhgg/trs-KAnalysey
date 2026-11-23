import { spawn } from 'node:child_process';
const child = spawn(process.execPath, ['--experimental-strip-types', 'apps/server/src/main.mjs'], { stdio: 'inherit' });
let closing = false;
function stop(code = 0) { if (closing) return; closing = true; child.kill(); process.exitCode = code; }
child.on('exit', code => stop(code ?? 0));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => stop());
