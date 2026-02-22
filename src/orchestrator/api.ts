import Fastify, { type FastifyInstance } from 'fastify';
import { createBullBoard } from '@bull-board/api';
import { BullMQAdapter } from '@bull-board/api/bullMQAdapter';
import { FastifyAdapter } from '@bull-board/fastify';
import { getAllQueues } from '../shared/queue.js';
import { createLogger } from '../shared/logger.js';
import type { BrainsJob } from '../shared/types.js';

const logger = createLogger('api');

export interface HealthInput {
  redisConnected: boolean;
  activeWorkers: number;
  maxWorkers: number;
  queues: Record<string, { active: number; waiting: number; failed: number }>;
  uptime: number;
}

export interface HealthResponse {
  status: 'healthy' | 'unhealthy';
  uptime: string;
  redis: 'connected' | 'disconnected';
  activeWorkers: number;
  maxWorkers: number;
  queues: Record<string, { active: number; waiting: number; failed: number }>;
  lastPoll: string;
}

export function buildHealthResponse(input: HealthInput): HealthResponse {
  const hours = Math.floor(input.uptime / 3600);
  const minutes = Math.floor((input.uptime % 3600) / 60);

  return {
    status: input.redisConnected ? 'healthy' : 'unhealthy',
    uptime: `${hours}h ${minutes}m`,
    redis: input.redisConnected ? 'connected' : 'disconnected',
    activeWorkers: input.activeWorkers,
    maxWorkers: input.maxWorkers,
    queues: input.queues,
    lastPoll: new Date().toISOString(),
  };
}

export async function createApiServer(
  cliPort: number,
  bullBoardPort: number,
  getHealthInput: () => Promise<HealthInput>
): Promise<{ apiServer: FastifyInstance; boardServer: FastifyInstance }> {
  const apiServer = Fastify({ logger: false });

  apiServer.get('/health', async () => {
    const input = await getHealthInput();
    return buildHealthResponse(input);
  });

  apiServer.get('/queues', async () => {
    const queues = getAllQueues();
    const result: Record<string, any> = {};
    for (const [name, queue] of queues) {
      const counts = await queue.getJobCounts();
      result[name] = counts;
    }
    return result;
  });

  apiServer.get('/tasks', async () => {
    const queues = getAllQueues();
    const tasks: BrainsJob[] = [];
    for (const [, queue] of queues) {
      const active = await queue.getActive();
      const waiting = await queue.getWaiting();
      const delayed = await queue.getDelayed();
      tasks.push(
        ...active.map((j) => j.data),
        ...waiting.map((j) => j.data),
        ...delayed.map((j) => j.data)
      );
    }
    return tasks;
  });

  const boardServer = Fastify({ logger: false });
  const serverAdapter = new FastifyAdapter();
  const queues = getAllQueues();
  const adapters = Array.from(queues.values()).map((q) => new BullMQAdapter(q));

  createBullBoard({
    queues: adapters,
    serverAdapter,
  });

  await boardServer.register(serverAdapter.registerPlugin(), { prefix: '/' });

  await apiServer.listen({ port: cliPort, host: '127.0.0.1' });
  logger.info({ port: cliPort }, 'CLI API server started');

  await boardServer.listen({ port: bullBoardPort, host: '127.0.0.1' });
  logger.info({ port: bullBoardPort }, 'Bull Board started');

  return { apiServer, boardServer };
}
