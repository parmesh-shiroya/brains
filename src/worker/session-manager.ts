import { getRedisConnection } from '../shared/redis.js';
import { createLogger } from '../shared/logger.js';
import type { Phase } from '../shared/types.js';

const logger = createLogger('session-manager');
const CHECKPOINT_KEY = 'brains:checkpoints';
const INPUT_KEY = 'brains:pending-input';

export class SessionManager {
  async saveCheckpoint(sessionId: string, phase: Phase): Promise<void> {
    const redis = getRedisConnection();
    await redis.hset(CHECKPOINT_KEY, sessionId, phase);
    logger.info({ sessionId, phase }, 'Checkpoint saved');
  }

  async loadCheckpoint(sessionId: string): Promise<Phase | null> {
    const redis = getRedisConnection();
    const phase = await redis.hget(CHECKPOINT_KEY, sessionId);
    return (phase as Phase) || null;
  }

  async clearCheckpoint(sessionId: string): Promise<void> {
    const redis = getRedisConnection();
    await redis.hdel(CHECKPOINT_KEY, sessionId);
    logger.info({ sessionId }, 'Checkpoint cleared');
  }

  async savePendingQuestion(sessionId: string, question: string): Promise<void> {
    const redis = getRedisConnection();
    await redis.hset(INPUT_KEY, sessionId, JSON.stringify({
      question,
      askedAt: new Date().toISOString(),
    }));
  }

  async getPendingQuestion(sessionId: string): Promise<{ question: string; askedAt: string } | null> {
    const redis = getRedisConnection();
    const data = await redis.hget(INPUT_KEY, sessionId);
    return data ? JSON.parse(data) : null;
  }

  async clearPendingQuestion(sessionId: string): Promise<void> {
    const redis = getRedisConnection();
    await redis.hdel(INPUT_KEY, sessionId);
  }
}
