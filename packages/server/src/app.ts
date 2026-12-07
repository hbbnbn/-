import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';

export interface BuildAppOptions {
  /** Журнал Fastify: в тестах выключен, в рабочем процессе включается в main.ts. */
  readonly logger?: FastifyServerOptions['logger'];
}

/** Тело запроса — не больше 256 КБ (docs/PROMPT.md, раздел 14.4). */
export const BODY_LIMIT_BYTES = 256 * 1024;

/**
 * Собирает приложение без запуска: тесты вызывают его и обращаются через inject(),
 * main.ts — запускает на адресе из окружения.
 */
export function buildApp(options: BuildAppOptions = {}): FastifyInstance {
  const app = Fastify({
    logger: options.logger ?? false,
    bodyLimit: BODY_LIMIT_BYTES,
  });

  app.get('/api/health', () => ({ ok: true }));

  return app;
}
