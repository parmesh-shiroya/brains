import { parseIssueBody, buildSessionId, buildBranchName, type GhIssue } from '../shared/github.js';
import { enqueueTask } from '../shared/queue.js';
import { createLogger } from '../shared/logger.js';
import type { BrainsJob, ProjectConfig } from '../shared/types.js';

const logger = createLogger('enqueuer');

export function createJobFromIssue(projectName: string, project: ProjectConfig, issue: GhIssue): BrainsJob {
  const parsed = parseIssueBody(issue.body);
  const { owner, repo } = project.github;

  return {
    taskId: String(issue.number),
    projectName,
    title: issue.title,
    description: parsed.description,
    taskType: parsed.taskType,
    priority: parsed.priority || project.priority,
    sessionId: buildSessionId(projectName, String(issue.number)),
    currentPhase: 'brainstorm',
    branchName: buildBranchName(project.conventions.branchNaming, parsed.taskType, issue.title),
    prUrl: null,
    attempts: 0,
    createdAt: new Date().toISOString(),
    metadata: {
      issueUrl: `https://github.com/${owner}/${repo}/issues/${issue.number}`,
      projectItemId: '',
    },
  };
}

export async function enqueueIssue(projectName: string, project: ProjectConfig, issue: GhIssue): Promise<string> {
  const job = createJobFromIssue(projectName, project, issue);
  logger.info({ taskId: job.taskId, project: projectName, type: job.taskType, priority: job.priority }, 'Enqueuing task');
  const jobId = await enqueueTask(projectName, job);
  return jobId;
}
