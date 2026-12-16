# ADR 0088: Spark's dictation: on the computer first, the speech service with a notice

- **Status:** Proposed on 17 Dec 2026 by the lead. Angelyn (area 4) reviews the data path (decisions 3, 4 and 6), and Richie accepts.
- **Date:** 2026-12-17
- **Story:** [#561](https://github.com/xiu2809xiu-rgb/orderpilot/issues/561). Amends [ADR 0015](0015-csp-and-inline-styles.md) (the `Permissions-Policy`) and builds on [ADR 0060](0060-spark-and-its-read-only-tools.md) and [ADR 0059](0059-the-ai-gateway-and-the-person-in-the-loop.md).

## Context

Richie asked on 17 Dec for voice input in Spark's input box, so that employees can speak a question, with browser permissions handled cleanly and a graceful fall-back where the browser cannot do it.

The browser's own speech recognition (`SpeechRecognition`, or `webkitSpeechRecognition`) does the listening. Facts that shape the answer, with how sure we are:

- MDN says a browser decides where recognition runs: on some browsers the default engine is server-based and the sound is sent to a web service. A browser can be asked to keep the sound on the computer with `processLocally`, and `SpeechRecognition.available()` and `install()` say whether the English speech files are there and fetch them. MDN labels the whole API "Limited availability".
- Where the sound goes in each browser, and which company runs the service, are **not confirmed** from a primary source. Whether stable Edge and Safari can recognise on the computer is **not confirmed**. The two caniuse tables disagree about Edge. The code therefore asks the browser at run time (`available()`) and assumes nothing by browser name.
- The sound of a staff member's voice sent to a speech service does not pass through `LlmGateway`, so area 4's destination check never sees it. The gateway's check is on text that the server sends. Here the browser sends the sound.
- What a person says is free text. A deployment of synthetic data does not make a spoken customer name or bank detail synthetic.
- The site sent `Permissions-Policy: camera=(), microphone=(), geolocation=()` (ADR 0015). `microphone=()` blocks the microphone for every origin, ours included.
- The samples stack runs with `DEMO_MODE` true and `DATA_ORIGIN=real`, so the web app cannot tell from demo mode whether the data is synthetic.

## Decisions

1. **On the computer first.** A press asks `available({ langs: ["en-US"], processLocally: true })`. On "available" it checks that the recogniser has the `processLocally` attribute at all (in a browser without it, an assignment only adds a plain property that reads back true), sets it to true, reads it back, and only then listens, with no notice. A missing attribute or a failed read-back refuses to start, because the sound would otherwise go to the browser's service in silence. Nothing leaves the computer.
2. **The browser's speech service only after a notice, and only for synthetic data.** Where the computer cannot do it, the first press shows a notice with three choices: "Set up on this computer" (only if the speech files are "downloadable" or "downloading"; `install()` is called straight from that click), "Use the speech service" (only if the server's rule allows it), and "Not now". The words never name a company, because the operator of each browser's service is not confirmed.
   - Device: "This browser can turn speech into text on this computer, so the sound stays here. It downloads its English speech files once."
   - Service: "This browser sends the sound of your voice to its maker's online speech service, which sends back the text. Do not speak real customer or bank details."
   - Always: "Spark receives only the text, and only when you press Send."
