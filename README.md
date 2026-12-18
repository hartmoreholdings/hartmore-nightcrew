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

## Pull the plug
State is checkpointed in the run directory: `state.json` tracks progress, `ledger.jsonl` is a hash-chained event log, and `external-actions.jsonl` records actions by idempotency key.

For a live drill, add `--step-delay-ms 5000` to the `run` command, kill it mid-run, then rerun the same command. Completed steps are skipped. External actions are reconciled by idempotency key and never repeated, even if the process stopped between the action and its checkpoint. An interrupted soak resumes its heartbeat count in the same directory.

Invalid agent output parks the run and preserves the raw output. Out-of-scope paths are refused before any external action. Unsafe merges are refused and the decision is recorded in the morning report.
