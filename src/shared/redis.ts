import { Redis } from 'ioredis';
import { createLogger } from './logger.js';

const logger = createLogger('redis');

let connection: Redis | null = null;

export function getRedisConnection(): Redis {
  if (!connection) {
    const url = process.env.REDIS_URL || 'redis://localhost:6379';
    connection = new Redis(url, {
      maxRetriesPerRequest: null,
      enableReadyCheck: false,
      retryStrategy(times: number) {
        const delay = Math.min(times * 500, 5000);
        logger.warn({ times, delay }, 'Redis reconnecting');
        return delay;
      },
    });

    connection.on('connect', () => logger.info('Redis connected'));
    connection.on('error', (err: Error) => logger.error({ err }, 'Redis error'));
    connection.on('close', () => logger.warn('Redis connection closed'));
  }
  return connection;
}

export async function closeRedis(): Promise<void> {
  if (connection) {
    await connection.quit();
    connection = null;
  }
}
