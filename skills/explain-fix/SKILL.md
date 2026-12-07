---
name: explain-fix
description: After a fix, post a short plain comment on the related GitHub issue, in Casper's own voice: what was wrong, why, and what works now.
disable-model-invocation: true
---

Write a **plain comment** to the people who asked for the fix or follow the issue, usually non-developers (sales, management, the client), and post it on the GitHub issue. It reads like Casper typed it himself: what was wrong (or missing), why, and what works now.

`$ARGUMENTS` may name the issue (`#123`, a URL), add context, or carry `--agent`. Otherwise, take the issue from the conversation, the current PR body (`Closes #N`) or the branch's commit messages.

## Steps

1. **Find the issue.** Resolve its number and repo, and read it with `gh issue view <n> --comments`. Find the PR that fixes it (`gh pr list --search "<n>" --state all`). Done when you have the issue, its existing comments, and the fix PR, or you know there is no PR yet.
2. **Find the reader.** The person who asked for the fix: the issue's author, the person who raised it in a meeting the issue quotes, or whoever the conversation names. Note their GitHub login from the issue or its comments. Done when you have a login to tag, or know there is none.
3. **Collect the substance.** From the conversation, the PR description and the diff, work out:
   - **the symptom**, as the reader saw it, with their numbers when they exist ("dashboardet viste 578 klik, Trackwise 280").
   - **the causes**, biggest first.
   - **what works now**, as the reader will see it.
   - **the one or two leftovers** the reader would otherwise trip over: a difference that stays, a decision still open, something that waits for a release.

   Use only what the work established. A cause that was suspected but never confirmed goes in as "formentlig" or is left out. Done when every cause the fix addresses has a plain explanation.
4. **Draft** in the voice below.
5. **Post** with `gh issue comment <n> --body-file <file>`. If an earlier explain-fix comment is already on the issue, add a new comment that covers only what changed. Reply with the comment URL.

## Voice

Casper's own comments are short and talk straight to the reader:

> @kollega er det her stadig relevant? Det er et meget gammelt issue :-)
>
> Så bliver clicks fra filteret i app'en også tracket i Feed filters :-)
>
> @kollega så kan man se lidt stats på jeres brugere i app'en her: <link>

Write the explanation the same way, as a **message to a colleague**:

- Open with the reader's `@login` and go straight to the point.
- Plain sentences in short paragraphs, 60–150 words. Prose only: the comment is one or a few paragraphs, the way a person types in a comment box.
- "Du" to the reader, "vi" or "jeg" for the work. Product words stay as the team says them, in English where they do ("clicks", "feed", "deal").
- Leftovers go in a sentence or two at the end ("Bemærk at …", "Én ting mangler: …").
- A ":-)" fits when the news is good. Once at most.
- A screenshot from the Proof goes inline where it shows what changed: `![](<url>)`. In a private repo, link it as `https://github.com/<owner>/<repo>/blob/<sha>/<path>?raw=true`; `raw.githubusercontent.com` links break there.
- Name the PR once, at the end, with what happens next ("Det ligger i #2531 og kommer med i næste udgivelse.").

A whole comment, for a feature asked for in a meeting:

> @kollega nu kan du vælge hvilke feeds en deal skal vises på. Det ligger som et nyt felt "Feeds" på dealen i Nova. Vælger du ingen, vises den på alle feeds ligesom i dag.
>
> ![](<screenshot>)
>
> Bemærk at app'en og chatten ikke har noget feed, så de viser stadig alle deals.
>
> Det ligger i #2531 og kommer med i næste udgivelse.

Write in the issue's language. If it is unclear, write Danish. The comment goes out as Casper's own, unsigned. Only with `--agent`, or when Casper asks for it, does it end with the line `*Written by an Agent*`, in English whatever the issue's language.

## Plain language

The reader knows the product, not the code. Name things by what they are called in the UI ("månedskortet", "rapporten", "kurven") and describe effects ("månedskortet talte kun de dage, der var gået").

- **Code stays out:** no file, class, function, column or table names, and no SQL, cache keys, endpoints or ADR numbers.
- **Translate domain terms the first time** if the reader might not know them: "betaling per klik (CPC)".
- **Show it with an example** when a mechanism is abstract: "den 19. oktober kom kun 19 af 31 dage med".
- **Be honest about uncertainty.** If it hasn't been verified on production yet, write it as an expectation ("bør vise"), not as a fact.
