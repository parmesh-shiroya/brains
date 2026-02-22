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
