import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(__dirname, '../../..');

export async function findFreePort() {
  return await new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

async function isHttpReady(url) {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 1500);
    const res = await fetch(url, { signal: ctrl.signal });
    clearTimeout(timer);
    if (!res.ok) return false;
    const html = await res.text();
    return html.includes('city-canvas');
  } catch {
    return false;
  }
}

function runSyncSpawn(cmd, args, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout?.on('data', (d) => { stdout += d.toString(); });
    child.stderr?.on('data', (d) => { stderr += d.toString(); });
    child.on('error', reject);
    child.on('exit', (code) => {
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error(`${cmd} ${args.join(' ')} exited with code ${code}\n${stderr || stdout}`));
    });
  });
}

async function stopProc(proc) {
  if (!proc || proc.exitCode !== null) return;
  proc.kill('SIGTERM');
  await Promise.race([
    new Promise((resolve) => proc.once('exit', resolve)),
    new Promise((resolve) => setTimeout(resolve, 1500)),
  ]);
  if (proc.exitCode === null) proc.kill('SIGKILL');
}

export async function startPreviewServer(opts = {}) {
  if (opts.url) {
    const ready = await isHttpReady(opts.url);
    if (!ready) {
      throw new Error(`Provided --url is not serving Isometropolis: ${opts.url}`);
    }
    return {
      baseUrl: opts.url,
      tmpDist: null,
      stop: async () => {},
    };
  }

  const tmpDist = fs.mkdtempSync(path.join(os.tmpdir(), 'iso-e2e-dist-'));
  let proc = null;

  const cleanup = async () => {
    await stopProc(proc);
    try {
      fs.rmSync(tmpDist, { recursive: true, force: true });
    } catch {
      // best-effort temp cleanup
    }
  };

  try {
    const viteBin = path.join(REPO_ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
    await runSyncSpawn(
      process.execPath,
      [viteBin, 'build', '--outDir', tmpDist, '--emptyOutDir', '--logLevel', 'error'],
      REPO_ROOT
    );

    const port = await findFreePort();
    const baseUrl = `http://127.0.0.1:${port}/`;
    let stderrBuf = '';

    proc = spawn(
      process.execPath,
      [viteBin, 'preview', '--outDir', tmpDist, '--host', '127.0.0.1', '--port', String(port), '--strictPort'],
      { cwd: REPO_ROOT, stdio: ['ignore', 'pipe', 'pipe'], detached: false }
    );
    proc.stderr?.on('data', (d) => { stderrBuf += d.toString(); });

    const deadline = Date.now() + 30_000;
    while (Date.now() < deadline) {
      if (proc.exitCode !== null) {
        throw new Error(`vite preview exited early (${proc.exitCode}): ${stderrBuf}`);
      }
      if (await isHttpReady(baseUrl)) {
        return { baseUrl, tmpDist, stop: cleanup };
      }
      await new Promise((r) => setTimeout(r, 200));
    }

    throw new Error(`Timed out waiting for vite preview at ${baseUrl}`);
  } catch (err) {
    await cleanup();
    throw err;
  }
}
