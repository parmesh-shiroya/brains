import { describe, it, expect, vi } from 'vitest';
import { getQueueName, getJobPriority } from '../../src/shared/queue.js';

describe('queue helpers', () => {
  it('generates queue name from project name', () => {
    expect(getQueueName('webapp')).toBe('brains:webapp');
    expect(getQueueName('api')).toBe('brains:api');
  });

  it('maps priority to numeric value', () => {
    expect(getJobPriority('critical')).toBe(1);
    expect(getJobPriority('high')).toBe(2);
    expect(getJobPriority('medium')).toBe(3);
    expect(getJobPriority('low')).toBe(4);
  });
});
