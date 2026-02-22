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
    // Cast needed: top-level ioredis types may differ from bullmq's bundled ioredis
    const queue = new Queue<BrainsJob>(name, {
      connection: getRedisConnection() as any,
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
    jobId: `${projectName}-${job.taskId}`,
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
  // Cast needed: top-level ioredis types may differ from bullmq's bundled ioredis
  const worker = new Worker<BrainsJob>(name, processor, {
    connection: getRedisConnection() as any,
    concurrency: 1,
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
