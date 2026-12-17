# The daily limit on real AI calls (#573)

Taken on 17 Dec 2026 from Docker builds of the branch `feat/area1-ai-daily-ceiling` at commit 67374a64 (the `api` and `web` images, at http://localhost:4472, on fresh data with every migration applied and the seed run). Playwright drove the installed Microsoft Edge, headless, with reduced motion, at 1440 by 900. JPEG at quality 85.

For the pictures of a real provider, the API ran with `AI_PROVIDER=openai-compatible` pointed at a stand-in chat server on the same machine that answers every request with one short synthetic text: no key and no paid service was used. The limit was one call a day, with prices of 4 and 20 USD per million tokens, as `pnpm ai:key` sets for Claude Opus.

| Picture                   | What it shows                                                                       | Light                                              | Dark                                             |
| ------------------------- | ----------------------------------------------------------------------------------- | -------------------------------------------------- | ------------------------------------------------ |
| Settings, before any call | The System admin's "Today's use": 0 of 1 calls, 0.0000 of 5.00 USD                  | [light](after-settings-ai-before-calls-light.jpg)  | [dark](after-settings-ai-before-calls-dark.jpg)  |
| Spark, answered           | Support asks once: the stand-in answers (the one call of the day)                   | [light](after-spark-answered-light.jpg)            |                                                  |
| Spark, refused            | Support asks again: the gateway refuses before anything is sent, and Spark says why | [light](after-spark-daily-limit-light.jpg)         | [dark](after-spark-daily-limit-dark.jpg)         |
| Settings, limit reached   | 1 of 1 calls, 0.0096 of 5.00 USD (1,800 tokens in and 120 out at those prices)      | [light](after-settings-ai-limit-reached-light.jpg) | [dark](after-settings-ai-limit-reached-dark.jpg) |
| Settings, mock            | The default: the mock makes no real calls, so no limit applies                      | [light](after-settings-ai-mock-light.jpg)          | [dark](after-settings-ai-mock-dark.jpg)          |

The stand-in's log has one streamed request, for the first question, and none for the second; its three earlier requests were checks, made before the site started, that a container could reach it.

Not shown: the words of a document read or a profile picture refused by the limit, and the loading, unreadable and no-prices states of "Today's use". Component tests cover each of them.
