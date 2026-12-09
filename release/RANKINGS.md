# Ranking evidence and score audit

## What changed

The previous public **Tournament / Historical** selector applied only one axis. Historical was the frozen model captured December 4, containing a mix of older usage, newer results, and sometimes form-family aggregates; it was not a prior regulation by itself. Both was forced to Tournament in the public state. The public Tournament score also ignored the catalog-role control even though the slider was active. With all applicable weights set to zero the shared formula returned a misleading zero, and a constant point discount meant multiplying every price by the same number changed the strength/efficiency balance.

The new selectors are independent: **Current M-D / Past M-C** and **Tournament / Ranked / Both**. New drafts start at Current M-D / Both. Existing explicit historical selections migrate to Past M-C / Ranked. Prices, draft eligibility, selections and saved picks do not change when the format filter changes.

| Source | Current M-D | Past M-C | What it means |
| --- | --- | --- | --- |
| Tournament | Accepted Limitless M-D events in the rolling 28-day window | Three reviewed November CTCL-external Limitless candidates, subject to the same exact-form coverage checks | Share of fully mapped registrations; pooled set record of teams that registered the Pokémon, not its individual win rate |
| Ranked | Champion Battle Data M9 Doubles | M8 Doubles final ordering | In-game position only; no usage percentage, matchup-adjusted results or ranked win rate |
| Both | Same-format source scores only | Same-format source scores only | Averages popularity signals when both exist. Tournament provides the only outcome signal. No raw count or rate pooling |

Current regulation assignments come from [M9](https://champions-news.pokemon-home.com/en/page/884.html) and [M8](https://champions-news.pokemon-home.com/en/page/867.html). Tournament data uses the [Limitless API](https://docs.limitlesstcg.com/developer). In-game ranks are [provided by Pokémon Champions Battle Data](https://championsbattledata.com/api_guide), under its [API rules](https://championsbattledata.com/api-rules/). They are separate from the five-mon set panel. The ladder can collapse base and Mega records, so we conservatively withhold ladder ranks for catalog families with a Mega rather than copying the family rank to either form. For these Pokémon, Both can still use exact-form tournament evidence. Held data is clearly labeled. Current ranked data displays the provider’s generation date when validated, otherwise our check date. The archived ordering displays its check date; it is not a live ranking.

## Scoring

- **Popularity** is position rather than a raw usage percentage. Tournament registration shares become tied midrank percentiles among exact forms that appeared. Ranked positions become 0–100 percentiles relative to that season's reported full list. The two popularity scores are evenly averaged when both are available. This is an interpretable heuristic, not a fitted prediction model.
- **Tournament results** use set-level team records after registering the form, shrunk toward a neutral 50% prior before conversion to a 0–100 score. A team can register a form and never bring it; shared team records are correlated. Do not read the score as a win probability or the set count as independent Pokémon appearances.
- Enabled inputs with no evidence for a Pokémon are omitted, not scored as zero. There is no public archived-role prior in its battle score. No usable enabled input means no score.
- **Strength vs points** blends the evidence score with points efficiency. If median priced legal Pokémon costs M and this Pokémon costs C, efficiency = 100 × strength / (strength + 50 × C / M). A 50-strength pick at median price earns 50 efficiency; uniformly scaling a league's prices does not change scores. The actual league prices still govern the draft.
- The settings preview uses the same league rows and scoring as the Board; examples are two high, three middle ranks, and two low when enough entries exist. Movement compares with that league's default weights under the same evidence settings, not a different week or regulation.
- The pick forecast has a separate documented prior; the ranking sliders do not retrain it. Teams, matchup prep and Draft League wins are not the training signal for this index.

## Deployment and risk

The new scope has its own repository variable, `PUBLIC_RANKED_APPROVAL=cbd-doubles-rank-and-limitless-mc-v1`. It supplements, rather than replaces, the approved current competitive feed. Each new build requests the published M9 Doubles rank list once (one bounded retry on transient errors). On January 6, 2027 at 02:00 UTC M9 expires; until a new official season mapping is reviewed, current rankings use tournament evidence only. It fetches M8 and up to three allowlisted November records only if absent from the verified prior artifact. It serializes positions keyed to allowed exact catalog IDs and anonymous tournament aggregates only; no team sheets, accounts, player records or raw API payloads. Invalid or unavailable ranked snapshots use last-good data or leave ranks unavailable, without blanking the existing tournament feed.

Before adding other regions, rating bands, months or data sources, validate format identity and exact-form coverage. The best future accuracy upgrade is held-out testing on actual draft weeks: check whether higher scores predict team use or wins out of sample and whether the results hold after accounting for teammates, strength of schedule, and point tiers. Until those data are available, use this as evidence for scouting, not the answer to who wins.
