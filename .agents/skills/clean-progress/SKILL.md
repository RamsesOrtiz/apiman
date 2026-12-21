---
name: clean-progress
description: >-
  Cleanup and maintenance runbook for plans/PROGRESS.md in apiman. Use after
  adding a new progress log entry or whenever plans/PROGRESS.md becomes noisy,
  stale, or overly detailed.
---

# Clean `plans/PROGRESS.md`

Keep [PROGRESS.md](../../../plans/PROGRESS.md) a short, accurate handoff index rather than a full changelog or copy of the detailed plans. Run this cleanup after adding a new log entry and before finishing the task.

## Steps

1. **Read `plans/PROGRESS.md` and check linked plans**
   - Review the entire file from top to bottom.
   - Confirm every linked plan file exists under `plans/` and check each plan's current status/checklist so the snapshot matches reality.

2. **Refresh the live sections**
   - Rewrite **Current snapshot**, **Resume here**, and **Known issues and notes** so they describe only the current state.
   - Remove next steps that are completed or no longer valid.
   - Remove notes for issues that have been fixed.

3. **Condense and merge the progress log**
   - Keep each log entry to one or two lines: what changed, key decisions, and verification actually performed (or why it was not run).
   - Move deep details (file-by-file changes, investigations, measurements) into the relevant plan, or omit them if they are no longer useful.
   - Merge consecutive entries about the same topic (for example, several revisions of one plan on the same day) into a single entry.

4. **Remove duplication without losing history**
   - Do not repeat rules already stated in `AGENTS.md` or content already captured in the linked plans; link to them instead.
   - **Never remove** a record of verification results, unverified work, or decisions that are still in effect—condense them instead.

5. **Verify consistency before finishing**
   - Confirm all relative links to plans resolve.
   - Confirm the snapshot, phase, and next step agree with the linked plans' statuses and checklists.
   - Confirm the table formatting and chronological order of the progress log are intact.
