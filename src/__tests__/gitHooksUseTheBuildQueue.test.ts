/**
 * 2026-12-22: a commit's tests ran at 100 % CPU beside another session's build, because both git hooks
 * started vitest and the type-check directly instead of through the machine's build queue.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import * as path from 'node:path';
import * as fs from 'node:fs';
import * as os from 'node:os';

const hooks = path.resolve(__dirname, '../../scripts/git-hooks');
let home = '';
let env: NodeJS.ProcessEnv = {};

function script(file: string, body: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `#!/bin/sh\n${body}\n`);
  fs.chmodSync(file, 0o755);
}
/** Commands the fake queue was asked to run, without its own flags. */
const queued = () => {
  const log = path.join(home, 'queue.log');
  return fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').filter(Boolean) : [];
};

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'hook-queue-'));
  env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_') && k !== 'VITEST'));
  env.HOME = home;
  env.TMPDIR = home;
  script(path.join(home, '.claude/bin/buildq'),
    `while [ "$1" != "--" ]; do shift; done; shift; echo "$*" >> "${home}/queue.log"; exec "$@"`);
});
afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

function runSuites(): number | null {
  const snap = path.join(home, 'snap');
  script(path.join(snap, 'node_modules/.bin/vitest'), 'case "$*" in *red*) exit 1;; esac');
  fs.mkdirSync(path.join(snap, 'server'), { recursive: true });
  return spawnSync('bash', ['-c',
    `set -euo pipefail; . "${hooks}/snapshot.sh"; SNAP="${snap}"; run_vitest_suites -- src/a.test.ts server/src/red.test.ts`,
  ], { env, encoding: 'utf8' }).status;
}

describe('git hooks run their heavy work through the build queue', { timeout: 60000 }, () => {
  it('queues both vitest runs and still reports a red suite', () => {
    expect(runSuites()).toBe(1);
    expect(queued()).toEqual([
      './node_modules/.bin/vitest run --config vite.config.ts src/a.test.ts',
      '../node_modules/.bin/vitest run --config vitest.config.ts src/red.test.ts',
    ]);
  });

  it('runs directly inside a vitest run, which already holds the test lane, and where no queue is installed', () => {
    env.VITEST = 'true';
    expect(runSuites()).toBe(1);
    expect(queued()).toEqual([]);
    delete env.VITEST;
    fs.rmSync(path.join(home, '.claude'), { recursive: true });
    expect(runSuites()).toBe(1);
  });

  it('the push gate queues the type-check in the build lane and the fast tier in the test lane', () => {
    const repo = path.join(home, 'repo');
    fs.mkdirSync(repo);
    const git = (...a: string[]) => execFileSync('git', a, { cwd: repo, encoding: 'utf8', env }).trim();
    git('init', '-q', '-b', 'main');
    git('config', 'user.email', 't@t');
    git('config', 'user.name', 't');
    fs.writeFileSync(path.join(repo, 'package.json'), JSON.stringify({
      name: 'fake', version: '0.0.0', scripts: { 'type-check': 'touch "$HOME/checked"', 'test:ci': 'true' },
    }));
    git('add', '.');
    git('commit', '-q', '-m', 'x');
    const r = spawnSync('bash', [path.join(hooks, 'pre-push')], {
      cwd: repo, env, encoding: 'utf8',
      input: `refs/heads/main ${git('rev-parse', 'HEAD')} refs/heads/main ${'0'.repeat(40)}\n`,
    });
    expect(r.stderr).toContain('all checks passed');
    expect(fs.existsSync(path.join(home, 'checked'))).toBe(true);
    const [typeCheck, fastTier] = queued();
    // The queue's own rule for its test lane (LIGHT_CMD in buildq).
    const testLane = /--noEmit|type-?check|vitest|npm (run )?test/;
    expect(typeCheck).not.toMatch(testLane);
    expect(fastTier).toMatch(testLane);
  });
});
