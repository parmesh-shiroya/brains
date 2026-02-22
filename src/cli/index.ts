#!/usr/bin/env node
import { Command } from 'commander';
import { ApiClient } from './api-client.js';

const program = new Command();
const client = new ApiClient();

program
  .name('brains')
  .description('AI Task Orchestrator — automated development via Claude Code')
  .version('1.0.0');

// start command
program.command('start')
  .description('Start orchestrator and workers via pm2')
  .action(async () => {
    const { execSync } = await import('node:child_process');
    try {
      execSync('pm2 start ecosystem.config.js', { stdio: 'inherit', cwd: process.env.BRAINS_HOME || '.' });
      console.log('Brains started successfully');
    } catch { console.error('Failed to start. Is pm2 installed?'); process.exit(1); }
  });

// stop command
program.command('stop')
  .description('Stop all Brains processes')
  .action(async () => {
    const { execSync } = await import('node:child_process');
    try {
      execSync('pm2 stop brains-orchestrator brains-worker', { stdio: 'inherit' });
      console.log('Brains stopped');
    } catch { console.error('Failed to stop'); process.exit(1); }
  });

// restart command
program.command('restart')
  .description('Restart all Brains processes')
  .action(async () => {
    const { execSync } = await import('node:child_process');
    try {
      execSync('pm2 restart brains-orchestrator brains-worker', { stdio: 'inherit' });
      console.log('Brains restarted');
    } catch { console.error('Failed to restart'); process.exit(1); }
  });

// status command
program.command('status')
  .description('Show system status')
  .action(async () => {
    try {
      const health = await client.health() as any;
      console.log(`\nBrains v1.0.0`);
      console.log('='.repeat(40));
      console.log(`Orchestrator:  ${health.status} (uptime ${health.uptime})`);
      console.log(`Redis:         ${health.redis}`);
      console.log(`Sessions:      ${health.activeWorkers}/${health.maxWorkers} active\n`);
      const tasks = await client.tasks() as any[];
      if (tasks.length > 0) {
        console.log('TASKS');
        console.log('='.repeat(40));
        for (const task of tasks) {
          console.log(` #${task.taskId}  ${task.projectName.padEnd(12)} ${task.currentPhase.padEnd(14)} "${task.title}"`);
        }
      } else { console.log('No active tasks'); }
      console.log();
    } catch { console.error('Cannot connect to Brains. Is it running? Try: brains start'); process.exit(1); }
  });

// task commands
const task = program.command('task').description('Manage tasks');

task.command('add')
  .description('Create a new task')
  .requiredOption('--project <name>', 'Project name')
  .requiredOption('--title <title>', 'Task title')
  .option('--body <body>', 'Task description', '')
  .option('--type <type>', 'Task type', 'feature')
  .option('--priority <priority>', 'Priority', 'medium')
  .action(async (opts) => {
    const { execSync } = await import('node:child_process');
    const { loadConfig, getDefaultConfigPath } = await import('../shared/config.js');
    const config = loadConfig(process.env.BRAINS_CONFIG || getDefaultConfigPath());
    const project = config.projects[opts.project];
    if (!project) { console.error(`Unknown project: ${opts.project}`); process.exit(1); }
    const { owner, repo } = project.github;
    const body = `### Task Type\n\n${opts.type}\n\n### Priority\n\n${opts.priority}\n\n### Description\n\n${opts.body || opts.title}`;
    try {
      const result = execSync(
        `gh issue create --repo ${owner}/${repo} --title "${opts.title.replace(/"/g, '\\"')}" --label "brains:task" --body "${body.replace(/"/g, '\\"')}"`,
        { encoding: 'utf-8' }
      );
      console.log(`Task created: ${result.trim()}`);
    } catch { console.error('Failed to create task'); process.exit(1); }
  });

task.command('list')
  .description('List all tasks')
  .option('--project <name>', 'Filter by project')
  .action(async (opts) => {
    try {
      let tasks = await client.tasks() as any[];
      if (opts.project) tasks = tasks.filter((t: any) => t.projectName === opts.project);
      if (tasks.length === 0) { console.log('No tasks'); return; }
      for (const t of tasks) {
        console.log(`#${t.taskId}  ${t.projectName.padEnd(12)} ${t.currentPhase.padEnd(14)} [${t.priority}] "${t.title}"`);
      }
    } catch { console.error('Cannot connect to Brains'); process.exit(1); }
  });

