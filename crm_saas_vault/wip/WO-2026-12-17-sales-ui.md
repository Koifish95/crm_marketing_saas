---
type: work-order
status: active
id: WO-2026-12-17-sales-ui
milestone: none
decision_refs:
  - ADR-Product-Owned-Domains-Shared-Foundation
base_sha: "8e9b8afbae64d09aecd75fea4cae0373f1c20f6f"
authorized: yes
authorized_scope: |
  Scott authorized tracker #1 and its assigned slices to redesign all Sales routes, using Pine default and Charcoal dark, Sales-local components, interaction improvements, tests and documentation. Preserve behavior.
forbidden_scope: |
  No other products, shared core changes, migrations, production data, infrastructure, live outreach, deployment, destructive Docker actions, S7 or C3.
expected_outputs: [code, tests, durable_docs]
durable_docs: [Current-State.md, project-state.yaml, Sales-UI.md]
---
Code-shipped requires verified route coverage, functional regression tests, desktop/mobile visual QA in both themes and reviewed merges. Scott retains final acceptance. Each child stops at its own PR. Only the closeout task writes the return, updates durable notes and archives this order. No next milestone.
