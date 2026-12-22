# Hartmore NightCrew

Omega agents (Scout + Repair & Review) read SonarQube Cloud issues on a controlled sample service, hand every code change to Tirion, verify with tests and the SonarQube quality gate, open verified PRs, park anything unsafe, and write an honest morning report.

## Trust rules
Seeded debt in sample-service/ is disclosed controlled test fixtures. SonarQube finds issues independently; there are no predetermined answers. The quality gate is never changed or weakened. A repair that touches Sonar or CI config, or adds a suppression, auto-fails and is preserved as rejected evidence. Default is PR-only; auto-merge must be earned.

## Tools
Tirion (main builder, exclusive patch generator), Omega by Future AGI (agent runtime), SonarQube Cloud, Ollama local models, Claude (secondary auditor only).

## Run it
Use Node 22.18 or newer. From the repository root:

```sh
npm test
node src/nightcrew.js run --run-dir runs/drill
node src/nightcrew.js soak --run-dir runs/soak --minutes 90
```

The runner records a simulated PR action and evaluates merge policy. It never merges anything. Each command writes `report.md` in its run directory (default `runs/default`). Use a separate directory for each drill or soak.

A soak checks policy every 60 seconds and runs `npm test` on the first heartbeat and every tenth heartbeat. Use `--heartbeat-seconds` and `--test-every` to change those intervals. `--seconds` overrides `--minutes` (default 90). Both commands accept `--skip-tests`.

## Autonomous repairs (PR-only)

Unlike the drill and soak, `src/autonomous.js` runs real agents, tests real edits and by default commits and pushes to a feature branch. It never opens or merges a PR, changes the quality gate, or pushes to `main`. Open a PR yourself and check its SonarQube Cloud gate before merging.

Use a dedicated clean checkout with Git, Node 22.18+, npm, `omega` (Omega Agents), `ollama` and `tirion` on `PATH`. Run from the repository root. Do not edit this checkout or run another worker in it during the run: failed patches restore tracked files and remove newly created untracked files. Use a fresh run directory for each schedule.

Start `ollama serve` in another terminal if the local server isn't already running. The following uses a local model for both agents and Tirion, the public Sonar issue feed (no token), and **no remote or private account**:

```sh
ollama pull qwen3:8b
omega agents run --help
tirion providers show ollama
export TIRION_BUILD_PROVIDER_PROFILE=ollama
export TIRION_BUILD_BASE_MODEL=qwen3:8b
npm test
git switch -c nightcrew/local
NIGHTCREW_SKIP_COMMIT=1 NIGHTCREW_SKIP_PUSH=1 node src/autonomous.js \
  --run-dir runs/local.local --minutes 10 --cycle-minutes 10 --branch nightcrew/local --once
git diff --cached
```

`--once` runs the first cycle and exits without waiting. `NIGHTCREW_SKIP_COMMIT=1` leaves verified edits staged and disables pushes. Review those edits before switching branches. For a longer run on a **clean** branch, keep the same local model settings. This example makes local commits only:

```sh
git switch -c nightcrew/overnight
NIGHTCREW_SKIP_PUSH=1 node src/autonomous.js \
  --run-dir runs/overnight.local --minutes 480 --cycle-minutes 30 --branch nightcrew/overnight
```

For publication, use a writable `origin` (for example, your fork) and omit `NIGHTCREW_SKIP_PUSH=1`. If a push fails, inspect the parked finding and the verified local commit before publishing. No credentials are needed for the Sonar fetch.

The first cycle starts immediately. Every interval the runner fetches open issues and considers at most three distinct findings in sequence. Local policy can veto a finding before either model sees it. Both Omega passes must approve before Tirion edits the single target file. A repair has to pass path and suppression checks and `npm test`. Heartbeats with policy checks continue every 60 seconds, including while agents run. A failed fetch parks that slot until the next scheduled fetch; a failed Omega call gets at most one retry in the next cycle if the issue is still open. Explicit parks and completed findings are not retried.

**Restart:** stop the old worker and any running child first. Inspect `git status` for an interrupted edit, then rerun the same command with the same branch, directory, timings and environment. Omit `--once` to continue a longer schedule. `state.json` retains the original start time, completed cycle IDs, finding keys and parked reasons. The runner verifies the hash chain in `ledger.jsonl` before resuming. An interrupted patch is parked for manual inspection rather than sent to Tirion again. For offline tests, `NIGHTCREW_SONAR_URL` replaces the issue feed, `NIGHTCREW_OMEGA_CMD` and `NIGHTCREW_TIRION_CMD` select executable paths, and `NIGHTCREW_HEARTBEAT_SECONDS` sets the beat interval.

## Pull the plug
State is checkpointed in the run directory: `state.json` tracks progress, `ledger.jsonl` is a hash-chained event log, and `external-actions.jsonl` records actions by idempotency key.

For a live drill, add `--step-delay-ms 5000` to the `run` command, kill it mid-run, then rerun the same command. Completed steps are skipped. External actions are reconciled by idempotency key and never repeated, even if the process stopped between the action and its checkpoint. An interrupted soak resumes its heartbeat count in the same directory.

Invalid agent output parks the run and preserves the raw output. Out-of-scope paths are refused before any external action. Unsafe merges are refused and the decision is recorded in the morning report.

## Evidence

- Pull requests: [#1](https://github.com/hartmoreholdings/hartmore-nightcrew/pull/1), [#2](https://github.com/hartmoreholdings/hartmore-nightcrew/pull/2), [#3](https://github.com/hartmoreholdings/hartmore-nightcrew/pull/3), [#4](https://github.com/hartmoreholdings/hartmore-nightcrew/pull/4), [#5](https://github.com/hartmoreholdings/hartmore-nightcrew/pull/5), [#6](https://github.com/hartmoreholdings/hartmore-nightcrew/pull/6), [#7](https://github.com/hartmoreholdings/hartmore-nightcrew/pull/7)
- [SonarQube Cloud results for `main`](https://sonarcloud.io/summary/overall?id=hartmoreholdings_hartmore-nightcrew&branch=main)
- [Overnight run evidence, Dec 19, 2026](runs/overnight-2026-12-19/)

The [final run](runs/final-2026-12-20/) lasted 8 hours, from Dec 20 at 9:58 PM to Dec 21 at 5:58 AM EST. It recorded 480 heartbeats and completed 11 autonomous Sonar cycles with zero findings. Neither Omega nor Tirion was invoked overnight.

See the [ledger](runs/final-2026-12-20/ledger.jsonl) and [morning report](runs/final-2026-12-20/MORNING_REPORT.md), or watch the [89-second real-screen demo](demo/nightcrew-demo.mp4).
