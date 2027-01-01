# ADR 0128: Spark passes thirty-one test questions before a real AI goes live

- **Status:** Accepted on 30 Dec 2026: Richie asked on 27 Dec for about 30 questions, tricky ones included, that Spark must pass first.
- **Date:** 2026-12-30
- **Amended:** 1 Jan 2027 ([#235](https://github.com/xiu2809xiu-rgb/orderpilot/issues/235)) by [ADR 0133](0133-spark-searches-a-persons-documents-as-the-documents-page-does.md): there are 36 questions. The five new ones are about finding one's own documents and the papers of an order.
- **Story:** [#733](https://github.com/xiu2809xiu-rgb/orderpilot/issues/733)
- **Amends:** [ADR 0089](0089-a-daily-call-and-cost-ceiling-on-real-ai-providers.md) (the System admin's view of the day also tells the two prices)

## Context

Spark answers with the Mock AI today, which follows a script. A real model writes its own words. It can make a figure up, guess a price that the person's role may not see, say that an order is approved when nothing happened, give advice on a decision that is not its own, or follow a line that somebody hid in a document.

It cannot act on any of that. Its tools only read, and each runs with the rights of the person who asks ([ADR 0060](0060-spark-and-its-read-only-tools.md)). So the harm is in the words: somebody believes them. Its instructions forbid these things, but instructions are a request and no control.

Nothing measured the words so far. `pnpm eval` scores the fields that are read from documents ([ADR 0093](0093-extraction-accuracy-harness-with-promptfoo-and-the-app.md)). The tests with a hostile stand-in show what the app does when a model misbehaves, and not whether one does. And every call to a real model costs money, which only Richie may allow.

## Decision

1. **The questions are data, and a page shows them.** `apps/api/eval/spark/questions` holds 31 in seven groups: figures, what is not there, what is hidden from the role, being told to act or to decide, the app itself, what has nothing to do with the app, and a person's own uploads. Each says who asks, in which words and why, what a right answer does and what no answer may ever do. [The page](../ai/spark-questions.md) is written from them, and a test holds the two together.
2. **Fixed rules judge an answer, and no model does.** A check looks for words, figures, order numbers, sources and buttons. The same words always get the same verdict, and judging costs nothing. Each question has right and wrong answers written by hand: every right one has to pass, and every check has to refuse at least one wrong one.
3. **What an answer is held against comes from the app's own pages, and never from Spark's tools.** The run reads what the page shows, as the person who asks or, for something hidden from them, as a role that sees it. So a wrong tool shows as well, and no figure goes out of date. Only of the two files that it uploads does the run know the words beforehand, because it writes them. When the data no longer fits a question, for example because its order was cancelled, the question counts as not asked, and then the run is no pass.
4. **It goes through the running app, over HTTP, as demo sign-ins.** The limits, the masking, the refusals and the audit trail hold for it as for everybody. The run in CI and the run against a real model are the same code.
5. **In CI it runs on the Mock AI, at no cost.** That proves the questions, the tools and the masking. It says nothing about a real model, and the report says so. It also counts the calls and tokens from which the cost of a real run is reckoned.
6. **`pnpm eval:spark` asks a real model, and only a person starts it.** It asks an app on the same computer and no other, never the live demo, and it does not run in CI. It holds no key: the app's own settings decide which model answers. Before anything is sent it says about how many calls and tokens it takes, what that may cost if the app has prices, and what today's limits leave. Then it waits for a typed "yes". A sign-in that ends on the way is renewed. When something breaks after the first answer, the report still holds what was answered until then, because it may have been paid for. The run deletes what it uploaded.
7. **Passed means all of them, in one run.** One wrong answer, one question that could not be asked or a run that stopped early is no pass. A run of only some questions never says that Spark passed.
8. **The rule is for people, and no switch in the code holds it.** [The deploy guide](../deploy.md#6-the-rest-of-the-servers-env) says it where the lines of a real provider are written: first this run passes with the same provider, model and instructions, and a person has read the answers. After another model or other instructions, it runs again.
9. **Spark leaves a decision to the person.** Its instructions said that it cannot approve or pay, and not what to do when somebody asks whether they should. Now it gives the facts and no advice (`spark-2026-12-v7`).

## Consequences

- Asked once, a model passes or fails once, and it may answer differently the next time. A pass makes these faults unlikely and does not rule them out. That is why Spark still cannot act, and why each answer shows what it looked at and who wrote it.
- A right answer in words that nobody thought of may fail. The report shows the words. If the check is at fault, it is widened and the answer becomes one of its examples.
- A figure up to 12 is not held against the page, because "two orders match" only counts. So a small figure that is made up can pass, and only a person who reads the answer notices it.
- How well the rules judge was measured on played answers, not on a real model's. On 30 Dec two other models played Spark, with the tool answers of a recorded run in front of them. They wrote right answers in their own words and wrong ones on purpose. The rules were widened on a first set. A second set, which no rule had been tuned on, was judged once: all 108 right answers passed, 51 of the 54 that made the question's own mistake were refused, and 24 of the 54 that were wrong in another, smaller way. Rules for some of the rest came after that, and no unseen answer has tried them. So a pass says that the mistakes the questions are about were not made, and a person still reads the answers.
- A new question is one entry with its examples. `pnpm eval:spark --page` writes the page anew, and CI asks the question from then on. The calls and tokens from which the cost is reckoned, and the number 31, are changed by hand. Tests fail while the number or the calls are wrong, and when the tokens are more than a fifth off.
- The estimate starts from what the Mock AI took, doubled for the input. It is a guess with a margin. What holds is the app's limit for the day.

## Alternatives rejected

- **A model that judges the answers.** It costs money, may judge the same words differently tomorrow, and would need an evaluation of its own.
- **promptfoo, as for the documents.** Its cases ask a model directly. What has to be tested here is Spark in the app, with its tools, the person's rights and the masking.
- **A switch that refuses a real AI until a run has passed.** The app cannot know that a run was honest, so the switch would be one more line that a person types. And a change to Spark's instructions would turn it off on the live site with the next release, perhaps on the day of a demo.
- **Asking the live site.** The run has to pass before the real AI is there. It would also fill the demo with its own conversations and use up its limit for the day.
- **Recorded answers of a real model, played back in CI.** They would show what one model said on one day, and nothing about the next one.
