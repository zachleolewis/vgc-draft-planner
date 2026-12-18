const test = require('node:test');
const assert = require('node:assert/strict');
const { parseMatchReplays } = require('../src/lib/matchReplay.ts');
const { blankNotebook, readNotebook } = require('../src/lib/matchNotebook.ts');

const log = `|player|p1|First Trainer
|player|p2|SecondTrainer
|t:|1800000001
|gametype|doubles
|poke|p1|Pelipper, L50
|poke|p1|Raichu, L50
|poke|p2|Vanilluxe, L50
|poke|p2|Heatran, L50
|showteam|p1|hidden team sheet
|c|attacker|<img src=x onerror=alert(1)>
|start
|switch|p1a: Nickname|Pelipper, L50|100/100
|switch|p1b: Raichu|Raichu, L50|100/100
|switch|p2a: Vanilluxe|Vanilluxe, L50|100/100
|switch|p2b: Heatran|Heatran, L50|100/100
|-weather|RainDance|[from] ability: Drizzle|[of] p1a: Nickname
|turn|1
|move|p2a: Vanilluxe|Blizzard|p1a: Nickname|[spread] p1a,p1b
|split|p1
|-damage|p1a: Nickname|174/194
|-damage|p1a: Nickname|90/100
|-damage|p2a: Vanilluxe|90/100|[from] item: Life Orb
|-status|p1b: Raichu|frz
|win|SecondTrainer`;

const idA = 'gen9championsvgc2026regmdbo3-20';
const idB = 'gen9championsvgc2026regmdbo3-21';

/** @param {string} id @param {string} body */
function html(id, body) {
  return { name: `${id}.html`, text: `<input name="replayid" value="${id}"><script type="text/plain" class="battle-log-data">${body}</script>` };
}

test('replay events use the selected perspective, public HP and protocol order', () => {
  const parsed = parseMatchReplays([html(idA, log)], 'secondtrainer');
  const [game] = parsed.games;
  assert.deepEqual(game.leads, ['Pelipper', 'Raichu', 'Vanilluxe', 'Heatran']);
  assert.deepEqual(game.picked, ['Vanilluxe', 'Heatran']);
  assert.equal(game.outcome, 'Win');
  assert.equal(parsed.opponent, 'First Trainer');
  const visible = game.events.filter(e => e.kind === 'Ability' || e.kind === 'Move' || e.kind === 'Item');
  assert.deepEqual(visible.map(e => [e.turn, e.slot, e.value, e.target]), [
    [0, 0, 'Drizzle', ''], [1, 2, 'Blizzard', 'Pelipper, Raichu'], [1, 2, 'Life Orb', ''],
  ]);
  const json = JSON.stringify({ ...blankNotebook(), ...parsed });
  assert.equal(readNotebook(json).games.length, 1);
  assert.doesNotMatch(json, /174\/194|showteam|<img/);
  assert.equal(parseMatchReplays([html(idA, log)], 'First Trainer').games[0].outcome, 'Loss');
});

test('BO3 wrapper orders games, preserves distinct replay IDs and requires all listed files', () => {
  const first = html(idA, log);
  const second = html(idB, log);
  const summary = html('stof3-series', `|uhtml|game1|<a href="/battle-${idA}">Game 1</a>\n|uhtml|game2|<a href="/battle-${idB}">Game 2</a>`);
  assert.deepEqual(parseMatchReplays([second, summary, first, first], 'SecondTrainer').replayIds, [idA, idB]);
  assert.throws(() => parseMatchReplays([first, summary], 'SecondTrainer'), /missing/i);
  assert.throws(() => parseMatchReplays([summary], 'SecondTrainer'), /individual game replays/i);
  assert.throws(() => parseMatchReplays([first, second, summary, html(`${idB}a`, log)], 'SecondTrainer'), /does not belong/i);
});

test('raw protocol exports deduplicate against the downloaded replay and incomplete games are rejected', () => {
  const displayed = html(idA, log);
  const raw = { name: 'game.log', text: log };
  assert.deepEqual(parseMatchReplays([raw, displayed], 'SecondTrainer').replayIds, [idA]);
  assert.deepEqual(parseMatchReplays([displayed, raw], 'SecondTrainer').replayIds, [idA]);
  assert.throws(() => parseMatchReplays([html(idA, log.replace('|win|SecondTrainer', ''))], 'SecondTrainer'), /incomplete/i);
  assert.throws(() => parseMatchReplays([displayed], 'Spectator'), /username/i);
});
