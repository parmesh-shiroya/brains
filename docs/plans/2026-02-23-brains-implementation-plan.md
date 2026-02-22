# Brains AI Task Orchestrator — Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Build an automated AI work system that queues development tasks per-project, runs them through Claude Code sessions with superpowers workflow, and delivers pull requests.

**Architecture:** Two-process system (orchestrator + worker pool) connected via Redis/BullMQ. Orchestrator polls GitHub Issues, manages queues, serves CLI API. Worker pool consumes jobs, spawns Claude CLI sessions through a 5-phase pipeline (brainstorm → plan → execute → review → finish).

**Tech Stack:** TypeScript, Node.js, BullMQ, Redis, Fastify, Pino, Commander.js, Zod, gh CLI, claude CLI

---

## Task 1: Project Scaffolding

**Files:**
- Create: `package.json`
- Create: `tsconfig.json`
- Create: `.gitignore`
- Create: `.env.example`

**Step 1: Initialize package.json**

```bash
npm init -y
```

Then update `package.json`:

```json
{
  "name": "brains",
  "version": "1.0.0",
  "description": "AI Task Orchestrator — automated development via Claude Code",
  "type": "module",
  "bin": {
    "brains": "./dist/cli/index.js"
  },
  "scripts": {
    "build": "tsc",
    "dev:orchestrator": "tsx src/orchestrator/index.ts",
    "dev:worker": "tsx src/worker/index.ts",
    "test": "vitest run",
    "test:watch": "vitest",
    "lint": "eslint src/",
    "typecheck": "tsc --noEmit"
  },
  "engines": {
    "node": ">=20.0.0"
  }
}
```

**Step 2: Install dependencies**

```bash
npm install bullmq ioredis fastify pino pino-pretty commander js-yaml zod open @bull-board/api @bull-board/fastify
npm install -D typescript tsx vitest @types/node @types/js-yaml eslint
```

**Step 3: Create tsconfig.json**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "Node16",
    "moduleResolution": "Node16",
    "outDir": "dist",
    "rootDir": "src",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true,
    "resolveJsonModule": true,
    "declaration": true,
    "declarationMap": true,
    "sourceMap": true
  },
  "include": ["src/**/*"],
  "exclude": ["node_modules", "dist", "tests"]
}
```

**Step 4: Create .gitignore**

```
node_modules/
dist/
*.log
.env
```

**Step 5: Create .env.example**

```
REDIS_URL=redis://localhost:6379
BULL_BOARD_PORT=7420
CLI_PORT=7421
LOG_LEVEL=info
```

**Step 6: Create directory structure**

```bash
mkdir -p src/{orchestrator,worker,shared,cli/commands} tests/{unit,integration} scripts
```

**Step 7: Verify TypeScript compiles**

```bash
npx tsc --noEmit
```
Expected: No errors (empty project)

**Step 8: Commit**

```bash
git add -A
git commit -m "chore: initialize project with TypeScript, BullMQ, Fastify dependencies"
```

---

## Task 2: Shared Types and Constants

**Files:**
- Create: `src/shared/types.ts`
- Create: `src/shared/constants.ts`
- Test: `tests/unit/constants.test.ts`

**Step 1: Write the failing test**

```typescript
// tests/unit/constants.test.ts
import { describe, it, expect } from 'vitest';
import { PHASES, PHASE_ORDER, BOARD_STATUSES, PRIORITY_MAP, Phase, BoardStatus } from '../../src/shared/constants.js';

describe('constants', () => {
  it('defines all 5 phases in order', () => {
    expect(PHASE_ORDER).toEqual(['brainstorm', 'planning', 'executing', 'code_review', 'finishing']);
  });

  it('maps each phase to a superpowers skill', () => {
    expect(PHASES.brainstorm.skill).toBe('superpowers:brainstorming');
    expect(PHASES.planning.skill).toBe('superpowers:writing-plans');
    expect(PHASES.executing.skill).toBe('superpowers:executing-plans');
    expect(PHASES.code_review.skill).toBe('superpowers:requesting-code-review');
    expect(PHASES.finishing.skill).toBe('superpowers:finishing-a-development-branch');
  });

  it('maps each phase to a board status', () => {
    expect(PHASES.brainstorm.boardStatus).toBe('Brainstorming');
    expect(PHASES.planning.boardStatus).toBe('Planning');
    expect(PHASES.executing.boardStatus).toBe('Executing');
    expect(PHASES.code_review.boardStatus).toBe('Code Review');
    expect(PHASES.finishing.boardStatus).toBe('PR Ready');
  });

  it('maps priority strings to numeric values', () => {
    expect(PRIORITY_MAP.critical).toBe(1);
    expect(PRIORITY_MAP.high).toBe(2);
    expect(PRIORITY_MAP.medium).toBe(3);
    expect(PRIORITY_MAP.low).toBe(4);
  });

  it('defines all board statuses', () => {
    expect(BOARD_STATUSES).toContain('Backlog');
    expect(BOARD_STATUSES).toContain('Awaiting Input');
    expect(BOARD_STATUSES).toContain('Done');
  });
});
```

**Step 2: Run test to verify it fails**

Run: `npx vitest run tests/unit/constants.test.ts`
Expected: FAIL — module not found

**Step 3: Write types.ts**

```typescript
// src/shared/types.ts
export type TaskType = 'feature' | 'bugfix' | 'research' | 'refactor';
export type Priority = 'critical' | 'high' | 'medium' | 'low';
export type Phase = 'brainstorm' | 'planning' | 'executing' | 'code_review' | 'finishing';
export type BoardStatus = 'Backlog' | 'Brainstorming' | 'Awaiting Input' | 'Planning' | 'Executing' | 'Code Review' | 'PR Ready' | 'Done';

export interface ProjectGithub {
  owner: string;
  repo: string;
  projectId: string;
  taskLabel: string;
}

export interface ProjectConventions {
  techStack: string;
  testFramework?: string;
  patterns?: string;
  branchNaming: string;
}

export interface ProjectConfig {
  repo: string;
  localPath: string;
  defaultBranch: string;
  priority: Priority;
  github: ProjectGithub;
  conventions: ProjectConventions;
}

export interface GlobalConfig {
  maxConcurrentSessions: number;
  githubPollInterval: number;
  retryAttempts: number;
  retryBackoff: 'exponential' | 'linear';
  bullBoardPort: number;
  cliPort: number;
}

export interface BrainsConfig {
  global: GlobalConfig;
  projects: Record<string, ProjectConfig>;
}

export interface BrainsJob {
  taskId: string;
  projectName: string;
  title: string;
  description: string;
  taskType: TaskType;
  priority: Priority;
  sessionId: string;
  currentPhase: Phase;
  branchName: string;
  prUrl: string | null;
  attempts: number;
  createdAt: string;
  metadata: {
    issueUrl: string;
    projectItemId: string;
  };
}

export interface PhaseResult {
  success: boolean;
  output: string;
  needsInput: boolean;
  question?: string;
  error?: string;
}
```

**Step 4: Write constants.ts**

```typescript
// src/shared/constants.ts
import type { Phase, BoardStatus, Priority } from './types.js';

export type { Phase, BoardStatus };

interface PhaseConfig {
  skill: string;
  boardStatus: BoardStatus;
  isFirst: boolean;
}

export const PHASES: Record<Phase, PhaseConfig> = {
  brainstorm: {
    skill: 'superpowers:brainstorming',
    boardStatus: 'Brainstorming',
    isFirst: true,
  },
  planning: {
    skill: 'superpowers:writing-plans',
    boardStatus: 'Planning',
    isFirst: false,
  },
  executing: {
    skill: 'superpowers:executing-plans',
    boardStatus: 'Executing',
    isFirst: false,
  },
  code_review: {
    skill: 'superpowers:requesting-code-review',
    boardStatus: 'Code Review',
    isFirst: false,
  },
  finishing: {
    skill: 'superpowers:finishing-a-development-branch',
    boardStatus: 'PR Ready',
    isFirst: false,
  },
};

export const PHASE_ORDER: Phase[] = ['brainstorm', 'planning', 'executing', 'code_review', 'finishing'];

export const BOARD_STATUSES: BoardStatus[] = [
  'Backlog', 'Brainstorming', 'Awaiting Input', 'Planning',
  'Executing', 'Code Review', 'PR Ready', 'Done',
];

export const PRIORITY_MAP: Record<Priority, number> = {
  critical: 1,
  high: 2,
  medium: 3,
  low: 4,
};

