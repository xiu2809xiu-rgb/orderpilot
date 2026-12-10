# OrderPilot

**AI reads, rules decide, people approve.**

OrderPilot is an AI-assisted order-automation layer beside Microsoft Dynamics 365 Business Central, never instead of it. It is our product for Problem Statement #11, Spectra Innovations, in the IT2134 IT Innovation Project (SCCCI x NYP AI Innovation Challenge, AY2026 Semester 2). All its data is synthetic.

**The base is built and runs.** `pnpm local:setup` and then `pnpm dev` start the API and the web app, and `docker compose up --build` starts the whole stack in Docker: [Getting started](Getting-started) has the steps. Document intake, the mock Business Central service and deployment are still to come. The [build report](https://github.com/xiu2809xiu-rgb/orderpilot/blob/main/docs/BUILD_REPORT.md) tracks each story as it lands.

## In this wiki

- [Getting started](Getting-started): what works so far.
- [How we work](How-we-work): sprints, stories, the board and reviews.
- [Definition of Done](Definition-of-Done): what done means.
- [Team and areas](Team-and-areas): who owns what.
- [Sprint calendar](Sprint-calendar): the 18 sprints and their goals.
- [Security](Security): how to report a problem, and what we scan.

## In the repository

- [CLAUDE.md](https://github.com/xiu2809xiu-rgb/orderpilot/blob/main/CLAUDE.md): the product brief, stack, standards, UI rules and Definition of Done.
- [AGENTS.md](https://github.com/xiu2809xiu-rgb/orderpilot/blob/main/AGENTS.md): the rules for every AI tool, and a starter prompt.
- [CONTRIBUTING.md](https://github.com/xiu2809xiu-rgb/orderpilot/blob/main/CONTRIBUTING.md): set-up, workflow and how to add a component.
- [The backlog](https://github.com/xiu2809xiu-rgb/orderpilot/blob/main/docs/agile/backlog.md): every epic and story, with its acceptance criteria.

## Changing this wiki

These pages are published from [`docs/wiki/`](https://github.com/xiu2809xiu-rgb/orderpilot/tree/main/docs/wiki). Change them there, in a pull request. An edit made directly on the wiki is overwritten the next time the pages are published.
