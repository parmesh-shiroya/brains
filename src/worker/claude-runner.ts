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
  const timeoutMs = options.timeoutMs || 600_000;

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
