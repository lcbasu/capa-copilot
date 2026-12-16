# CAPA Copilot

Root cause in minutes, inside Jira. A Forge app for manufacturing and regulated quality teams.
When a nonconformance is logged in Jira, CAPA Copilot:

- ranks similar past nonconformances with their root cause and fix (Jira issue panel),
- states the containment due time and actions from the severity,
- drafts a D0–D8 8D report as a Confluence page, linked both ways with the issue,
- creates the CAPA tasks (containment, root-cause check, corrective actions, verification, prevention) as linked Jira sub-tasks,
- answers follow-ups in Rovo chat ("Has supplier lot L-0912 caused other problems?") through the CAPA Copilot agent.

Scoring is deterministic and tested. The app makes no paid model calls and does not use the Forge LLM module. Rovo phrases the answers; the facts come from the same core the panel uses.

## Try it (judges)

1. Install: [install link](https://developer.atlassian.com/console/install/b484e5ee-0d01-4527-8abd-6871e4c1b44b?signature=AYABeCtZAa4%2Fws%2BB6K%2BBd98Kz2AAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBOGST5kB9O%2FpCdPwxrTTRlgAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDOXAH2uHx3tonO2g8gIBEIA7e6NdCpvI3naa8X0i%2BCKx79ER4QdMIw2Ki%2FV2yMfSWRfJOwXE0mT8L7RirYZPwzOBcsEUyHoXlk5Sm3MAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgFgxYTfKOOUzZ9rgRIdQ6ZIAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMSLgnULsBq36TfifvAgEQgDvYPkDLqspRRqYIK5XQyesbV%2FaYJjJXXOh%2F8ti5AVWSw2QAn4%2Bb1RO6k4LcJ3BiVrlFpeGTvDbMilP%2BYQAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAYAuRpewpUIVU2Tb4GTKbgkAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAzjHBB%2BKnhKfQDF%2BZcCARCAO%2FGFNzxl0h6eSgZlkmBCMYzMHbf9Njlladko3LQrbqU9%2Fwv0YKyJvz7gTX2Xuigtdf2Nsa3QxTHyk4xNAgAAAAAMAAAQAAAAAAAAAAAAAAAAAL3IRV1%2Bbf51RVtWiBsB8xr%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADLGvww9jIf2Jw76CBPP%2FLf44nGuYQNRSb0lLSRVrtXIUtOhPMMLBkHRgm9kc1fmAGmSF5dwv%2F4mkE93QWHx7dm0JQ4%3D&product=jira&product=confluence). The app installs on Jira and, when offered, connects to Confluence on the same site (one installation, so exactly one Rovo agent). Confluence holds the 8D pages.
2. Rovo must be on for the site (Atlassian Administration › Rovo). The **CAPA Copilot** agent shows up in Rovo chat › Agents.
3. In Jira go to **Settings › Apps › CAPA Copilot** (admin page) and click **Load sample plant data**. This creates project `QUAL` (or uses the key you type) with 45 issues labelled `capa-demo` and marked DEMO DATA, and a Confluence space `QUAL` for 8D reports. Running it again adds only what is missing. It needs the Jira admin permission to create the project.
4. Open one of the five open nonconformances it lists, for example *Bore diameter out of tolerance, housing H-220, line 3*. Open the **CAPA Copilot** panel (the app button under the issue title). The first time, Jira asks you to allow the app to act on your behalf.
5. Click **Draft 8D report**, open the Confluence link, then click **Create CAPA tasks**.
6. In Rovo chat, pick the CAPA Copilot agent and ask: *Has supplier lot L-0912 caused other problems?* or *Find nonconformances similar to QUAL-41*.

## How it works

```
Issue-created trigger ─┐
Jira issue panel ──────┼──▶ src/core (similarity, containment, 8D builder) ──▶ Forge KVS cache
Rovo agent + actions ──┘                     │
Admin page ──▶ sample plant loader           ├──▶ Jira REST (search, bulk create, sub-tasks, remote links)
                                             └──▶ Confluence REST v2 (8D page)
```

| Signal | Weight |
|---|---|
| Same part number (1.0) or part family (0.6) | 0.35 |
| Defect words, TF-IDF cosine over summary + defect line | 0.35 |
| Same supplier lot (1.0) or supplier (0.5) | 0.20 |
| Closed with a recorded root cause | 0.10 |

- Structured fields (part, line, supplier, lot, severity, defect, root cause, corrective action) are read from `Label: value` lines in the issue description, so no admin-only custom fields are needed.
- Root-cause hypotheses and proposed fixes only come from cases whose defect is alike (defect-word similarity at least 0.25, or overall score at least 0.75). Same part or lot alone is not evidence.
- Containment: Critical 4 h (stop the line, notify the customer), Major 24 h, Minor 72 h.
- The corpus is read as the app and cached in KVS for 15 minutes. The trigger adds new issues to it, and each user only sees past cases they can open.
- The sample loader runs in bounded steps (create project, 15 issues, close 12, set up the space). Each resolver call stays well inside the 25 s limit.

## Develop

Forge CLI 16 needs Node 24 (`.nvmrc`).

```sh
nvm exec 24 npm ci
nvm exec 24 npm run check        # typecheck, eslint, vitest with coverage (core ≥ 90%)
nvm exec 24 npm run coverage:all # coverage for core + backend services
nvm exec 24 forge lint
nvm exec 24 forge deploy -e development
nvm exec 24 forge install --site <site>.atlassian.net --product jira
nvm exec 24 forge install --site <site>.atlassian.net --product confluence   # connects to the same installation (app.compatibility)
```

`scripts/site-run.ts` runs the backend services against a real site over REST with an API token (`FORGE_EMAIL`, `FORGE_API_TOKEN` in the environment), without deploying: `npm run site -- <site> load | open | analyze QUAL-41 | draft8d QUAL-41 | capa QUAL-41 | trigger QUAL-57 | supplier L-0912`.

| Path | What |
|---|---|
| `src/core` | Plain TypeScript, no Forge imports (enforced by eslint): scoring, containment, 8D, CAPA, supplier history, sample data |
| `src/backend` | Services over Jira/Confluence REST and KVS, behind small ports so they are testable |
| `src/frontend` | UI Kit panel and admin page |
| `rovo/prompt.txt`, `skills/eight-d-report` | Agent prompt and the reusable 8D `rovo:skill` |
| `test` | Vitest: core, plus backend services against an in-memory Jira/Confluence |

### Scopes

| Scope | Why |
|---|---|
| `read:jira-work`, `write:jira-work` | Search and read nonconformances; create sample issues, sub-tasks, remote links; transitions |
| `read:jira-user` | Project lead account for the sample project (`/myself`) |
| `manage:jira-project` | Create the sample quality project (admin page only) |
| `storage:app` | Cached analysis and corpus, settings |
| `read:page:confluence`, `write:page:confluence` | Create and find the 8D page |
| `read:space:confluence`, `write:space:confluence` | Find or create the 8D space |
