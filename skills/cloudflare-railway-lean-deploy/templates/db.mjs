// db.mjs: open SQLite on a persistent volume with durable WAL settings, back it up safely,
// and shut down cleanly. Uses Node's built-in node:sqlite (Node 22.13+); the same PRAGMAs apply
// unchanged to better-sqlite3 (`db.pragma('journal_mode = WAL')`).
//
//   DATA_DIR=/data node server.mjs      # DATA_DIR = the volume mount path on your platform

import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export function openDatabase({
  dataDir = process.env.DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH,
  file = 'app.db',
  synchronous = 'NORMAL', // use 'FULL' if a lost last transaction after power loss is unacceptable (payments)
} = {}) {
  if (!dataDir) {
    throw new Error('DATA_DIR is not set. Point it at the persistent volume; the container filesystem is wiped on every deploy.');
  }
  fs.mkdirSync(dataDir, { recursive: true });
  fs.accessSync(dataDir, fs.constants.W_OK);
  const db = new DatabaseSync(path.join(dataDir, file));
  db.exec(`
    PRAGMA journal_mode = WAL;          -- readers never block the writer
    PRAGMA synchronous = ${synchronous === 'FULL' ? 'FULL' : 'NORMAL'};
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;         -- wait instead of failing with SQLITE_BUSY
    PRAGMA wal_autocheckpoint = 1000;   -- pages; keeps the -wal file from growing without bound
  `);
  const mode = db.prepare('PRAGMA journal_mode').get();
  if (String(Object.values(mode)[0]).toLowerCase() !== 'wal') throw new Error('WAL mode could not be enabled');
  return db;
}

/** Consistent online backup (safe while the app is writing). Never copy app.db/-wal/-shm by hand. */
export function backupDatabase(db, { dir, keep = 14 } = {}) {
  const target = dir || path.join(process.env.DATA_DIR || '.', 'backups');
  fs.mkdirSync(target, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const file = path.join(target, `app-${stamp}.db`);
  db.prepare('VACUUM INTO ?').run(file);
  const check = new DatabaseSync(file, { readOnly: true });
  const result = check.prepare('PRAGMA integrity_check').get();
  check.close();
  if (Object.values(result)[0] !== 'ok') throw new Error(`Backup failed integrity_check: ${file}`);
  const old = fs.readdirSync(target).filter((f) => /^app-.*\.db$/.test(f)).sort();
  for (const f of old.slice(0, Math.max(0, old.length - keep))) fs.rmSync(path.join(target, f));
  return file;
}

/** Call once at startup: checkpoint and close on SIGTERM/SIGINT so the next container starts clean. */
export function closeOnShutdown(db, server) {
  let closing = false;
  const close = (signal) => {
    if (closing) return;
    closing = true;
    const finish = () => {
      try { db.exec('PRAGMA wal_checkpoint(TRUNCATE);'); } catch { /* best effort */ }
      try { db.close(); } catch { /* already closed */ }
      process.exit(0);
    };
    if (server) server.close(finish); else finish();
    setTimeout(finish, 8000).unref(); // platforms send SIGKILL after a grace period
    console.log(`${signal}: draining connections, checkpointing WAL`);
  };
  process.once('SIGTERM', () => close('SIGTERM'));
  process.once('SIGINT', () => close('SIGINT'));
}
