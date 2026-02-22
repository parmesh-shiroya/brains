# Brains — AI Task Orchestrator

**Date:** 2026-02-23
**Status:** Approved

## Overview

Brains is an automated AI work system that accepts development tasks, queues them per-project, runs them through a full development workflow via Claude Code sessions (using the superpowers plugin), handles human-in-the-loop interactions, and delivers pull requests for review.

## Decisions

| Decision | Choice | Rationale |
|----------|--------|-----------|
| Input method | CLI + GitHub Issues, monitor via GitHub Projects | Rich issue interface, CLI for convenience, kanban for monitoring |
| Human-in-the-loop | Project config + autonomous brainstorm + GitHub Issue comments fallback | Minimizes interruptions, Claude uses conventions to self-answer 80% of questions |
| Runtime | Local Mac daemon | Simple, active monitoring during early development |
| Language | TypeScript / Node.js | Natural fit for orchestrating Claude Code CLI, type safety for task models |
| Queue | Redis + BullMQ | Battle-tested, per-queue concurrency, job persistence, retry, priority support |
| Scale target | 10+ projects, 100+ tasks | Global concurrency cap protects system resources |
| Project mapping | One project = one repo | Clean separation, uniform handling including "research" repo |
| Project registration | Config file (~/.brains/config.yml) + CLI commands | Inspectable source of truth, CLI for convenience |
| Claude invocation | CLI with session resume (--session-id, --resume) | Battle-tested, full superpowers/skills support, JSON output mode |
| GitHub integration | gh CLI for everything | Already authenticated, no token management, one less dependency |
| Error recovery | Retry 3x with exponential backoff, then pause + notify | Resilient to transient failures, escalates to human when stuck |
| Architecture | Two-process (orchestrator + worker pool) via Redis | Worker crash isolation, independent restarts, clean separation |

## Architecture

Two processes connected via Redis:

```
┌──────────────────────────────────────────────────────┐
│                      YOUR MAC                        │
│                                                      │
│  ┌──────────────┐            ┌─────────────────────┐ │
│  │ ORCHESTRATOR  │            │   WORKER POOL       │ │
│  │               │   Redis    │                     │ │
│  │ • GitHub      │◄──────────►│ • BullMQ consumer   │ │
│  │   poller      │            │ • Spawns claude CLI │ │
│  │ • BullMQ      │            │ • Max N concurrent  │ │
│  │   producer    │            │ • Reports progress  │ │
│  │ • CLI API     │            │ • Detects questions  │ │
│  │ • Bull Board  │            └─────────────────────┘ │
│  └──────────────┘                                     │
│         │                                             │
│         ▼                                             │
│  ┌──────────────┐                                     │
│  │    Redis      │                                    │
│  │  • Job queues │                                    │
│  │  • Job state  │                                    │
│  │  • Sessions   │                                    │
│  └──────────────┘                                     │
│         │                                             │
└─────────┼─────────────────────────────────────────────┘
          ▼
   ┌──────────────┐
   │   GitHub      │
   │  • Issues     │
   │  • Projects   │
   │  • PRs        │
   │  • Comments   │
   └──────────────┘
```

**Orchestrator** — Polls GitHub Issues every 30s for new tasks (label: `brains:task`), creates BullMQ jobs, serves CLI API (localhost:7421), hosts Bull Board dashboard (localhost:7420), listens for worker progress events, updates GitHub Projects board.

**Worker Pool** — Consumes jobs from all project queues, enforces global concurrency cap (max 5 Claude sessions), spawns `claude` CLI per job phase, parses JSON output to detect questions/status/completion, reports progress through Redis.

**Redis** — BullMQ job storage and state, session ID mapping, inter-process communication via BullMQ events. Configured with AOF persistence for crash recovery.

## Configuration

Source of truth: `~/.brains/config.yml`

```yaml
global:
  maxConcurrentSessions: 5
  githubPollInterval: 30          # seconds
  retryAttempts: 3
  retryBackoff: "exponential"     # 30s → 60s → 120s
  bullBoardPort: 7420
  cliPort: 7421

projects:
  webapp:
    repo: "github.com/you/webapp"
    localPath: "/Users/you/code/webapp"
    defaultBranch: "main"
    priority: "medium"
    github:
      owner: "you"
      repo: "webapp"
      projectId: "PVT_xxx"
      taskLabel: "brains:task"
    conventions:
      techStack: "Next.js, TypeScript, Tailwind, Prisma"
      testFramework: "vitest"
      patterns: |
        - Use server components by default
        - API routes in /app/api/
        - All DB access through Prisma
        - Follow existing component patterns in /components/ui/
      branchNaming: "brains/{task-type}/{short-description}"

  research:
    repo: "github.com/you/research"
    localPath: "/Users/you/code/research"
    defaultBranch: "main"
    priority: "low"
    github:
      owner: "you"
      repo: "research"
      projectId: "PVT_zzz"
      taskLabel: "brains:task"
    conventions:
      techStack: "Markdown"
      patterns: |
        - One markdown file per research topic in /findings/
        - Include sources and references
```

