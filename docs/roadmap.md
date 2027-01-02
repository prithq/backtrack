# Roadmap

These are directions for discussion, without release dates or commitments.

## Implemented in this checkout

The [maintenance inbox](part9-maintenance-inbox.md) combines repository
activity, evidence and personal workflow. Confirmed triage, saved views,
bulk issue actions, action history and in-app notifications are implemented.
[Policy evaluations](part11-policy-shadow-mode.md) only simulate recommendations.

## Open work

- **Release preparation.** Decide project licensing, verify asset provenance,
  package [third-party notices](../THIRD_PARTY_NOTICES.md) and verify
  [schema consistency](testing.md#schema-drift).
- **Maintainer feedback.** Validate ranking thresholds and health weights
  against real workflows. See [design questions](../DESIGN.md).
- **Triage.** Explore review and merge permissions, bulk retry and export.
  These operations need clear confirmation and recovery behavior.
- **Automation.** Graduated Autopilot has a disabled execution foundation in this
  baseline. Any initial execution proposal is limited to adding or removing
  issue labels. Full Act is unsupported.
- **Intelligence.** Repository evidence and inbox ranking remain deterministic.
  The [workspace settings](stage15a1-workspace-intelligence.md) and bounded
  [relationship](stage15b-semantic-maintenance.md), [readiness](stage15c-contribution-gate.md)
  and [writing](stage15d-maintenance-writing.md) previews have API routes.
  Treat synthetic examples separately from live GitHub analysis.

Use the [contribution guide](../CONTRIBUTING.md) to propose a specific workflow.
