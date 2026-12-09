# Private ranked-data pilot

This change adds a command-line pilot only. It does **not** change the public draft board, any score, the daily GitHub Pages workflow, or the prior ranking UI patch. It does not publish anything. Review and push separately if approved.

## Reproduce

Use Node 24 or newer from the public planner checkout. This script has no new runtime dependencies.

~~~sh
npm test
npm run lint
npm run check
npm run pilot:ranked -- --games 50 --pages 1 --archived --out ranked-pilot-local.json
~~~

Keep the output outside the repo or ignored. The script refuses to overwrite an existing output. On a runner that requires a configured HTTP proxy, Node can use its supported proxy environment settings. The default limit is 40 replay requests plus one listing. Hard limits are 100 games, three listings and fourteen days; this is a capped exploratory sample even when the nominal window is long. The replay collector waits at least 1.1 seconds between requests and stops on rate limits or a forbidden response. No scheduled or live collection is enabled.

## What each source measures

| Feed | Used for | Not used for |
| --- | --- | --- |
| In-game Champions Battle Data | The existing, separately labeled ladder positions | No exact Mega performance, usage percent or win rate is inferred. Unchanged by this patch. |
| Official Smogon stats | Monthly Showdown Bo3 usage for the requested period, Glicko 1760 weighting, raw team registrations and bring counts | No win rate. A missing M-D month never falls back to M-C. An optional November M-C check is returned separately. |
| Rated public Showdown replays | Experimental usage and team-level set results with exact held-stone forms | Not a whole-ladder census, tournament results, official in-game ranked results, individual causal strength, or a claim that a registered Pokémon was actually brought. |
| Limitless | Existing tournament signal | No pooling with Showdown logs or uploading raw teams. Unchanged. |

The replay adapter samples only listed, public, exact-Reg-M-D Bo3 games. It requires the ranked battle marker, both complete open sheets, a battle timestamp and a winner. A given numbered game must belong to an actual Showdown series room from the server's best-of protocol. It joins games 1–2 or 1–3, verifies unchanged players and team signatures, and counts a series exactly once only after a clean two-win result. A numeric rating usually appears only on the finishing replay, so earlier rated-marker games can join the same verified series without their own numeric rating. Incomplete uploads are skipped, not counted as losses. It does not infer the result from a single final-game replay, and does not follow any sheet links or download private games.

Open-sheet held stones determine the registered form, even where no Mega Evolution was activated. The existing exact-form Limitless resolver handles catalog identity and stone variants. Unknown or ambiguous sheets are excluded, not rolled up to base forms. Result records and the aggregate artifact contain no replay IDs, player names, individual teams, raw logs or raw team sheets. They do include anonymous counts and the captured time span. No account is used.

## Reading the result

- In the replay sample, the denominator is **two team registrations per accepted set**. Set wins are wins by the registered team; mirrored forms can appear for both sides. The separate non-mirror counts help assess how much that matters.
- Show only descriptive win percentages after 50 registrations and 10 distinct players for that form. The JSON retains anonymous counts for audit, including when the percent is suppressed. These are not independent random draws.
- The archive example is explicitly **past M-C**. A published month is useful for stable usage but is not interchangeable with a rolling snapshot. The Smogon numeric weight is not a hard ladder-tier filter.
- Before any public scoring integration, run repeated snapshots across different days and times; measure complete-set acceptance, rated anchors, distinct players, repeat concentration, exact-form missingness and differences versus the first official M-D monthly release. Audit whether missing or public-only uploads skew the meta. Prefer official exact-form monthly usage if it materially disagrees; keep daily replay results separate and experimental until validation supports a specific use.
- The old ranking UI changes and this pilot are independent patches. Either can be applied first after checking current main. Adding this CLI does not activate a third public feed or a new workflow.

## Primary references

- [Pokémon Showdown public replay API](https://github.com/smogon/pokemon-showdown-client/blob/master/WEB-API.md)
- [Pokémon Showdown Bo3 server protocol](https://github.com/smogon/pokemon-showdown/blob/master/server/room-battle-bestof.ts)
- [Official Smogon monthly ladder tables](https://www.smogon.com/stats/)
