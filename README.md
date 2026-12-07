# Seasonal foliage

Day 7 of [Advent of AI Slop](https://advent-of-slop.quesma.com): a clearing of lifeforms that grow, fruit, burn and
feed the ground they burn on.

There are no fixed species. One parametric grammar writes out each tree's L-system rule from its genome — trunk
chain length, number of side branches, whether a continuing symbol carries the growth, doubled turns — plus angles,
lengths, growth rate (branches extend from the ground up, they never appear), lifespan and when fading begins. Seeds
mutate the numbers by a Gaussian and occasionally edit the grammar itself: a branch added, a turn doubled, a family
switched. Some genomes are indeterminate: their outermost tips keep budding new segments, so those trees never stop
growing until the sky, or a neighbour's wood, says no.

Every tree claims the sky it grows into — the whole air its branches are heading for, not just the part already
grown. A branch that would cross into a neighbour's air stops there, and so does everything it was going to grow,
so canopies press against each other instead of through each other. Nothing is ever refused a place to grow:
crowded ground, or ground short of ash, only grows smaller trees.

Wood has weight and stiffness. Each joint carries the mass of everything above it, and gives way like a spring in
proportion to that load — a heavy crown bends the trunk under it, a glass ball hanging off a twig bends the twig,
and what grows above bends what grew below. A branch that bends into a neighbour's air leans on it instead. The
soil is solid: a branch may lie along the ground but never through it.

A tree lives, fruits christmas balls, and dries out. Fire takes a whole tree at one instant — it turns into a
quadtree of flame squares, no wood left behind — which flicker, rise on hot air and fall as ash into the strip of
ground below. That ash is what the next seeds grow in.

- Click a **ball**: it bursts into seeds that fall and take root as new trees, each a mutated descendant. Ripe balls
  also shed seeds by themselves.
- Click a **living tree**: it catches fire.
- Click a **dead, faded tree**: it dissolves into a quadtree of falling pixels and plants its own successor.

## Sources

None — the page draws everything itself on a canvas, from the rewriting rules in `src/main.ts`.

## How it was made

Claude (Anthropic) as the model, OpenCode as the agent: about a million tokens, half read and half written, over
some forty headless checks of the physics.

## Publishing

Every push to `main` publishes the page at `https://<you>.github.io/<repository>/`. GitHub needs it switched on
once per repository:

- **Settings > Pages > Source: GitHub Actions**
- or, with the GitHub CLI: `gh api -X POST "repos/{owner}/{repo}/pages" -f build_type=workflow`

If a "Publish" run failed before that, open it in the **Actions** tab and press **Re-run all jobs**.

## More

Step by step, from no GitHub account at all: [how to start](https://advent-of-slop.quesma.com/start/).

It is Vite and TypeScript with pnpm, and a workflow that publishes every push to `main`. What you build is yours
to choose. Details for you and your agent: [AGENTS.md](AGENTS.md).

```sh
pnpm install
pnpm dev      # http://localhost:5173/
pnpm build
```
