import { describe, it, expect } from 'vitest';
import { createJobFromIssue } from '../../src/orchestrator/enqueuer.js';
import type { ProjectConfig } from '../../src/shared/types.js';

describe('enqueuer', () => {
  const project: ProjectConfig = {
    repo: 'github.com/test/webapp',
    localPath: '/tmp/webapp',
    defaultBranch: 'main',
    priority: 'medium',
    github: { owner: 'test', repo: 'webapp', projectId: 'PVT_xxx', taskLabel: 'brains:task' },
    conventions: { techStack: 'TypeScript', branchNaming: 'brains/{task-type}/{short-description}' },
  };

  it('creates a BrainsJob from a GitHub issue', () => {
    const issue = {
      number: 42,
      title: 'Add dark mode',
      body: '### Task Type\n\nfeature\n\n### Priority\n\nhigh\n\n### Description\n\nAdd dark mode support',
      labels: [{ name: 'brains:task' }],
    };

    const job = createJobFromIssue('webapp', project, issue);
    expect(job.taskId).toBe('42');
    expect(job.projectName).toBe('webapp');
    expect(job.title).toBe('Add dark mode');
    expect(job.taskType).toBe('feature');
    expect(job.priority).toBe('high');
    expect(job.description).toBe('Add dark mode support');
    expect(job.sessionId).toBe('brains-webapp-42');
    expect(job.branchName).toBe('brains/feature/add-dark-mode');
    expect(job.currentPhase).toBe('brainstorm');
    expect(job.prUrl).toBeNull();
    expect(job.attempts).toBe(0);
  });

  it('uses project default priority when issue has none', () => {
    const issue = {
      number: 10,
      title: 'Fix something',
      body: 'Just fix it',
      labels: [{ name: 'brains:task' }],
    };
    const job = createJobFromIssue('webapp', project, issue);
    expect(job.priority).toBe('medium');
  });
});
