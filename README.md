# Hartmore NightCrew

Omega agents (Scout + Repair & Review) read SonarQube Cloud issues on a controlled sample service, hand every code change to Tirion, verify with tests and the SonarQube quality gate, open verified PRs, park anything unsafe, and write an honest morning report.

## Trust rules
Seeded debt in sample-service/ is disclosed controlled test fixtures. SonarQube finds issues independently; there are no predetermined answers. The quality gate is never changed or weakened. A repair that touches Sonar or CI config, or adds a suppression, auto-fails and is preserved as rejected evidence. Default is PR-only; auto-merge must be earned.

## Tools
Tirion (main builder, exclusive patch generator), Omega by Future AGI (agent runtime), SonarQube Cloud, Ollama local models, Claude (secondary auditor only).

## Run it
Node 22.18 or newer. Ollama with qwen3:8b pulled. Then: npm test, and npm start. No private accounts and no paid API are required.

## Pull the plug
State is checkpointed under runs/. Stop the process mid-job and restart it; it resumes without repeating completed steps.