CLI to register projects: `brains project add --name=mobile --repo=github.com/you/mobile --path=/Users/you/code/mobile --stack="React Native, TypeScript"`

## Task Lifecycle

### GitHub Projects Board Columns

Backlog → Brainstorming → Awaiting Input → Planning → Executing → Code Review → PR Ready → Done

### Custom Fields on Task Cards

- Project (select) — which project/repo
- Priority (select) — critical / high / medium / low
- Session ID (text) — Claude session ID for resumability
- Branch (text) — feature branch name
- PR URL (text) — link to pull request
- Task Type (select) — feature / bugfix / research / refactor

### Workflow Pipeline (5 Phases)

Each task flows through 5 sequential phases using superpowers skills, all within a single Claude session for full context preservation.

**Phase 1 — Brainstorming**
```bash
claude -p "/superpowers:brainstorming {task description}" \
  --session-id brains-{project}-{taskId} \
  --output-format json \
  --allowedTools "Bash,Read,Write,Edit,Glob,Grep,Task" \
  --cwd {projectPath}
```
Claude explores the idea, uses project conventions from config. If it needs input, the system pauses and posts a question on the GitHub Issue. Output: design document.

**Phase 2 — Planning**
```bash
claude -p "/superpowers:writing-plans" \
  --session-id brains-{project}-{taskId} \
  --resume --output-format json --cwd {projectPath}
```
Breaks the approved design into bite-sized implementation tasks with exact file paths, code, and verification steps.

**Phase 3 — Executing**
```bash
claude -p "/superpowers:executing-plans" \
  --session-id brains-{project}-{taskId} \
  --resume --output-format json --cwd {projectPath}
```
Executes the plan task-by-task with two-stage review (spec compliance, then code quality).

**Phase 4 — Code Review**
```bash
claude -p "/superpowers:requesting-code-review" \
  --session-id brains-{project}-{taskId} \
  --resume --output-format json --cwd {projectPath}
```
Self-review against the plan. Critical issues block progress and trigger retry.

**Phase 5 — Finishing**
```bash
claude -p "/superpowers:finishing-a-development-branch" \
  --session-id brains-{project}-{taskId} \
  --resume --output-format json --cwd {projectPath}
```
Verifies tests pass, creates PR via `gh pr create`, posts PR link on the issue.

### Phase Checkpointing

After each phase completes, the worker updates the job's progress in Redis with the current phase. If the worker crashes, on restart it reads the checkpoint and resumes from the last completed phase — not from scratch.

### Human-in-the-Loop (Awaiting Input)

1. Worker parses Claude's JSON output and detects a question pattern
2. Worker emits `needs_input` event via Redis
3. Orchestrator posts the question as a GitHub Issue comment
4. Job enters delayed state in BullMQ
5. Orchestrator polls the issue for new comments every 30s
6. When human reply detected, orchestrator promotes the delayed job
7. Worker resumes the Claude session with the answer
8. Staleness: reminder at 24h, auto-return to Backlog at 72h

## Queue Design

### Concurrency Model

- One BullMQ queue per project, each with `concurrency: 1` (sequential within project)
- Global concurrency cap via Redis semaphore (default: 5 concurrent Claude sessions)
- Multiple projects run in parallel, tasks within a project run sequentially

### Job Priority

- critical → priority 1
- high → priority 2
- medium → priority 3
- low → priority 4

Critical bugfixes jump ahead of queued feature work within the same project queue.

### Job Data Structure

```typescript
interface BrainsJob {
  taskId: string;
  projectName: string;
  title: string;
  description: string;
  taskType: "feature" | "bugfix" | "research" | "refactor";
  priority: "critical" | "high" | "medium" | "low";
  sessionId: string;
  currentPhase: "brainstorm" | "planning" | "executing" | "code_review" | "finishing";
  branchName: string;
  prUrl: string | null;
  attempts: number;
  createdAt: string;
  metadata: {
    issueUrl: string;
    projectItemId: string;
  };
}
```

## Error Handling

### 1. Claude Session Crashes
Increment attempt counter. If attempts < 3: restart from current phase checkpoint. If attempts >= 3: move to "Awaiting Input", comment on issue with error details. Release global concurrency slot.

### 2. Claude Session Hangs
Timeout watchdog — no JSON output for 10 minutes. Kill claude process (SIGTERM, then SIGKILL after 10s). Treat as crash, apply retry logic.

### 3. GitHub API Failures (gh CLI)
Retry with exponential backoff (1s → 2s → 4s → 8s), max 5 retries. If GitHub is down: queue status updates in Redis, flush when API recovers. Never let a GitHub failure kill a Claude session.

### 4. Redis Crashes
BullMQ auto-reconnects. All jobs survive in Redis (AOF persistence). If Redis is truly dead: both processes halt gracefully. On Redis restart: BullMQ recovers all state automatically.

### 5. Orchestrator/Worker Process Crashes
pm2 auto-restarts. On startup: reconcile state — scan queues for active/stalled jobs, re-sync GitHub Projects board, resume polling. No jobs lost (stored in Redis).

### 6. Mac Sleeps / Restarts
pm2 configured for auto-start on boot (pm2 startup + pm2 save). Redis AOF persistence — no data loss. On wake: same reconciliation as crash recovery.