3. **The server's rule is advice, not a control.** `GET /api/v1/spark/dictation` (permission `spark.use`) answers `{ data: { browserService: boolean } }`, true only when the server's declared data origin is synthetic, read through the same fail-closed `declaredOrigin` as the gateway. A browser could ignore the answer, so this is not a policy control and does not replace one. The web treats loading, a failure or any answer that is not a plain true as false, and asks again on every press (stale time 0), so a stale yes is never acted on. A button with no on-computer path and no allowed service is not shown.
4. **The kept choice.** "Set up on this computer" and "Use the speech service" are kept in `localStorage` under a key that holds the person's id (`op.spark.dictation.<id>`), so a shared computer does not mix people. "Not now" decides nothing and is not kept. The app has no one place that clears local preferences at sign-out (only drafts go), so keying by the person's id is what protects a shared computer; the choice is not removed at sign-out. The server's rule outranks a kept choice on every press: a kept "service" is ignored when the rule says no.
5. **Setting up on the computer is tried once a session.** After a failure (a refusal, 30 seconds with no answer, a pack that is still not "available", or `service-not-allowed` on the device) the kept choice is forgotten and the service is offered if the rule allows it. Otherwise the person is told "Dictation could not be set up on this computer. Type your question instead." and the button goes. There is no loop.
6. **A blocked microphone is said at once.** Before anything else a press asks `navigator.permissions.query({ name: "microphone" })`, in a try/catch because some browsers reject the name. On "denied" the blocked message shows at once, with no notice and no recogniser. Where the browser cannot say, a `not-allowed` error says it later.
7. **Language: en-US.** It is the language every browser's documentation names. en-SG is untested and Edge's on-device list has none.
8. **The header.** `Permissions-Policy` becomes `camera=(), microphone=(self), geolocation=()`, from the one source `apps/web/security-headers.ts`. The directive for on-device recognition (`on-device-speech-recognition`) defaults to `self` and is not listed. The header tests hold the value: the nginx render test writes the full header out (not through a loop that would pass for any value), and the stack smoke test fails on a page whose policy does not allow the microphone. Both were seen failing against `microphone=()`. `infra/deploy/Caddyfile` adds only `Strict-Transport-Security` and no second policy, and must stay so, because two policies would intersect.
9. **One utterance per press, and dictation never sends.** `continuous` is false and `interimResults` true. The words are added after what is typed, with one space, and the field is capped at 2,000 characters without cutting what the person typed. Only Enter or Send sends.
10. **Limits.** 10 seconds without a result (reset by the start of speech and by every result, interim or final), 60 seconds in all, 30 seconds for `install()`, and 3 seconds to wait for `end` after `stop()`, `abort()` or an error, after which the session finishes locally. These are our values, not the browsers'.
11. **Stops.** A second press, or Escape, calls `stop()` and keeps the words and the panel; the next Escape closes the panel. Sending, a new conversation, closing the panel, unmounting and the person's own typing call `abort()` and drop late results: what the field holds, not what the recogniser still says, wins. A hidden page stops and keeps the words.
12. **Words for every state, one polite live region.** No support (no button), setting up, waiting for the microphone, listening (on this computer, or through the speech service), stopped with words, and each error. The live region changes only when the phase does and never holds the words being heard. When the button goes after an "unavailable" error, the live region says so and focus goes to the field.
13. **No analytics.** The words reach neither the tracker nor the logs, and no event is added: the clickstream's closed set has no fitting event.
14. **The microphone button.** Lucide `Mic`, a ghost icon button named "Dictate your question", `aria-pressed` while a session runs, a still ring (no pulse) while listening, and 44 px on a coarse pointer. It is never disabled: a press in a blocked state says why.

## Alternatives considered

- **Only on the computer.** The cleanest data path, but stable Edge and Safari have no confirmed on-computer path, so most staff would have no button.
- **The speech service always.** The simplest, but a third party would hear staff voices outside the gateway's destination check, with no notice and no regard to the data. Rejected.
- **Speech to text through `LlmGateway`.** It would put the sound under area 4's destination check, but it sends audio to a model provider, needs an audio path in the gateway that does not exist, and costs money per press. Left for a later decision.
- **A policy-owned destination for browser speech.** Angelyn's policy could own a "browser speech" destination, in the shared enum. That is a larger change than the story, and it is raised below.
- **Choosing by browser name.** Rejected: names change faster than this code, and `available()` says what the browser can do.

## Consequences

- No button in Firefox, where the API is off by default, or in an iPad Home Screen app, where the API is not available. Typing works as before everywhere.
- Where no on-computer path exists and the data is declared real, there is no dictation, by design.
- CI never runs real recognition. The end-to-end test uses a stand-in recogniser and tests Spark's flow only. Real recognition was tried by hand only where noted in the pull request.
- Not confirmed, and to be tried on a real Chrome, Edge and iPad Safari before this is accepted: that `start()` alone makes the browser ask for the microphone; what a browser does under `microphone=()` and under `microphone=(self)`; where the sound goes in each browser; `permissions.query` for the microphone in Safari and Firefox; and en-SG.
- The kept choice of the speech service is stored per user id. A demo session signs every tester of a role in as one user (the Spark controller says so), so a second tester in the same browser inherits the first one's kept choice and skips the notice. The server's rule still gates the service, and in a real deployment each person has their own id, so only the demo is affected.
- The size of the English speech files that "Set up on this computer" fetches is unknown.
- Open for Richie and Angelyn: is a notice enough for staff voices, or should the service stay off by default; and should area 4's policy own a destination for browser speech.
