import { loadConfig, getDefaultConfigPath } from '../shared/config.js';
import { getRedisConnection, closeRedis } from '../shared/redis.js';
import { createLogger } from '../shared/logger.js';
import { getOrCreateQueue, getAllQueues, closeAllQueues } from '../shared/queue.js';
import { Poller } from './poller.js';
import { enqueueIssue } from './enqueuer.js';
import { createApiServer, type HealthInput } from './api.js';
import { Semaphore } from '../worker/semaphore.js';

const logger = createLogger('orchestrator');
const startTime = Date.now();

async function main() {
  logger.info('Orchestrator starting');

  const configPath = process.env.BRAINS_CONFIG || getDefaultConfigPath();
  const config = loadConfig(configPath);
  logger.info({ projects: Object.keys(config.projects) }, 'Config loaded');

  const redis = getRedisConnection();
  logger.info('Redis connected');

  for (const projectName of Object.keys(config.projects)) {
    getOrCreateQueue(projectName);
  }

  const poller = new Poller(
    config.projects,
    config.global.githubPollInterval * 1000,
    async (projectName, issue) => {
      const project = config.projects[projectName];
      await enqueueIssue(projectName, project, issue);
    }
  );
  poller.start();

  const semaphore = new Semaphore('global', config.global.maxConcurrentSessions);
  const { apiServer, boardServer } = await createApiServer(
    config.global.cliPort,
    config.global.bullBoardPort,
    async (): Promise<HealthInput> => {
      const queues = getAllQueues();
      const queueStats: Record<string, { active: number; waiting: number; failed: number }> = {};
      for (const [name, queue] of queues) {
        const counts = await queue.getJobCounts();
        queueStats[name] = {
          active: counts.active || 0,
          waiting: counts.waiting || 0,
          failed: counts.failed || 0,
        };
      }
      return {
        redisConnected: redis.status === 'ready',
        activeWorkers: await semaphore.count(),
        maxWorkers: config.global.maxConcurrentSessions,
        queues: queueStats,
        uptime: Math.floor((Date.now() - startTime) / 1000),
      };
    }
  );

  logger.info({ cliPort: config.global.cliPort, bullBoardPort: config.global.bullBoardPort }, 'Orchestrator ready');

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Shutting down');
    poller.stop();
    await apiServer.close();
    await boardServer.close();
    await closeAllQueues();
    await closeRedis();
    process.exit(0);
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((err) => {
  logger.error({ err }, 'Orchestrator failed to start');
  process.exit(1);
});
