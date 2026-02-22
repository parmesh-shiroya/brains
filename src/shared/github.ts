import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createLogger } from './logger.js';
import type { TaskType, Priority } from './types.js';

const execFileAsync = promisify(execFile);
const logger = createLogger('github');

export interface GhExecResult {
  stdout: string;
  stderr: string;
}

export async function gh(args: string[], options?: { cwd?: string }): Promise<GhExecResult> {
  const maxRetries = 5;
  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const result = await execFileAsync('gh', args, {
        cwd: options?.cwd,
        timeout: 30_000,
        maxBuffer: 10 * 1024 * 1024,
      });
      return { stdout: result.stdout, stderr: result.stderr || '' };
    } catch (err) {
      lastError = err as Error;
      const message = (err as Error).message || '';
      if (message.includes('rate limit') || message.includes('ETIMEDOUT') || message.includes('ECONNRESET')) {
        const delay = Math.pow(2, attempt) * 1000;
        logger.warn({ attempt, delay, error: message }, 'gh CLI retrying');
        await new Promise((r) => setTimeout(r, delay));
        continue;
      }
      throw err;
    }
  }
  throw lastError;
}

export async function ghJson<T>(args: string[], options?: { cwd?: string }): Promise<T> {
  const result = await gh(args, options);
  return JSON.parse(result.stdout) as T;
}

export interface ParsedIssueBody {
  taskType: TaskType;
  priority: Priority;
  description: string;
}

export function parseIssueBody(body: string): ParsedIssueBody {
  const taskTypeMatch = body.match(/### Task Type\s*\n\s*(\w+)/i);
  const priorityMatch = body.match(/### Priority\s*\n\s*(\w+)/i);
  const descriptionMatch = body.match(/### Description\s*\n\s*([\s\S]*?)(?=###|$)/i);

  const validTaskTypes: TaskType[] = ['feature', 'bugfix', 'research', 'refactor'];
  const validPriorities: Priority[] = ['critical', 'high', 'medium', 'low'];

  const rawType = taskTypeMatch?.[1]?.toLowerCase();
  const rawPriority = priorityMatch?.[1]?.toLowerCase();

  return {
    taskType: validTaskTypes.includes(rawType as TaskType) ? (rawType as TaskType) : 'feature',
    priority: validPriorities.includes(rawPriority as Priority) ? (rawPriority as Priority) : 'medium',
    description: descriptionMatch?.[1]?.trim() || body.trim(),
  };
}

export function buildSessionId(project: string, taskId: string): string {
  return `brains-${project}-${taskId}`;
}

export function buildBranchName(pattern: string, taskType: string, title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');

  const result = pattern
    .replace('{task-type}', taskType)
    .replace('{short-description}', slug);

  return result.length > 60 ? result.slice(0, 60).replace(/-$/, '') : result;
}

export interface GhIssue {
  number: number;
  title: string;
  body: string;
  labels: { name: string }[];
}

export async function listIssues(owner: string, repo: string, label: string): Promise<GhIssue[]> {
  return ghJson<GhIssue[]>([
    'issue', 'list',
    '--repo', `${owner}/${repo}`,
    '--label', label,
    '--json', 'number,title,body,labels',
    '--state', 'open',
    '--limit', '100',
  ]);
}

export async function addLabel(owner: string, repo: string, issueNumber: number, label: string): Promise<void> {
  await gh(['issue', 'edit', String(issueNumber), '--repo', `${owner}/${repo}`, '--add-label', label]);
}

export async function commentOnIssue(owner: string, repo: string, issueNumber: number, body: string): Promise<void> {
  await gh(['issue', 'comment', String(issueNumber), '--repo', `${owner}/${repo}`, '--body', body]);
}

export interface GhComment {
  author: { login: string };
  body: string;
  createdAt: string;
}

export async function listComments(owner: string, repo: string, issueNumber: number): Promise<GhComment[]> {
  return ghJson<GhComment[]>([
    'issue', 'view', String(issueNumber),
    '--repo', `${owner}/${repo}`,
    '--json', 'comments',
  ]).then((result: any) => result.comments || []);
}

export async function addProjectItem(owner: string, projectId: string, issueUrl: string): Promise<string> {
  const result = await gh([
    'project', 'item-add', projectId,
    '--owner', owner,
    '--url', issueUrl,
    '--format', 'json',
  ]);
  const parsed = JSON.parse(result.stdout);
  return parsed.id;
}

export async function updateProjectItemStatus(
  owner: string,
  projectId: string,
  itemId: string,
  fieldId: string,
  optionId: string
): Promise<void> {
  await gh([
    'project', 'item-edit',
    '--project-id', projectId,
    '--id', itemId,
    '--field-id', fieldId,
    '--single-select-option-id', optionId,
  ]);
}
