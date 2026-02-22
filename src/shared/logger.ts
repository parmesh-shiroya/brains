import pino from 'pino';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const LOG_DIR = join(process.env.HOME || '~', '.brains', 'logs');

export function createLogger(name: string, level?: string): pino.Logger {
  mkdirSync(LOG_DIR, { recursive: true });

  return pino({
    name,
    level: level || process.env.LOG_LEVEL || 'info',
    transport: {
      targets: [
        {
          target: 'pino/file',
          options: { destination: join(LOG_DIR, `${name}.log`), mkdir: true },
          level: level || process.env.LOG_LEVEL || 'info',
        },
        {
          target: 'pino-pretty',
          options: { colorize: true },
          level: level || process.env.LOG_LEVEL || 'info',
        },
      ],
    },
  });
}