task.command('logs <taskId>')
  .description('Stream task logs')
  .action(async (taskId: string) => {
    const { execSync } = await import('node:child_process');
    try { execSync(`tail -f ~/.brains/logs/worker.log | grep "${taskId}"`, { stdio: 'inherit' }); }
    catch { /* User pressed Ctrl+C */ }
  });

// project commands
const project = program.command('project').description('Manage projects');

project.command('add')
  .description('Register a new project')
  .requiredOption('--name <name>', 'Project name')
  .requiredOption('--repo <repo>', 'GitHub repo URL')
  .requiredOption('--path <path>', 'Local path')
  .option('--stack <stack>', 'Tech stack', '')
  .option('--test-framework <framework>', 'Test framework', '')
  .action(async (opts) => {
    const match = opts.repo.match(/github\.com\/([^/]+)\/([^/]+)/);
    if (!match) { console.error('Invalid repo URL'); process.exit(1); }
    const [, owner, repoName] = match;
    const yaml = await import('js-yaml');
    const { readFileSync, writeFileSync, existsSync, mkdirSync } = await import('node:fs');
    const { getDefaultConfigPath } = await import('../shared/config.js');
    const configPath = process.env.BRAINS_CONFIG || getDefaultConfigPath();
    mkdirSync(configPath.replace(/\/[^/]+$/, ''), { recursive: true });
    let config: any = { global: { maxConcurrentSessions: 5, githubPollInterval: 30, retryAttempts: 3, retryBackoff: 'exponential', bullBoardPort: 7420, cliPort: 7421 }, projects: {} };
    if (existsSync(configPath)) { config = yaml.load(readFileSync(configPath, 'utf-8')) as any; }
    config.projects[opts.name] = {
      repo: opts.repo, localPath: opts.path, defaultBranch: 'main', priority: 'medium',
      github: { owner, repo: repoName, projectId: 'TODO_SET_PROJECT_ID', taskLabel: 'brains:task' },
      conventions: { techStack: opts.stack || 'Not specified', testFramework: opts.testFramework || undefined, branchNaming: 'brains/{task-type}/{short-description}' },
    };
    writeFileSync(configPath, yaml.dump(config, { lineWidth: 120 }));
    console.log(`Project "${opts.name}" added to ${configPath}`);
  });

project.command('list')
  .description('List registered projects')
  .action(async () => {
    const { loadConfig, getDefaultConfigPath } = await import('../shared/config.js');
    try {
      const config = loadConfig(process.env.BRAINS_CONFIG || getDefaultConfigPath());
      for (const [name, proj] of Object.entries(config.projects)) {
        console.log(`${name.padEnd(15)} ${proj.repo.padEnd(35)} ${proj.localPath}`);
      }
    } catch { console.error('No config found. Run: brains project add'); }
  });

project.command('edit <name>')
  .description('Open project config in editor')
  .action(async () => {
    const { execSync } = await import('node:child_process');
    const { getDefaultConfigPath } = await import('../shared/config.js');
    execSync(`${process.env.EDITOR || 'vim'} ${process.env.BRAINS_CONFIG || getDefaultConfigPath()}`, { stdio: 'inherit' });
  });

// dashboard
program.command('dashboard')
  .description('Open Bull Board in browser')
  .action(async () => {
    const open = (await import('open')).default;
    await open('http://localhost:7420');
  });

// config commands
const configCmd = program.command('config').description('Manage configuration');

configCmd.command('show')
  .description('Print current config')
  .action(async () => {
    const { readFileSync } = await import('node:fs');
    const { getDefaultConfigPath } = await import('../shared/config.js');
    try { console.log(readFileSync(process.env.BRAINS_CONFIG || getDefaultConfigPath(), 'utf-8')); }
    catch { console.error('No config found'); }
  });

configCmd.command('edit')
  .description('Open config in editor')
  .action(async () => {
    const { execSync } = await import('node:child_process');
    const { getDefaultConfigPath } = await import('../shared/config.js');
    execSync(`${process.env.EDITOR || 'vim'} ${process.env.BRAINS_CONFIG || getDefaultConfigPath()}`, { stdio: 'inherit' });
  });

program.parse();