export const DEFAULTS = {
  maxConcurrentSessions: 5,
  githubPollInterval: 30,
  retryAttempts: 3,
  retryBackoff: 'exponential' as const,
  bullBoardPort: 7420,
  cliPort: 7421,
  sessionTimeout: 600_000, // 10 minutes
  stalenessReminder: 86_400_000, // 24 hours
  stalenessExpiry: 259_200_000, // 72 hours
  taskLabel: 'brains:task',
  processingLabel: 'brains:processing',
};
```

**Step 5: Run test to verify it passes**

Run: `npx vitest run tests/unit/constants.test.ts`
Expected: PASS

**Step 6: Commit**

```bash
git add src/shared/types.ts src/shared/constants.ts tests/unit/constants.test.ts
git commit -m "feat: add shared types and constants for phases, priorities, board statuses"
```

---

## Task 3: Config Loader with Zod Validation

**Files:**
- Create: `src/shared/config.ts`
- Test: `tests/unit/config.test.ts`

**Step 1: Write the failing test**

```typescript
// tests/unit/config.test.ts
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { loadConfig, validateConfig } from '../../src/shared/config.js';
import { writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

describe('config', () => {
  const testDir = join(tmpdir(), 'brains-test-config');
  const configPath = join(testDir, 'config.yml');

  const validConfig = `
global:
  maxConcurrentSessions: 5
  githubPollInterval: 30
  retryAttempts: 3
  retryBackoff: exponential
  bullBoardPort: 7420
  cliPort: 7421

projects:
  webapp:
    repo: "github.com/test/webapp"
    localPath: "/tmp/webapp"
    defaultBranch: "main"
    priority: "medium"
    github:
      owner: "test"
      repo: "webapp"
      projectId: "PVT_xxx"
      taskLabel: "brains:task"
    conventions:
      techStack: "TypeScript"
      branchNaming: "brains/{task-type}/{short-description}"
`;

  beforeEach(() => {
    mkdirSync(testDir, { recursive: true });
  });

  afterEach(() => {
    rmSync(testDir, { recursive: true, force: true });
  });

  it('loads and validates a valid config file', () => {
    writeFileSync(configPath, validConfig);
    const config = loadConfig(configPath);
    expect(config.global.maxConcurrentSessions).toBe(5);
    expect(config.projects.webapp.github.owner).toBe('test');
  });

  it('throws on missing config file', () => {
    expect(() => loadConfig('/nonexistent/config.yml')).toThrow('Config file not found');
  });

  it('throws on invalid YAML', () => {
    writeFileSync(configPath, 'invalid: yaml: content: [');
    expect(() => loadConfig(configPath)).toThrow();
  });

  it('throws on missing required fields', () => {
    writeFileSync(configPath, 'global:\n  maxConcurrentSessions: 5\n');
    expect(() => loadConfig(configPath)).toThrow();
  });

  it('throws on invalid priority value', () => {
    const bad = validConfig.replace('priority: "medium"', 'priority: "urgent"');
    writeFileSync(configPath, bad);
    expect(() => loadConfig(configPath)).toThrow();
  });

  it('validates maxConcurrentSessions is positive', () => {
    const bad = validConfig.replace('maxConcurrentSessions: 5', 'maxConcurrentSessions: 0');
    writeFileSync(configPath, bad);
    expect(() => loadConfig(configPath)).toThrow();
  });
});
```

**Step 2: Run test to verify it fails**

Run: `npx vitest run tests/unit/config.test.ts`
Expected: FAIL — module not found

**Step 3: Write minimal implementation**

```typescript
// src/shared/config.ts
import { readFileSync, existsSync } from 'node:fs';
import { z } from 'zod';
import yaml from 'js-yaml';
import type { BrainsConfig } from './types.js';

const projectGithubSchema = z.object({
  owner: z.string().min(1),
  repo: z.string().min(1),
  projectId: z.string().min(1),
  taskLabel: z.string().default('brains:task'),
});

const projectConventionsSchema = z.object({
  techStack: z.string().min(1),
  testFramework: z.string().optional(),
  patterns: z.string().optional(),
  branchNaming: z.string().default('brains/{task-type}/{short-description}'),
});

const projectConfigSchema = z.object({
  repo: z.string().min(1),
  localPath: z.string().min(1),
  defaultBranch: z.string().default('main'),
  priority: z.enum(['critical', 'high', 'medium', 'low']).default('medium'),
  github: projectGithubSchema,
  conventions: projectConventionsSchema,
});

const globalConfigSchema = z.object({
  maxConcurrentSessions: z.number().int().positive().default(5),
  githubPollInterval: z.number().int().positive().default(30),
  retryAttempts: z.number().int().positive().default(3),
  retryBackoff: z.enum(['exponential', 'linear']).default('exponential'),
  bullBoardPort: z.number().int().positive().default(7420),
  cliPort: z.number().int().positive().default(7421),
});

const brainsConfigSchema = z.object({
  global: globalConfigSchema,
  projects: z.record(z.string(), projectConfigSchema).refine(
    (projects) => Object.keys(projects).length > 0,
    { message: 'At least one project must be defined' }
  ),
});

export function validateConfig(raw: unknown): BrainsConfig {
  return brainsConfigSchema.parse(raw) as BrainsConfig;
}

export function loadConfig(path: string): BrainsConfig {
  if (!existsSync(path)) {
    throw new Error(`Config file not found: ${path}`);
  }
  const content = readFileSync(path, 'utf-8');
  const raw = yaml.load(content);
  return validateConfig(raw);
}

export function getDefaultConfigPath(): string {
  const home = process.env.HOME || process.env.USERPROFILE || '~';
  return `${home}/.brains/config.yml`;
}
```

**Step 4: Run test to verify it passes**

Run: `npx vitest run tests/unit/config.test.ts`
Expected: PASS

**Step 5: Commit**

```bash
git add src/shared/config.ts tests/unit/config.test.ts
git commit -m "feat: add config loader with zod validation for projects and global settings"
```

---

## Task 4: Redis Connection and Logger

**Files:**
- Create: `src/shared/redis.ts`
- Create: `src/shared/logger.ts`
- Test: `tests/unit/logger.test.ts`

**Step 1: Write the failing test**

```typescript
// tests/unit/logger.test.ts
import { describe, it, expect } from 'vitest';
import { createLogger } from '../../src/shared/logger.js';

describe('logger', () => {
  it('creates a logger with default level', () => {
    const logger = createLogger('test');
    expect(logger).toBeDefined();
    expect(logger.info).toBeTypeOf('function');
    expect(logger.error).toBeTypeOf('function');
    expect(logger.warn).toBeTypeOf('function');
    expect(logger.debug).toBeTypeOf('function');
  });

  it('creates a child logger with context', () => {
    const logger = createLogger('test');
    const child = logger.child({ taskId: '42', project: 'webapp' });
    expect(child).toBeDefined();
    expect(child.info).toBeTypeOf('function');
  });
});
```

**Step 2: Run test to verify it fails**

Run: `npx vitest run tests/unit/logger.test.ts`
Expected: FAIL — module not found

**Step 3: Write logger.ts**

```typescript
// src/shared/logger.ts
import pino from 'pino';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const LOG_DIR = join(process.env.HOME || '~', '.brains', 'logs');

export function createLogger(name: string, level?: string): pino.Logger {
  mkdirSync(LOG_DIR, { recursive: true });

  return pino({
    name,
    level: level || process.env.LOG_LEVEL || 'info',
    transport: {
      targets: [
        {
          target: 'pino/file',
          options: { destination: join(LOG_DIR, `${name}.log`), mkdir: true },
          level: level || process.env.LOG_LEVEL || 'info',
        },
        {
          target: 'pino-pretty',
          options: { colorize: true },
          level: level || process.env.LOG_LEVEL || 'info',
        },
      ],
    },
  });
}
```

**Step 4: Write redis.ts**

```typescript
// src/shared/redis.ts
import IORedis from 'ioredis';
import { createLogger } from './logger.js';

const logger = createLogger('redis');

let connection: IORedis | null = null;

export function getRedisConnection(): IORedis {
  if (!connection) {
    const url = process.env.REDIS_URL || 'redis://localhost:6379';
    connection = new IORedis(url, {
      maxRetriesPerRequest: null, // Required by BullMQ
      enableReadyCheck: false,
      retryStrategy(times: number) {
        const delay = Math.min(times * 500, 5000);
        logger.warn({ times, delay }, 'Redis reconnecting');
        return delay;
      },
    });

    connection.on('connect', () => logger.info('Redis connected'));
    connection.on('error', (err) => logger.error({ err }, 'Redis error'));
    connection.on('close', () => logger.warn('Redis connection closed'));
  }
  return connection;
}

export async function closeRedis(): Promise<void> {
  if (connection) {
    await connection.quit();
    connection = null;
  }
}
```

**Step 5: Run test to verify it passes**

Run: `npx vitest run tests/unit/logger.test.ts`
Expected: PASS

**Step 6: Commit**

```bash
git add src/shared/redis.ts src/shared/logger.ts tests/unit/logger.test.ts
git commit -m "feat: add Redis connection singleton and Pino structured logger"
```

---

## Task 5: GitHub CLI Wrapper

**Files:**
- Create: `src/shared/github.ts`
- Test: `tests/unit/github.test.ts`

**Step 1: Write the failing test**

```typescript
// tests/unit/github.test.ts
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
```

**Step 2: Run test to verify it fails**

Run: `npx vitest run tests/unit/github.test.ts`
Expected: FAIL — module not found

**Step 3: Write implementation**

```typescript
// src/shared/github.ts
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
      // Retry on rate limit or network errors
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

// --- High-level GitHub operations ---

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
```

**Step 4: Run test to verify it passes**

Run: `npx vitest run tests/unit/github.test.ts`
Expected: PASS

**Step 5: Commit**

```bash
git add src/shared/github.ts tests/unit/github.test.ts
git commit -m "feat: add gh CLI wrapper with retry logic, issue parsing, branch name builder"
```

---

## Task 6: BullMQ Queue Factory

**Files:**
- Create: `src/shared/queue.ts`
- Test: `tests/unit/queue.test.ts`

**Step 1: Write the failing test**

```typescript
// tests/unit/queue.test.ts
import { describe, it, expect, vi } from 'vitest';
import { getQueueName, getJobPriority } from '../../src/shared/queue.js';

describe('queue helpers', () => {
  it('generates queue name from project name', () => {
    expect(getQueueName('webapp')).toBe('brains:webapp');
    expect(getQueueName('api')).toBe('brains:api');
  });

  it('maps priority to numeric value', () => {
    expect(getJobPriority('critical')).toBe(1);
    expect(getJobPriority('high')).toBe(2);
    expect(getJobPriority('medium')).toBe(3);
    expect(getJobPriority('low')).toBe(4);
  });
});
```

**Step 2: Run test to verify it fails**

Run: `npx vitest run tests/unit/queue.test.ts`
Expected: FAIL — module not found

**Step 3: Write implementation**

```typescript
// src/shared/queue.ts
import { Queue, Worker, type JobsOptions, type WorkerOptions } from 'bullmq';
import { getRedisConnection } from './redis.js';
import { PRIORITY_MAP } from './constants.js';
import { createLogger } from './logger.js';
import type { BrainsJob, Priority } from './types.js';

const logger = createLogger('queue');

const queues = new Map<string, Queue<BrainsJob>>();

export function getQueueName(projectName: string): string {
  return `brains:${projectName}`;
}

export function getJobPriority(priority: Priority): number {
  return PRIORITY_MAP[priority];
}

export function getOrCreateQueue(projectName: string): Queue<BrainsJob> {
  const name = getQueueName(projectName);
  if (!queues.has(name)) {
    const queue = new Queue<BrainsJob>(name, {
      connection: getRedisConnection(),
      defaultJobOptions: {
        removeOnComplete: { count: 100 },
        removeOnFail: { count: 50 },
      },
    });
    queues.set(name, queue);
    logger.info({ project: projectName, queue: name }, 'Queue created');
  }
  return queues.get(name)!;
}

export async function enqueueTask(projectName: string, job: BrainsJob): Promise<string> {
  const queue = getOrCreateQueue(projectName);
  const added = await queue.add(job.taskId, job, {
    priority: getJobPriority(job.priority),
    jobId: `${projectName}-${job.taskId}`, // Prevents duplicates
  });
  logger.info({ taskId: job.taskId, project: projectName, jobId: added.id }, 'Task enqueued');
  return added.id!;
}

export function createWorker(
  projectName: string,
  processor: (job: any) => Promise<void>,
  opts?: Partial<WorkerOptions>
): Worker<BrainsJob> {
  const name = getQueueName(projectName);
  const worker = new Worker<BrainsJob>(name, processor, {
    connection: getRedisConnection(),
    concurrency: 1, // Sequential within project
    ...opts,
  });

  worker.on('completed', (job) => {
    logger.info({ taskId: job?.data.taskId, project: projectName }, 'Job completed');
  });

  worker.on('failed', (job, err) => {
    logger.error({ taskId: job?.data.taskId, project: projectName, err }, 'Job failed');
  });

  worker.on('stalled', (jobId) => {
    logger.warn({ jobId, project: projectName }, 'Job stalled');
  });

  return worker;
}

export function getAllQueues(): Map<string, Queue<BrainsJob>> {
  return queues;
}

export async function closeAllQueues(): Promise<void> {
  for (const [name, queue] of queues) {
    await queue.close();
    logger.info({ queue: name }, 'Queue closed');
  }
  queues.clear();
}
```

**Step 4: Run test to verify it passes**

Run: `npx vitest run tests/unit/queue.test.ts`
Expected: PASS

**Step 5: Commit**

```bash
git add src/shared/queue.ts tests/unit/queue.test.ts
git commit -m "feat: add BullMQ queue factory with per-project queues and duplicate prevention"
```

---

## Task 7: Global Concurrency Semaphore

**Files:**
- Create: `src/worker/semaphore.ts`
- Test: `tests/unit/semaphore.test.ts`

**Step 1: Write the failing test**

```typescript
// tests/unit/semaphore.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock Redis before importing semaphore
const mockRedis = {
  eval: vi.fn(),
  evalsha: vi.fn(),
  script: vi.fn(),
};

vi.mock('../../src/shared/redis.js', () => ({
  getRedisConnection: () => mockRedis,
}));

import { Semaphore } from '../../src/worker/semaphore.js';

describe('Semaphore', () => {
  let sem: Semaphore;

  beforeEach(() => {
    vi.clearAllMocks();
    sem = new Semaphore('test-sem', 3, 60);
  });

  it('acquires slot when under limit', async () => {
    mockRedis.eval.mockResolvedValue(1);
    const acquired = await sem.acquire('worker-1');
    expect(acquired).toBe(true);
  });

  it('fails to acquire when at limit', async () => {
    mockRedis.eval.mockResolvedValue(0);
    const acquired = await sem.acquire('worker-1');
    expect(acquired).toBe(false);
  });

  it('releases slot', async () => {
    mockRedis.eval.mockResolvedValue(1);
    await sem.release('worker-1');
    expect(mockRedis.eval).toHaveBeenCalled();
  });

  it('reports current count', async () => {
    mockRedis.eval.mockResolvedValue(3);
    const count = await sem.count();
    expect(count).toBe(3);
  });
});
```

**Step 2: Run test to verify it fails**

Run: `npx vitest run tests/unit/semaphore.test.ts`
Expected: FAIL — module not found

**Step 3: Write implementation**

```typescript
// src/worker/semaphore.ts
import { getRedisConnection } from '../shared/redis.js';
import { createLogger } from '../shared/logger.js';

const logger = createLogger('semaphore');

export class Semaphore {
  private key: string;
  private maxSlots: number;
  private ttlSeconds: number;

  constructor(name: string, maxSlots: number, ttlSeconds: number = 600) {
    this.key = `brains:semaphore:${name}`;
    this.maxSlots = maxSlots;
    this.ttlSeconds = ttlSeconds;
  }

  async acquire(workerId: string): Promise<boolean> {
    const redis = getRedisConnection();
    // Atomic: add to sorted set if under limit, using timestamp as score for TTL
    const script = `
      local key = KEYS[1]
      local max = tonumber(ARGV[1])
      local now = tonumber(ARGV[2])
      local ttl = tonumber(ARGV[3])
      local workerId = ARGV[4]
      -- Remove expired entries
      redis.call('ZREMRANGEBYSCORE', key, '-inf', now - ttl)
      -- Check current count
      local count = redis.call('ZCARD', key)
      if count < max then
        redis.call('ZADD', key, now, workerId)
        return 1
      end
      return 0
    `;
    const now = Math.floor(Date.now() / 1000);
    const result = await redis.eval(script, 1, this.key, this.maxSlots, now, this.ttlSeconds, workerId);
    const acquired = result === 1;
    logger.debug({ workerId, acquired, key: this.key }, 'Semaphore acquire attempt');
    return acquired;
  }

  async release(workerId: string): Promise<void> {
    const redis = getRedisConnection();
    const script = `
      local key = KEYS[1]
      local workerId = ARGV[1]
      return redis.call('ZREM', key, workerId)
    `;
    await redis.eval(script, 1, this.key, workerId);
    logger.debug({ workerId, key: this.key }, 'Semaphore released');
  }

  async count(): Promise<number> {
    const redis = getRedisConnection();
    const now = Math.floor(Date.now() / 1000);
    const script = `
      local key = KEYS[1]
      local now = tonumber(ARGV[1])
      local ttl = tonumber(ARGV[2])
      redis.call('ZREMRANGEBYSCORE', key, '-inf', now - ttl)
      return redis.call('ZCARD', key)
    `;
    return (await redis.eval(script, 1, this.key, now, this.ttlSeconds)) as number;
  }
}
```

**Step 4: Run test to verify it passes**

Run: `npx vitest run tests/unit/semaphore.test.ts`
Expected: PASS

**Step 5: Commit**

```bash
git add src/worker/semaphore.ts tests/unit/semaphore.test.ts
git commit -m "feat: add Redis-based semaphore for global Claude session concurrency control"
```

---

## Task 8: Claude Output Parser

**Files:**
- Create: `src/worker/output-parser.ts`
- Test: `tests/unit/output-parser.test.ts`

**Step 1: Write the failing test**

```typescript
// tests/unit/output-parser.test.ts
import { describe, it, expect } from 'vitest';
import { parseClaudeOutput, ParsedOutput } from '../../src/worker/output-parser.js';

describe('output-parser', () => {
  it('detects a question in Claude output', () => {
    const output = JSON.stringify({
      type: 'assistant',
      message: 'Should we use REST or GraphQL for this API?',
      is_question: true,
    });
    const result = parseClaudeOutput(output);
    expect(result.needsInput).toBe(true);
    expect(result.question).toBe('Should we use REST or GraphQL for this API?');
  });

  it('detects completion', () => {
    const output = JSON.stringify({
      type: 'result',
      result: 'Task completed successfully',
    });
    const result = parseClaudeOutput(output);
    expect(result.completed).toBe(true);
    expect(result.output).toBe('Task completed successfully');
  });

  it('detects error', () => {
    const output = JSON.stringify({
      type: 'error',
      error: 'Permission denied',
    });
    const result = parseClaudeOutput(output);
    expect(result.error).toBe('Permission denied');
  });

  it('handles plain text output (non-JSON)', () => {
    const output = 'Just some plain text output from claude';
    const result = parseClaudeOutput(output);
    expect(result.output).toBe('Just some plain text output from claude');
    expect(result.needsInput).toBe(false);
    expect(result.completed).toBe(false);
  });

  it('detects question patterns in text output', () => {
    const output = 'I have a question: What database should we use?\n\nPlease respond to continue.';
    const result = parseClaudeOutput(output);
    expect(result.needsInput).toBe(true);
  });

  it('handles multi-line JSON stream', () => {
    const lines = [
      JSON.stringify({ type: 'assistant', message: 'Working on it...' }),
      JSON.stringify({ type: 'assistant', message: 'Still working...' }),
      JSON.stringify({ type: 'result', result: 'Done!' }),
    ].join('\n');
    const result = parseClaudeOutput(lines);
    expect(result.completed).toBe(true);
    expect(result.output).toBe('Done!');
  });
});
```

**Step 2: Run test to verify it fails**

Run: `npx vitest run tests/unit/output-parser.test.ts`
Expected: FAIL — module not found

**Step 3: Write implementation**

```typescript
// src/worker/output-parser.ts

export interface ParsedOutput {
  output: string;
  needsInput: boolean;
  question?: string;
  completed: boolean;
  error?: string;
}

interface ClaudeJsonMessage {
  type?: string;
  message?: string;
  result?: string;
  error?: string;
  is_question?: boolean;
}

const QUESTION_PATTERNS = [
  /\?\s*$/m,
  /please (respond|reply|answer|choose|select)/i,
  /which (option|approach|method)/i,
  /should (we|i)\s/i,
  /do you (want|prefer|think)/i,
  /what (would|should|do)/i,
  /waiting for (your |)input/i,
  /needs? your input/i,
];

function looksLikeQuestion(text: string): boolean {
  return QUESTION_PATTERNS.some((pattern) => pattern.test(text));
}

export function parseClaudeOutput(rawOutput: string): ParsedOutput {
  const lines = rawOutput.trim().split('\n');
  const result: ParsedOutput = {
    output: '',
    needsInput: false,
    completed: false,
  };

  // Try parsing each line as JSON, collect last meaningful message
  const parsedMessages: ClaudeJsonMessage[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const parsed = JSON.parse(trimmed) as ClaudeJsonMessage;
      parsedMessages.push(parsed);
    } catch {
      // Not JSON — treat as plain text
      result.output += (result.output ? '\n' : '') + trimmed;
    }
  }

  if (parsedMessages.length > 0) {
    // Process structured JSON messages
    const lastMessage = parsedMessages[parsedMessages.length - 1];

    if (lastMessage.type === 'error') {
      result.error = lastMessage.error || 'Unknown error';
      return result;
    }

    if (lastMessage.type === 'result') {
      result.completed = true;
      result.output = lastMessage.result || '';
      return result;
    }

    if (lastMessage.is_question) {
      result.needsInput = true;
      result.question = lastMessage.message || '';
      result.output = lastMessage.message || '';
      return result;
    }

    // Collect all assistant messages as output
    result.output = parsedMessages
      .filter((m) => m.message)
      .map((m) => m.message)
      .join('\n');
  }

  // If plain text, check for question patterns
  if (!result.needsInput && result.output && looksLikeQuestion(result.output)) {
    result.needsInput = true;
    result.question = result.output;
  }

  return result;
}
```

**Step 4: Run test to verify it passes**

Run: `npx vitest run tests/unit/output-parser.test.ts`
Expected: PASS

**Step 5: Commit**

```bash
git add src/worker/output-parser.ts tests/unit/output-parser.test.ts
git commit -m "feat: add Claude output parser with JSON and plain-text question detection"
```

---

## Task 9: Claude Runner

**Files:**
- Create: `src/worker/claude-runner.ts`
- Test: `tests/unit/claude-runner.test.ts`

**Step 1: Write the failing test**

```typescript
// tests/unit/claude-runner.test.ts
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
```

**Step 2: Run test to verify it fails**

Run: `npx vitest run tests/unit/claude-runner.test.ts`
Expected: FAIL — module not found

**Step 3: Write implementation**

```typescript
// src/worker/claude-runner.ts
import { spawn, type ChildProcess } from 'node:child_process';
import { createLogger } from '../shared/logger.js';
import { parseClaudeOutput, type ParsedOutput } from './output-parser.js';

