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

        const elapsed = Date.now() - new Date(askedAt).getTime();

        if (elapsed > DEFAULTS.stalenessExpiry) {
          logger.warn({ sessionId, taskId }, 'Input expired (72h), returning to backlog');
          this.pendingQuestions.delete(sessionId);
          await commentOnIssue(this.owner, this.repo, Number(taskId),
            '⏰ **No response received after 72 hours.** Task has been returned to Backlog. Re-open to retry.'
          );
          continue;
        }

        if (!reminded && elapsed > DEFAULTS.stalenessReminder) {
          logger.info({ sessionId, taskId }, 'Sending staleness reminder');
          this.pendingQuestions.set(sessionId, { taskId, askedAt, reminded: true });
          await commentOnIssue(this.owner, this.repo, Number(taskId),
            '🔔 **Reminder:** This task is waiting for your input. Please reply to the question above to continue.'
          );
        }
      } catch (err) {
        logger.error({ sessionId, taskId, err }, 'Failed to check replies');
      }
    }
  }
}
