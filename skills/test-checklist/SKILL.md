---
name: test-checklist
description: Run a set of open PRs as one test copy on local servers with seeded test data, and hand the user a throwaway checklist page of what to test and decide. Use when the user wants to test, try or click through PRs or a PR stack before merging.
---

The user tests by hand. They get one running copy of every PR in the set, backends with **test data only**, test users to log in as, and a checklist page saying what to check and what to decide. Production stays untouched: every server this skill starts talks to local databases.

**Test-stack recipe.** Before step 2, look for the project's recipe: the stack, ports, env gotchas and seed scripts that make it run on test data. Look in the repo (`docs/test-stack.md`, `AGENTS.md`), then in the user's own docs (their agent instructions may name a folder of recipes). Follow it where it exists. When this run teaches you something it lacks, add it there at the end, so the next run starts from it.

## 1. Gather the PRs

For each PR in the set, get its head branch, base and linked issues: `gh pr view <n> --json headRefName,baseRefName,closingIssuesReferences,body`. Read the acceptance criteria of every linked issue, plus the PR's own notes on judgement calls ("choices I made", Heads-ups). Every criterion becomes a check. Every judgement call becomes a **decision** for the user.

Done when every PR's criteria and decisions are on your list.

## 2. Build one review copy per repo

Per repo, make a new worktree on the top of the longest stack: `git worktree add -b review/<topic> <path> origin/<top branch>`. Then `git merge --no-edit origin/<top of each other stack>`. A merge conflict is a finding: report it rather than resolving it. Install dependencies.

Done when each repo has one worktree holding every PR of the set for that repo.

## 3. Start the test servers

Backends first. Each one runs isolated: its own containers, ports and database names (`<thing>_review`), migrated and **seeded** with:

- one test user per state the checklist needs (with access / without / admin). Use password `test1234` and emails like `<role>@test.local`.
- the domain data each check needs to be visible, for example one record per branch of a display rule.
- data made through the real API where one exists, and written straight into the database where no API can make it. Say which in the setup notes.

Then the front ends, against those backends and never against production URLs:

- **Web:** the repo's dev server on a free port. Serve it over HTTPS on a private network the user's devices share, if there is one (e.g. `tailscale serve --bg --https=<port+10000> http://localhost:<port>`).
- **Expo / iOS dev client:** Metro, behind HTTPS (iOS refuses plain http to a non-local host):
  ```sh
  APP_VARIANT=<dev build variant> EXPO_PACKAGER_PROXY_URL=https://<host>:<https port> \
    npx expo start --dev-client --port <port> -c      # in the background; -c picks up a changed .env
  ```
  Point the review copy's `.env` at the test API first, keeping the original as `.env.prod`. Then **show the QR code in the chat**: run `scripts/qr.sh <expo slug> <https Metro URL> <tmp>/metro-qr.png` and paste its text output in a code block, with the `exp+…` link under it.

Done when every server answers over the address the user will use (`curl` it), you have logged in as each test user through the API, and the front-end bundle contains the test API's host rather than production's.

## 4. Make the checklist page

Fill `assets/checklist-template.html`. Its placeholders are `{{TITLE}}`, `{{LEAD}}`, `{{SETUP}}`, `{{SECTIONS}}` and `{{STORAGE_KEY}}`. It is throwaway: one page per test round. Ticks and notes stay in the viewer's browser, and a Copy button hands the notes and unticked checks back to you.

- `{{SETUP}}`: `<h3>Setup</h3>`, then for an iOS dev server the QR code as `<figure class="qr"><img src="data:image/png;base64,<base64 of the qr.sh PNG>" alt="…" width="200" height="200"><figcaption>…</figcaption></figure>`, then `<ol>…</ol>` with:
  - the addresses (app link, admin URL)
  - every test user with email, password and the state it is in
  - how to reset a state to test it again
  - anything the seed could not produce
- `{{SECTIONS}}`: a JS array `[{t: "<area: PRs>", as: "<which user / where>", i: [["<check>"], ["<check>", "Decide: <question>"]]}]`, one section per user state or area. Make each check concrete enough to tap through, e.g. "Boosted session: no saving line, cost and kWh still shown".

Publish it where the user can open it on their phone too: as a hosted artifact if your environment has one, otherwise serve the HTML file next to the app.

Done when every acceptance criterion and every decision from step 1 is a check on the page.

## 5. Hand over

Reply with:
- the QR code (again, if the server changed)
- the checklist link
- the test users
- how to tear it all down

Keep the servers running until the user says they are done, then tear down only what this skill started.

## 6. Corrections while the user tests

Each correction is a small change of its own:
- **What it changes:** code from one of the PRs goes on that PR's branch; other code goes on a new branch off the base, with its own PR. A commit on a stacked PR's branch is merged up into the PRs above it (merge, no force-push).
- **Checks:** run the repo's focused tests, push, and leave a one-line note on the PR.
- **Review copy:** `git merge` the branch into it, so the running servers show the change. Metro and most dev servers reload on file changes; a changed `.env` needs a restart. Tell the user to reload.

A config problem in the test stack (a missing env value, a service the seed lacks) gets fixed in the stack and in the recipe, not in the PRs.

Done for a correction when its PR has it and the review copy runs it.
