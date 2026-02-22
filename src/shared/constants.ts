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
  sessionTimeout: 600_000,
  stalenessReminder: 86_400_000,
  stalenessExpiry: 259_200_000,
  taskLabel: 'brains:task',
  processingLabel: 'brains:processing',
};
