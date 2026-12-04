# Next-pick estimates

The coach card forecasts the **next single pick by that coach**, not the coach's eventual roster, and not how often a Pokémon sees competitive battle use. These are hypothetical shares under defined drafting strategies. There is not a held-out set of real CTCL drafts with enough choices to estimate individual coaches' preferences, validate the weights, or calibrate these percentages.

## Choice and roster constraints

At each turn the model starts from the shared draft board. It removes already-owned species (including other forms), excludes unpriced or illegal forms, and uses the actual remaining points and slots. For each proposed pick it checks whether the cheapest remaining distinct species can still fill that coach's other slots. If the proposed species was in that reserve, it is replaced by the next cheapest distinct species. This check is necessary, not a guarantee that other coaches will leave the same options available.

Each feasible form is scored for its existing absolute strength, new roster-role coverage, role scarcity, and price relative to points per open slot. Missing strength uses a neutral 0.5 prior. Only abundant submitted set evidence contributes to roster-role coverage; roles displayed as strong have at least 10 observations and appear in at least half of the submitted sets. Scarcity counts competing distinct species for an open role. Spending is penalized while future slots remain, not on the last pick. Three fixed weighting and temperature profiles represent strength-first, roster-fit-first, and value-conscious choices.

## Why other coaches matter

A logit choice distribution leaves room for a coach to choose a good alternative instead of assuming everyone always picks the highest-ranked form. When there are no intervening turns, the app averages the three choice distributions directly. For later turns, it simulates the actual snake order with 128 seeded scenarios, holds each intervening coach's strategy fixed within a scenario, removes each selected species, and updates spending and role coverage before the next turn. Then it averages the target coach's three conditional distributions across the paths that reach the target. It displays only the top three, so their percentages need not sum to 100. It withholds results for unknown budgets, horizons exceeding 16 intervening picks, or fewer than 80% of paths reaching the turn.

The strategy range is a sensitivity check, not a confidence interval. This is a forward simulation of bounded, strategic choices, not a solved equilibrium or an empirical estimate of what any named coach will do. Budget, shared scarcity and pick order are how the decisions affect one another.

## Research and validation

- [Kenneth Train, *Discrete Choice Methods with Simulation*, Logit and Mixed Logit](https://eml.berkeley.edu/books/choice2.html): choice probabilities and mixtures of preferences. These methods motivate the structure, not the coefficients used here.
- [McKelvey and Palfrey, *A Statistical Theory of Equilibrium in Games*](https://authors.library.caltech.edu/records/b5stn-7dk89): a related framework for stochastic strategic choice; this planner does not solve its equilibrium.
- [Gneiting and Raftery, *Strictly Proper Scoring Rules*](https://sites.stat.washington.edu/raftery/Research/PDF/Gneiting2007jasa.pdf): for a future empirical validation pass, collect complete chronological draft boards and choices, split held-out leagues or seasons, and compare log loss, multiclass Brier score, top-three recall, and reliability to simple market/value baselines. Never use simulated drafts as real calibration data.

Current regression checks verify shared species exclusions, exact budget reserves, replay determinism, and behavior when forecasts lack sufficient information. Browser checks verify per-Pokémon evidence disclosure and the rendered forecast in a live draft.
