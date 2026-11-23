import { spawn } from 'node:child_process';

// 本地 traecli 桥（best-effort）。命令与参数通过环境变量配置：
//   TRS3_TRAECLI_BIN  —— 可执行文件（默认 "traecli"）
//   TRS3_TRAECLI_ARGS —— 以空格分隔的额外参数（默认空）
// 提示词通过 stdin 传入，stdout 期望为 JSON。
export function runTraecli(promptText, { bin, args, timeoutMs = 180000 } = {}) {
  const cmd = bin || process.env.TRS3_TRAECLI_BIN || 'traecli';
  const cmdArgs = args || (process.env.TRS3_TRAECLI_ARGS ? process.env.TRS3_TRAECLI_ARGS.split(' ').filter(Boolean) : []);
  return new Promise(resolve => {
    let child;
    try {
      child = spawn(cmd, cmdArgs, { shell: process.platform === 'win32', windowsHide: true });
    } catch (e) {
      resolve({ ok: false, error: '无法启动 traecli：' + e.message });
      return;
    }
    let out = '', err = '';
    const timer = setTimeout(() => { try { child.kill(); } catch { } resolve({ ok: false, error: 'traecli 调用超时' }); }, timeoutMs);
    child.stdout?.on('data', d => { out += d; });
    child.stderr?.on('data', d => { err += d; });
    child.on('error', e => { clearTimeout(timer); resolve({ ok: false, error: 'traecli 调用失败：' + e.message }); });
    child.on('close', code => {
      clearTimeout(timer);
      if (code !== 0) resolve({ ok: false, error: `traecli 退出码 ${code}：${err.slice(0, 800)}` });
      else resolve({ ok: true, output: out });
    });
    try { child.stdin.write(promptText); child.stdin.end(); } catch { /* ignore */ }
  });
}
