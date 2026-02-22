import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../src/shared/github.js', () => ({
  listIssues: vi.fn(),
  addLabel: vi.fn(),
}));

import { filterNewIssues } from '../../src/orchestrator/poller.js';

describe('poller', () => {
  it('filters out issues with processing label', () => {
    const issues = [
      { number: 1, title: 'Task 1', body: '', labels: [{ name: 'brains:task' }] },
      { number: 2, title: 'Task 2', body: '', labels: [{ name: 'brains:task' }, { name: 'brains:processing' }] },
      { number: 3, title: 'Task 3', body: '', labels: [{ name: 'brains:task' }] },
    ];
    const filtered = filterNewIssues(issues, 'brains:processing');
    expect(filtered).toHaveLength(2);
    expect(filtered.map(i => i.number)).toEqual([1, 3]);
  });

  it('returns empty array when no new issues', () => {
    const issues = [
      { number: 1, title: 'Task 1', body: '', labels: [{ name: 'brains:task' }, { name: 'brains:processing' }] },
    ];
    const filtered = filterNewIssues(issues, 'brains:processing');
    expect(filtered).toHaveLength(0);
  });

  it('handles empty issue list', () => {
    const filtered = filterNewIssues([], 'brains:processing');
    expect(filtered).toHaveLength(0);
  });
});
