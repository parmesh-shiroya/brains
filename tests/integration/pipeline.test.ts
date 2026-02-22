import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Pipeline, type PipelineEvent } from '../../src/worker/pipeline.js';
import type { BrainsJob, ProjectConfig } from '../../src/shared/types.js';

vi.mock('../../src/worker/claude-runner.js', () => ({
  runClaude: vi.fn().mockImplementation(async (options: any) => {
    if (options.prompt.includes('brainstorming')) {
      return { parsed: { output: 'Design complete', needsInput: false, completed: true }, exitCode: 0, rawOutput: 'Design complete' };
    }
    if (options.prompt.includes('writing-plans')) {
      return { parsed: { output: 'Plan written', needsInput: false, completed: true }, exitCode: 0, rawOutput: 'Plan written' };
    }
    if (options.prompt.includes('executing-plans')) {
      return { parsed: { output: 'Code written', needsInput: false, completed: true }, exitCode: 0, rawOutput: 'Code written' };
    }
    if (options.prompt.includes('requesting-code-review')) {
      return { parsed: { output: 'Review passed', needsInput: false, completed: true }, exitCode: 0, rawOutput: 'Review passed' };
    }
    if (options.prompt.includes('finishing')) {
      return { parsed: { output: 'PR created', needsInput: false, completed: true }, exitCode: 0, rawOutput: 'PR created' };
    }
    return { parsed: { output: 'Unknown', needsInput: false, completed: true }, exitCode: 0, rawOutput: 'Unknown' };
  }),
}));

vi.mock('../../src/worker/semaphore.js', () => {
  class MockSemaphore {
    acquire = vi.fn().mockResolvedValue(true);
    release = vi.fn();
  }
  return { Semaphore: MockSemaphore };
});

vi.mock('../../src/worker/session-manager.js', () => {
  class MockSessionManager {
    saveCheckpoint = vi.fn();
    loadCheckpoint = vi.fn().mockResolvedValue(null);
    clearCheckpoint = vi.fn();
    savePendingQuestion = vi.fn();
  }
  return { SessionManager: MockSessionManager };
});

describe('Pipeline integration', () => {
  const mockJob: BrainsJob = {
    taskId: '42', projectName: 'webapp', title: 'Add dark mode', description: 'Add dark mode support',
    taskType: 'feature', priority: 'medium', sessionId: 'brains-webapp-42', currentPhase: 'brainstorm',
    branchName: 'brains/feature/add-dark-mode', prUrl: null, attempts: 0, createdAt: new Date().toISOString(),
    metadata: { issueUrl: '', projectItemId: '' },
  };

  const mockProject: ProjectConfig = {
    repo: 'github.com/test/webapp', localPath: '/tmp/webapp', defaultBranch: 'main', priority: 'medium',
    github: { owner: 'test', repo: 'webapp', projectId: 'PVT_xxx', taskLabel: 'brains:task' },
    conventions: { techStack: 'TypeScript', branchNaming: 'brains/{task-type}/{short-description}' },
  };

  beforeEach(() => { vi.clearAllMocks(); });

  it('runs all 5 phases to completion', async () => {
    const events: PipelineEvent[] = [];
    const pipeline = new Pipeline(mockJob, mockProject, 5, async (event) => { events.push(event); });
    const result = await pipeline.run();
    expect(result.success).toBe(true);
    expect(result.needsInput).toBe(false);
    const phaseStarts = events.filter((e) => e.type === 'phase_start');
    const phaseCompletes = events.filter((e) => e.type === 'phase_complete');
    expect(phaseStarts).toHaveLength(5);
    expect(phaseCompletes).toHaveLength(5);
    const startPhases = phaseStarts.map((e) => (e as any).phase);
    expect(startPhases).toEqual(['brainstorm', 'planning', 'executing', 'code_review', 'finishing']);
  });

  it('pauses when Claude needs input', async () => {
    const { runClaude } = await import('../../src/worker/claude-runner.js');
    vi.mocked(runClaude).mockImplementationOnce(async () => ({
      parsed: { output: '', needsInput: true, question: 'REST or GraphQL?', completed: false }, exitCode: 0, rawOutput: '',
    }));
    const events: PipelineEvent[] = [];
    const pipeline = new Pipeline(mockJob, mockProject, 5, async (event) => { events.push(event); });
    const result = await pipeline.run();
    expect(result.success).toBe(false);
    expect(result.needsInput).toBe(true);
    expect(result.question).toBe('REST or GraphQL?');
  });

  it('reports errors when Claude fails', async () => {
    const { runClaude } = await import('../../src/worker/claude-runner.js');
    vi.mocked(runClaude).mockImplementationOnce(async () => ({
      parsed: { output: '', needsInput: false, completed: false, error: 'Permission denied' }, exitCode: 1, rawOutput: '',
    }));
    const events: PipelineEvent[] = [];
    const pipeline = new Pipeline(mockJob, mockProject, 5, async (event) => { events.push(event); });
    const result = await pipeline.run();
    expect(result.success).toBe(false);
    expect(result.error).toBe('Permission denied');
  });
});