const logger = createLogger('claude-runner');

export interface ClaudeRunOptions {
  prompt: string;
  sessionId: string;
  cwd: string;
  isResume: boolean;
  timeoutMs?: number;
}

const ALLOWED_TOOLS = [
  'Bash', 'Read', 'Write', 'Edit', 'Glob', 'Grep',
  'Task', 'WebFetch', 'WebSearch', 'Skill',
].join(',');

export function buildClaudeArgs(options: ClaudeRunOptions): string[] {
  const args = [
    '-p', options.prompt,
    '--session-id', options.sessionId,
    '--output-format', 'json',
    '--allowedTools', ALLOWED_TOOLS,
  ];

  if (options.isResume) {
    args.push('--resume');
  }

  return args;
}

export interface ClaudeRunResult {
  parsed: ParsedOutput;
  exitCode: number | null;
  rawOutput: string;
}

export async function runClaude(options: ClaudeRunOptions): Promise<ClaudeRunResult> {
  const args = buildClaudeArgs(options);
  const timeoutMs = options.timeoutMs || 600_000; // 10 min default

  logger.info({
    sessionId: options.sessionId,
    cwd: options.cwd,
    isResume: options.isResume,
    prompt: options.prompt.slice(0, 100),
  }, 'Starting Claude session');

  return new Promise<ClaudeRunResult>((resolve, reject) => {
    let rawOutput = '';
    let killed = false;

    const proc: ChildProcess = spawn('claude', args, {
      cwd: options.cwd,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env },
    });

    // Timeout watchdog
    const timer = setTimeout(() => {
      killed = true;
      logger.warn({ sessionId: options.sessionId, timeoutMs }, 'Claude session timed out, killing');
      proc.kill('SIGTERM');
      setTimeout(() => {
        if (!proc.killed) {
          proc.kill('SIGKILL');
        }
      }, 10_000);
    }, timeoutMs);

    proc.stdout?.on('data', (chunk: Buffer) => {
      rawOutput += chunk.toString();
    });

    proc.stderr?.on('data', (chunk: Buffer) => {
      const text = chunk.toString();
      logger.debug({ sessionId: options.sessionId, stderr: text }, 'Claude stderr');
    });

    proc.on('close', (code) => {
      clearTimeout(timer);

      if (killed) {
        reject(new Error(`Claude session timed out after ${timeoutMs}ms`));
        return;
      }

      const parsed = parseClaudeOutput(rawOutput);

      if (code !== 0 && !parsed.error) {
        parsed.error = `Claude exited with code ${code}`;
      }

      logger.info({
        sessionId: options.sessionId,
        exitCode: code,
        needsInput: parsed.needsInput,
        completed: parsed.completed,
        hasError: !!parsed.error,
      }, 'Claude session ended');

      resolve({ parsed, exitCode: code, rawOutput });
    });

    proc.on('error', (err) => {
      clearTimeout(timer);
      logger.error({ sessionId: options.sessionId, err }, 'Claude process error');
      reject(err);
    });
  });
}
```

**Step 4: Run test to verify it passes**

Run: `npx vitest run tests/unit/claude-runner.test.ts`
Expected: PASS

**Step 5: Commit**

```bash
git add src/worker/claude-runner.ts tests/unit/claude-runner.test.ts
git commit -m "feat: add Claude CLI runner with timeout watchdog and session management"
```

---

## Task 10: Session Manager

**Files:**
- Create: `src/worker/session-manager.ts`
- Test: `tests/unit/session-manager.test.ts`

**Step 1: Write the failing test**

```typescript
// tests/unit/session-manager.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockRedis = {
  hset: vi.fn(),
  hget: vi.fn(),
  hgetall: vi.fn(),
  hdel: vi.fn(),
};

