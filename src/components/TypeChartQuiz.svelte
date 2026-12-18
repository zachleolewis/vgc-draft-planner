<script lang="ts">
  import SpriteIcon from './SpriteIcon.svelte';
  import TypeChip from './TypeChip.svelte';
  import { storageKey } from '../lib/profile.ts';
  import { store } from '../lib/state.svelte.ts';
  import {
    QUIZ_MULTIPLIERS,
    eligibleQuizPokemon,
    emptyScore,
    formatMultiplier,
    generateQuestion,
    readQuizScore,
    recordQuizAnswer,
    singleTypeSpread,
    type QuizMultiplier,
    type QuizScore,
    type TypeQuizQuestion,
  } from '../lib/typeChartQuiz.ts';

  const scoreKey = storageKey('vgc-type-quiz-score-v1');

  function loadScore(): QuizScore {
    try {
      return readQuizScore(localStorage.getItem(scoreKey));
    } catch {
      return emptyScore();
    }
  }

  const quizPool = $derived(eligibleQuizPokemon(store.catalogRows));
  let score = $state<QuizScore>(loadScore());
  let question = $state<TypeQuizQuestion>(generateQuestion({ pool: store.catalogRows }));
  let selectedAnswer = $state<QuizMultiplier | null>(null);

  const answered = $derived(selectedAnswer !== null);
  const isCorrect = $derived(selectedAnswer === question.answer);
  const spreads = $derived(question.defense.map(defend => singleTypeSpread(defend, question.attack)));
  const accuracy = $derived(score.total ? Math.round((score.correct / score.total) * 100) : 0);

  $effect(() => {
    if (!question.pokemon && quizPool.length > 0 && !answered) {
      question = generateQuestion({ pool: quizPool });
    }
  });

  function saveScore(next: QuizScore) {
    try {
      localStorage.setItem(scoreKey, JSON.stringify(next));
    } catch {
      /* Keep the score for this session. */
    }
  }

  function choose(multiplier: QuizMultiplier) {
    if (answered) return;
    selectedAnswer = multiplier;
    const next = recordQuizAnswer(score, multiplier === question.answer);
    score = next;
    saveScore(next);
  }

  function nextQuestion() {
    question = generateQuestion({ previous: question, pool: quizPool });
    selectedAnswer = null;
  }

  function resetScore() {
    score = emptyScore();
    try {
      localStorage.removeItem(scoreKey);
    } catch {
      /* Reset in memory even if storage is unavailable. */
    }
  }
</script>

