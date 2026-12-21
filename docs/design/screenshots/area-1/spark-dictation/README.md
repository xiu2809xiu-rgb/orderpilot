# Spark's dictation (#561)

Taken on 17 Dec 2026 from a Docker build of the branch `feat/area1-spark-dictation` at commit dc95c9d4 (the `api` and `web` images, at http://localhost:4472, on fresh data with every migration applied and the seed run), with Playwright driving the installed Microsoft Edge, headless, with reduced motion. The viewer is Support, signed in through the demo, with the Spark panel open over Home. The card at the foot of the page is the usage-data question every new session sees.

Headless Edge has no microphone and no speech service, so a stand-in recogniser takes the browser's place, and the page drives its events (start, a result, the end, or an error) in the order a browser sends them. These pictures show Spark's states, not real recognition, which was not tried. The review site declares its data synthetic, so the speech service is offered.

| Group     | What it shows                                                                                                                                                                                          | Files                                                                                               |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| idle      | The microphone, "Dictate your question", beside Send. On a phone it is 44 px tall, like Send.                                                                                                          | [1440 light](idle-1440-light.png), [1440 dark](idle-1440-dark.png), [390 light](idle-390-light.png) |
| notice    | The first press in a browser that cannot keep the sound on the computer: where the sound goes, not to speak real customer or bank details, that Spark gets only the text on Send, and the two choices. | [1440 light](notice-1440-light.png), [1440 dark](notice-1440-dark.png)                              |
| listening | Through the speech service: the words heard so far in the field, the microphone pressed, and the status line.                                                                                          | [1440 light](listening-1440-light.png), [1440 dark](listening-1440-dark.png)                        |
| done      | The whole question in the field, nothing sent, and "Check the words, then press Enter to send."                                                                                                        | [1440 light](done-1440-light.png), [1440 dark](done-1440-dark.png)                                  |
| blocked   | The browser refused the microphone: how to allow it in the site settings. The field is as it was.                                                                                                      | [1440 light](blocked-1440-light.png), [1440 dark](blocked-1440-dark.png)                            |

## Not shown, and why

- **Setting up on this computer.** Only a browser with on-device recognition (Chrome) offers it, and Edge, the browser here, does not.
- **No support.** In a browser with no speech recognition the microphone is simply not there: the panel looks as it did before this change.
- **The other problems** (no microphone, no speech, an unreachable service, not supported here, the 60-second and 2,000-character limits) use the same status line as "blocked", with their own words from `directions-spark.json`.
