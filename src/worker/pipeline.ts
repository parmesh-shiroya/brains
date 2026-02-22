import { PHASES, PHASE_ORDER } from '../shared/constants.js';
import { createLogger } from '../shared/logger.js';
import { runClaude } from './claude-runner.js';
import { SessionManager } from './session-manager.js';
import { Semaphore } from './semaphore.js';
import type { BrainsJob, ProjectConfig, Phase, PhaseResult } from '../shared/types.js';

const logger = createLogger('pipeline');

export type PipelineEvent =
  | { type: 'phase_start'; phase: Phase }
  | { type: 'phase_complete'; phase: Phase }
  | { type: 'needs_input'; phase: Phase; question: string }
  | { type: 'error'; phase: Phase; error: string }
  | { type: 'complete'; prUrl?: string }
  | { type: 'retry'; phase: Phase; attempt: number };

export type PipelineEvents = (event: PipelineEvent) => void | Promise<void>;

export class Pipeline {
  private job: BrainsJob;
  private project: ProjectConfig;
  private sessionManager: SessionManager;
  private semaphore: Semaphore;
  private onEvent?: PipelineEvents;

  constructor(job: BrainsJob, project: ProjectConfig, maxConcurrent: number, onEvent?: PipelineEvents) {
    this.job = job;
    this.project = project;
    this.sessionManager = new SessionManager();
    this.semaphore = new Semaphore('global', maxConcurrent);
    this.onEvent = onEvent;
  }

  buildPrompt(phase: Phase): string {
    const phaseConfig = PHASES[phase];
    const skill = phaseConfig.skill;

    if (phaseConfig.isFirst) {
      const conventions = this.project.conventions;
      return [
        `/${skill} ${this.job.title}`,
        '',
        `## Task Description`,
        this.job.description,
        '',
        `## Project Conventions`,
        `Tech Stack: ${conventions.techStack}`,
        conventions.testFramework ? `Test Framework: ${conventions.testFramework}` : '',
        conventions.patterns ? `Patterns:\n${conventions.patterns}` : '',
      ].filter(Boolean).join('\n');
    }

    return `/${skill}`;
  }

  getNextPhase(current: Phase): Phase | null {
    const idx = PHASE_ORDER.indexOf(current);
    if (idx === -1 || idx === PHASE_ORDER.length - 1) return null;
    return PHASE_ORDER[idx + 1];
  }

  async run(): Promise<PhaseResult> {
    const checkpoint = await this.sessionManager.loadCheckpoint(this.job.sessionId);
    const startPhase = checkpoint || this.job.currentPhase;
    const startIdx = PHASE_ORDER.indexOf(startPhase);

    logger.info({
      taskId: this.job.taskId,
      startPhase,
      hasCheckpoint: !!checkpoint,
    }, 'Pipeline starting');

    const workerId = `worker-${this.job.sessionId}`;
    let acquired = false;
    const maxWait = 300_000;
    const pollInterval = 5_000;
    let waited = 0;

    while (!acquired && waited < maxWait) {
      acquired = await this.semaphore.acquire(workerId);
      if (!acquired) {
        logger.debug({ workerId, waited }, 'Waiting for concurrency slot');
        await new Promise((r) => setTimeout(r, pollInterval));
        waited += pollInterval;
      }
    }

    if (!acquired) {
      return { success: false, output: '', needsInput: false, error: 'Could not acquire concurrency slot' };
    }

    try {
      for (let i = startIdx; i < PHASE_ORDER.length; i++) {
        const phase = PHASE_ORDER[i];
        const prompt = this.buildPrompt(phase);
        const isResume = i > 0 || !!checkpoint;

        await this.onEvent?.({ type: 'phase_start', phase });
        await this.sessionManager.saveCheckpoint(this.job.sessionId, phase);

        logger.info({ taskId: this.job.taskId, phase, isResume }, 'Phase starting');

        const result = await runClaude({
          prompt,
          sessionId: this.job.sessionId,
          cwd: this.project.localPath,
          isResume,
        });

        if (result.parsed.error) {
          await this.onEvent?.({ type: 'error', phase, error: result.parsed.error });
          return { success: false, output: result.rawOutput, needsInput: false, error: result.parsed.error };
        }

        if (result.parsed.needsInput) {
          const question = result.parsed.question || 'Claude needs your input';
          await this.sessionManager.savePendingQuestion(this.job.sessionId, question);
          await this.onEvent?.({ type: 'needs_input', phase, question });
          return { success: false, output: result.rawOutput, needsInput: true, question };
        }

        await this.onEvent?.({ type: 'phase_complete', phase });
        logger.info({ taskId: this.job.taskId, phase }, 'Phase complete');
      }

      await this.sessionManager.clearCheckpoint(this.job.sessionId);
      await this.onEvent?.({ type: 'complete' });
      return { success: true, output: 'All phases completed', needsInput: false };

    } finally {
      await this.semaphore.release(workerId);
    }
  }
}
