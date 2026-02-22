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
