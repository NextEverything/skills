# Next Everything Skills

Find out what you can build today, what is already on the way and how many packs to buy for a hardware project. One skill for coding agents working with a bill of materials, CAD and workshop stock.

## Install

For the latest version with supplier comparisons, run this from a project directory.

```sh
npx skills add NextEverything/skills
```

The domain installer `npx skills add nexteverything.io` also provides the component catalog and stock planner. Check for `scripts/source.mjs` before using the supplier comparison. Install from one source. Add `--list` to preview. Review the [skill](skills/next-everything/SKILL.md) and [planner](skills/next-everything/scripts/plan.mjs) before installing. Choose the agent and scope in the installer. If you already have a custom skill named next-everything, check for conflicts before replacing it.

## Compare supplier offers for a shortage

An eight-servo build has five on the shelf, one reserved and two on the way. Price four if building today or two if waiting. Run the offline example from a checkout.

```sh
node skills/next-everything/scripts/source.mjs --demo
```

The [sourcing script](skills/next-everything/scripts/source.mjs) prepares one `get_part` request for the missing two. With your permission, your agent can send just the manufacturer, part number and quantity to an already connected [Next Everything MCP](https://nexteverything.io/portal/mcp/). No account or network is needed for the local calculation.

[How to pass results back](skills/next-everything/SKILL.md#price-only-the-missing-pieces) covers verified sale units, minimum quantities, whole packs, price breaks and freshness. A missing match or an unverified pack leaves the cost unknown. Estimates exclude delivery, tax and assembly. No orders are created.

## Check a part offline

The [component catalog](https://components.nexteverything.io/) also ships as a dated snapshot of ten variants. In a checkout, run

```sh
node skills/next-everything/scripts/component.mjs --list
node skills/next-everything/scripts/component.mjs MG90S
node skills/next-everything/scripts/component.mjs FS90R no_load_rpm_at_6V
```

The last example returns JSON and exits with code 2 because the published speeds disagree. Check the cited sources and measure your hardware before relying on a fit. The script runs entirely offline. [Machine-readable index](https://components.nexteverything.io/v1/index.json).

## Try it

> I want to build three frames. Each needs four M3×8 screws. I have ten, four are reserved for a different build, and two more arrive tomorrow. Screws come in bags of five. How many bags should I buy today if I can wait until tomorrow to build? What changes if I need to build immediately?

You have six usable screws. Buy one bag if you can wait, or two if you need to build now.

The included Node.js 22+ planner reads local JSON, needs no account or external dependencies and makes no network requests. Your AI provider may process inputs you share. Keep private data out of public issues.

## Example · How one screw changes the order

A frame needs two brackets, four plates in total and ten screws. The workshop has five screws. Each bag holds five.

| In stock | Reserved for another job | Free | Missing | Bags to buy |
| ---: | ---: | ---: | ---: | ---: |
| 5 | 0 | 5 | 5 | 1 |
| 5 | 1 | 4 | 6 | 2 |

From a checkout, run this [fictional example](examples/two-brackets.json) offline.

```sh
node skills/next-everything/scripts/plan.mjs examples/two-brackets.json
```

Set `reserved` to 0 in a copy and rerun it. For your own list, keep stock and pack sizes in the same units. Omit unknown stock counts. A shared key is counted once for the workstation. The [PartCAD adapter](https://github.com/NextRealStudio/next-workshop/tree/main/examples/partcad-frame) handles actual PartCAD exports separately.

If the result surprises you, [send a minimal example](https://github.com/NextEverything/skills/issues/new) with fictional counts, expected bags and observed bags. Leave out personal data, tokens, private project files and logs.

## Optional integrations

- [Workshop](https://workshop.nexteverything.io/start) tracks stock and reservations in a seven-day online pilot.
- [Print Check](https://github.com/NextRealStudio/print-check) compares a model with its sliced output.
- [Next Everything](https://nexteverything.io/portal/mcp/) helps find parts and supplier offers.

Install or authorize these services separately. This skill does not register accounts, purchase parts or start prints.

## Check a local checkout

```sh
node --test test/*.test.mjs
node skills/next-everything/scripts/plan.mjs --demo
```

## License

[MIT](LICENSE) © 2026 Next Everything Inc. The license covers this repository. Connected services and their data are separate.
