import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { loadConfig, validateConfig } from '../../src/shared/config.js';
import { writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

describe('config', () => {
  const testDir = join(tmpdir(), 'brains-test-config');
  const configPath = join(testDir, 'config.yml');

  const validConfig = `
global:
  maxConcurrentSessions: 5
  githubPollInterval: 30
  retryAttempts: 3
  retryBackoff: exponential
  bullBoardPort: 7420
  cliPort: 7421

projects:
  webapp:
    repo: "github.com/test/webapp"
    localPath: "/tmp/webapp"
    defaultBranch: "main"
    priority: "medium"
    github:
      owner: "test"
      repo: "webapp"
      projectId: "PVT_xxx"
      taskLabel: "brains:task"
    conventions:
      techStack: "TypeScript"
      branchNaming: "brains/{task-type}/{short-description}"
`;

  beforeEach(() => {
    mkdirSync(testDir, { recursive: true });
  });

  afterEach(() => {
    rmSync(testDir, { recursive: true, force: true });
  });

  it('loads and validates a valid config file', () => {
    writeFileSync(configPath, validConfig);
    const config = loadConfig(configPath);
    expect(config.global.maxConcurrentSessions).toBe(5);
    expect(config.projects.webapp.github.owner).toBe('test');
  });

  it('throws on missing config file', () => {
    expect(() => loadConfig('/nonexistent/config.yml')).toThrow('Config file not found');
  });

  it('throws on invalid YAML', () => {
    writeFileSync(configPath, 'invalid: yaml: content: [');
    expect(() => loadConfig(configPath)).toThrow();
  });

  it('throws on missing required fields', () => {
    writeFileSync(configPath, 'global:\n  maxConcurrentSessions: 5\n');
    expect(() => loadConfig(configPath)).toThrow();
  });

  it('throws on invalid priority value', () => {
    const bad = validConfig.replace('priority: "medium"', 'priority: "urgent"');
    writeFileSync(configPath, bad);
    expect(() => loadConfig(configPath)).toThrow();
  });

  it('validates maxConcurrentSessions is positive', () => {
    const bad = validConfig.replace('maxConcurrentSessions: 5', 'maxConcurrentSessions: 0');
    writeFileSync(configPath, bad);
    expect(() => loadConfig(configPath)).toThrow();
  });
});
