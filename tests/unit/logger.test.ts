import { describe, it, expect } from 'vitest';
import { createLogger } from '../../src/shared/logger.js';

describe('logger', () => {
  it('creates a logger with default level', () => {
    const logger = createLogger('test');
    expect(logger).toBeDefined();
    expect(logger.info).toBeTypeOf('function');
    expect(logger.error).toBeTypeOf('function');
    expect(logger.warn).toBeTypeOf('function');
    expect(logger.debug).toBeTypeOf('function');
  });

  it('creates a child logger with context', () => {
    const logger = createLogger('test');
    const child = logger.child({ taskId: '42', project: 'webapp' });
    expect(child).toBeDefined();
    expect(child.info).toBeTypeOf('function');
  });
});
