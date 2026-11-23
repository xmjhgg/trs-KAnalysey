import { spawn } from 'node:child_process';
// 开发模式：单进程同时提供 API 与静态前端（无独立构建步骤）
const child = spawn(process.execPath, ['--watch', '--experimental-strip-types', 'apps/server/src/main.mjs'], { stdio: 'inherit' });
let closing = false;
function stop(code = 0) { if (closing) return; closing = true; child.kill(); process.exitCode = code; }
child.on('exit', code => stop(code ?? 0));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => stop());
