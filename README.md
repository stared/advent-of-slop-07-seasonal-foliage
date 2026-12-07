# Seasonal foliage

Day 7 of [Advent of AI Slop](https://advent-of-slop.quesma.com): a zenlike simulation of lifeforms growing.

Four plans of L-system trees — a slow conifer, a quick fern, a short-lived shrub, an alien — each with its own
rewriting rule, growth speed and lifespan. They grow branch by branch, light a few christmas balls on their tips,
and slowly fade as they age.

- Click a **ball**: it bursts into seeds that fall and take root as new trees, each with slightly mutated
  parameters — angles, lengths, speeds, hues.
- Click a **dead, faded tree**: it dissolves into a quadtree of falling pixels and plants its own successor.

## Sources

None — the page draws everything itself on a canvas, from the rewriting rules in `src/main.ts`.

## How it was made

Claude (Anthropic) as the model, OpenCode as the agent, a few thousand tokens.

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
