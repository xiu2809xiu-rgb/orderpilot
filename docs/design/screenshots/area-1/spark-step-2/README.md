# Spark answers through the API (#468)

Taken on 10 Dec 2026 from a Docker build of the branch `feat/area1-spark-panel-api` at commit b7be6096 (the `api` and `web` images, at http://localhost:4472, on fresh data with every migration applied and the seed run), with Playwright driving the installed Microsoft Edge, headless, with reduced motion. The viewer is Support, signed in through the demo, with the Spark panel open over Home. The answers come from the mock provider: no AI model is connected.

The mock answers at once and does not fail on its own, so four groups change the answer in the browser, with a route handler on the question's call: thinking and stopped hold it back, problem answers it with a 500, and limited answers it with a 429.

| Group         | What it shows                                                                                                                                   | Files                                                                                                           |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| first-open    | The panel on its first open in a new session: the suggested questions, and nothing asked yet.                                                   | [1440 light](first-open-1440-light.png), [1440 dark](first-open-1440-dark.png)                                  |
| thinking      | The question shows at once, and the working line counts the seconds while the answer is held back.                                              | [1440 light](thinking-1440-light.png), [1440 dark](thinking-1440-dark.png)                                      |
| answered      | The answer: one lookup, who answered ("Mock AI"), the answer's words and the item it looked at, as a link to the item's page.                   | [1440 light](answered-1440-light.png), [1440 dark](answered-1440-dark.png), [390 light](answered-390-light.png) |
| steps         | The same answer with its steps open, in words.                                                                                                  | [1440 light](steps-1440-light.png), [1440 dark](steps-1440-dark.png)                                            |
| recent        | After "New conversation": the suggestions, and the conversation just held, to reopen.                                                           | [1440 light](recent-1440-light.png), [1440 dark](recent-1440-dark.png)                                          |
| stopped       | After Stop while the answer was held back: the turn says it was stopped, and that the answer may still arrive in the conversation.              | [1440 light](stopped-1440-light.png), [1440 dark](stopped-1440-dark.png)                                        |
| problem       | The call failed: what happened, a trace id and Try again. The 500's body is not the API's error envelope, so the trace id is the request's own. | [1440 light](problem-1440-light.png), [1440 dark](problem-1440-dark.png)                                        |
| limited       | Over the per-minute limit: a 429 with a Retry-After of 42 seconds, and the time to wait in words.                                               | [1440 light](limited-1440-light.png)                                                                            |
| limited-daily | Over the daily cap: a 429 with no Retry-After, so no time to wait is given.                                                                     | [1440 light](limited-daily-1440-light.png)                                                                      |

## Not shown, and why

- Words arriving one by one: with reduced motion the answer shows whole, as here. With motion it is revealed word by word.
- A failed answer (the model or a lookup failed, and the answer was stored as failed): the mock does not fail, so the unit tests hold each failure code instead.
- A role without `spark.use`: there is no Spark button to photograph. The end-to-end test checks that the button is missing and that a direct call is refused.
- The phone in dark: the 390 picture shows the layout, and the 1440 dark pictures show the colours.
