import { describe, it, expect, vi } from 'vitest';
import { buildClaudeArgs } from '../../src/worker/claude-runner.js';

describe('claude-runner', () => {
  describe('buildClaudeArgs', () => {
    it('builds args for first phase (no resume)', () => {
      const args = buildClaudeArgs({
        prompt: '/superpowers:brainstorming Add dark mode',
        sessionId: 'brains-webapp-42',
        cwd: '/Users/test/webapp',
        isResume: false,
      });
      expect(args).toContain('-p');
      expect(args).toContain('/superpowers:brainstorming Add dark mode');
      expect(args).toContain('--session-id');
      expect(args).toContain('brains-webapp-42');
      expect(args).toContain('--output-format');
      expect(args).toContain('json');
      expect(args).not.toContain('--resume');
    });

    it('builds args for subsequent phase (with resume)', () => {
      const args = buildClaudeArgs({
        prompt: '/superpowers:writing-plans',
        sessionId: 'brains-webapp-42',
        cwd: '/Users/test/webapp',
        isResume: true,
      });
      expect(args).toContain('--resume');
      expect(args).toContain('--session-id');
    });

    it('includes allowed tools', () => {
      const args = buildClaudeArgs({
        prompt: 'test',
        sessionId: 'test-1',
        cwd: '/tmp',
        isResume: false,
      });
      expect(args.some(a => a.includes('Bash'))).toBe(true);
    });
  });
});
