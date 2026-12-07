/**
 * Настройка сервера — только переменными окружения.
 * Секретов пока нет; когда появятся, сервер не должен стартовать с пустым или примерным значением.
 */
export interface ServerConfig {
  /** PORT, по умолчанию 8080. */
  readonly port: number;
  /** HOST, по умолчанию 127.0.0.1: TLS завершает обратный прокси, Node слушает только локальный адрес. */
  readonly host: string;
  /** DB_PATH — файл базы SQLite, по умолчанию data/tobol.sqlite относительно рабочего каталога. */
  readonly dbPath: string;
}

export const DEFAULT_PORT = 8080;
export const DEFAULT_HOST = '127.0.0.1';
export const DEFAULT_DB_PATH = 'data/tobol.sqlite';

export function readConfig(env: Readonly<Record<string, string | undefined>>): ServerConfig {
  return {
    port: parsePort(env['PORT']),
    host: nonEmpty(env['HOST']) ?? DEFAULT_HOST,
    dbPath: nonEmpty(env['DB_PATH']) ?? DEFAULT_DB_PATH,
  };
}

function parsePort(raw: string | undefined): number {
  const value = nonEmpty(raw);
  if (value === undefined) return DEFAULT_PORT;
  if (!/^\d+$/.test(value)) throw new Error(`PORT должен быть числом от 1 до 65535, получено «${value}»`);
  const port = Number(value);
  if (port < 1 || port > 65535) throw new Error(`PORT должен быть числом от 1 до 65535, получено «${value}»`);
  return port;
}

function nonEmpty(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed === undefined || trimmed === '' ? undefined : trimmed;
}
