---
name: eight-d-report
description: Run an 8D problem-solving report for a manufacturing nonconformance in Jira. Finds similar past nonconformances with their root causes and fixes, drafts the D0 to D8 report in Confluence linked to the issue, and creates the CAPA tasks. Use when a user asks for an 8D, a root cause report, a CAPA plan or corrective actions for a quality issue.
allowed-tools: find-similar-nonconformances draft-8d-report create-capa-actions
---

# 8D report for a nonconformance

Use this skill when someone asks for an 8D, a root cause report or a CAPA plan for a Jira nonconformance.

## Steps

1. Get the issue key (from the user or the Jira issue in context). If there is none, ask for it.
2. Call `find-similar-nonconformances` with the key. Summarise for the user:
   - the containment headline and due time (D3),
   - the top similar cases with match %, root cause and fix (inputs to D4 and D5),
   - that these are hypotheses to verify with 5 Whys and a fishbone (6M) review.
3. Ask whether to draft the 8D. On yes, call `draft-8d-report` and share the Confluence link.
4. Ask whether to create the CAPA tasks. On yes, call `create-capa-actions` and list the task keys.

## 8D structure the report follows

- D0 Plan and emergency response
- D1 Team
- D2 Problem description (5W2H)
- D3 Interim containment actions
- D4 Root cause and escape point (5 Whys, fishbone)
- D5 Permanent corrective actions
- D6 Implement and verify corrective actions
- D7 Prevent recurrence (PFMEA, control plan, work instructions, read-across)
- D8 Recognize the team and close

## Rules

- Never invent root causes, keys or percentages: use only what the actions return.
- Both create actions are idempotent: calling again returns the existing page or tasks.
