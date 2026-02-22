import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Pipeline, type PipelineEvent } from '../../src/worker/pipeline.js';
import type { BrainsJob, ProjectConfig } from '../../src/shared/types.js';

vi.mock('../../src/worker/claude-runner.js', () => ({
  runClaude: vi.fn(),
}));
vi.mock('../../src/worker/session-manager.js', () => {
  return {
    SessionManager: class {
      saveCheckpoint = vi.fn();
      loadCheckpoint = vi.fn().mockResolvedValue(null);
      clearCheckpoint = vi.fn();
      savePendingQuestion = vi.fn();
    },
  };
});
vi.mock('../../src/worker/semaphore.js', () => {
  return {
    Semaphore: class {
      acquire = vi.fn().mockResolvedValue(true);
      release = vi.fn();
      count = vi.fn().mockResolvedValue(0);
    },
  };
});

describe('Pipeline', () => {
  const mockJob: BrainsJob = {
    taskId: '42',
    projectName: 'webapp',
    title: 'Add dark mode',
    description: 'Add dark mode support',
    taskType: 'feature',
    priority: 'medium',
    sessionId: 'brains-webapp-42',
    currentPhase: 'brainstorm',
    branchName: 'brains/feature/add-dark-mode',
    prUrl: null,
    attempts: 0,
    createdAt: new Date().toISOString(),
    metadata: { issueUrl: '', projectItemId: '' },
  };

  const mockProject: ProjectConfig = {
    repo: 'github.com/test/webapp',
    localPath: '/tmp/webapp',
    defaultBranch: 'main',
    priority: 'medium',
    github: { owner: 'test', repo: 'webapp', projectId: 'PVT_xxx', taskLabel: 'brains:task' },
    conventions: { techStack: 'TypeScript', branchNaming: 'brains/{task-type}/{short-description}' },
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('builds correct prompt for first phase', () => {
    const pipeline = new Pipeline(mockJob, mockProject, 5);
    const prompt = pipeline.buildPrompt('brainstorm');
    expect(prompt).toContain('/superpowers:brainstorming');
    expect(prompt).toContain('Add dark mode');
    expect(prompt).toContain('TypeScript');
  });

  it('builds correct prompt for subsequent phases', () => {
    const pipeline = new Pipeline(mockJob, mockProject, 5);
    const prompt = pipeline.buildPrompt('planning');
    expect(prompt).toContain('/superpowers:writing-plans');
    expect(prompt).not.toContain(mockJob.description);
  });

  it('determines next phase correctly', () => {
    const pipeline = new Pipeline(mockJob, mockProject, 5);
    expect(pipeline.getNextPhase('brainstorm')).toBe('planning');
    expect(pipeline.getNextPhase('planning')).toBe('executing');
    expect(pipeline.getNextPhase('executing')).toBe('code_review');
    expect(pipeline.getNextPhase('code_review')).toBe('finishing');
    expect(pipeline.getNextPhase('finishing')).toBeNull();
  });
});
