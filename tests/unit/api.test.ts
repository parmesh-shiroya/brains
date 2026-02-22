import { describe, it, expect } from 'vitest';
import { buildHealthResponse } from '../../src/orchestrator/api.js';

describe('api', () => {
  it('builds health response', () => {
    const health = buildHealthResponse({
      redisConnected: true,
      activeWorkers: 3,
      maxWorkers: 5,
      queues: {
        webapp: { active: 1, waiting: 2, failed: 0 },
        api: { active: 1, waiting: 0, failed: 0 },
      },
      uptime: 3600,
    });
    expect(health.status).toBe('healthy');
    expect(health.redis).toBe('connected');
    expect(health.activeWorkers).toBe(3);
    expect(health.queues.webapp.active).toBe(1);
  });

  it('reports unhealthy when redis disconnected', () => {
    const health = buildHealthResponse({
      redisConnected: false,
      activeWorkers: 0,
      maxWorkers: 5,
      queues: {},
      uptime: 100,
    });
    expect(health.status).toBe('unhealthy');
    expect(health.redis).toBe('disconnected');
  });
});
