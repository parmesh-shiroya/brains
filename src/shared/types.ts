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
