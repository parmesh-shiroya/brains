import { describe, it, expect } from 'vitest';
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
