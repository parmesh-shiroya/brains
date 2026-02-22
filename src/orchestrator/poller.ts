import { listIssues, addLabel, type GhIssue } from '../shared/github.js';
import { createLogger } from '../shared/logger.js';
import { DEFAULTS } from '../shared/constants.js';
import type { ProjectConfig } from '../shared/types.js';

const logger = createLogger('poller');

export function filterNewIssues(issues: GhIssue[], processingLabel: string): GhIssue[] {
  return issues.filter((issue) =>
    !issue.labels.some((l) => l.name === processingLabel)
  );
}

export class Poller {
  private projects: Record<string, ProjectConfig>;
  private intervalMs: number;
  private onNewIssue: (projectName: string, issue: GhIssue) => Promise<void>;
  private timer: ReturnType<typeof setInterval> | null = null;
  private isPolling = false;

  constructor(
    projects: Record<string, ProjectConfig>,
    intervalMs: number,
    onNewIssue: (projectName: string, issue: GhIssue) => Promise<void>
  ) {
    this.projects = projects;
    this.intervalMs = intervalMs;
    this.onNewIssue = onNewIssue;
  }

  start(): void {
    if (this.timer) return;
    logger.info({ intervalMs: this.intervalMs }, 'Poller started');
    this.poll();
    this.timer = setInterval(() => this.poll(), this.intervalMs);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
      logger.info('Poller stopped');
    }
  }

  private async poll(): Promise<void> {
    if (this.isPolling) return;
    this.isPolling = true;

    try {
      for (const [projectName, project] of Object.entries(this.projects)) {
        try {
          const { owner, repo, taskLabel } = project.github;
          const issues = await listIssues(owner, repo, taskLabel);
          const newIssues = filterNewIssues(issues, DEFAULTS.processingLabel);

          for (const issue of newIssues) {
            logger.info({ projectName, issueNumber: issue.number, title: issue.title }, 'New issue found');
            try {
              await addLabel(owner, repo, issue.number, DEFAULTS.processingLabel);
              await this.onNewIssue(projectName, issue);
            } catch (err) {
              logger.error({ projectName, issueNumber: issue.number, err }, 'Failed to process new issue');
            }
          }
        } catch (err) {
          logger.error({ projectName, err }, 'Failed to poll project');
        }
      }
    } finally {
      this.isPolling = false;
    }
  }
}
