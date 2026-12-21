---
name: Agent-Ready Task
about: Scoped feature, primitive, or improvement designed to be picked up by a human or AI agent
title: ""
labels: []
assignees: []
---

## Goal
<!-- 1–2 sentences: what does this unlock for users or the sandbox? -->

## Primitives & Touchpoints
<!-- Which packages/extension points does this build on? e.g. @blocks/core Command, tools/registry.ts, ModelRoom DO -->
- 

## Acceptance Criteria
- [ ] 
- [ ] 

## Verification
- `SKIP_ENV_VALIDATION=1 npm run check` passes (`typecheck`, `lint`, `test:unit`)
- Unit tests added for new domain logic / endpoints
- For village tasks: headless proof captured (`npm run village -- inspect --json`, plus `apply`/`step` fixtures as needed)
- For village visual craft changes: Hero Studio capture attached when a dev server/Playwright is available (`node scripts/village-capture.mjs` → `.village-proof/`; skipped captures are noted explicitly)