vi.mock('../../src/shared/redis.js', () => ({
  getRedisConnection: () => mockRedis,
}));

import { SessionManager } from '../../src/worker/session-manager.js';

describe('SessionManager', () => {
  let manager: SessionManager;

  beforeEach(() => {
    vi.clearAllMocks();
    manager = new SessionManager();
  });

  it('saves a checkpoint', async () => {
    mockRedis.hset.mockResolvedValue(1);
    await manager.saveCheckpoint('brains-webapp-42', 'planning');
    expect(mockRedis.hset).toHaveBeenCalledWith(
      'brains:checkpoints',
      'brains-webapp-42',
      'planning'
    );
  });

  it('loads a checkpoint', async () => {
    mockRedis.hget.mockResolvedValue('executing');
    const phase = await manager.loadCheckpoint('brains-webapp-42');
    expect(phase).toBe('executing');
  });

  it('returns null for missing checkpoint', async () => {
    mockRedis.hget.mockResolvedValue(null);
    const phase = await manager.loadCheckpoint('nonexistent');
    expect(phase).toBeNull();
  });

  it('clears a checkpoint', async () => {
    mockRedis.hdel.mockResolvedValue(1);
    await manager.clearCheckpoint('brains-webapp-42');
    expect(mockRedis.hdel).toHaveBeenCalledWith('brains:checkpoints', 'brains-webapp-42');
  });
});
```

**Step 2: Run test to verify it fails**

Run: `npx vitest run tests/unit/session-manager.test.ts`
Expected: FAIL — module not found

**Step 3: Write implementation**

```typescript
// src/worker/session-manager.ts
import { getRedisConnection } from '../shared/redis.js';
import { createLogger } from '../shared/logger.js';
import type { Phase } from '../shared/types.js';

const logger = createLogger('session-manager');
const CHECKPOINT_KEY = 'brains:checkpoints';
const INPUT_KEY = 'brains:pending-input';

export class SessionManager {
  async saveCheckpoint(sessionId: string, phase: Phase): Promise<void> {
    const redis = getRedisConnection();
    await redis.hset(CHECKPOINT_KEY, sessionId, phase);
    logger.info({ sessionId, phase }, 'Checkpoint saved');
  }

  async loadCheckpoint(sessionId: string): Promise<Phase | null> {
    const redis = getRedisConnection();
    const phase = await redis.hget(CHECKPOINT_KEY, sessionId);
    return (phase as Phase) || null;
  }

  async clearCheckpoint(sessionId: string): Promise<void> {
    const redis = getRedisConnection();
    await redis.hdel(CHECKPOINT_KEY, sessionId);
    logger.info({ sessionId }, 'Checkpoint cleared');
  }

  async savePendingQuestion(sessionId: string, question: string): Promise<void> {
    const redis = getRedisConnection();
    await redis.hset(INPUT_KEY, sessionId, JSON.stringify({
      question,
      askedAt: new Date().toISOString(),
    }));
  }

  async getPendingQuestion(sessionId: string): Promise<{ question: string; askedAt: string } | null> {
    const redis = getRedisConnection();
    const data = await redis.hget(INPUT_KEY, sessionId);
    return data ? JSON.parse(data) : null;
  }

  async clearPendingQuestion(sessionId: string): Promise<void> {
    const redis = getRedisConnection();
    await redis.hdel(INPUT_KEY, sessionId);
  }
}
```

**Step 4: Run test to verify it passes**

Run: `npx vitest run tests/unit/session-manager.test.ts`
Expected: PASS

**Step 5: Commit**

```bash
git add src/worker/session-manager.ts tests/unit/session-manager.test.ts
git commit -m "feat: add session manager with Redis-backed phase checkpoints"
```

---

## Task 11: Pipeline State Machine

**Files:**
- Create: `src/worker/pipeline.ts`
- Test: `tests/unit/pipeline.test.ts`

**Step 1: Write the failing test**

```typescript
// tests/unit/pipeline.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Pipeline, PipelineEvents } from '../../src/worker/pipeline.js';
import type { BrainsJob, ProjectConfig } from '../../src/shared/types.js';

// Mock dependencies
vi.mock('../../src/worker/claude-runner.js', () => ({
  runClaude: vi.fn(),
}));
vi.mock('../../src/worker/session-manager.js', () => ({
  SessionManager: vi.fn().mockImplementation(() => ({
    saveCheckpoint: vi.fn(),
    loadCheckpoint: vi.fn().mockResolvedValue(null),
    clearCheckpoint: vi.fn(),
    savePendingQuestion: vi.fn(),
  })),
}));
vi.mock('../../src/worker/semaphore.js', () => ({
  Semaphore: vi.fn().mockImplementation(() => ({
    acquire: vi.fn().mockResolvedValue(true),
    release: vi.fn(),
    count: vi.fn().mockResolvedValue(0),
  })),
}));

import { runClaude } from '../../src/worker/claude-runner.js';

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
```

**Step 2: Run test to verify it fails**

Run: `npx vitest run tests/unit/pipeline.test.ts`
Expected: FAIL — module not found

**Step 3: Write implementation**

```typescript
// src/worker/pipeline.ts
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
      // First phase: include full task context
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

    // Subsequent phases: just invoke the skill (session has context)
    return `/${skill}`;
  }

  getNextPhase(current: Phase): Phase | null {
    const idx = PHASE_ORDER.indexOf(current);
    if (idx === -1 || idx === PHASE_ORDER.length - 1) return null;
    return PHASE_ORDER[idx + 1];
  }

  async run(): Promise<PhaseResult> {
    // Check for existing checkpoint (resume after crash)
    const checkpoint = await this.sessionManager.loadCheckpoint(this.job.sessionId);
    const startPhase = checkpoint || this.job.currentPhase;
    const startIdx = PHASE_ORDER.indexOf(startPhase);

    logger.info({
      taskId: this.job.taskId,
      startPhase,
      hasCheckpoint: !!checkpoint,
    }, 'Pipeline starting');

    // Acquire global concurrency slot
    const workerId = `worker-${this.job.sessionId}`;
    let acquired = false;
    const maxWait = 300_000; // 5 min max wait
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
      // Walk through phases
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

      // All phases complete
      await this.sessionManager.clearCheckpoint(this.job.sessionId);
      await this.onEvent?.({ type: 'complete' });
      return { success: true, output: 'All phases completed', needsInput: false };

    } finally {
      await this.semaphore.release(workerId);
    }
  }
}
```

**Step 4: Run test to verify it passes**

Run: `npx vitest run tests/unit/pipeline.test.ts`
Expected: PASS

**Step 5: Commit**

```bash
git add src/worker/pipeline.ts tests/unit/pipeline.test.ts
git commit -m "feat: add pipeline state machine with 5-phase workflow and checkpoint recovery"
```

---

## Task 12: GitHub Poller

**Files:**
- Create: `src/orchestrator/poller.ts`
- Test: `tests/unit/poller.test.ts`

**Step 1: Write the failing test**

```typescript
// tests/unit/poller.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../src/shared/github.js', () => ({
  listIssues: vi.fn(),
  addLabel: vi.fn(),
}));

import { listIssues, addLabel } from '../../src/shared/github.js';
import { filterNewIssues } from '../../src/orchestrator/poller.js';

describe('poller', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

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
```

**Step 2: Run test to verify it fails**

Run: `npx vitest run tests/unit/poller.test.ts`
Expected: FAIL — module not found

**Step 3: Write implementation**

```typescript
// src/orchestrator/poller.ts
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
    // Poll immediately, then on interval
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
    if (this.isPolling) return; // Prevent overlapping polls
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
              // Mark as processing to prevent re-pickup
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
```

**Step 4: Run test to verify it passes**

Run: `npx vitest run tests/unit/poller.test.ts`
Expected: PASS

**Step 5: Commit**

```bash
git add src/orchestrator/poller.ts tests/unit/poller.test.ts
git commit -m "feat: add GitHub issue poller with duplicate prevention and per-project scanning"
```

---

## Task 13: Issue Enqueuer

**Files:**
- Create: `src/orchestrator/enqueuer.ts`
- Test: `tests/unit/enqueuer.test.ts`

**Step 1: Write the failing test**

```typescript
// tests/unit/enqueuer.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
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
```

**Step 2: Run test to verify it fails**

Run: `npx vitest run tests/unit/enqueuer.test.ts`
Expected: FAIL — module not found

**Step 3: Write implementation**

```typescript
// src/orchestrator/enqueuer.ts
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
      projectItemId: '', // Set after adding to GitHub Projects
    },
  };
}

