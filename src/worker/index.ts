import { loadConfig, getDefaultConfigPath } from '../shared/config.js';
import { getRedisConnection, closeRedis } from '../shared/redis.js';
import { createLogger } from '../shared/logger.js';
import { createWorker, closeAllQueues, getOrCreateQueue } from '../shared/queue.js';
import { Pipeline, type PipelineEvent } from './pipeline.js';
import type { BrainsJob } from '../shared/types.js';
import type { Job, Worker } from 'bullmq';

const logger = createLogger('worker');
const workers: Worker[] = [];

async function main() {
  logger.info('Worker pool starting');

  const configPath = process.env.BRAINS_CONFIG || getDefaultConfigPath();
  const config = loadConfig(configPath);

  getRedisConnection();

  for (const [projectName, project] of Object.entries(config.projects)) {
    getOrCreateQueue(projectName);

    const worker = createWorker(
      projectName,
      async (job: Job<BrainsJob>) => {
        const taskData = job.data;
        logger.info({ taskId: taskData.taskId, project: projectName, phase: taskData.currentPhase }, 'Processing task');

        const pipeline = new Pipeline(
          taskData,
          project,
          config.global.maxConcurrentSessions,
          async (event: PipelineEvent) => {
            await job.updateProgress({ event, timestamp: new Date().toISOString() });
            logger.info({ taskId: taskData.taskId, event }, 'Pipeline event');
          }
        );

        const result = await pipeline.run();

        if (!result.success) {
          if (result.needsInput) {
            logger.info({ taskId: taskData.taskId }, 'Task paused for input');
            return;
          }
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

  logger.info({ workerCount: workers.length, projects: Object.keys(config.projects) }, 'Worker pool ready');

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
