import { describe, it, expect } from 'vitest';
import { findHumanReply } from '../../src/orchestrator/input-handler.js';

describe('input-handler', () => {
  it('finds a human reply after bot question', () => {
    const comments = [
      { author: { login: 'brains-bot' }, body: 'Question?', createdAt: '2026-02-23T10:00:00Z' },
      { author: { login: 'parmesh' }, body: 'Use REST', createdAt: '2026-02-23T10:05:00Z' },
    ];
    const reply = findHumanReply(comments, 'brains-bot', '2026-02-23T10:00:00Z');
    expect(reply).toBe('Use REST');
  });

  it('returns null when no human reply yet', () => {
    const comments = [
      { author: { login: 'brains-bot' }, body: 'Question?', createdAt: '2026-02-23T10:00:00Z' },
    ];
    const reply = findHumanReply(comments, 'brains-bot', '2026-02-23T10:00:00Z');
    expect(reply).toBeNull();
  });

  it('ignores bot replies', () => {
    const comments = [
      { author: { login: 'brains-bot' }, body: 'Question?', createdAt: '2026-02-23T10:00:00Z' },
      { author: { login: 'brains-bot' }, body: 'Reminder', createdAt: '2026-02-23T10:30:00Z' },
    ];
    const reply = findHumanReply(comments, 'brains-bot', '2026-02-23T10:00:00Z');
    expect(reply).toBeNull();
  });

  it('ignores replies before the question', () => {
    const comments = [
      { author: { login: 'parmesh' }, body: 'Old comment', createdAt: '2026-02-23T09:00:00Z' },
      { author: { login: 'brains-bot' }, body: 'Question?', createdAt: '2026-02-23T10:00:00Z' },
    ];
    const reply = findHumanReply(comments, 'brains-bot', '2026-02-23T10:00:00Z');
    expect(reply).toBeNull();
  });
});