export async function enqueueIssue(projectName: string, project: ProjectConfig, issue: GhIssue): Promise<string> {
  const job = createJobFromIssue(projectName, project, issue);

  logger.info({
    taskId: job.taskId,
    project: projectName,
    type: job.taskType,
    priority: job.priority,
  }, 'Enqueuing task');

  const jobId = await enqueueTask(projectName, job);
  return jobId;
}
```

**Step 4: Run test to verify it passes**

Run: `npx vitest run tests/unit/enqueuer.test.ts`
Expected: PASS

**Step 5: Commit**

```bash
git add src/orchestrator/enqueuer.ts tests/unit/enqueuer.test.ts
git commit -m "feat: add issue enqueuer that converts GitHub issues to BullMQ jobs"
```

---

## Task 14: Status Sync (Worker Events → GitHub Projects)

**Files:**
- Create: `src/orchestrator/status-sync.ts`
- Test: `tests/unit/status-sync.test.ts`

**Step 1: Write the failing test**

```typescript
// tests/unit/status-sync.test.ts
import { describe, it, expect, vi } from 'vitest';
import { mapPhaseToStatus } from '../../src/orchestrator/status-sync.js';

describe('status-sync', () => {
  it('maps phase_start events to board statuses', () => {
    expect(mapPhaseToStatus({ type: 'phase_start', phase: 'brainstorm' })).toBe('Brainstorming');
    expect(mapPhaseToStatus({ type: 'phase_start', phase: 'planning' })).toBe('Planning');
    expect(mapPhaseToStatus({ type: 'phase_start', phase: 'executing' })).toBe('Executing');
    expect(mapPhaseToStatus({ type: 'phase_start', phase: 'code_review' })).toBe('Code Review');
    expect(mapPhaseToStatus({ type: 'phase_start', phase: 'finishing' })).toBe('PR Ready');
  });

  it('maps needs_input to Awaiting Input', () => {
    expect(mapPhaseToStatus({ type: 'needs_input', phase: 'brainstorm', question: 'Q?' })).toBe('Awaiting Input');
  });

  it('maps complete to PR Ready', () => {
    expect(mapPhaseToStatus({ type: 'complete' })).toBe('PR Ready');
  });

  it('returns null for non-status events', () => {
    expect(mapPhaseToStatus({ type: 'retry', phase: 'brainstorm', attempt: 1 })).toBeNull();
  });
});
```

**Step 2: Run test to verify it fails**

Run: `npx vitest run tests/unit/status-sync.test.ts`
Expected: FAIL — module not found

**Step 3: Write implementation**

```typescript
// src/orchestrator/status-sync.ts
import { PHASES } from '../shared/constants.js';
import { commentOnIssue } from '../shared/github.js';
import { createLogger } from '../shared/logger.js';
import type { PipelineEvent } from '../worker/pipeline.js';
import type { BoardStatus } from '../shared/types.js';

const logger = createLogger('status-sync');

export function mapPhaseToStatus(event: PipelineEvent): BoardStatus | null {
  switch (event.type) {
    case 'phase_start':
      return PHASES[event.phase].boardStatus;
    case 'needs_input':
      return 'Awaiting Input';
    case 'complete':
      return 'PR Ready';
    case 'error':
      return 'Awaiting Input'; // Escalate errors to human
    case 'phase_complete':
    case 'retry':
      return null; // No board status change
  }
}

export class StatusSync {
  private projectId: string;
  private owner: string;
  private repo: string;
  // These would be looked up from GitHub Projects API on init
  private statusFieldId: string;
  private statusOptionIds: Record<string, string>;

  constructor(
    projectId: string,
    owner: string,
    repo: string,
    statusFieldId: string,
    statusOptionIds: Record<string, string>
  ) {
    this.projectId = projectId;
    this.owner = owner;
    this.repo = repo;
    this.statusFieldId = statusFieldId;
    this.statusOptionIds = statusOptionIds;
  }

  async handleEvent(event: PipelineEvent, taskId: string, itemId: string): Promise<void> {
    const status = mapPhaseToStatus(event);
    if (!status) return;

    const optionId = this.statusOptionIds[status];
    if (!optionId) {
      logger.warn({ status, taskId }, 'No option ID for status');
      return;
    }

    try {
      // Update GitHub Projects board
      // Using gh CLI: gh project item-edit
      const { gh } = await import('../shared/github.js');
      await gh([
        'project', 'item-edit',
        '--project-id', this.projectId,
        '--id', itemId,
        '--field-id', this.statusFieldId,
        '--single-select-option-id', optionId,
      ]);
      logger.info({ taskId, status, itemId }, 'Board status updated');
    } catch (err) {
      // Don't let GitHub failure kill the pipeline
      logger.error({ taskId, status, err }, 'Failed to update board status');
    }

    // Post relevant comments for certain events
    if (event.type === 'needs_input') {
      try {
        await commentOnIssue(
          this.owner, this.repo, Number(taskId),
          `🤖 **Brains needs your input** (Phase: ${event.phase})\n\n${event.question}\n\n---\n_Reply to this comment to continue. Task is paused._`
        );
      } catch (err) {
        logger.error({ taskId, err }, 'Failed to post question comment');
      }
    }

    if (event.type === 'error') {
      try {
        await commentOnIssue(
          this.owner, this.repo, Number(taskId),
          `⚠️ **Task failed** (Phase: ${event.phase})\n\nError: ${event.error}\n\n---\n_Task is paused. Review and use \`brains task retry ${taskId}\` to retry._`
        );
      } catch (err) {
        logger.error({ taskId, err }, 'Failed to post error comment');
      }
    }

    if (event.type === 'complete') {
      try {
        await commentOnIssue(
          this.owner, this.repo, Number(taskId),
          `✅ **Task complete!**\n\nStatus: Ready for your review\n\n---\n_Move to Done after merging._`
        );
      } catch (err) {
        logger.error({ taskId, err }, 'Failed to post completion comment');
      }
    }
  }
}
```

**Step 4: Run test to verify it passes**

Run: `npx vitest run tests/unit/status-sync.test.ts`
Expected: PASS

**Step 5: Commit**

```bash
git add src/orchestrator/status-sync.ts tests/unit/status-sync.test.ts
git commit -m "feat: add status sync to push pipeline events to GitHub Projects board"
```

---

## Task 15: Input Handler

**Files:**
- Create: `src/orchestrator/input-handler.ts`
- Test: `tests/unit/input-handler.test.ts`

**Step 1: Write the failing test**

```typescript
// tests/unit/input-handler.test.ts
import { describe, it, expect, vi } from 'vitest';
import { findHumanReply } from '../../src/orchestrator/input-handler.js';

describe('input-handler', () => {
  it('finds a human reply after bot question', () => {
    const comments = [
      { author: { login: 'brains-bot' }, body: 'Question?', createdAt: '2026-02-23T10:00:00Z' },
      { author: { login: 'parmesh' }, body: 'Use REST', createdAt: '2026-02-23T10:05:00Z' },
    ];
    const reply = findHumanReply(comments, 'brains-bot', '2026-02-23T10:00:00Z');
    expect(reply).toBe('Use REST');
  });

  it('returns null when no human reply yet', () => {
    const comments = [
      { author: { login: 'brains-bot' }, body: 'Question?', createdAt: '2026-02-23T10:00:00Z' },
    ];
    const reply = findHumanReply(comments, 'brains-bot', '2026-02-23T10:00:00Z');
    expect(reply).toBeNull();
  });

  it('ignores bot replies', () => {
    const comments = [
      { author: { login: 'brains-bot' }, body: 'Question?', createdAt: '2026-02-23T10:00:00Z' },
      { author: { login: 'brains-bot' }, body: 'Reminder', createdAt: '2026-02-23T10:30:00Z' },
    ];
    const reply = findHumanReply(comments, 'brains-bot', '2026-02-23T10:00:00Z');
    expect(reply).toBeNull();
  });

  it('ignores replies before the question', () => {
    const comments = [
      { author: { login: 'parmesh' }, body: 'Old comment', createdAt: '2026-02-23T09:00:00Z' },
      { author: { login: 'brains-bot' }, body: 'Question?', createdAt: '2026-02-23T10:00:00Z' },
    ];
    const reply = findHumanReply(comments, 'brains-bot', '2026-02-23T10:00:00Z');
    expect(reply).toBeNull();
  });
});
```

**Step 2: Run test to verify it fails**

Run: `npx vitest run tests/unit/input-handler.test.ts`
Expected: FAIL — module not found

**Step 3: Write implementation**

```typescript
// src/orchestrator/input-handler.ts
import { listComments, commentOnIssue, type GhComment } from '../shared/github.js';
import { createLogger } from '../shared/logger.js';
import { DEFAULTS } from '../shared/constants.js';
import { SessionManager } from '../worker/session-manager.js';

const logger = createLogger('input-handler');

export function findHumanReply(
  comments: GhComment[],
  botLogin: string,
  afterTimestamp: string
): string | null {
  const reply = comments.find(
    (c) => c.author.login !== botLogin && c.createdAt > afterTimestamp
  );
  return reply?.body || null;
}

export class InputHandler {
  private owner: string;
  private repo: string;
  private botLogin: string;
  private sessionManager: SessionManager;
  private timer: ReturnType<typeof setInterval> | null = null;

  // Map of sessionId → { taskId, askedAt }
  private pendingQuestions = new Map<string, { taskId: string; askedAt: string; reminded: boolean }>();

  private onReply: (sessionId: string, reply: string) => Promise<void>;

  constructor(
    owner: string,
    repo: string,
    botLogin: string,
    onReply: (sessionId: string, reply: string) => Promise<void>
  ) {
    this.owner = owner;
    this.repo = repo;
    this.botLogin = botLogin;
    this.sessionManager = new SessionManager();
    this.onReply = onReply;
  }

  addPending(sessionId: string, taskId: string, askedAt: string): void {
    this.pendingQuestions.set(sessionId, { taskId, askedAt, reminded: false });
  }

  removePending(sessionId: string): void {
    this.pendingQuestions.delete(sessionId);
  }

