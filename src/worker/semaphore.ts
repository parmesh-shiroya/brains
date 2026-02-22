import { getRedisConnection } from '../shared/redis.js';
import { createLogger } from '../shared/logger.js';

const logger = createLogger('semaphore');

export class Semaphore {
  private key: string;
  private maxSlots: number;
  private ttlSeconds: number;

  constructor(name: string, maxSlots: number, ttlSeconds: number = 600) {
    this.key = `brains:semaphore:${name}`;
    this.maxSlots = maxSlots;
    this.ttlSeconds = ttlSeconds;
  }

  async acquire(workerId: string): Promise<boolean> {
    const redis = getRedisConnection();
    const script = `
      local key = KEYS[1]
      local max = tonumber(ARGV[1])
      local now = tonumber(ARGV[2])
      local ttl = tonumber(ARGV[3])
      local workerId = ARGV[4]
      redis.call('ZREMRANGEBYSCORE', key, '-inf', now - ttl)
      local count = redis.call('ZCARD', key)
      if count < max then
        redis.call('ZADD', key, now, workerId)
        return 1
      end
      return 0
    `;
    const now = Math.floor(Date.now() / 1000);
    const result = await redis.eval(script, 1, this.key, this.maxSlots, now, this.ttlSeconds, workerId);
    const acquired = result === 1;
    logger.debug({ workerId, acquired, key: this.key }, 'Semaphore acquire attempt');
    return acquired;
  }

  async release(workerId: string): Promise<void> {
    const redis = getRedisConnection();
    const script = `
      local key = KEYS[1]
      local workerId = ARGV[1]
      return redis.call('ZREM', key, workerId)
    `;
    await redis.eval(script, 1, this.key, workerId);
    logger.debug({ workerId, key: this.key }, 'Semaphore released');
  }

  async count(): Promise<number> {
    const redis = getRedisConnection();
    const now = Math.floor(Date.now() / 1000);
    const script = `
      local key = KEYS[1]
      local now = tonumber(ARGV[1])
      local ttl = tonumber(ARGV[2])
      redis.call('ZREMRANGEBYSCORE', key, '-inf', now - ttl)
      return redis.call('ZCARD', key)
    `;
    return (await redis.eval(script, 1, this.key, now, this.ttlSeconds)) as number;
  }
}
