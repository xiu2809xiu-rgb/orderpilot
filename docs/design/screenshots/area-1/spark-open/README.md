# Spark shows its sources and offers a button that opens (#688)

Taken on 27 Dec 2026 by the pictures workflow ([run 51998287327](https://github.com/xiu2809xiu-rgb/orderpilot/actions/runs/51998287327)) from a Docker build of `feat/area1-spark-open` at ef7f58c2, with the seeded synthetic data and the Mock AI.

| Picture                                                             | Window      | Light                                 | Dark                                |
| ------------------------------------------------------------------- | ----------- | ------------------------------------- | ----------------------------------- |
| "Open SO-0001, the checks": a button under the answer names the tab | 1440 by 900 | [light](spark-button-1440-light.png)  | [dark](spark-button-1440-dark.png)  |
| The same on a phone                                                 | 390 by 844  | [light](spark-button-390-light.png)   | [dark](spark-button-390-dark.png)   |
| An answer that read an item, with the item as its source            | 1440 by 900 | [light](spark-sources-1440-light.png) | [dark](spark-sources-1440-dark.png) |
| The same on a phone                                                 | 390 by 844  | [light](spark-sources-390-light.png)  |                                     |
| An answer that looked at no record, and says so                     | 1440 by 900 | [light](spark-neither-1440-light.png) |                                     |
| The same on a phone                                                 | 390 by 844  |                                       | [dark](spark-neither-390-dark.png)  |
| Spark before the first question, with "Open the orders page"        | 1440 by 900 | [light](spark-empty-1440-light.png)   |                                     |
| The same on a phone                                                 | 390 by 844  |                                       | [dark](spark-empty-390-dark.png)    |

The phone pictures come from a narrow window without a touch screen. On a touch screen the button is 44 px tall, which `spark.spec.ts` measures.