  start(intervalMs: number): void {
    if (this.timer) return;
    this.timer = setInterval(() => this.checkReplies(), intervalMs);
    logger.info({ intervalMs }, 'Input handler started');
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private async checkReplies(): Promise<void> {
    for (const [sessionId, { taskId, askedAt, reminded }] of this.pendingQuestions) {
      try {
        const comments = await listComments(this.owner, this.repo, Number(taskId));
        const reply = findHumanReply(comments, this.botLogin, askedAt);

        if (reply) {
          logger.info({ sessionId, taskId, reply: reply.slice(0, 100) }, 'Human reply detected');
          this.pendingQuestions.delete(sessionId);
          await this.onReply(sessionId, reply);
          continue;
        }

        // Staleness checks
        const elapsed = Date.now() - new Date(askedAt).getTime();

        if (elapsed > DEFAULTS.stalenessExpiry) {
          // 72h — return to backlog
          logger.warn({ sessionId, taskId }, 'Input expired (72h), returning to backlog');
          this.pendingQuestions.delete(sessionId);
          await commentOnIssue(
            this.owner, this.repo, Number(taskId),
            '⏰ **No response received after 72 hours.** Task has been returned to Backlog. Re-open to retry.'
          );
          continue;
        }

        if (!reminded && elapsed > DEFAULTS.stalenessReminder) {
          // 24h — send reminder
          logger.info({ sessionId, taskId }, 'Sending staleness reminder');
          this.pendingQuestions.set(sessionId, { taskId, askedAt, reminded: true });
          await commentOnIssue(
            this.owner, this.repo, Number(taskId),
            '🔔 **Reminder:** This task is waiting for your input. Please reply to the question above to continue.'
          );
        }
      } catch (err) {
        logger.error({ sessionId, taskId, err }, 'Failed to check replies');
      }
    }
  }
}
```

**Step 4: Run test to verify it passes**

Run: `npx vitest run tests/unit/input-handler.test.ts`
Expected: PASS

**Step 5: Commit**

```bash
git add src/orchestrator/input-handler.ts tests/unit/input-handler.test.ts
git commit -m "feat: add input handler with staleness reminders and 72h expiry"
```

---

## Task 16: Orchestrator API Server

**Files:**
- Create: `src/orchestrator/api.ts`
- Test: `tests/unit/api.test.ts`

**Step 1: Write the failing test**

```typescript
// tests/unit/api.test.ts
import { describe, it, expect, vi } from 'vitest';
import { buildHealthResponse } from '../../src/orchestrator/api.js';

describe('api', () => {
  it('builds health response', () => {
    const health = buildHealthResponse({
      redisConnected: true,
      activeWorkers: 3,
      maxWorkers: 5,
      queues: {
        webapp: { active: 1, waiting: 2, failed: 0 },
        api: { active: 1, waiting: 0, failed: 0 },
      },
      uptime: 3600,
    });
    expect(health.status).toBe('healthy');
    expect(health.redis).toBe('connected');
    expect(health.activeWorkers).toBe(3);
    expect(health.queues.webapp.active).toBe(1);
  });

  it('reports unhealthy when redis disconnected', () => {
    const health = buildHealthResponse({
      redisConnected: false,
      activeWorkers: 0,
      maxWorkers: 5,
      queues: {},
      uptime: 100,
    });
    expect(health.status).toBe('unhealthy');
    expect(health.redis).toBe('disconnected');
  });
});
```

**Step 2: Run test to verify it fails**

Run: `npx vitest run tests/unit/api.test.ts`
Expected: FAIL — module not found

**Step 3: Write implementation**

```typescript
// src/orchestrator/api.ts
import Fastify, { type FastifyInstance } from 'fastify';
import { createBullBoard } from '@bull-board/api';
import { BullMQAdapter } from '@bull-board/api/bullMQAdapter.js';
import { FastifyAdapter } from '@bull-board/fastify';
import { getAllQueues } from '../shared/queue.js';
import { createLogger } from '../shared/logger.js';
import type { BrainsJob } from '../shared/types.js';

const logger = createLogger('api');

export interface HealthInput {
  redisConnected: boolean;
  activeWorkers: number;
  maxWorkers: number;
  queues: Record<string, { active: number; waiting: number; failed: number }>;
  uptime: number;
}

export interface HealthResponse {
  status: 'healthy' | 'unhealthy';
  uptime: string;
  redis: 'connected' | 'disconnected';
  activeWorkers: number;
  maxWorkers: number;
  queues: Record<string, { active: number; waiting: number; failed: number }>;
  lastPoll: string;
}

export function buildHealthResponse(input: HealthInput): HealthResponse {
  const hours = Math.floor(input.uptime / 3600);
  const minutes = Math.floor((input.uptime % 3600) / 60);

  return {
    status: input.redisConnected ? 'healthy' : 'unhealthy',
    uptime: `${hours}h ${minutes}m`,
    redis: input.redisConnected ? 'connected' : 'disconnected',
    activeWorkers: input.activeWorkers,
    maxWorkers: input.maxWorkers,
    queues: input.queues,
    lastPoll: new Date().toISOString(),
  };
}

export async function createApiServer(
  cliPort: number,
  bullBoardPort: number,
  getHealthInput: () => Promise<HealthInput>
): Promise<{ apiServer: FastifyInstance; boardServer: FastifyInstance }> {
  // CLI API server
  const apiServer = Fastify({ logger: false });

  apiServer.get('/health', async () => {
    const input = await getHealthInput();
    return buildHealthResponse(input);
  });

  apiServer.get('/queues', async () => {
    const queues = getAllQueues();
    const result: Record<string, any> = {};
    for (const [name, queue] of queues) {
      const counts = await queue.getJobCounts();
      result[name] = counts;
    }
    return result;
  });

  apiServer.get('/tasks', async () => {
    const queues = getAllQueues();
    const tasks: BrainsJob[] = [];
    for (const [, queue] of queues) {
      const active = await queue.getActive();
      const waiting = await queue.getWaiting();
      const delayed = await queue.getDelayed();
      tasks.push(
        ...active.map((j) => j.data),
        ...waiting.map((j) => j.data),
        ...delayed.map((j) => j.data)
      );
    }
    return tasks;
  });

  // Bull Board server
  const boardServer = Fastify({ logger: false });
  const serverAdapter = new FastifyAdapter();
  const queues = getAllQueues();
  const adapters = Array.from(queues.values()).map((q) => new BullMQAdapter(q));

  createBullBoard({
    queues: adapters,
    serverAdapter,
  });

  await boardServer.register(serverAdapter.registerPlugin(), { prefix: '/' });

  // Start both
  await apiServer.listen({ port: cliPort, host: '127.0.0.1' });
  logger.info({ port: cliPort }, 'CLI API server started');

  await boardServer.listen({ port: bullBoardPort, host: '127.0.0.1' });
  logger.info({ port: bullBoardPort }, 'Bull Board started');

  return { apiServer, boardServer };
}
```

**Step 4: Run test to verify it passes**

Run: `npx vitest run tests/unit/api.test.ts`
Expected: PASS

**Step 5: Commit**

```bash
git add src/orchestrator/api.ts tests/unit/api.test.ts
git commit -m "feat: add Fastify API server with health endpoint and Bull Board dashboard"
```

---

## Task 17: Orchestrator Entry Point

**Files:**
- Create: `src/orchestrator/index.ts`

**Step 1: Write the orchestrator entry point**

```typescript
// src/orchestrator/index.ts
import { loadConfig, getDefaultConfigPath } from '../shared/config.js';
import { getRedisConnection, closeRedis } from '../shared/redis.js';
import { createLogger } from '../shared/logger.js';
import { getOrCreateQueue, getAllQueues, closeAllQueues } from '../shared/queue.js';
import { Poller } from './poller.js';
import { enqueueIssue } from './enqueuer.js';
import { createApiServer, type HealthInput } from './api.js';
import { Semaphore } from '../worker/semaphore.js';

const logger = createLogger('orchestrator');
const startTime = Date.now();

async function main() {
  logger.info('Orchestrator starting');

  // Load config
  const configPath = process.env.BRAINS_CONFIG || getDefaultConfigPath();
  const config = loadConfig(configPath);
  logger.info({ projects: Object.keys(config.projects) }, 'Config loaded');

  // Connect to Redis
  const redis = getRedisConnection();
  logger.info('Redis connected');

  // Create queues for all projects
  for (const projectName of Object.keys(config.projects)) {
    getOrCreateQueue(projectName);
  }

  // Start poller
  const poller = new Poller(
    config.projects,
    config.global.githubPollInterval * 1000,
    async (projectName, issue) => {
      const project = config.projects[projectName];
      await enqueueIssue(projectName, project, issue);
    }
  );
  poller.start();

  // Start API servers
  const semaphore = new Semaphore('global', config.global.maxConcurrentSessions);
  const { apiServer, boardServer } = await createApiServer(
    config.global.cliPort,
    config.global.bullBoardPort,
    async (): Promise<HealthInput> => {
      const queues = getAllQueues();
      const queueStats: Record<string, { active: number; waiting: number; failed: number }> = {};
      for (const [name, queue] of queues) {
        const counts = await queue.getJobCounts();
        queueStats[name] = {
          active: counts.active || 0,
          waiting: counts.waiting || 0,
          failed: counts.failed || 0,
        };
      }
      return {
        redisConnected: redis.status === 'ready',
        activeWorkers: await semaphore.count(),
        maxWorkers: config.global.maxConcurrentSessions,
        queues: queueStats,
        uptime: Math.floor((Date.now() - startTime) / 1000),
      };
    }
  );

  logger.info({
    cliPort: config.global.cliPort,
    bullBoardPort: config.global.bullBoardPort,
  }, 'Orchestrator ready');

  // Graceful shutdown
  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Shutting down');
    poller.stop();
    await apiServer.close();
    await boardServer.close();
    await closeAllQueues();
    await closeRedis();
    process.exit(0);
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((err) => {
  logger.error({ err }, 'Orchestrator failed to start');
  process.exit(1);
});
```

**Step 2: Verify it compiles**

Run: `npx tsc --noEmit`
Expected: No errors

**Step 3: Commit**

```bash
git add src/orchestrator/index.ts
git commit -m "feat: add orchestrator entry point with poller, API, and graceful shutdown"
```

---

## Task 18: Worker Entry Point

**Files:**
- Create: `src/worker/index.ts`

**Step 1: Write the worker entry point**

```typescript
// src/worker/index.ts
import { loadConfig, getDefaultConfigPath } from '../shared/config.js';
import { getRedisConnection, closeRedis } from '../shared/redis.js';
import { createLogger } from '../shared/logger.js';
import { createWorker, closeAllQueues, getOrCreateQueue } from '../shared/queue.js';
import { Pipeline, type PipelineEvent } from './pipeline.js';
import { Semaphore } from './semaphore.js';
import type { BrainsJob } from '../shared/types.js';
import type { Job, Worker } from 'bullmq';

const logger = createLogger('worker');
const workers: Worker[] = [];

async function main() {
  logger.info('Worker pool starting');

  // Load config
  const configPath = process.env.BRAINS_CONFIG || getDefaultConfigPath();
  const config = loadConfig(configPath);

  // Connect to Redis
  getRedisConnection();

  // Create a worker for each project queue
  for (const [projectName, project] of Object.entries(config.projects)) {
    // Ensure queue exists
    getOrCreateQueue(projectName);

    const worker = createWorker(
      projectName,
      async (job: Job<BrainsJob>) => {
        const taskData = job.data;
        logger.info({
          taskId: taskData.taskId,
          project: projectName,
          phase: taskData.currentPhase,
        }, 'Processing task');

        const pipeline = new Pipeline(
          taskData,
          project,
          config.global.maxConcurrentSessions,
          async (event: PipelineEvent) => {
            // Report progress back through job
            await job.updateProgress({
              event,
              timestamp: new Date().toISOString(),
            });
            logger.info({ taskId: taskData.taskId, event }, 'Pipeline event');
          }
        );

        const result = await pipeline.run();

        if (!result.success) {
          if (result.needsInput) {
            // Job will be paused by orchestrator via delayed state
            logger.info({ taskId: taskData.taskId }, 'Task paused for input');
            return;
          }
          // Throw to trigger BullMQ retry
          throw new Error(result.error || 'Pipeline failed');
        }

        logger.info({ taskId: taskData.taskId, project: projectName }, 'Task completed');
      },
      {
        concurrency: 1,
        stalledInterval: 30_000,
        maxStalledCount: 3,
      }
    );

    workers.push(worker);
    logger.info({ project: projectName }, 'Worker registered');
  }

  logger.info({
    workerCount: workers.length,
    projects: Object.keys(config.projects),
  }, 'Worker pool ready');

  // Graceful shutdown
  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Worker pool shutting down');
    for (const worker of workers) {
      await worker.close();
    }
    await closeAllQueues();
    await closeRedis();
    process.exit(0);
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((err) => {
  logger.error({ err }, 'Worker pool failed to start');
  process.exit(1);
});
```

**Step 2: Verify it compiles**

Run: `npx tsc --noEmit`
Expected: No errors

**Step 3: Commit**

```bash
git add src/worker/index.ts
git commit -m "feat: add worker pool entry point with per-project consumers and graceful shutdown"
```

---

## Task 19: CLI Scaffolding and API Client

**Files:**
- Create: `src/cli/index.ts`
- Create: `src/cli/api-client.ts`

**Step 1: Write the API client**

```typescript
// src/cli/api-client.ts
const DEFAULT_PORT = 7421;

export class ApiClient {
  private baseUrl: string;

  constructor(port?: number) {
    this.baseUrl = `http://127.0.0.1:${port || DEFAULT_PORT}`;
  }

  async get<T>(path: string): Promise<T> {
    const response = await fetch(`${this.baseUrl}${path}`);
    if (!response.ok) {
      throw new Error(`API error: ${response.status} ${response.statusText}`);
    }
    return response.json() as Promise<T>;
  }

  async post<T>(path: string, body?: unknown): Promise<T> {
    const response = await fetch(`${this.baseUrl}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!response.ok) {
      throw new Error(`API error: ${response.status} ${response.statusText}`);
    }
    return response.json() as Promise<T>;
  }

  async health() {
    return this.get('/health');
  }

  async tasks() {
    return this.get('/tasks');
  }

  async queues() {
    return this.get('/queues');
  }
}
```

**Step 2: Write the CLI entry point**

```typescript
// src/cli/index.ts
#!/usr/bin/env node
import { Command } from 'commander';
import { ApiClient } from './api-client.js';

const program = new Command();
const client = new ApiClient();

program
  .name('brains')
  .description('AI Task Orchestrator — automated development via Claude Code')
  .version('1.0.0');

// --- start/stop/restart ---

program
  .command('start')
  .description('Start orchestrator and workers via pm2')
  .action(async () => {
    const { execSync } = await import('node:child_process');
    try {
      execSync('pm2 start ecosystem.config.js', { stdio: 'inherit', cwd: process.env.BRAINS_HOME || '.' });
      console.log('Brains started successfully');
    } catch {
      console.error('Failed to start. Is pm2 installed?');
      process.exit(1);
    }
  });

program
  .command('stop')
  .description('Stop all Brains processes')
  .action(async () => {
    const { execSync } = await import('node:child_process');
    try {
      execSync('pm2 stop brains-orchestrator brains-worker', { stdio: 'inherit' });
      console.log('Brains stopped');
    } catch {
      console.error('Failed to stop');
      process.exit(1);
    }
  });

program
  .command('restart')
  .description('Restart all Brains processes')
  .action(async () => {
    const { execSync } = await import('node:child_process');
    try {
      execSync('pm2 restart brains-orchestrator brains-worker', { stdio: 'inherit' });
      console.log('Brains restarted');
    } catch {
      console.error('Failed to restart');
      process.exit(1);
    }
  });

// --- status ---

program
  .command('status')
  .description('Show system status')
  .action(async () => {
    try {
      const health = await client.health() as any;
      console.log(`\n🧠 Brains v1.0.0`);
      console.log('━'.repeat(40));
      console.log(`Orchestrator:  ● ${health.status} (uptime ${health.uptime})`);
      console.log(`Redis:         ● ${health.redis}`);
      console.log(`Sessions:      ${health.activeWorkers}/${health.maxWorkers} active\n`);

      const tasks = await client.tasks() as any[];
      if (tasks.length > 0) {
        console.log('TASKS');
        console.log('━'.repeat(40));
        for (const task of tasks) {
          console.log(` #${task.taskId}  ${task.projectName.padEnd(12)} ${task.currentPhase.padEnd(14)} "${task.title}"`);
        }
      } else {
        console.log('No active tasks');
      }
      console.log();
    } catch {
      console.error('Cannot connect to Brains. Is it running? Try: brains start');
      process.exit(1);
    }
  });

// --- task commands ---

const task = program.command('task').description('Manage tasks');

task
  .command('add')
  .description('Create a new task')
  .requiredOption('--project <name>', 'Project name')
  .requiredOption('--title <title>', 'Task title')
  .option('--body <body>', 'Task description', '')
  .option('--type <type>', 'Task type (feature|bugfix|research|refactor)', 'feature')
  .option('--priority <priority>', 'Priority (critical|high|medium|low)', 'medium')
  .action(async (opts) => {
    const { execSync } = await import('node:child_process');
    const { loadConfig, getDefaultConfigPath } = await import('../shared/config.js');
    const config = loadConfig(process.env.BRAINS_CONFIG || getDefaultConfigPath());
    const project = config.projects[opts.project];
    if (!project) {
      console.error(`Unknown project: ${opts.project}`);
      process.exit(1);
    }
    const { owner, repo } = project.github;
    const body = `### Task Type\n\n${opts.type}\n\n### Priority\n\n${opts.priority}\n\n### Description\n\n${opts.body || opts.title}`;
    try {
      const result = execSync(
        `gh issue create --repo ${owner}/${repo} --title "${opts.title}" --label "brains:task" --body "${body.replace(/"/g, '\\"')}"`,
        { encoding: 'utf-8' }
      );
      console.log(`Task created: ${result.trim()}`);
    } catch (err) {
      console.error('Failed to create task');
      process.exit(1);
    }
  });

task
  .command('list')
  .description('List all tasks')
  .option('--project <name>', 'Filter by project')
  .option('--status <status>', 'Filter by status')
  .action(async () => {
    try {
      const tasks = await client.tasks() as any[];
      if (tasks.length === 0) {
        console.log('No tasks');
        return;
      }
      for (const t of tasks) {
        console.log(`#${t.taskId}  ${t.projectName.padEnd(12)} ${t.currentPhase.padEnd(14)} [${t.priority}] "${t.title}"`);
      }
    } catch {
      console.error('Cannot connect to Brains');
      process.exit(1);
    }
  });

task
  .command('logs <taskId>')
  .description('Stream task logs')
  .action(async (taskId: string) => {
    const { execSync } = await import('node:child_process');
    try {
      execSync(`tail -f ~/.brains/logs/worker.log | grep "${taskId}"`, { stdio: 'inherit' });
    } catch {
      // User pressed Ctrl+C
    }
  });

// --- project commands ---

const project = program.command('project').description('Manage projects');

project
  .command('add')
  .description('Register a new project')
  .requiredOption('--name <name>', 'Project name')
  .requiredOption('--repo <repo>', 'GitHub repo URL')
  .requiredOption('--path <path>', 'Local path to repo clone')
  .option('--stack <stack>', 'Tech stack description', '')
  .option('--test-framework <framework>', 'Test framework', '')
  .action(async (opts) => {
    // Parse owner/repo from URL
    const match = opts.repo.match(/github\.com\/([^/]+)\/([^/]+)/);
    if (!match) {
      console.error('Invalid repo URL. Expected: github.com/owner/repo');
      process.exit(1);
    }
    const [, owner, repoName] = match;

    const yaml = await import('js-yaml');
    const { readFileSync, writeFileSync, existsSync, mkdirSync } = await import('node:fs');
    const { getDefaultConfigPath } = await import('../shared/config.js');
    const configPath = process.env.BRAINS_CONFIG || getDefaultConfigPath();
    const configDir = configPath.replace(/\/[^/]+$/, '');

    mkdirSync(configDir, { recursive: true });

    let config: any = { global: {}, projects: {} };
    if (existsSync(configPath)) {
      config = yaml.load(readFileSync(configPath, 'utf-8')) as any;
    }

    config.projects[opts.name] = {
      repo: opts.repo,
      localPath: opts.path,
      defaultBranch: 'main',
      priority: 'medium',
      github: {
        owner,
        repo: repoName,
        projectId: 'TODO_SET_PROJECT_ID',
        taskLabel: 'brains:task',
      },
      conventions: {
        techStack: opts.stack || 'Not specified',
        testFramework: opts.testFramework || undefined,
        branchNaming: 'brains/{task-type}/{short-description}',
      },
    };

    writeFileSync(configPath, yaml.dump(config, { lineWidth: 120 }));
    console.log(`Project "${opts.name}" added to ${configPath}`);
    console.log('NOTE: Edit the config to set github.projectId for GitHub Projects integration');
  });

project
  .command('list')
  .description('List registered projects')
  .action(async () => {
    const { loadConfig, getDefaultConfigPath } = await import('../shared/config.js');
    try {
      const config = loadConfig(process.env.BRAINS_CONFIG || getDefaultConfigPath());
      for (const [name, proj] of Object.entries(config.projects)) {
        console.log(`${name.padEnd(15)} ${proj.repo.padEnd(35)} ${proj.localPath}`);
      }
    } catch {
      console.error('No config found. Run: brains project add');
    }
  });

project
  .command('edit <name>')
  .description('Open project config in editor')
  .action(async () => {
    const { execSync } = await import('node:child_process');
    const { getDefaultConfigPath } = await import('../shared/config.js');
    const editor = process.env.EDITOR || 'vim';
    const configPath = process.env.BRAINS_CONFIG || getDefaultConfigPath();
    execSync(`${editor} ${configPath}`, { stdio: 'inherit' });
  });

// --- dashboard ---

program
  .command('dashboard')
  .description('Open Bull Board in browser')
  .action(async () => {
    const open = (await import('open')).default;
    await open('http://localhost:7420');
  });

// --- config ---

const configCmd = program.command('config').description('Manage configuration');

configCmd
  .command('show')
  .description('Print current config')
  .action(async () => {
    const { readFileSync } = await import('node:fs');
    const { getDefaultConfigPath } = await import('../shared/config.js');
    const configPath = process.env.BRAINS_CONFIG || getDefaultConfigPath();
    try {
      console.log(readFileSync(configPath, 'utf-8'));
    } catch {
      console.error('No config found');
    }
  });

configCmd
  .command('edit')
  .description('Open config in editor')
  .action(async () => {
    const { execSync } = await import('node:child_process');
    const { getDefaultConfigPath } = await import('../shared/config.js');
    const editor = process.env.EDITOR || 'vim';
    execSync(`${editor} ${process.env.BRAINS_CONFIG || getDefaultConfigPath()}`, { stdio: 'inherit' });
  });

program.parse();
```

**Step 3: Verify it compiles**

Run: `npx tsc --noEmit`
Expected: No errors

**Step 4: Commit**

```bash
git add src/cli/index.ts src/cli/api-client.ts
git commit -m "feat: add CLI with task/project/config commands and API client"
```

---

## Task 20: PM2 Ecosystem Config and Setup Script

**Files:**
- Create: `scripts/ecosystem.config.js`
- Create: `scripts/setup.sh`

**Step 1: Write ecosystem config**

```javascript
// scripts/ecosystem.config.js
module.exports = {
  apps: [
    {
      name: 'brains-orchestrator',
      script: 'dist/orchestrator/index.js',
      cwd: __dirname + '/..',
      node_args: '--experimental-specifier-resolution=node',
      autorestart: true,
      max_restarts: 10,
      restart_delay: 5000,
      watch: false,
      env: {
        NODE_ENV: 'production',
      },
      error_file: '~/.brains/logs/orchestrator-error.log',
      out_file: '~/.brains/logs/orchestrator-out.log',
      merge_logs: true,
      time: true,
    },
    {
      name: 'brains-worker',
      script: 'dist/worker/index.js',
      cwd: __dirname + '/..',
      node_args: '--experimental-specifier-resolution=node',
      autorestart: true,
      max_restarts: 10,
      restart_delay: 5000,
      watch: false,
      env: {
        NODE_ENV: 'production',
      },
      error_file: '~/.brains/logs/worker-error.log',
      out_file: '~/.brains/logs/worker-out.log',
      merge_logs: true,
      time: true,
    },
  ],
};
```

**Step 2: Write setup script**

```bash
#!/bin/bash
# scripts/setup.sh — One-time setup for Brains

set -e

echo "🧠 Setting up Brains..."

# Check prerequisites
command -v node >/dev/null 2>&1 || { echo "❌ Node.js required. Install: https://nodejs.org"; exit 1; }
command -v gh >/dev/null 2>&1 || { echo "❌ GitHub CLI required. Install: brew install gh"; exit 1; }
command -v claude >/dev/null 2>&1 || { echo "❌ Claude Code required. Install: npm install -g @anthropic-ai/claude-code"; exit 1; }

# Check gh auth
gh auth status >/dev/null 2>&1 || { echo "❌ GitHub CLI not authenticated. Run: gh auth login"; exit 1; }

# Install Redis
if ! command -v redis-server >/dev/null 2>&1; then
  echo "📦 Installing Redis..."
  brew install redis
fi

# Start Redis
if ! redis-cli ping >/dev/null 2>&1; then
  echo "🔄 Starting Redis..."
  brew services start redis
fi

# Install pm2
if ! command -v pm2 >/dev/null 2>&1; then
  echo "📦 Installing pm2..."
  npm install -g pm2
fi

# Install dependencies
echo "📦 Installing dependencies..."
npm install

# Build
echo "🔨 Building..."
npm run build

# Create config directory
mkdir -p ~/.brains/logs

# Setup pm2 startup
echo "⚙️ Setting up pm2 auto-start..."
pm2 startup

# Link CLI
echo "🔗 Linking CLI..."
npm link

echo ""
echo "✅ Brains setup complete!"
echo ""
echo "Next steps:"
echo "  1. Create config:  brains project add --name=myproject --repo=github.com/you/repo --path=/path/to/repo"
echo "  2. Edit config:    brains config edit"
echo "  3. Start:          brains start"
echo "  4. Check status:   brains status"
echo "  5. Dashboard:      brains dashboard"
```

**Step 3: Make setup script executable**

```bash
chmod +x scripts/setup.sh
```

**Step 4: Commit**

```bash
git add scripts/ecosystem.config.js scripts/setup.sh
git commit -m "feat: add pm2 ecosystem config and one-time setup script"
```

---

## Task 21: Integration Test — Full Pipeline with Mock Claude

**Files:**
- Create: `tests/integration/pipeline.test.ts`

**Step 1: Write the integration test**

```typescript
// tests/integration/pipeline.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Pipeline, type PipelineEvent } from '../../src/worker/pipeline.js';
import type { BrainsJob, ProjectConfig } from '../../src/shared/types.js';

// Mock claude-runner to simulate Claude sessions
vi.mock('../../src/worker/claude-runner.js', () => ({
  runClaude: vi.fn().mockImplementation(async (options: any) => {
    // Simulate different outcomes based on prompt
    if (options.prompt.includes('brainstorming')) {
      return {
        parsed: { output: 'Design complete', needsInput: false, completed: true },
        exitCode: 0,
        rawOutput: 'Design complete',
      };
    }
    if (options.prompt.includes('writing-plans')) {
      return {
        parsed: { output: 'Plan written', needsInput: false, completed: true },
        exitCode: 0,
        rawOutput: 'Plan written',
      };
    }
    if (options.prompt.includes('executing-plans')) {
      return {
        parsed: { output: 'Code written', needsInput: false, completed: true },
        exitCode: 0,
        rawOutput: 'Code written',
      };
    }
    if (options.prompt.includes('requesting-code-review')) {
      return {
        parsed: { output: 'Review passed', needsInput: false, completed: true },
        exitCode: 0,
        rawOutput: 'Review passed',
      };
    }
    if (options.prompt.includes('finishing')) {
      return {
        parsed: { output: 'PR created', needsInput: false, completed: true },
        exitCode: 0,
        rawOutput: 'PR created',
      };
    }
    return {
      parsed: { output: 'Unknown phase', needsInput: false, completed: true },
      exitCode: 0,
      rawOutput: 'Unknown',
    };
  }),
}));

// Mock semaphore
vi.mock('../../src/worker/semaphore.js', () => ({
  Semaphore: vi.fn().mockImplementation(() => ({
    acquire: vi.fn().mockResolvedValue(true),
    release: vi.fn(),
  })),
}));

// Mock session manager
vi.mock('../../src/worker/session-manager.js', () => ({
  SessionManager: vi.fn().mockImplementation(() => ({
    saveCheckpoint: vi.fn(),
    loadCheckpoint: vi.fn().mockResolvedValue(null),
    clearCheckpoint: vi.fn(),
    savePendingQuestion: vi.fn(),
  })),
}));

describe('Pipeline integration', () => {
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

  it('runs all 5 phases to completion', async () => {
    const events: PipelineEvent[] = [];
    const pipeline = new Pipeline(mockJob, mockProject, 5, async (event) => {
      events.push(event);
    });

    const result = await pipeline.run();

    expect(result.success).toBe(true);
    expect(result.needsInput).toBe(false);

    // Verify all phases started and completed
    const phaseStarts = events.filter((e) => e.type === 'phase_start');
    const phaseCompletes = events.filter((e) => e.type === 'phase_complete');
    expect(phaseStarts).toHaveLength(5);
    expect(phaseCompletes).toHaveLength(5);

    // Verify correct order
    const startPhases = phaseStarts.map((e) => (e as any).phase);
    expect(startPhases).toEqual(['brainstorm', 'planning', 'executing', 'code_review', 'finishing']);
  });

  it('pauses when Claude needs input', async () => {
    const { runClaude } = await import('../../src/worker/claude-runner.js');
    vi.mocked(runClaude).mockImplementationOnce(async () => ({
      parsed: { output: '', needsInput: true, question: 'REST or GraphQL?', completed: false },
      exitCode: 0,
      rawOutput: 'REST or GraphQL?',
    }));

    const events: PipelineEvent[] = [];
    const pipeline = new Pipeline(mockJob, mockProject, 5, async (event) => {
      events.push(event);
    });

    const result = await pipeline.run();

    expect(result.success).toBe(false);
    expect(result.needsInput).toBe(true);
    expect(result.question).toBe('REST or GraphQL?');

    const inputEvent = events.find((e) => e.type === 'needs_input');
    expect(inputEvent).toBeDefined();
  });

  it('reports errors when Claude fails', async () => {
    const { runClaude } = await import('../../src/worker/claude-runner.js');
    vi.mocked(runClaude).mockImplementationOnce(async () => ({
      parsed: { output: '', needsInput: false, completed: false, error: 'Permission denied' },
      exitCode: 1,
      rawOutput: '',
    }));

    const events: PipelineEvent[] = [];
    const pipeline = new Pipeline(mockJob, mockProject, 5, async (event) => {
      events.push(event);
    });

    const result = await pipeline.run();

    expect(result.success).toBe(false);
    expect(result.error).toBe('Permission denied');
  });
});
```

**Step 2: Run integration test**

Run: `npx vitest run tests/integration/pipeline.test.ts`
Expected: PASS

**Step 3: Commit**

```bash
git add tests/integration/pipeline.test.ts
git commit -m "test: add integration test for full 5-phase pipeline with mock Claude"
```

---

## Task 22: Final Wiring — Vitest Config and Package Scripts

**Files:**
- Create: `vitest.config.ts`
- Modify: `package.json` (already created in Task 1)

**Step 1: Create vitest config**

```typescript
// vitest.config.ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: false,
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/index.ts'], // Entry points
    },
    testTimeout: 30_000,
  },
});
```

**Step 2: Run full test suite**

Run: `npx vitest run`
Expected: All tests PASS

**Step 3: Build the project**

Run: `npm run build`
Expected: Clean compilation, dist/ directory created

**Step 4: Commit**

```bash
git add vitest.config.ts
git commit -m "chore: add vitest config and verify full test suite passes"
```

---

## Summary

**22 tasks total** covering the full system:

| # | Component | Description |
|---|-----------|-------------|
| 1 | Scaffolding | package.json, tsconfig, dependencies, directory structure |
| 2 | Types & Constants | Shared types, phases, priorities, board statuses |
| 3 | Config | YAML loader with Zod validation |
| 4 | Redis & Logger | Redis connection singleton, Pino structured logging |
| 5 | GitHub Wrapper | gh CLI wrapper, issue parsing, branch naming |
| 6 | Queue Factory | BullMQ queue creation, enqueue, worker factory |
| 7 | Semaphore | Redis-based global concurrency limiter |
| 8 | Output Parser | Claude JSON output parsing, question detection |
| 9 | Claude Runner | Spawn claude CLI, timeout watchdog, session management |
| 10 | Session Manager | Redis-backed phase checkpoints |
| 11 | Pipeline | 5-phase state machine with checkpoint recovery |
| 12 | Poller | GitHub issue polling with duplicate prevention |
| 13 | Enqueuer | Issue → BullMQ job conversion |
| 14 | Status Sync | Pipeline events → GitHub Projects board updates |
| 15 | Input Handler | Detect human replies, staleness reminders, 72h expiry |
| 16 | API Server | Fastify health endpoint, Bull Board dashboard |
| 17 | Orchestrator | Entry point wiring poller + API + queues |
| 18 | Worker | Entry point wiring consumers + pipeline |
| 19 | CLI | Full CLI with task/project/config commands |
| 20 | Deployment | PM2 ecosystem config, setup script |
| 21 | Integration Test | Full pipeline test with mock Claude |
| 22 | Final Wiring | Vitest config, full suite verification |
