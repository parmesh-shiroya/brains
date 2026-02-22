import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockRedis = {
  hset: vi.fn(),
  hget: vi.fn(),
  hgetall: vi.fn(),
  hdel: vi.fn(),
};

vi.mock('../../src/shared/redis.js', () => ({
  getRedisConnection: () => mockRedis,
}));

import { SessionManager } from '../../src/worker/session-manager.js';

describe('SessionManager', () => {
  let manager: SessionManager;

  beforeEach(() => {
    vi.clearAllMocks();
    manager = new SessionManager();
  });

  it('saves a checkpoint', async () => {
    mockRedis.hset.mockResolvedValue(1);
    await manager.saveCheckpoint('brains-webapp-42', 'planning');
    expect(mockRedis.hset).toHaveBeenCalledWith(
      'brains:checkpoints',
      'brains-webapp-42',
      'planning'
    );
  });

  it('loads a checkpoint', async () => {
    mockRedis.hget.mockResolvedValue('executing');
    const phase = await manager.loadCheckpoint('brains-webapp-42');
    expect(phase).toBe('executing');
  });

  it('returns null for missing checkpoint', async () => {
    mockRedis.hget.mockResolvedValue(null);
    const phase = await manager.loadCheckpoint('nonexistent');
    expect(phase).toBeNull();
  });

  it('clears a checkpoint', async () => {
    mockRedis.hdel.mockResolvedValue(1);
    await manager.clearCheckpoint('brains-webapp-42');
    expect(mockRedis.hdel).toHaveBeenCalledWith('brains:checkpoints', 'brains-webapp-42');
  });
});
