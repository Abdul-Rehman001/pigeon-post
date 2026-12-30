import { spawn } from 'node:child_process';

const isWin = process.platform === 'win32';
const npmCmd = isWin ? 'npm.cmd' : 'npm';

const procs = [
  { name: 'server', args: ['--prefix', 'server', 'run', 'dev'], color: '\x1b[33m' },
  { name: 'web', args: ['--prefix', 'web', 'run', 'dev'], color: '\x1b[36m' },
];

const reset = '\x1b[0m';
const children = [];

function prefixPipe(stream, label, color, out) {
  let buf = '';
  stream.on('data', (chunk) => {
    buf += chunk.toString();
    const lines = buf.split(/\r?\n/);
    buf = lines.pop() ?? '';
    for (const line of lines) {
      out.write(`${color}[${label}]${reset} ${line}\n`);
    }
  });
  stream.on('end', () => {
    if (buf) out.write(`${color}[${label}]${reset} ${buf}\n`);
  });
}

let shuttingDown = false;
function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    if (!child.killed && child.pid) {
      if (isWin) {
        spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
      } else {
        child.kill('SIGINT');
      }
    }
  }
  setTimeout(() => process.exit(code), 300);
}

for (const p of procs) {
  const child = spawn(npmCmd, p.args, {
    stdio: ['inherit', 'pipe', 'pipe'],
    shell: isWin,
  });
  prefixPipe(child.stdout, p.name, p.color, process.stdout);
  prefixPipe(child.stderr, p.name, p.color, process.stderr);
  child.on('exit', (code) => {
    if (!shuttingDown) {
      console.error(`[${p.name}] exited with code ${code ?? 0}`);
      shutdown(code ?? 0);
    }
  });
  children.push(child);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