<section class="type-quiz" aria-label="Pokémon Type Chart Test">
  <header class="quiz-header">
    <div>
      <h2>Type Chart Test</h2>
      <p class="muted">
        Pick the incoming damage multiplier for the attacking move against the Regulation M-D Pokémon shown.
      </p>
    </div>
    <div class="quiz-stats" aria-label="Test score">
      <div class="stat-pill">
        <span class="stat-label">Score</span>
        <strong>{score.correct} / {score.total}</strong>
        <span class="muted">({accuracy}%)</span>
      </div>
      <div class="stat-pill">
        <span class="stat-label">Streak</span>
        <strong>{score.streak}</strong>
        <span class="muted">Best {score.bestStreak}</span>
      </div>
      <button type="button" class="btn small" onclick={resetScore} disabled={score.total === 0}>
        Reset score
      </button>
    </div>
  </header>

  <div class="quiz-card">
    <div class="matchup-row">
      <div class="matchup-side">
        <span class="side-label">Attacking Move</span>
        <div class="type-display attack-display">
          {#if question.move}
            <span class="move-title">{question.move.name}</span>
            <span class="move-bp">{question.move.power} BP</span>
          {/if}
          <TypeChip typeName={question.attack} />
        </div>
      </div>

      <span class="vs-sep" aria-hidden="true">→</span>

      <div class="matchup-side">
        <span class="side-label">Defending Pokémon</span>
        <div class="type-display defender-display">
          {#if question.pokemon}
            <div class="defender-mon">
              <SpriteIcon row={question.pokemon.row} compact />
              <strong>{question.pokemon.name}</strong>
            </div>
          {/if}
          <div class="defender-types">
            <TypeChip typeName={question.defense[0]} />
            {#if question.defense[1]}
              <span class="slash" aria-hidden="true">/</span>
              <TypeChip typeName={question.defense[1]} />
            {/if}
          </div>
        </div>
      </div>
    </div>

    <div class="answer-grid" role="group" aria-label="Select effectiveness multiplier">
      {#each QUIZ_MULTIPLIERS as mult (mult)}
        {@const isAnswer = answered && mult === question.answer}
        {@const isPickedWrong = answered && selectedAnswer === mult && !isCorrect}
        <button
          type="button"
          class="btn answer-btn"
          class:is-correct={isAnswer}
          class:is-wrong={isPickedWrong}
          disabled={answered}
          onclick={() => choose(mult)}
        >
          {formatMultiplier(mult)}
        </button>
      {/each}
    </div>

    {#if answered}
      <div class="result-banner" class:good={isCorrect} class:bad={!isCorrect} role="status">
        <div class="result-copy">
          <strong>{isCorrect ? 'Correct!' : 'Incorrect.'}</strong>
          <span>
            {#if !isCorrect && selectedAnswer !== null}
              You picked {formatMultiplier(selectedAnswer)} —
            {/if}
            {question.move ? `${question.move.name} (${question.attack})` : question.attack} vs
            {question.pokemon ? `${question.pokemon.name} (${question.defense.join(' / ')})` : question.defense.join(' / ')} is
            <strong>{formatMultiplier(question.answer)}</strong>
            {#if spreads.length === 2}
              ({formatMultiplier(spreads[0].vsAttack)} × {formatMultiplier(spreads[1].vsAttack)}).
            {/if}
          </span>
        </div>
        <button type="button" class="btn primary" onclick={nextQuestion}>Next question</button>
      </div>
    {/if}
  </div>

  {#if answered}
    <section class="spread-section" aria-label="Independent type effectiveness spreads">
      <h3>Independent defensive spreads</h3>
      <p class="muted">
        Full weaknesses, neutral matchups, resistances, and immunities for each defending type on its own.
        <span class="highlight-legend">{question.attack}</span> is highlighted.
      </p>
      <div class="spread-grid" class:single={spreads.length === 1}>
        {#each spreads as spread (spread.type)}
          <article class="spread-card">
            <header class="spread-card-head">
              <TypeChip typeName={spread.type} />
              <span class="vs-badge" class:is-weak={spread.vsAttack > 1} class:is-resist={spread.vsAttack > 0 && spread.vsAttack < 1} class:is-immune={spread.vsAttack === 0}>
                {formatMultiplier(spread.vsAttack)} vs {question.attack}
              </span>
            </header>

            <div class="spread-rows">
              <div class="spread-row">
                <span class="row-label">Weak (2×)</span>
                <div class="chips">
                  {#if spread.weak.length}
                    {#each spread.weak as t (t)}
                      <span class="chip-wrap" class:is-attack={t === question.attack}><TypeChip typeName={t} /></span>
                    {/each}
                  {:else}
                    <span class="muted">None</span>
                  {/if}
                </div>
              </div>

              <div class="spread-row">
                <span class="row-label">Neutral (1×)</span>
                <div class="chips">
                  {#if spread.neutral.length}
                    {#each spread.neutral as t (t)}
                      <span class="chip-wrap" class:is-attack={t === question.attack}><TypeChip typeName={t} /></span>
                    {/each}
                  {:else}
                    <span class="muted">None</span>
                  {/if}
                </div>
              </div>

              <div class="spread-row">
                <span class="row-label">Resists (1/2×)</span>
                <div class="chips">
                  {#if spread.resist.length}
                    {#each spread.resist as t (t)}
                      <span class="chip-wrap" class:is-attack={t === question.attack}><TypeChip typeName={t} /></span>
                    {/each}
                  {:else}
                    <span class="muted">None</span>
                  {/if}
                </div>
              </div>

              {#if spread.immune.length}
                <div class="spread-row">
                  <span class="row-label">Immune (0×)</span>
                  <div class="chips">
                    {#each spread.immune as t (t)}
                      <span class="chip-wrap" class:is-attack={t === question.attack}><TypeChip typeName={t} /></span>
                    {/each}
                  </div>
                </div>
              {/if}
            </div>
          </article>
        {/each}
      </div>
    </section>
  {/if}
</section>

<style>
  .type-quiz {
    display: grid;
    gap: 16px;
    max-width: 1080px;
    margin: 0 auto;
    padding: 12px 4px 28px;
  }
  .quiz-header {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: flex-start;
    gap: 12px;
    padding-bottom: 10px;
    border-bottom: 1px solid var(--line);
  }
  .quiz-header h2 {
    margin: 0 0 4px;
    font-size: 1.25rem;
  }
  .quiz-header p {
    margin: 0;
  }
  .quiz-stats {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }
  .stat-pill {
    display: inline-flex;
    align-items: baseline;
    gap: 6px;
    padding: 5px 10px;
    background: var(--surface-inset);
    border: 1px solid var(--line2);
  }
  .stat-label {
    color: var(--muted);
    font-size: 0.85rem;
    font-weight: 700;
  }
  .quiz-card {
    display: grid;
    gap: 16px;
    padding: 16px;
    background: var(--surface);
    border: 1px solid var(--line2);
  }
  .matchup-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 18px;
    padding: 8px 0;
  }
  .matchup-side {
    display: grid;
    gap: 6px;
    justify-items: center;
  }
  .side-label {
    font-size: 0.82rem;
    font-weight: 700;
    color: var(--muted);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  .type-display {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 8px;
    padding: 8px 12px;
    background: var(--surface-inset);
    border: 1px solid var(--line);
    font-size: 1.05rem;
  }
  .move-title {
    font-weight: 700;
  }
  .move-bp {
    font-size: 0.82rem;
    font-weight: 700;
    color: var(--muted);
    padding: 1px 6px;
    border: 1px solid var(--line2);
    background: var(--surface);
  }
  .defender-mon {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .defender-types {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .vs-sep {
    font-size: 1.35rem;
    font-weight: 700;
    color: var(--muted);
  }
  .slash {
    color: var(--muted);
    font-weight: 700;
  }
  .answer-grid {
    display: grid;
    grid-template-columns: repeat(6, minmax(0, 1fr));
    gap: 8px;
  }
  .answer-btn {
    min-height: 44px;
    font-size: 1.05rem;
    font-weight: 700;
    justify-content: center;
  }
  .answer-btn.is-correct {
    border-color: var(--good);
    background: var(--good);
    color: var(--bg, #0d1117);
  }
  .answer-btn.is-wrong {
    border-color: var(--bad);
    background: var(--bad);
    color: var(--bg, #0d1117);
  }
  .result-banner {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 12px 14px;
    border: 1px solid var(--line2);
    background: var(--surface-inset);
  }
  .result-banner.good {
    border-color: var(--good);
    background: var(--surface-highlight);
  }
  .result-banner.bad {
    border-color: var(--bad);
  }
  .result-copy {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    align-items: baseline;
  }
  .spread-section {
    display: grid;
    gap: 10px;
  }
  .spread-section h3 {
    margin: 0;
    font-size: 1.05rem;
  }
  .spread-section p {
    margin: 0;
  }
  .highlight-legend {
    font-weight: 700;
    color: var(--accent);
  }
  .spread-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
  }
  .spread-grid.single {
    grid-template-columns: minmax(0, 1fr);
  }
  .spread-card {
    display: grid;
    gap: 10px;
    padding: 12px 14px;
    background: var(--surface);
    border: 1px solid var(--line2);
    align-content: start;
  }
  .spread-card-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding-bottom: 8px;
    border-bottom: 1px solid var(--line);
  }
  .vs-badge {
    font-size: 0.85rem;
    font-weight: 700;
    padding: 2px 8px;
    border: 1px solid var(--line2);
    background: var(--surface-inset);
  }
  .vs-badge.is-weak {
    color: var(--good);
    border-color: var(--good);
  }
  .vs-badge.is-resist {
    color: var(--bad);
    border-color: var(--bad);
  }
  .vs-badge.is-immune {
    color: var(--muted);
  }
  .spread-rows {
    display: grid;
    gap: 10px;
  }
  .spread-row {
    display: grid;
    grid-template-columns: 105px minmax(0, 1fr);
    gap: 8px;
    align-items: start;
  }
  .row-label {
    font-size: 0.85rem;
    font-weight: 700;
    color: var(--muted);
    padding-top: 2px;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
  }
  .chip-wrap {
    display: inline-flex;
  }
  .chip-wrap.is-attack {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  .muted {
    color: var(--muted);
  }
  @media (max-width: 760px) {
    .answer-grid {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
    .spread-grid {
      grid-template-columns: minmax(0, 1fr);
    }
    .spread-row {
      grid-template-columns: minmax(0, 1fr);
      gap: 4px;
    }
  }
</style>
