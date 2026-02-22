import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockRedis = {
  eval: vi.fn(),
};

vi.mock('../../src/shared/redis.js', () => ({
  getRedisConnection: () => mockRedis,
}));

import { Semaphore } from '../../src/worker/semaphore.js';

describe('Semaphore', () => {
  let sem: Semaphore;

  beforeEach(() => {
    vi.clearAllMocks();
    sem = new Semaphore('test-sem', 3, 60);
  });

  it('acquires slot when under limit', async () => {
    mockRedis.eval.mockResolvedValue(1);
    const acquired = await sem.acquire('worker-1');
    expect(acquired).toBe(true);
  });

  it('fails to acquire when at limit', async () => {
    mockRedis.eval.mockResolvedValue(0);
    const acquired = await sem.acquire('worker-1');
    expect(acquired).toBe(false);
  });

  it('releases slot', async () => {
    mockRedis.eval.mockResolvedValue(1);
    await sem.release('worker-1');
    expect(mockRedis.eval).toHaveBeenCalled();
  });

  it('reports current count', async () => {
    mockRedis.eval.mockResolvedValue(3);
    const count = await sem.count();
    expect(count).toBe(3);
  });
});
