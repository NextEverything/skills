# Next Everything Skills

Find out what you can build today, what is already on the way and how many packs to buy for a hardware project. One skill for coding agents working with a bill of materials, CAD and workshop stock.

## Install

For the latest version with whole-cart optimization, run this from a project directory.

```sh
npx skills add NextEverything/skills
```

The domain installer `npx skills add nexteverything.io` also provides the component catalog and stock planner. Check for `scripts/cart.mjs` before comparing whole carts. Install from one source. Add `--list` to preview. Review the [skill](skills/next-everything/SKILL.md) and [planner](skills/next-everything/scripts/plan.mjs) before installing. Choose the agent and scope in the installer. If you already have a custom skill named next-everything, check for conflicts before replacing it.

## Workshop shopping profile

[Save a profile](https://workshop.nexteverything.io/shopping) for your browser or use the local Workshop editor on macOS and Linux. A profile holds only destination country, delivery choices, preferred suppliers, membership settings and a deadline. See [the agent instructions](skills/next-everything/SKILL.md#reuse-a-workshop-shopping-profile). The basket CLI automatically reads a saved local profile unless you pass `--no-profile`. No signup, inventory read or purchase is required.

## Delivery thresholds, Smart! and Prime

Use [the Polish shipping catalog](skills/next-everything/references/shipping.json) to compare Kamami, Botland, direct DigiKey, eligible Mouser orders, Allegro Smart! and Amazon Prime. Programs are off by default. A qualifying seller, method, active plan and item eligibility matter. [Agent instructions](skills/next-everything/SKILL.md#apply-shipping-rules-and-memberships).

```sh
cd skills/next-everything
node scripts/shipping.mjs
node scripts/shipping.mjs --example | node scripts/cart.mjs -
```

With the fictional two-servo example, delivery included, the best order costs 56.90 PLN without memberships, 52 PLN with Prime and 49.90 PLN with both plans. Once a pending servo arrives, Prime wins at 26 PLN. These figures assume existing subscriptions.

For maintenance, run `python3 tools/check-delivery.py --online` from the repository root. This separate tool queries only public policy pages and returns exit code 2 if review is needed. It never refreshes the 30-day validity period. Check all source pages and update the catalog, date and boundary tests together before release. The offline optimizer rejects expired profiles. Exact manual quotes remain usable.

## Compare whole carts

A shop sells four plates for 12 PLN. Another sells two bags of screws for 8 PLN. Buying the cheapest lines separately adds 15 PLN in shipping. Buying everything from the first shop qualifies for free shipping and saves 9 PLN.

| Fictional example | Cheapest lines with freight | Best basket | Saving |
| --- | ---: | ---: | ---: |
| Build today | 35 PLN | 26 PLN at A | 9 PLN |
| Wait for five screws | 31 PLN | 24 PLN at B | 7 PLN |

From the repository root, try the [offline optimizer](skills/next-everything/scripts/cart.mjs) with Node.js 22+.

```sh
node skills/next-everything/scripts/cart.mjs --demo
node skills/next-everything/scripts/cart.mjs --example
node skills/next-everything/scripts/cart.mjs my-basket.json
```

[Input guide and result fields](skills/next-everything/SKILL.md#optimize-a-shopping-cart). Compare the lowest cost with the fewest sellers. Known stock, MOQ, pack sizes, order increments, price tiers and shipping are considered together. Each shipment incurs its own fee once. Missing items leave the full price unset. A partial estimate covers only the priced lines.

The solver enumerates permitted allocations per item, then combines them while retaining the cheapest equivalent store subtotals. It tracks progress up to each store’s last threshold. Limits of 100 bill lines, 50 sellers, 32 offers per line, 50,000 quantity steps, 12,000 states per stage and 500,000 state transitions keep work bounded. `search_limit` disables the optimality claim. The [test suite](test/cart.test.mjs) cross-checks 400 small baskets against exhaustive enumeration.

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
