import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const LOG_DIR = path.join(ROOT_DIR, 'logs');
const LOG_FILE = path.join(LOG_DIR, 'bruiser.log');
const BACKUP_LOG_FILE = path.join(LOG_DIR, 'bruiser.log.1');
const PID_FILE = path.join(LOG_DIR, 'bruiser.pid');

const MAX_LOG_BYTES = 5 * 1024 * 1024; // 5 MB max per file (max 2 files = 10 MB total)

fs.mkdirSync(LOG_DIR, { recursive: true });

let currentSize = fs.existsSync(LOG_FILE) ? fs.statSync(LOG_FILE).size : 0;
let stream = fs.createWriteStream(LOG_FILE, { flags: 'a' });

function rotateIfNeeded(nextBytes) {
  if (currentSize + nextBytes <= MAX_LOG_BYTES) return;
  try {
    stream.end();
  } catch {
    // Ignore close errors
  }
  try {
    if (fs.existsSync(BACKUP_LOG_FILE)) {
      fs.unlinkSync(BACKUP_LOG_FILE);
    }
    if (fs.existsSync(LOG_FILE)) {
      fs.renameSync(LOG_FILE, BACKUP_LOG_FILE);
    }
  } catch {
    // Ignore rotation filesystem race
  }
  currentSize = 0;
  stream = fs.createWriteStream(LOG_FILE, { flags: 'a' });
}

function writeLog(chunk) {
  const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8');
  rotateIfNeeded(buf.length);
  stream.write(buf);
  currentSize += buf.length;
}

function logSystem(message) {
  writeLog(`[${new Date().toISOString()}] [Supervisor] ${message}\n`);
}

fs.writeFileSync(PID_FILE, String(process.pid), 'utf8');

let child = null;
let shuttingDown = false;
let rapidRestarts = 0;

function cleanup() {
  shuttingDown = true;
  if (child && !child.killed) {
    try {
      child.kill('SIGTERM');
    } catch {
      // Ignore
    }
  }
  try {
    if (fs.existsSync(PID_FILE)) {
      const recorded = fs.readFileSync(PID_FILE, 'utf8').trim();
      if (recorded === String(process.pid)) {
        fs.unlinkSync(PID_FILE);
      }
    }
  } catch {
    // Ignore
  }
  try {
    stream.end();
  } catch {
    // Ignore
  }
}

process.on('SIGINT', () => {
  cleanup();
  process.exit(0);
});
process.on('SIGTERM', () => {
  cleanup();
  process.exit(0);
});

function startServerChild() {
  if (shuttingDown) return;

  const tsxCli = path.join(ROOT_DIR, 'node_modules', 'tsx', 'dist', 'cli.mjs');
  const distIndex = path.join(ROOT_DIR, 'dist', 'index.html');
  const useProd = fs.existsSync(distIndex);

  const args = fs.existsSync(tsxCli) ? [tsxCli, 'server.ts'] : ['server.ts'];
  const env = {
    ...process.env,
    BRUISER_MANAGED_BY_SUPERVISOR: '1',
    NODE_ENV: useProd ? 'production' : process.env['NODE_ENV'] || 'development',
  };

  logSystem(
    `Starting Bruiser AI (${useProd ? 'production bundle' : 'vite dev'}) via ${process.execPath} ${args.join(' ')}`,
  );

  const startedAt = Date.now();
  child = spawn(process.execPath, args, {
    cwd: ROOT_DIR,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });

  child.stdout?.on('data', (data) => writeLog(data));
  child.stderr?.on('data', (data) => writeLog(data));

  child.on('exit', (code, signal) => {
    const uptimeMs = Date.now() - startedAt;
    logSystem(`Server exited (code=${code ?? 'null'}, signal=${signal ?? 'null'}, uptime=${uptimeMs}ms)`);
    child = null;

    if (shuttingDown) return;

    if (code === 42) {
      rapidRestarts = 0;
      logSystem('Restarting Bruiser AI to finish applying update...');
      setTimeout(startServerChild, 1500);
      return;
    }

    if (uptimeMs < 5000) {
      rapidRestarts += 1;
    } else {
      rapidRestarts = 0;
    }

    if (rapidRestarts >= 5) {
      logSystem('Too many rapid crashes in a row; stopping auto-restart. Check logs/bruiser.log.');
      cleanup();
      process.exit(1);
      return;
    }

    setTimeout(startServerChild, 2000);
  });
}

startServerChild();
