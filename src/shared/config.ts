import { readFileSync, existsSync } from 'node:fs';
import { z } from 'zod';
import yaml from 'js-yaml';
import type { BrainsConfig } from './types.js';

const projectGithubSchema = z.object({
  owner: z.string().min(1),
  repo: z.string().min(1),
  projectId: z.string().min(1),
  taskLabel: z.string().default('brains:task'),
});

const projectConventionsSchema = z.object({
  techStack: z.string().min(1),
  testFramework: z.string().optional(),
  patterns: z.string().optional(),
  branchNaming: z.string().default('brains/{task-type}/{short-description}'),
});

const projectConfigSchema = z.object({
  repo: z.string().min(1),
  localPath: z.string().min(1),
  defaultBranch: z.string().default('main'),
  priority: z.enum(['critical', 'high', 'medium', 'low']).default('medium'),
  github: projectGithubSchema,
  conventions: projectConventionsSchema,
});

const globalConfigSchema = z.object({
  maxConcurrentSessions: z.number().int().positive().default(5),
  githubPollInterval: z.number().int().positive().default(30),
  retryAttempts: z.number().int().positive().default(3),
  retryBackoff: z.enum(['exponential', 'linear']).default('exponential'),
  bullBoardPort: z.number().int().positive().default(7420),
  cliPort: z.number().int().positive().default(7421),
});

const brainsConfigSchema = z.object({
  global: globalConfigSchema,
  projects: z.record(z.string(), projectConfigSchema).refine(
    (projects) => Object.keys(projects).length > 0,
    { message: 'At least one project must be defined' }
  ),
});

export function validateConfig(raw: unknown): BrainsConfig {
  return brainsConfigSchema.parse(raw) as BrainsConfig;
}

export function loadConfig(path: string): BrainsConfig {
  if (!existsSync(path)) {
    throw new Error(`Config file not found: ${path}`);
  }
  const content = readFileSync(path, 'utf-8');
  const raw = yaml.load(content);
  return validateConfig(raw);
}

export function getDefaultConfigPath(): string {
  const home = process.env.HOME || process.env.USERPROFILE || '~';
  return `${home}/.brains/config.yml`;
}
