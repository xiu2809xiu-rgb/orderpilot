# Storing a person's own PDF on the Upload page (#487)

All pictures were taken on 11 Dec 2026 at 01:09 Singapore time at http://localhost:4472, a Docker build of this branch at commit 086f2341, on fresh data with every migration applied and the seed run. Playwright drove the installed Microsoft Edge, headless, with reduced motion, signed in as Support through the demo. The page scrolls inside its main area, so each picture brings its subject to the middle of the view first.

| Group   | What it shows                                                                                                                                                                                            | Files                                                          |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| chosen  | A demo PDF chosen under another name. The row says it was checked in the browser, the question "What is this file?" has no answer chosen, and Read with Spark stays off until it has one. 1440 by 900.   | [light](chosen-1440-light.png), [dark](chosen-1440-dark.png)   |
| stored  | The same file after "Synthetic demo data: I made this file" and Read: the server stored it, and the page gives its name, size and fingerprint and says that reading comes in the next step. 1440 by 900. | [light](stored-1440-light.png), [dark](stored-1440-dark.png)   |
| refused | A file that starts and ends like a PDF and holds an open action: the browser lets it through, the server refuses it, and the page gives the reason in words, the trace id and a button that copies it.   | [light](refused-1440-light.png), [dark](refused-1440-dark.png) |
| phone   | Stored, on a phone: 390 by 844 with touch, at a device scale of 2.                                                                                                                                       | [light](stored-390-light.png)                                  |

## Not shown, and why

- "Already stored", the warning under "A real document", the sending state and a failure with Try again: the web tests "says Already stored when the server returns the document that was there", "sends a real document with no statement, and says that only synthetic demo data may be used here", "shows the sending state while the file is on its way, and keeps Read off" and "says the file could not be sent when the network fails, and sends again on Try again" hold them.
- The two demo files' scripted review: this story leaves it as it was.
