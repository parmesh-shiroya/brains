import { PHASES } from '../shared/constants.js';
import { commentOnIssue, gh } from '../shared/github.js';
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
      return 'Awaiting Input';
    case 'phase_complete':
    case 'retry':
      return null;
  }
}

export class StatusSync {
  private projectId: string;
  private owner: string;
  private repo: string;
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
      await gh([
        'project', 'item-edit',
        '--project-id', this.projectId,
        '--id', itemId,
        '--field-id', this.statusFieldId,
        '--single-select-option-id', optionId,
      ]);
      logger.info({ taskId, status, itemId }, 'Board status updated');
    } catch (err) {
      logger.error({ taskId, status, err }, 'Failed to update board status');
    }

    if (event.type === 'needs_input') {
      try {
        await commentOnIssue(this.owner, this.repo, Number(taskId),
          `🤖 **Brains needs your input** (Phase: ${event.phase})\n\n${event.question}\n\n---\n_Reply to this comment to continue. Task is paused._`
        );
      } catch (err) {
        logger.error({ taskId, err }, 'Failed to post question comment');
      }
    }

    if (event.type === 'error') {
      try {
        await commentOnIssue(this.owner, this.repo, Number(taskId),
          `⚠️ **Task failed** (Phase: ${event.phase})\n\nError: ${event.error}\n\n---\n_Task is paused. Review and use \`brains task retry ${taskId}\` to retry._`
        );
      } catch (err) {
        logger.error({ taskId, err }, 'Failed to post error comment');
      }
    }

    if (event.type === 'complete') {
      try {
        await commentOnIssue(this.owner, this.repo, Number(taskId),
          `✅ **Task complete!**\n\nStatus: Ready for your review\n\n---\n_Move to Done after merging._`
        );
      } catch (err) {
        logger.error({ taskId, err }, 'Failed to post completion comment');
      }
    }
  }
}
