import { describe, it, expect, vi, beforeEach } from 'vitest';
import { parseIssueBody, buildSessionId, buildBranchName } from '../../src/shared/github.js';

describe('github helpers', () => {
  describe('parseIssueBody', () => {
    it('parses task type and priority from issue body', () => {
      const body = `### Task Type\n\nfeature\n\n### Priority\n\nhigh\n\n### Description\n\nAdd dark mode`;
      const result = parseIssueBody(body);
      expect(result.taskType).toBe('feature');
      expect(result.priority).toBe('high');
      expect(result.description).toBe('Add dark mode');
    });

    it('defaults to feature and medium when fields missing', () => {
      const body = 'Just a plain issue body without template fields';
      const result = parseIssueBody(body);
      expect(result.taskType).toBe('feature');
      expect(result.priority).toBe('medium');
      expect(result.description).toBe('Just a plain issue body without template fields');
    });

    it('handles various task type values', () => {
      const body = `### Task Type\n\nbugfix\n\n### Priority\n\ncritical\n\n### Description\n\nFix login`;
      const result = parseIssueBody(body);
      expect(result.taskType).toBe('bugfix');
      expect(result.priority).toBe('critical');
    });
  });

  describe('buildSessionId', () => {
    it('builds session id from project and task id', () => {
      expect(buildSessionId('webapp', '42')).toBe('brains-webapp-42');
    });
  });

  describe('buildBranchName', () => {
    it('builds branch name from pattern', () => {
      const result = buildBranchName('brains/{task-type}/{short-description}', 'feature', 'Add dark mode support');
      expect(result).toBe('brains/feature/add-dark-mode-support');
    });

    it('truncates long descriptions', () => {
      const result = buildBranchName('brains/{task-type}/{short-description}', 'bugfix', 'A very long description that should be truncated to keep branch names reasonable');
      expect(result.length).toBeLessThanOrEqual(60);
    });

    it('strips special characters', () => {
      const result = buildBranchName('brains/{task-type}/{short-description}', 'feature', "What's the deal with (brackets) & stuff?");
      expect(result).not.toMatch(/[^a-z0-9/-]/);
    });
  });
});