### 7. Duplicate Task Detection
Same GitHub Issue ID already in queue → skip enqueue, log warning.

### 8. Branch Conflicts
Git operations fail → attempt auto-rebase. If conflicts: pause task, comment on issue with conflict details, move to "Awaiting Input".

## GitHub Integration

All GitHub operations use `gh` CLI — no Octokit dependency, no token management.

### Task Intake
- Orchestrator polls: `gh issue list --repo {owner}/{repo} --label "brains:task" --json number,title,body,labels --state open`
- Parse issue body using issue template fields (task type, priority, description)
- Add label `brains:processing` to prevent re-pickup
- Create GitHub Projects card

### Issue Template
`.github/ISSUE_TEMPLATE/brains-task.yml` with dropdowns for task type and priority, textarea for description.

### Status Updates
Every phase transition triggers: `gh project item-edit` to move card to the corresponding column.

### Comments
Questions posted as: `gh issue comment {number} --repo {owner}/{repo} --body "..."`
Replies detected by polling: `gh issue view {number} --repo {owner}/{repo} --json comments`

### PR Creation
Claude creates PR via `gh pr create` during finishing phase. Orchestrator captures PR URL, updates Projects card, posts final comment on issue.

## CLI Design

```
brains
├── start                     # Start orchestrator + workers via pm2
├── stop                      # Stop everything gracefully
├── restart                   # Restart all processes
├── status                    # Running processes, queue depths, active sessions
├── task
│   ├── add --project --title --body --type --priority
│   ├── list [--project] [--status]
│   ├── pause <taskId>
│   ├── resume <taskId>
│   ├── retry <taskId>
│   ├── cancel <taskId>
│   └── logs <taskId>
├── project
│   ├── add --name --repo --path --stack --test-framework
│   ├── list
│   ├── edit <name>
│   └── remove <name>
├── dashboard                 # Open Bull Board (localhost:7420)
└── config
    ├── show
    └── edit
```

Built with commander.js. Commands talk to orchestrator via local HTTP API on port 7421.

## Project Structure

```
brains/
├── package.json
├── tsconfig.json
├── src/
│   ├── orchestrator/
│   │   ├── index.ts              # Entry point
│   │   ├── poller.ts             # GitHub polling loop
│   │   ├── enqueuer.ts           # Issue → BullMQ job
│   │   ├── status-sync.ts        # Worker events → GitHub Projects
│   │   ├── input-handler.ts      # Detect replies → resume jobs
│   │   └── api.ts                # Local HTTP API for CLI
│   ├── worker/
│   │   ├── index.ts              # Entry point
│   │   ├── pipeline.ts           # Phase state machine
│   │   ├── claude-runner.ts      # Spawn claude CLI, parse output
│   │   ├── session-manager.ts    # Session IDs, resume, checkpoints
│   │   ├── semaphore.ts          # Global concurrency limiter
│   │   └── output-parser.ts      # Parse Claude JSON for status/questions
│   ├── shared/
│   │   ├── config.ts             # Load ~/.brains/config.yml
│   │   ├── queue.ts              # BullMQ queue factory
│   │   ├── redis.ts              # Redis connection
│   │   ├── github.ts             # gh CLI wrapper
│   │   ├── logger.ts             # Pino structured logging
│   │   ├── types.ts              # TypeScript interfaces
│   │   └── constants.ts          # Phase names, status mappings
│   └── cli/
│       ├── index.ts              # Commander setup
│       ├── commands/
│       │   ├── start.ts
│       │   ├── stop.ts
│       │   ├── status.ts
│       │   ├── task.ts
│       │   ├── project.ts
│       │   ├── dashboard.ts
│       │   └── config.ts
│       └── api-client.ts         # HTTP client to orchestrator
├── tests/
│   ├── unit/
│   └── integration/
└── scripts/
    ├── setup.sh                  # Install Redis, pm2, configure startup
    └── ecosystem.config.js       # pm2 config
```

## Monitoring

- **Logging:** Pino structured JSON logs to `~/.brains/logs/`. Levels: ERROR, WARN, INFO, DEBUG. Every entry includes taskId, project, phase, sessionId.
- **Bull Board:** Web dashboard at localhost:7420. Real-time queue visibility, job inspection, retry/remove actions.
- **Health endpoint:** localhost:7421/health returns system status, Redis connection, active workers, queue depths, last poll time.
- **CLI:** `brains status` shows running processes, active tasks with progress bars, queued tasks, paused tasks.
- **Log rotation:** pm2-logrotate, 10MB max, 30 files retained, compressed.

## Tech Stack

- **Runtime:** Node.js + TypeScript
- **Queue:** BullMQ + Redis
- **Process manager:** pm2
- **CLI framework:** commander.js
- **Logger:** pino
- **Dashboard:** @bull-board/express
- **GitHub:** gh CLI
- **AI:** claude CLI (Claude Code with superpowers plugin)
- **Config:** yaml (js-yaml)
- **Validation:** zod (config and job schema validation)
- **HTTP:** fastify (lightweight API server)
