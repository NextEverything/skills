# Next Everything Skills

Find out what you can build today, what is already on the way and how many packs to buy for a hardware project. One skill for coding agents working with a bill of materials, CAD and workshop stock.

## Install

Choose one source from a project directory.

```sh
npx skills add NextEverything/skills
```

The same skill is available through the Next Everything domain on clients supporting Agent Skills discovery 0.2.

```sh
npx skills add nexteverything.io
```

Add `--list` to preview. Review the [skill](skills/next-everything/SKILL.md) and [planner](skills/next-everything/scripts/plan.mjs) before installing. Choose the agent and scope in the installer. If you already have a custom skill named next-everything, check for conflicts before replacing it.

## Try it

> I want to build three frames. Each needs four M3×8 screws. I have ten, four are reserved for a different build, and two more arrive tomorrow. Screws come in bags of five. How many bags should I buy today if I can wait until tomorrow to build? What changes if I need to build immediately?

You have six usable screws. Buy one bag if you can wait, or two if you need to build now.

The included Node.js 22+ planner reads local JSON, needs no account or external dependencies and makes no network requests. Your AI provider may process inputs you share. Keep private data out of public issues.

## Optional integrations

- [Workshop](https://workshop.nexteverything.io/start) tracks stock and reservations in a seven-day online pilot.
- [Print Check](https://github.com/NextRealStudio/print-check) compares a model with its sliced output.
- [Next Everything](https://nexteverything.io/mcp/) helps find parts and supplier offers.

Install or authorize these services separately. This skill does not register accounts, purchase parts or start prints.

## Check a local checkout

```sh
node --test test/planner.test.mjs
node skills/next-everything/scripts/plan.mjs --demo
```
