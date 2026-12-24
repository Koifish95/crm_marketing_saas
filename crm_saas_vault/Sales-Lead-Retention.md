---
type: note
status: current
area: sales
updated: 2026-12-24
aliases:
  - Lead retention
  - Deleted leads
tags:
  - saas
  - sales
---

# Sales lead retention

Plan for keeping every Sales lead, including ones the owner deletes. Linked from [[Current-State]] and [[Sales-UI]]. Step 1 is built (issue #85). Steps 2 and 3 are not.

A delete marks `sales_leads.deleted_at` and `deleted_by_user_id`. The row, its notes and its activities stay. Restore clears the marker. Nothing is purged at any step.

| Step | What | When |
|---|---|---|
| 1 | Index, and the deleted filter runs in the database | Now |
| 2 | The leads list loads in pages; the dashboard and the duplicate check count and match in the database instead of loading every lead | An instance passes about 5,000 leads, or its leads list takes longer than 1 second |
| 3 | Leads deleted more than 12 months ago move to an archive table with their notes and activities, in one transaction and after a verified backup. They stay searchable with the Deleted filter and can be restored. Reports read both tables | An instance passes about 25,000 leads after step 2, and deleted leads are more than half of them |

The figures above are starting points to adjust from real timings. Check them when an instance is upgraded. A legal request to erase a person's data is a separate decision. This marker does not cover it.
