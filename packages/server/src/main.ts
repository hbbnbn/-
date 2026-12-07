import { CORE_CONTRACT_VERSION } from '@tobol/core';
import { buildApp } from './app';
import { readConfig } from './config';
import { openDatabase } from './db';

const config = readConfig(process.env);
const db = openDatabase(config.dbPath);
const app = buildApp({ logger: true });

let stopping = false;
async function stop(signal: string): Promise<void> {
  if (stopping) return;
  stopping = true;
  app.log.info({ signal }, 'остановка сервера');
  await app.close();
  db.close();
}
process.once('SIGINT', (signal) => void stop(signal));
process.once('SIGTERM', (signal) => void stop(signal));

try {
  await app.listen({ port: config.port, host: config.host });
  app.log.info({ dbPath: config.dbPath, coreContract: CORE_CONTRACT_VERSION }, 'сервер запущен');
} catch (error) {
  app.log.error(error, 'сервер не запустился');
  db.close();
  process.exitCode = 1;
}
