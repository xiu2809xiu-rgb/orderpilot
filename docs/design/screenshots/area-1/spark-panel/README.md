# Spark's panel below the top bar (#728)

Taken on 28 Dec 2026 by the pictures workflow from Docker builds, with the seeded synthetic data and the Mock AI. "Before" is b8b89cc9, which adds only the picture set to the first step of #728 ([run 52201984503](https://github.com/xiu2809xiu-rgb/orderpilot/actions/runs/52201984503)). "After" is 247d1210 ([run 52204763495](https://github.com/xiu2809xiu-rgb/orderpilot/actions/runs/52204763495)).

| Picture                                        | Window      | Before                                                                   | After                                                                          |
| ---------------------------------------------- | ----------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| Just opened                                    | 1440 by 900 | [light](before-empty-1440-light.png), [dark](before-empty-1440-dark.png) | [light](after-empty-1440-light.png), [dark](after-empty-1440-dark.png)         |
| The same on a phone                            | 390 by 844  | [light](before-empty-390-light.png), [dark](before-empty-390-dark.png)   | [light](after-empty-390-light.png), [dark](after-empty-390-dark.png)           |
| The panel with its mark in motion, at 3 pixels | 1440 by 900 | [light](before-orb-light.png), [dark](before-orb-dark.png)               | [light](after-orb-light.png), [dark](after-orb-dark.png)                       |
| An answer with its sources                     | 1440 by 900 | [light](before-sources-1440-light.png)                                   | [light](after-sources-1440-light.png), [dark](after-sources-1440-dark.png)     |
| The same on a phone                            | 390 by 844  | [light](before-sources-390-light.png)                                    | [light](after-sources-390-light.png), [dark](after-sources-390-dark.png)       |
| The conversations before this one, on a phone  | 390 by 844  | [light](before-recent-390-light.png)                                     | [light](after-recent-390-light.png)                                            |
| The languages of dictation                     | 1440 by 900 | [light](before-language-1440-light.png)                                  | [light](after-language-1440-light.png)                                         |
| The same on a phone                            | 390 by 844  | [light](before-language-390-light.png)                                   | [light](after-language-390-light.png), [dark](after-language-390-dark.png)     |
| While it listens                               | 1440 by 900 |                                                                          | [light](after-listening-1440-light.png)                                        |
| The same on a phone                            | 390 by 844  |                                                                          | [dark](after-listening-390-dark.png)                                           |
| Beside two open records                        | 1440 by 900 | [light](before-strip-1440-light.png)                                     | [light](after-strip-1440-light.png)                                            |
| Maximised                                      | 1440 by 900 | [light](before-maximised-1440-light.png)                                 | [light](after-maximised-1440-light.png), [dark](after-maximised-1440-dark.png) |

The third row is the panel alone, with three pixels where the others have one. All the others are taken with reduced motion, so they show the still version of the mark. The set had no picture of the listening before this change.
