# The page that says OrderPilot cannot be reached (#706)

Taken on 27 Dec 2026 by the pictures workflow ([run 52022389512](https://github.com/xiu2809xiu-rgb/orderpilot/actions/runs/52022389512)) from a Docker build of `fix/area1-session-hiccup` at 60a5971e, with the seeded synthetic data, as Support, who opens `/orders` while no request about the session gets an answer. The commits after it do not change the page.

| Picture                                                    | Window      | Light                                        | Dark                                      |
| ---------------------------------------------------------- | ----------- | -------------------------------------------- | ----------------------------------------- |
| The page as it appears, after four tries by the app itself | 1440 by 900 | [light](unreachable-1-opened-1440-light.png) |                                           |
| While a press of Try again is on its way                   | 390 by 844  |                                              | [dark](unreachable-2-trying-390-dark.png) |
| When that did not work either                              | 1440 by 900 |                                              | [dark](unreachable-3-still-1440-dark.png) |
| The same on a phone                                        | 390 by 844  | [light](unreachable-3-still-390-light.png)   |                                           |

The trace id on the page belongs to the last request that failed, so it changes with each try.
