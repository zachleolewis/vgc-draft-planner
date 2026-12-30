import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { readSpritePack } from './sprites.mjs';

const dist = fileURLToPath(new URL('../dist-pages/', import.meta.url));
const base = '/repository-name/';
const files = (await fs.readdir(dist, { recursive: true, withFileTypes: true }))
  .filter((entry) => !entry.isDirectory())
  .map((entry) => path.relative(dist, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'));
const allowed = /^(?:index\.html|assets\/(?:LICENSE\.md|NOTICES\.txt|feeds-latest\.json|[\w-]+\.(?:js|css)|sprites\/(?:pokemon|items)\/[a-z0-9-]+\.png|favicon-[\w-]+\.svg))$/;
assert.ok(
  files.every((name) => allowed.test(name)),
  'Unexpected file in Pages artifact'
);
assert.ok(files.includes('assets/LICENSE.md') && files.includes('assets/NOTICES.txt'));
const pack = readSpritePack();
assert.equal(files.filter((name) => name.endsWith('.png')).length, pack.unique.size);
for (const [file, { bytes }] of pack.unique) {
  assert.ok((await fs.readFile(path.join(dist, 'assets/sprites', file))).equals(bytes), 'Wrong sprite: ' + file);
}
for (const name of files.filter((file) => !file.endsWith('.png'))) {
  const content = await fs.readFile(path.join(dist, name), 'utf8');
  assert.doesNotMatch(
    content,
    /data:image\/[^;]{1,40};base64|official_confirmed_md|data\/raw\/|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/i
  );
}
const allowedFont = '4823e093c7f2f69641eaafb6f3465185afa63877cda58d341b6b317fd53dfd1f';
const fonts = [];
for (const file of files.filter((name) => name.endsWith('.css'))) {
  const css = await fs.readFile(path.join(dist, file), 'utf8');
  for (const match of css.matchAll(/data:(?:font|application)\/[^;]*;base64,([a-z0-9+/=]+)/gi)) {
    fonts.push(createHash('sha256').update(Buffer.from(match[1], 'base64')).digest('hex'));
  }
}
assert.ok(fonts.length && fonts.every((hash) => hash === allowedFont), 'Unexpected font or missing local font');
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.md': 'text/plain', '.txt': 'text/plain', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };
const server = createServer(async (req, res) => {
  const name = (req.url || '').slice(base.length) || 'index.html';
  if (!req.url?.startsWith(base) || !files.includes(name)) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, { 'Content-Type': mime[path.extname(name)] });
  res.end(await fs.readFile(path.join(dist, name)));
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
let browser;
try {
  try {
    browser = await chromium.launch(process.env.CHROMIUM_EXECUTABLE ? {executablePath:process.env.CHROMIUM_EXECUTABLE} : {});
  } catch (error) {
    if (process.env.CI) throw error;
    browser = await chromium.launch({ channel: 'chrome' });
  }
  const origin = 'http://127.0.0.1:' + server.address().port;
  for (const width of [1440, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, hasTouch: width === 320 });
    const requests = [];
    page.on('request', request => requests.push(request.url()));
    await page.goto(origin + base);
    const betaTab = page.getByRole('tablist', { name: 'Workspaces' }).getByRole('tab', { name: 'Live Notes [Beta]', exact: true });
    const betaSetting = page.getByRole('checkbox', { name: 'Enable beta mode' });
    const betaPanel = page.getByRole('tabpanel', { name: 'Live Notes [Beta]', exact: true });
    const openBetaSettings = async () => {
      await page.getByRole('button', { name: 'Settings', exact: true }).click();
      await page.getByRole('tablist', { name: 'Settings sections' }).getByRole('tab', { name: 'Beta', exact: true }).click();
    };
    const done = () => page.getByRole('button', { name: 'Done', exact: true }).click();
    assert.equal(await betaTab.count(), 0, 'Beta tab starts hidden');
    await openBetaSettings();
    assert.equal(await betaSetting.isChecked(), false);
    await betaSetting.check();
    await done();
    await betaTab.waitFor();
    assert.ok(!requests.some(url => /MatchNotebook[^/]*\.js/i.test(url)), 'Enabling Beta leaves its JavaScript unloaded');
    await betaTab.click();
    await betaPanel.getByRole('heading', { name: 'Match Notebook', exact: true }).waitFor();
    assert.ok(requests.some(url => /MatchNotebook[^/]*\.js/i.test(url)), 'Opening Beta loads the notebook chunk');
    await page.reload();
    await betaTab.waitFor();
    await betaTab.click();
    await betaPanel.getByRole('heading', { name: 'Match Notebook', exact: true }).waitFor();
    await openBetaSettings();
    await betaSetting.uncheck();
    await done();
    assert.equal(await betaTab.count(), 0);
    assert.equal(await page.locator('#workspace-panel-beta').count(), 0);
    assert.equal(await page.getByRole('tab', { name: 'Match Prep', exact: true }).getAttribute('aria-selected'), 'true');
    await page.reload();
    assert.equal(await betaTab.count(), 0, 'Disabling Beta persists');

    await page.waitForFunction(() => window.DATA_BY_ID?.has('Gengar'));
    await page.evaluate(() => {
      const state = window.state;
      const opponentId = 'beta-opponent';
      const coaches = [{id:'beta-self',name:'Notebook player'},{id:opponentId,name:'Notebook fixture'}];
      const roster = ['Politoed','Pelipper','Torkoal','Raichu','Lucario','Gengar','Salamence-Mega','Arcanine-Hisui','Farigiraf','Rillaboom'];
      window.state = { ...state, mode:'live', coaches, userIndex:0, transactions: roster.map(pokemonId => ({type:'roster-add',coachId:opponentId,
        pokemonId,species:pokemonId,cost:1,afterTurn:0,at:'2030-12-01T00:00:00.000Z'})), schedule: [
        {id:'beta-other',week:1,opponentId:null,opponentName:'Earlier fixture',date:null,startsAt:null,notes:'',played:false},
        {id:'beta-game',week:2,opponentId,opponentName:'Notebook fixture',date:null,startsAt:null,notes:'',played:false},
      ] };
    });
    const prepTab = page.getByRole('tab', { name: 'Match Prep', exact: true });
    const schedule = page.getByRole('tabpanel', { name: 'Match Prep', exact: true });
    await prepTab.click();
    await schedule.getByRole('button', { name: 'Week 2, Notebook fixture', exact: true }).click();
    assert.equal(await schedule.getByRole('button', { name: 'Open in Live Notes' }).count(), 0);
    await openBetaSettings();
    await betaSetting.check();
    await done();
    await schedule.getByRole('button', { name: 'Open in Live Notes' }).click();
    await betaPanel.getByRole('heading', { name: 'Match Notebook' }).waitFor();
    assert.match(await betaPanel.getByRole('button', { name: /^Fixture/ }).textContent(), /Week 2 · Notebook fixture/);
    assert.equal(await betaPanel.locator('select, datalist').count(), 0);
    await betaPanel.getByLabel('Week deadline').fill('2030-12-18');
    const preview = betaPanel.getByRole('region', {name:'Opponent preview'});
    const opponentSlot = index => preview.getByRole('button', {name: new RegExp('^Slot ' + index + ' ')});
    const six = ['Politoed', 'Pelipper', 'Torkoal', 'Raichu', 'Lucario', 'Gengar'];
    await opponentSlot(1).click();
    assert.equal(await preview.getByRole('option').count(), 10);
    assert.ok((await opponentSlot(1).boundingBox()).height >= 44);
    await preview.getByRole('option',{name:six[0],exact:true}).click();
    await opponentSlot(2).press('ArrowDown');
    assert.equal(await preview.getByRole('option',{name:'Politoed',exact:true}).count(), 0);
    await preview.getByRole('option',{name:six[1],exact:true}).press('Enter');
    await opponentSlot(1).click();
    await preview.getByRole('option',{name:'Clear slot',exact:true}).click();
    assert.match(await opponentSlot(2).innerText(), /Pelipper/i, 'Clearing a slot preserves the other positions');
    for (const index of [0, 2, 3, 4, 5]) {
      await opponentSlot(index+1).click();
      await preview.getByRole('option',{name:six[index],exact:true}).click();
    }
    await preview.getByText('6 / 6 selected', {exact:true}).waitFor();
    await page.reload();
    await betaTab.click();
    await betaPanel.getByRole('button', { name: /^Fixture/ }).click();
    await betaPanel.getByRole('option', {name:/^Week 2/}).click();
    await preview.getByText('6 / 6 selected', {exact:true}).waitFor();
    assert.match(await opponentSlot(2).innerText(), /Pelipper/i);
    const team = [
      ['Garchomp @ Choice Scarf','Rough Skin','Jolly','Earthquake','Dragon Claw','Rock Slide','Protect'],
      ['Gengar','Cursed Body','Timid','Shadow Ball','Sludge Bomb','Icy Wind','Protect'],
      ['Arcanine','Intimidate','Adamant','Flare Blitz','Extreme Speed','Will-O-Wisp','Protect'],
      ['Torkoal','Drought','Quiet','Eruption','Heat Wave','Earth Power','Protect'],
      ['Pelipper','Drizzle','Modest','Hurricane','Weather Ball','Tailwind','Protect'],
      ['Raichu','Lightning Rod','Timid','Thunderbolt','Fake Out','Volt Switch','Protect'],
    ].map(([mon,ability,nature,...moves]) => [mon, 'Ability: '+ability, nature+' Nature', ...moves.map(move=>'- '+move)].join('\n')).join('\n\n');
    await betaPanel.getByLabel('Your six Champions sets').fill(team);
    const firstSet = betaPanel.locator('.set-preview').first();
    assert.match(await firstSet.innerText(), /Garchomp.*Rough Skin.*Jolly.*Earthquake.*Protect/is);
    assert.equal(await betaPanel.locator('.set-preview').count(), 6);
    const quake = firstSet.locator('.set-move').filter({hasText:'Earthquake'});
    await quake.getByText('Physical',{exact:true}).waitFor();
    await quake.getByText('Ground',{exact:false}).waitFor();
    await quake.getByText('100 BP',{exact:true}).waitFor();
    await firstSet.locator('.item-sprite').waitFor();
    await page.waitForFunction(() => {
      const image = document.querySelector('.set-preview .item-sprite');
      return image?.naturalWidth > 0;
    });
    const layout = await betaPanel.locator('.set-preview').evaluateAll(cards => ({
      sprites: cards.map(card => card.querySelector('.set-head .mon-sprite')?.getBoundingClientRect().width),
      moveWidths: cards.flatMap(card => [...card.querySelectorAll('.set-move')].map(move => move.getBoundingClientRect().width)),
      moveHeights: cards.flatMap(card => [...card.querySelectorAll('.set-move')].map(move => move.getBoundingClientRect().height)),
    }));
    assert.ok(layout.sprites.every(width => width >= 44), 'Set cards use the larger sprite');
    for (const size of [layout.moveWidths, layout.moveHeights]) {
      assert.equal(size.length, 24);
      assert.ok(Math.max(...size) - Math.min(...size) <= 1, 'All 24 move tiles share the same dimensions');
    }
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Lineup setup fits its viewport');
    if (process.env.BETA_LINEUP_SCREENSHOT) {
      await firstSet.scrollIntoViewIfNeeded();
      await page.screenshot({path:process.env.BETA_LINEUP_SCREENSHOT + '-' + width + '.png'});
    }
    await betaPanel.getByRole('button', {name:'Lock six',exact:true}).click();
    await betaPanel.getByText('Compare bring-four plans',{exact:true}).click();
    await betaPanel.getByRole('button',{name:'Use this four',exact:true}).first().waitFor();
    for (const name of ['Garchomp','Gengar','Arcanine','Torkoal']) {
      await betaPanel.getByRole('region',{name:'Prepare your bring four'}).getByRole('button',{name,exact:true}).first().click();
    }
    await betaPanel.getByRole('button', { name: 'Start Game 1', exact: true }).click();
    const log = betaPanel.getByRole('region', { name: 'Live turn notebook' });
    assert.equal(await betaPanel.getByText('Compare bring-four plans',{exact:true}).count(),0);
    await log.getByRole('heading', {name:'Game 1 · Opening',exact:true}).waitFor();
    await log.getByRole('button', {name:'Set your left lead',exact:true}).click();
    await log.getByRole('button', {name:/^Your left lead/}).click();
    await log.getByRole('option',{name:'Arcanine',exact:true}).click();
    await log.getByRole('button', {name:'Your left · Arcanine',exact:true}).waitFor();
    await log.getByRole('button', {name:'Set your left lead',exact:true}).click();
    await log.getByRole('button', {name:/^Your left lead/}).press('ArrowDown');
    await log.getByRole('option',{name:'Arcanine',exact:true}).press('Home');
    await log.getByRole('option',{name:'Garchomp',exact:true}).press('Enter');
    await log.getByRole('button', {name:'Set opponent left lead',exact:true}).click();
    await log.getByRole('button', {name:/^Opponent left lead/}).click();
    await log.getByRole('option',{name:'Politoed',exact:true}).click();
    await log.getByRole('button', {name:'Set opponent right lead',exact:true}).click();
    await log.getByRole('button', {name:/^Opponent right lead/}).click();
    assert.equal(await log.getByRole('option',{name:'Politoed',exact:true}).count(), 0);
    await log.getByRole('option',{name:'Pelipper',exact:true}).click();
    await log.getByRole('button', {name:'Opponent right · Pelipper',exact:true}).click();
    await log.getByRole('button', {name:'Ability',exact:true}).click();
    await log.getByRole('textbox', {name:'Ability',exact:true}).fill('Drizzle');
    await log.getByRole('button', {name:'Save entry',exact:true}).click();
    await log.getByRole('button', {name:'Your left · Garchomp',exact:true}).click();
    await log.getByRole('button', {name:'Ability',exact:true}).click();
    await log.getByRole('button', {name:'Rough Skin',exact:true}).click();
    await log.getByRole('button', {name:'Save entry',exact:true}).click();
    await log.getByRole('button', {name:'Set your left lead',exact:true}).click();
    await log.getByRole('button', {name:/^Your left lead/}).click();
    await log.getByRole('option',{name:'Arcanine',exact:true}).click();
    await log.getByRole('list',{name:'Game event timeline'}).getByText(/Garchomp.*Rough Skin/).waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Opening fits its viewport');
    await log.getByRole('button', {name:'Set your left lead',exact:true}).click();
    await log.getByRole('button', {name:/^Your left lead/}).click();
    await log.getByRole('option',{name:'Garchomp',exact:true}).click();
    const opening = log.getByRole('list',{name:'Game event timeline'}).locator('li');
    assert.match(await opening.nth(0).innerText(), /Opening.*Pelipper.*Drizzle/s);
    assert.match(await opening.nth(1).innerText(), /Garchomp.*Rough Skin/s);
    await log.getByRole('button', {name:'Begin Turn 1',exact:true}).click();
    await log.getByRole('button', {name:'Opponent left · Politoed',exact:true}).click();
    await log.getByRole('button', {name:'Move',exact:true}).click();
    await log.getByLabel('Move name',{exact:true}).fill('Per');
    await log.getByRole('button', {name:'Perish Song',exact:true}).click();
    await log.getByRole('button', {name:'Save entry',exact:true}).click();
    await log.getByRole('button', {name:'Your left · Garchomp',exact:true}).click();
    await log.getByRole('button', {name:/^Earthquake/}).click();
    await log.getByRole('button', {name:'Politoed',exact:true}).click();
    await log.getByRole('button', {name:'Save entry',exact:true}).click();
    const events = log.getByRole('list',{name:'Game event timeline'}).locator('li');
    await events.nth(1).getByText('Edit entry',{exact:true}).click();
    await events.nth(1).getByRole('button',{name:'Move earlier',exact:true}).click();
    assert.match(await events.first().innerText(), /Garchomp.*Earthquake/s);
    await log.getByRole('button',{name:'Opponent left · Politoed',exact:true}).click();
    await log.getByRole('button',{name:'HP',exact:true}).click();
    await log.getByLabel('HP observed',{exact:true}).fill('58%');
    await log.getByRole('button',{name:'Save entry',exact:true}).click();
    await log.getByRole('button',{name:'Opponent left · Politoed',exact:true}).getByText('HP 58%',{exact:true}).waitFor();
    if (process.env.BETA_BATTLE_SCREENSHOT) {
      await log.getByRole('button',{name:'Your left · Garchomp',exact:true}).click();
      await page.evaluate(()=>window.scrollTo(0,0));
      await page.mouse.move(1,1);
      await page.screenshot({path:process.env.BETA_BATTLE_SCREENSHOT,fullPage:true});
    }
    await log.getByRole('button', {name:'Next turn',exact:true}).click();
    await page.reload();
    await betaTab.click();
    await betaPanel.getByRole('button', {name:/^Fixture/}).click();
    await betaPanel.getByRole('option', {name:/^Week 2 · Notebook fixture/}).click();
    await log.getByRole('heading', {name:'Game 1 · Turn 2',exact:true}).waitFor();
    await log.getByRole('list',{name:'Game event timeline'}).getByText(/Politoed.*Perish Song/).waitFor();
    assert.match(await events.first().innerText(), /Garchomp.*Earthquake/s);
    assert.equal(await betaPanel.getByLabel('Week deadline').inputValue(), '2030-12-18');
    await log.getByRole('button', {name:'Finish game',exact:true}).click();
    await log.getByRole('button', {name:'Win',exact:true}).click();
    await betaPanel.getByText('Politoed · Move · Perish Song',{exact:true}).waitFor();
    await betaPanel.getByText('Pelipper · Ability · Drizzle',{exact:true}).waitFor();
    const ownPicker = betaPanel.getByRole('region',{name:'Prepare your bring four'});
    await ownPicker.getByRole('button',{name:/^Torkoal · Reserve 2$/}).click();
    await ownPicker.getByRole('button',{name:'Raichu',exact:true}).first().click();
    await betaPanel.getByRole('button',{name:'Start Game 2',exact:true}).click();
    await log.getByRole('heading',{name:'Game 2 · Opening',exact:true}).waitFor();
    await log.getByRole('button', {name:'Begin Turn 1',exact:true}).click();
    await log.getByRole('heading',{name:'Game 2 · Turn 1',exact:true}).waitFor();
    assert.equal(await log.getByRole('list',{name:'Game event timeline'}).locator('li').count(),0);

    await prepTab.click();
    await schedule.getByRole('button', { name: 'Week 1, Earlier fixture', exact: true }).click();
    await schedule.getByRole('button', { name: 'Open in Live Notes', exact: true }).click();
    await betaPanel.getByText('Week 1 · vs Earlier fixture', { exact: true }).waitFor();
    const replayFile = (number, opponentLead, activity) => {
      const id = `gen9championsvgc2026regmdbo3-${101 + number}`;
      const lines = [
        '|gametype|doubles', '|player|p1|ReplayTester|1|', '|player|p2|ReplayRival|2|',
        '|gen|9', '|tier|[Gen 9 Champions] VGC 2026 Reg M-D (Bo3)', `|t:|${1800000000 + number}`,
        '|clearpoke',
        ...['Garchomp', 'Heatran', 'Sneasler', 'Vanilluxe', 'Rillaboom', 'Araquanid'].map(name => `|poke|p1|${name}, L50|`),
        ...['Pelipper', 'Politoed', 'Torkoal', 'Raichu', 'Gengar', 'Lucario'].map(name => `|poke|p2|${name}, L50|`),
        '|teampreview|4', '|teamsize|p1|4', '|teamsize|p2|4', '|start',
        '|switch|p1a: Garchomp|Garchomp, L50|100/100', '|switch|p1b: Heatran|Heatran, L50|100/100',
        `|switch|p2a: ${opponentLead}|${opponentLead}, L50|100/100`, '|switch|p2b: Raichu|Raichu, L50|100/100',
        ...activity, '|win|ReplayRival',
      ];
      return { name: `synthetic-game-${number}.html`, mimeType: 'text/html', buffer: Buffer.from(
        `<input type="hidden" name="replayid" value="${id}"><script type="text/plain" class="battle-log-data">${lines.join('\n')}</script>`,
      ) };
    };
    const firstReplay = replayFile(1, 'Pelipper', [
      '|-weather|RainDance|[from] ability: Drizzle|[of] p2a: Pelipper', '|turn|1',
      '|move|p2a: Pelipper|Hurricane|p1a: Garchomp', '|-damage|p1a: Garchomp|58/100',
    ]);
    const secondReplay = replayFile(2, 'Torkoal', [
      '|-weather|SunnyDay|[from] ability: Drought|[of] p2a: Torkoal', '|turn|1',
      '|move|p2a: Torkoal|Heat Wave|p1a: Garchomp|[spread] p1a,p1b', '|-damage|p1a: Garchomp|64/100',
    ]);
    await betaPanel.getByText('Import Showdown replays', { exact: true }).click();
    await betaPanel.getByLabel('Showdown username', { exact: true }).fill('ReplayTester');
    await betaPanel.getByLabel('Replay files', { exact: true }).setInputFiles([secondReplay, firstReplay]);
    await betaPanel.getByRole('button', { name: 'Preview import', exact: true }).click();
    const replayPreview = betaPanel.getByRole('region', { name: 'Replay import preview' });
    const saveImport = betaPanel.getByRole('button', { name: 'Save replay notes', exact: true });
    await saveImport.waitFor();
    assert.match(await replayPreview.innerText(), /Earlier fixture/);
    assert.match(await replayPreview.innerText(), /ReplayRival/);
    assert.equal(await betaPanel.getByRole('heading', { name: 'Series complete' }).count(), 0, 'Preview leaves fixture unchanged');
    await saveImport.click();
    await betaPanel.getByText('Imported 2 games into this fixture.', { exact: true }).waitFor();
    await betaPanel.getByRole('heading', { name: 'Series complete' }).waitFor();
    await betaPanel.getByLabel('Series score, you 0, opponent 2').waitFor();
    await betaPanel.getByText('Opponent reveals', { exact: true }).click();
    await betaPanel.getByText('Pelipper \u00b7 Ability \u00b7 Drizzle', { exact: true }).waitFor();
    await betaPanel.getByText('Torkoal \u00b7 Move \u00b7 Heat Wave', { exact: true }).waitFor();
    const clickImportedGame = number => betaPanel.getByText(new RegExp(`^Game ${number} \\u00b7 \\d+ events$`)).click();
    await clickImportedGame(1);
    const timeline = betaPanel.getByRole('group', { name: 'Turn-by-turn notes', exact: true });
    await timeline.getByRole('region', { name: 'Opening sequence', exact: true }).getByText(/Pelipper.*Drizzle/).waitFor();
    await timeline.getByRole('region', { name: 'Turn 1', exact: true }).getByText(/Pelipper.*Hurricane.*Garchomp/).waitFor();
    assert.match(await timeline.innerText(), /Opening sequence[\s\S]*Drizzle[\s\S]*Turn 1[\s\S]*Hurricane[\s\S]*58%/, 'Opening, move and resulting HP stay in protocol order');
    await page.reload();
    await betaTab.click();
    await betaPanel.getByRole('button', { name: /^Fixture/ }).click();
    await betaPanel.getByRole('option', { name: /^Week 1 \u00b7 Earlier fixture/ }).click();
    await betaPanel.getByLabel('Series score, you 0, opponent 2').waitFor();
    await clickImportedGame(2);
    await timeline.getByRole('region', { name: 'Turn 1', exact: true }).getByText(/Torkoal.*Heat Wave/).waitFor();
    await prepTab.click();
    await schedule.getByRole('button', { name: 'Week 2, Notebook fixture', exact: true }).click();
    await schedule.getByRole('button', { name: 'Open in Live Notes', exact: true }).click();
    await log.getByRole('heading',{name:'Game 2 · Turn 1',exact:true}).waitFor();
    assert.equal(await log.getByRole('list',{name:'Game event timeline'}).locator('li').count(), 0, 'Replay import touches only the selected fixture');
    assert.equal(await betaPanel.getByText('Import Showdown replays', { exact: true }).count(), 0, 'Import cannot overwrite a recorded fixture');
    await page.close();
  }
  for (const width of [1440, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    await page.goto(origin + base);
    const bar = page.locator('header.topbar');
    const navigation = bar.getByRole('navigation', { name: 'Navigation history' });
    const tabs = bar.getByRole('tablist', { name: 'Workspaces' });
    const settings = bar.getByRole('button', { name: 'Settings', exact: true });
    await tabs.waitFor();
    const [navBox, tabsBox, settingsBox] = await Promise.all(
      [navigation, tabs, settings].map(control => control.boundingBox()),
    );
    assert.ok([navBox, tabsBox, settingsBox].every(box => box && box.x >= 0 && box.x + box.width <= width + 1),
      'Global header controls fit the viewport');
    assert.ok(navBox.x < tabsBox.x, 'History controls sit before the workspace tabs');
    if (width === 1440) {
      assert.ok([tabsBox, settingsBox].every(box =>
        Math.abs(navBox.y + navBox.height / 2 - box.y - box.height / 2) <= 4),
      'History, tabs and Settings share one desktop row');
    } else {
      await page.evaluate(() => window.scrollTo(0, 600));
      await page.waitForFunction(() => window.scrollY >= 300);
      const stickyTop = await navigation.boundingBox();
      assert.ok(stickyTop && stickyTop.y >= 0 && stickyTop.y <= 12, 'History stays visible while scrolling on phones');
    }
    await page.close();
  }
  for (const width of [1440, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    await page.goto(origin + base);
    const chooser = page.getByRole('combobox', { name: 'Switch league' });
    await chooser.waitFor();
    const box = await chooser.boundingBox();
    assert.ok(box && box.x >= 0 && box.x + box.width <= width + 1);
    await page.waitForFunction(() => window.POINT_CAP === 115);
    await page.evaluate(() => { window.state = { ...window.state, planRoster: ['Heatran'] }; });
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('tab', { name: 'Leagues' }).click();
    const leaguePanel = page.getByRole('tabpanel', { name: 'Leagues' });
    const fixture = { schemaVersion: 1, name: 'Eight-coach fixture', regulation: 'M-D',
      coachCount: 8, pointCap: 100, pickCount: 10, minPickCount: 9, freeAgentLimit: 0,
      tradeLimitPerPartner: 0, draftNotes: 'Verify the legendary limit manually.',
      megaOwnership:'species', genderOwnership:'species', regionalOwnership:'species', otherFormOwnership:'species',
      entries: [{ formId: 'Garchomp', points: 20, status: 'priced' },
        {formId:'Indeedee',points:14,status:'priced'},{formId:'Indeedee-F',points:18,status:'priced'}] };
    const upload = process.env.WAVE_LEAGUE_FILE
      ? process.env.WAVE_LEAGUE_FILE : { name: 'test.league.json', mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(fixture)) };
    await leaguePanel.getByLabel('Import league JSON').setInputFiles(upload);
    await leaguePanel.getByRole('button', { name: 'Save and switch' }).click();
    assert.match(await leaguePanel.innerText(), /9.10 picks/);
    await page.getByRole('button', { name: 'Done', exact: true }).click();
    await page.waitForFunction(() => window.POINT_CAP === 100);
    await page.getByRole('button', { name: 'Start live draft' }).click();
    const setup = page.getByRole('dialog', { name: 'Set up snake draft' });
    assert.equal(await setup.locator('#coachCount').inputValue(), '8');
    await setup.getByRole('button', { name: 'Close', exact: true }).click();
    const importedId = await chooser.inputValue();
    assert.ok(importedId);
    await page.evaluate(() => { window.state = { ...window.state, planRoster: ['Garchomp'] }; });
    async function checkBackup(leagueName, roster) {
      await page.getByRole('button', { name: 'Settings', exact: true }).click();
      await page.getByRole('tab', { name: 'Plans', exact: true }).click();
      const downloading = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Export Backup (.json)', exact: true }).click();
      const file = await downloading;
      const backup = JSON.parse(await fs.readFile(await file.path(), 'utf8'));
      const date = new Intl.DateTimeFormat('sv-SE').format(new Date(backup.exportedAt));
      assert.equal(file.suggestedFilename(), `${leagueName}-Backup-${date}.json`);
      assert.equal(backup.backupVersion, 3);
      assert.deepEqual(backup.state.planRoster, roster);
      assert.equal(backup.league.pack.entries.length, 374);
      await page.getByRole('button', { name: 'Done', exact: true }).click();
    }
    if (!process.env.WAVE_LEAGUE_FILE) await checkBackup('Eight-coach-fixture', ['Garchomp']);
    await page.getByRole('tab', { name: 'Compare', exact: true }).click();
    await chooser.selectOption('');
    assert.equal(await page.evaluate(() => window.POINT_CAP), 115);
    assert.deepEqual(await page.evaluate(() => window.state.planRoster), ['Heatran']);
    await checkBackup('CTCL-Regulation-M-D', ['Heatran']);
    await chooser.selectOption(importedId);
    assert.equal(await page.evaluate(() => window.POINT_CAP), 100);
    assert.deepEqual(await page.evaluate(() => window.state.planRoster), ['Garchomp']);
    await page.reload();
    await page.waitForFunction(() => window.POINT_CAP === 100);
    assert.equal(await chooser.inputValue(), importedId);
    assert.deepEqual(await page.evaluate(() => window.state.planRoster), ['Garchomp']);

    const settings = page.getByRole('button', { name: 'Settings', exact: true });
    await settings.click();
    await page.getByRole('tab', { name: 'Leagues' }).click();
    await leaguePanel.getByRole('button', { name: 'Edit form ownership' }).click();
    for (const category of ['Male and female forms','Regional forms','Mega forms','Other forms']) {
      const control = leaguePanel.getByRole('combobox', {name:category,exact:true});
      assert.equal(await control.inputValue(),'species');
      await control.selectOption('split');
    }
    await leaguePanel.getByRole('button', { name: 'Save form ownership' }).click();
    assert.match(await leaguePanel.innerText(),/Separate draft picks: Male and female forms, Regional forms, Mega forms, Other forms/);
    assert.equal(await chooser.inputValue(), importedId);
    assert.deepEqual(await page.evaluate(() => window.state.planRoster), ['Garchomp']);
    await page.reload();
    await page.waitForFunction(() => window.POINT_CAP === 100);
    assert.equal(await chooser.inputValue(), importedId);
    await settings.click();
    await page.getByRole('tab', { name: 'Leagues' }).click();
    assert.match(await leaguePanel.innerText(),/Separate draft picks: Male and female forms, Regional forms, Mega forms, Other forms/);
    await page.evaluate(() => {
      const state = window.state;
      const coaches = Array.from({length:8},(_,i)=>({id:'provisional-'+i,name:'Coach '+(i+1)}));
      window.state = {...state,mode:'live',coaches,userIndex:0,
        picks:['Indeedee','Indeedee-F'].map((pokemonId,i)=> {
          const row=window.DATA_BY_ID.get(pokemonId);
          return {round:1,pokemonId,coachId:coaches[i].id,cost:row.c,species:row.s};
        })};
    });
    await leaguePanel.getByRole('button', { name: 'Edit form ownership' }).click();
    await leaguePanel.getByRole('combobox', {name:'Male and female forms',exact:true}).selectOption('species');
    await leaguePanel.getByRole('button', {name:'Save form ownership'}).click();
    assert.match(await leaguePanel.getByRole('alert').innerText(), /draft log.*No changes saved/i);
    assert.equal(await page.evaluate(() => window.state.liveLeagueRules.genderOwnership), 'split');
    assert.equal(await page.evaluate(() => window.state.picks.length), 2);
    await leaguePanel.getByRole('combobox', {name:'Male and female forms',exact:true}).selectOption('split');
    await leaguePanel.getByRole('combobox', {name:'Regional forms',exact:true}).selectOption('species');
    await leaguePanel.getByRole('button', {name:'Save form ownership'}).click();
    assert.equal(await page.evaluate(() => window.state.liveLeagueRules.regionalOwnership), 'species');
    assert.equal(await page.evaluate(() => window.state.picks.length), 2);
    await page.getByRole('tab', { name: 'Appearance' }).click();
    const appearance = page.getByRole('tabpanel', { name: 'Appearance' });
    for (const name of ['Amethyst', 'Ember', 'Tidepool', 'Rosewood', 'Honey', 'Glacier']) {
      await appearance.getByRole('radio', { name, exact: true }).check();
      assert.equal(await page.locator('html').getAttribute('data-theme'), name.toLowerCase());
    }
    await appearance.getByRole('combobox', { name: 'Pokémon form' }).fill('Heatran');
    await appearance.getByRole('listbox').getByText('Heatran',{exact:true}).click();
    await appearance.getByRole('button', { name: 'Apply Pokémon theme' }).click();
    await appearance.getByText('Heatran · Sprite colors', { exact: true }).waitFor();
    const spriteAccent = await page.locator('html').evaluate(el => el.style.getPropertyValue('--palette-raw'));
    assert.match(spriteAccent, /^#[a-f0-9]{6}$/);
    await page.evaluate(() => {
      const css = getComputedStyle(document.documentElement);
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      function luma(name) {
        ctx.fillStyle = css.getPropertyValue(name);
        ctx.fillRect(0, 0, 1, 1);
        return [...ctx.getImageData(0,0,1,1).data].slice(0,3).map((x) => {
          x /= 255;
          return x <= .04045 ? x/12.92 : ((x+.055)/1.055)**2.4;
        }).reduce((sum,x,i) => sum+x*[.2126,.7152,.0722][i],0);
      }
      for (const fg of ['--accent', '--accent2', '--text', '--muted']) {
        for (const bg of ['--bg', '--panel', '--panel2', '--surface-selected']) {
          if ((luma(fg)+.05)/(luma(bg)+.05) < 4.5) throw new Error(fg + ' contrast on ' + bg);
        }
      }
    });
    assert.ok(await appearance.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), 'Appearance fits narrow containers');
    if (process.env.WAVE_SCREENSHOTS) await page.screenshot({ path: process.env.WAVE_SCREENSHOTS + '/wave-appearance-' + width + '.png' });
    await page.reload();
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'pokemon');
    assert.equal(await page.locator('html').evaluate(el => el.style.getPropertyValue('--palette-raw')), spriteAccent);
    await settings.click();
    await page.getByRole('tab', { name: 'Appearance' }).click();
    await appearance.getByRole('radio', { name: 'Midnight', exact: true }).check();
    assert.equal(await page.locator('html').evaluate(el => el.style.getPropertyValue('--palette-raw')), '');
    await page.close();
  }
  for (const width of [1280, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const failures = [];
    page.on('pageerror', (err) => failures.push(err.message));
    page.on('response', (res) => {
      if (!res.ok()) failures.push(String(res.status()) + ' ' + res.url());
    });
    await page.route('**/*', (route) => {
      if (
        !route
          .request()
          .url()
          .startsWith(origin + base)
      ) {
        failures.push('Outside project path');
        return route.abort();
      }
      return route.continue();
    });
    await page.addInitScript(() => {
      localStorage.setItem('ctcl-md-draft-planner-v1', 'legacy sentinel');
      localStorage.setItem('vgc-pages:/repository-name/:ctcl-md-draft-planner-v1', 'old practice sentinel');
    });
    await page.goto(origin + base);
    const boardRow = page.locator('#board [data-select="Garchomp"]').first();
    await boardRow.waitFor();
    assert.equal(await boardRow.locator('.national-dex').innerText(), '#445');
    const back = page.getByRole('button', { name: 'Go back', exact: true });
    const forward = page.getByRole('button', { name: 'Go forward', exact: true });
    const compareTab = page.getByRole('tab', { name: 'Compare', exact: true });
    const comparePanel = page.getByRole('tabpanel', { name: 'Compare', exact: true });
    assert.ok(await back.isDisabled() && await forward.isDisabled());
    await compareTab.click();
    await comparePanel.waitFor();
    await back.click();
    await boardRow.waitFor();
    await forward.click();
    await comparePanel.waitFor();
    assert.ok(await forward.isDisabled());
    await back.click();
    await boardRow.waitFor();
    await page.getByRole('button', { name: 'Start live draft' }).click();
    const setup = page.getByRole('dialog', { name: 'Set up snake draft' });
    assert.equal(await setup.locator('#coachCount').inputValue(), '16');
    assert.equal(await setup.locator('#coachInputs input').count(), 16);
    assert.match(await setup.getByRole('region', { name: 'Snake order preview' }).innerText(), /first two picks: 1 and 32/);
    assert.ok(await setup.evaluate(el => el.scrollWidth <= el.clientWidth + 1), 'Setup fits its dialog');
    await setup.getByRole('button', { name: 'Close', exact: true }).click();
    const search = page.locator('#search');
    const followMeForms = ['Clefable', 'Clefable-Mega', 'Indeedee-F', 'Maushold'];
    for (const query of ['move: Foll', 'move: Follow Me']) {
      await search.fill(query);
      await page.getByRole('button', { name: 'Remove ' + query, exact: true }).waitFor();
      const forms = await page.locator('#board [data-select]').evaluateAll(
        rows => rows.map(row => row.getAttribute('data-select')).sort()
      );
      assert.deepEqual(forms, followMeForms, query);
    }
    await search.fill('move:Role Play, move:Fake Out');
    await page.locator('#board [data-select="Meowstic-M-Mega"]').waitFor();
    assert.equal(await page.locator('#board [data-select="Sableye"]').count(), 0);
    assert.equal(await page.locator('#board [data-select="Medicham-Mega"]').count(), 0);
    await search.fill('Raichu');
    for (const id of ['Raichu','Raichu-Mega-X','Raichu-Mega-Y']) {
      const number = page.locator('#board [data-select="' + id + '"] .national-dex');
      await number.waitFor();
      assert.equal(await number.innerText(), '#26');
    }
    await search.fill('');
    const boardSprite = boardRow.locator('img').first();
    assert.match(await boardSprite.getAttribute('src'), /assets\/sprites\/pokemon\/garchomp\.png$/);
    assert.ok(await boardSprite.evaluate(async (img) => { await img.decode(); return img.naturalWidth > 0; }));
    assert.equal(await page.title(), "Soup's Pokemon Draft League Helper");
    const leagueSelect = page.getByRole('combobox', { name: 'Switch league' });
    assert.equal(await leagueSelect.inputValue(), '');
    assert.equal(await leagueSelect.locator('option:checked').innerText(), 'CTCL M-D');
    assert.equal(await page.locator('.public-source').count(), 0);
    assert.equal(await page.locator('#lensSelect').inputValue(), 'combined');
    await page.locator('#board-evidence-period').selectOption('archive');
    await page.locator('#lensSelect').selectOption('smogon');
    assert.ok(await page.evaluate(() => {
      const row = window.DATA_BY_ID.get('Incineroar');
      return row.roles.includes('Fake Out') && window.offlineBundle.wikiDex.moves.fakeout;
    }));
    assert.equal(await page.evaluate(() => window.offlineBundle.data.length), 374);
    await page.evaluate(() => window.selectMon('Raichu-Mega-X'));
    const evidence = page.locator('#inspector [data-evidence-panel]');
    const brief = evidence.getByRole('list', { name: 'Evidence at a glance' });
    await brief.waitFor();
    assert.match(await brief.innerText(), /Ranked: (No exact-form position|No ladder snapshot)/);
    await page.locator('#board-evidence-period').selectOption('current');
    await page.locator('#lensSelect').selectOption('tournament');
    assert.match(await brief.innerText(), process.env.EXPECT_CURRENT_DATA === 'true'
      ? /Tournament: (Usage observed|No exact-form sample|0% observed usage)/ : /Tournament: None verified/);
    assert.doesNotMatch(await brief.innerText(), /Ranked:/);
    const evidenceSize = await evidence.evaluate(el => {
      const visible = [...el.querySelectorAll(':scope > .evidence-brief, :scope > .evidence-sources > summary')];
      return { height: visible.reduce((height, node) => height + node.getBoundingClientRect().height, 0),
        width: el.clientWidth, overflow: visible.map(node => node.scrollWidth - node.clientWidth),
        lines: visible.map(node => [node.innerText, getComputedStyle(node).fontSize]) };
    });
    assert.ok(evidenceSize.height <= 84 && evidenceSize.overflow.every(px => px <= 1), JSON.stringify(evidenceSize));
    const sourceDetails = evidence.locator('.evidence-sources');
    assert.equal(await sourceDetails.getAttribute('open'), null);
    await sourceDetails.locator('summary').click();
    if (process.env.EXPECT_CURRENT_DATA === 'true') assert.match(await sourceDetails.innerText(), /Limitless.*teams/s);
    assert.match(await sourceDetails.innerText(), /not current-format results/);
    await sourceDetails.locator('summary').click();
    if (process.env.EXPECT_CURRENT_DATA === 'true') {
      const dates = [Date.now(), Date.now() - 86_400_000].map((t) => new Date(t).toISOString().slice(0, 10));
      const actual = await page.evaluate(() => window.offlineBundle.config.competitiveRefresh.inGame);
      assert.ok(actual.held || dates.includes(actual.generated), 'Expected a fresh sample or an explicitly held last-good date');
    }
    if (width === 1280) {
      const watch = page.locator('#board button[data-watch="Garchomp"]');
      await watch.click();
      await page.reload();
      await watch.waitFor();
      assert.equal(await watch.getAttribute('aria-pressed'), 'true');
    }
    await boardRow.click();
    if (process.env.EXPECT_CURRENT_DATA === 'true') {
      const observed = await page.evaluate(() => window.offlineBundle.config.competitiveRefresh.inGame.observations.find(row => row.id === 'garchomp').summaries.move);
      assert.equal(typeof observed.pct, 'number');
    }
    if (width === 1280) {
      await page.getByRole('button', { name: 'Add to planning roster' }).click();
      await page.reload();
      await page.locator('#board [data-select="Pelipper"]').first().waitFor();
      assert.equal(await boardRow.count(), 0);
      const savedPlan = await page.evaluate(() => {
        const key = Object.keys(localStorage).find((k) => k.startsWith('vgc-pages:') && k.endsWith(':ctcl-md:ctcl-md-draft-planner-v1'));
        return JSON.parse(localStorage.getItem(key)).planRoster;
      });
      assert.deepEqual(savedPlan, ['Garchomp']);
    }
    assert.equal(await page.evaluate(() => localStorage.getItem('ctcl-md-draft-planner-v1')), 'legacy sentinel');

    if (width === 1280) {
      await page.evaluate(() => window.selectMon('Charizard-Mega-X'));
      const itemSprite = page.locator('#inspector img.item-sprite[src$="/charizardite-x.png"]').first();
      await itemSprite.waitFor();
      assert.ok(await itemSprite.evaluate(async (img) => { await img.decode(); return img.naturalWidth > 0; }));
      assert.match(await page.locator('#inspector img[src$="/charizard-megax.png"]').first().getAttribute('src'), /sprites\/pokemon\//);
      const settings = page.locator('#settingsBtn');
      await settings.click();
      await page.getByRole('tab', { name: 'Scoring' }).click();
      const scoring = page.locator('#settings-panel-scoring');
      await scoring.getByRole('heading',{name:'Ranking preview'}).waitFor();
      assert.equal(await scoring.locator('#scoring-evidence-period').inputValue(),'current');
      assert.equal(await scoring.locator('#scoring-evidence-source').inputValue(),'tournament');
      assert.equal(await scoring.locator('#weight-role').count(),0);
      if(process.env.EXPECT_CURRENT_DATA === 'true'){
        const examples=scoring.locator('[data-ranking-example]');
        assert.ok(await examples.count()>=5);
        const matchBoard=async()=>{
          const id=await examples.first().getAttribute('data-ranking-example');
          const score=await page.evaluate(id=>window.computed.get(id)?.balanced,id);
          assert.equal(await examples.first().locator('strong').innerText(),score.toFixed(1));
        };
        await matchBoard();
        const old=await examples.allTextContents();
        await scoring.locator('#weight-absolute').fill('0');
        assert.notDeepEqual(await examples.allTextContents(),old);
        await matchBoard();
        await scoring.getByRole('button',{name:'Reset weights'}).click();
        assert.deepEqual(await examples.allTextContents(),old);
      }
      await scoring.locator('#scoring-evidence-source').selectOption('smogon');
      assert.equal(await scoring.locator('#weight-performance').isDisabled(),true);
      await scoring.locator('#scoring-evidence-period').selectOption('archive');
      if(process.env.EXPECT_RANKED_DATA==='true'){
        assert.ok(await scoring.locator('[data-ranking-example]').count()>=5);
        for (const period of Date.now()<Date.parse('2027-01-06T02:00:00Z') ? ['archive','current'] : ['archive']) {
          await scoring.locator('#scoring-evidence-period').selectOption(period);
          for (const source of ['tournament','smogon','combined']) {
            await scoring.locator('#scoring-evidence-source').selectOption(source);
            assert.ok(await scoring.locator('[data-ranking-example]').count()>=5,period+' '+source);
            assert.equal(await page.locator('#board-evidence-period').inputValue(),period);
            assert.equal(await page.locator('#lensSelect').inputValue(),source);
            if(source==='combined') assert.match(await scoring.locator('.source-status').innerText(), /Tournament:.*teams.*Ranked:.*matched/s);
          }
        }
      }
      await scoring.locator('#scoring-evidence-period').selectOption('current');
      await scoring.locator('#scoring-evidence-source').selectOption('tournament');
      if (process.env.EXPECT_CURRENT_DATA === 'true') {
        await page.getByRole('tab', { name: 'Data & sources' }).click();
        await page.locator('#settings-panel-data summary').filter({ hasText: 'Source details and credits' }).click();
        assert.match(await page.locator('#daily-public-sample').innerText(), /garchomp/);
        assert.match(await page.locator('#tournament-feed-status').innerText(), /fully matched teams/);
        assert.ok(files.includes('assets/feeds-latest.json'));
        const scored = await page.evaluate(() => window.DATA.some(row => row.c > 0 && Number.isFinite(window.score(row.id, 'balanced'))));
        assert.ok(scored, 'Current tournament evidence drives actual board scores');
        assert.match(await page.locator('#championsCredit').innerText(), /Pokémon Champions Battle Data/);
      }
      await page.getByRole('tab', { name: 'Leagues' }).click();
      const panel = page.getByRole('tabpanel', { name: 'Leagues' });
      assert.match(await panel.innerText(), /16 coaches.*115 points.*10 picks/);
      const downloading = page.waitForEvent('download');
      await panel.getByRole('button', { name: 'Export league JSON' }).click();
      const exported = JSON.parse(await fs.readFile(await (await downloading).path(), 'utf8'));
      assert.equal(exported.name, 'CTCL Regulation M-D');
      assert.equal(exported.coachCount, 16);
      assert.equal(exported.entries.length, 374);
      assert.equal(exported.entries.filter(({ points }) => typeof points === 'number').length, 365);
      const prices = await page.evaluate(() => Object.fromEntries(window.offlineBundle.data.map(({ id, c }) => [id, c])));
      assert.ok(exported.entries.filter((e) => e.status === 'priced').every((e) => prices[e.formId] === e.points));
      assert.ok(!('planRoster' in exported) && !('notes' in exported));
      await panel.getByRole('button', { name: 'Create league' }).click();
      await panel.getByLabel('League name').fill('Weekend 90');
      await panel.getByLabel('Point cap').fill('90');
      await panel.getByLabel('Picks per coach').fill('2');
      await panel.getByLabel('Coaches', { exact: true }).fill('6');
      await panel.getByLabel('Price sheet (optional)').fill('Pokemon,Points,Status\nNonexistent,7,priced');
      await panel.getByRole('button', { name: 'Review league' }).click();
      assert.match(await panel.getByRole('alert').innerText(), /unknown form/);
      await panel.getByLabel('Price sheet (optional)').fill('Pokemon,Points,Status\nGarchomp,7,priced\nPelipper,9,priced\nGengar,,banned');
      await panel.getByRole('button', { name: 'Review league' }).click();
      await panel.getByRole('button', { name: 'Save and switch' }).click();
      await page.getByRole('button', { name: 'Done', exact: true }).click();
      assert.equal(await page.evaluate(() => window.POINT_CAP), 90);
      await page.getByRole('button', { name: 'Start live draft' }).click();
      assert.equal(await setup.locator('#coachCount').inputValue(), '6');
      await setup.getByRole('button', { name: 'Close', exact: true }).click();
      assert.equal(await page.evaluate(() => window.DATA_BY_ID.get('Garchomp').c), 7);
      assert.equal(await page.evaluate(() => window.DATA_BY_ID.get('Gengar').l), 0);
      assert.deepEqual(await page.evaluate(() => window.state.planRoster), []);
      await page.reload();
      await settings.click();
      await page.getByRole('tab', { name: 'Leagues' }).click();
      await panel.getByLabel('Active league').selectOption('');
      assert.equal(await page.evaluate(() => window.POINT_CAP), 115);
      assert.deepEqual(await page.evaluate(() => window.state.planRoster), ['Garchomp']);
      await panel.getByLabel('Import league JSON').setInputFiles({
        name: 'ctcl.league.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(exported)),
      });
      await panel.getByRole('heading', { name: 'Review CTCL Regulation M-D' }).waitFor();
      await panel.getByRole('button', { name: 'Save and switch' }).click();
      assert.equal(await page.evaluate(() => window.POINT_CAP), 115);
      assert.deepEqual(await page.evaluate(() => window.state.planRoster), []);
      const roundTrip = page.waitForEvent('download');
      await panel.getByRole('button', { name: 'Export league JSON' }).click();
      assert.deepEqual(JSON.parse(await fs.readFile(await (await roundTrip).path(), 'utf8')), exported);
      await page.getByRole('button', { name: 'Done', exact: true }).click();
      await page.getByRole('tab', { name: 'Wiki', exact: true }).click();
      const wiki = page.locator('#wikiSearchInput');
      await wiki.fill('Fake Out');
      await page.getByRole('option', { name: /Fake Out/ }).first().click();
      await page.locator('#wikiResults').getByRole('heading', { name: 'Fake Out', exact: true }).waitFor();
    } else {
      await page.locator('#settingsBtn').click();
      await page.getByRole('tab', { name: 'Leagues' }).click();
      const panel = page.getByRole('tabpanel', { name: 'Leagues' });
      await panel.getByRole('button', { name: 'Create league' }).click();
      assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), 'League form fits narrow containers');
    }

    assert.equal(await page.evaluate(() => localStorage.getItem('vgc-pages:/repository-name/:ctcl-md-draft-planner-v1')), 'old practice sentinel');
    assert.deepEqual(failures, []);
    await page.close();
  }


  for (const width of [1440,320]) {
    const page = await browser.newPage({viewport:{width,height:900},timezoneId:'Asia/Shanghai'});
    page.setDefaultTimeout(10000);
    await page.goto(origin + base);
    await page.waitForFunction(() => window.DATA_BY_ID?.has('Heatran'));
    await page.evaluate(() => {
      const coaches = [{id:'prep-a',name:'Soup'},{id:'prep-b',name:'SpikeShock'}];
      const picks = ['Heatran','Latios'].map((id,index)=>{const row=window.DATA_BY_ID.get(id);
        return {round:1,coachId:coaches[index].id,pokemonId:id,species:row.s,cost:row.c};});
      window.state={...window.defaultState(),mode:'live',coaches,picks};
    });
    const tab = page.getByRole('tab',{name:'Match Prep',exact:true});
    const openPrep = async () => { await tab.click(); return page.getByRole('tabpanel',{name:'Match Prep',exact:true}); };
    let prep=await openPrep();
    await prep.getByRole('heading',{name:'No matches scheduled'}).waitFor();
    await prep.getByRole('button',{name:'Add match',exact:true}).click();
    assert.equal(await prep.getByLabel('Week',{exact:true}).inputValue(),'1');
    await prep.locator('#prep-opponent-choice').selectOption('prep-b');
    await prep.getByLabel('Match date').fill('2030-12-12');
    await prep.getByLabel('Start time').fill('19:30');
    await prep.getByLabel('Match notes').fill('This is a private note.');
    await prep.getByRole('button',{name:'Save and add another',exact:true}).click();
    assert.equal(await prep.getByLabel('Week',{exact:true}).inputValue(),'2');
    await prep.getByRole('button',{name:'Cancel',exact:true}).click();
    await prep.getByRole('heading',{name:'vs SpikeShock',exact:true}).waitFor();
    await prep.getByText('This is a private note.',{exact:true}).waitFor();
    assert.equal(await page.evaluate(()=>window.state.schedule[0].startsAt),'2030-12-12T11:30:00.000Z');
    await prep.getByRole('region',{name:'Your roster'}).getByText('Heatran',{exact:true}).waitFor();
    await prep.getByRole('region',{name:'Opponent roster'}).getByText('Latios',{exact:true}).waitFor();

    await prep.getByRole('button',{name:'Paste schedule',exact:true}).click();
    await prep.getByLabel('Schedule rows').fill('2\tField tester\n1\tSpikeShock');
    await prep.getByRole('button',{name:'Review schedule',exact:true}).click();
    await prep.getByRole('alert').filter({hasText:/already scheduled/}).waitFor();
    assert.equal(await page.evaluate(()=>window.state.schedule.length),1);
    assert.equal(await prep.getByRole('button',{name:'Add 2 matches',exact:true}).isDisabled(),true);
    assert.equal(await prep.getByLabel('Coach for pasted match 2',{exact:true}).inputValue(),'prep-b');
    await prep.getByLabel('Week for pasted match 2',{exact:true}).fill('4');
    assert.equal(await prep.getByRole('button',{name:'Add 2 matches',exact:true}).isEnabled(),true);
    await prep.getByRole('button',{name:'Back to pasted text',exact:true}).click();
    await prep.getByLabel('Schedule rows').fill('Week\tOpponent\tDate\tTime\n3\tHazards player\n2\tField tester\t2030-12-20');
    await prep.getByRole('button',{name:'Review schedule',exact:true}).click();
    await prep.getByLabel('Coach for pasted match 2',{exact:true}).selectOption('prep-b');
    await prep.getByRole('button',{name:'Add 2 matches',exact:true}).click();
    await prep.getByRole('button',{name:'Week 2, SpikeShock',exact:true}).click();
    await prep.getByRole('region',{name:'Opponent roster'}).getByText('Latios',{exact:true}).waitFor();
    await prep.getByRole('button',{name:'Week 1, SpikeShock',exact:true}).click();
    await prep.getByRole('button',{name:'Edit match',exact:true}).click();
    assert.equal(await prep.getByLabel('Start time').inputValue(),'19:30');
    await prep.getByLabel('Match notes').fill('Bring weather answers.');
    await prep.getByRole('button',{name:'Save match',exact:true}).click();
    await prep.getByRole('button',{name:'Mark played',exact:true}).click();
    await prep.getByRole('heading',{name:'Rosters when marked played',exact:true}).waitFor();
    await page.evaluate(() => {
      const row=window.DATA_BY_ID.get('Gengar');
      window.state={...window.state,picks:window.state.picks.map(p=>p.coachId==='prep-b'?
        {...p,pokemonId:row.id,species:row.s,cost:row.c}:p)};
    });
    await prep.getByRole('region',{name:'Opponent roster'}).getByText('Latios',{exact:true}).waitFor();
    await page.reload();
    prep=await openPrep();
    await prep.getByRole('region',{name:'Played matches'}).getByRole('button',{name:'Week 1, SpikeShock',exact:true}).click();
    await prep.getByText('Bring weather answers.',{exact:true}).waitFor();
    await prep.getByRole('region',{name:'Opponent roster'}).getByText('Latios',{exact:true}).waitFor();
    await prep.getByRole('button',{name:'Week 3, Hazards player',exact:true}).click();
    await prep.getByRole('button',{name:'Remove match',exact:true}).click();
    await prep.getByRole('button',{name:'Keep match',exact:true}).click();
    assert.equal(await page.evaluate(()=>window.state.schedule.length),3);
    await prep.getByRole('button',{name:'Remove match',exact:true}).click();
    await prep.getByRole('button',{name:'Yes, remove',exact:true}).click();
    assert.equal(await page.evaluate(()=>window.state.schedule.length),2);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth + 1),'Match Prep fits viewport');
    if (process.env.MATCH_PREP_SCREENSHOTS) {
      await page.evaluate(()=>window.scrollTo(0,0));
      await page.screenshot({path:path.join(process.env.MATCH_PREP_SCREENSHOTS,'match-prep-'+width+'.png'),fullPage:true});
    }

    if (width===1440) {
      await page.getByRole('button',{name:'Settings',exact:true}).click();
      await page.getByRole('tab',{name:'Leagues',exact:true}).click();
      const panel=page.getByRole('tabpanel',{name:'Leagues',exact:true});
      await panel.getByLabel('Import league JSON').setInputFiles({name:'prep-demo.json',mimeType:'application/json',
        buffer:Buffer.from(JSON.stringify({schemaVersion:1,name:'Other league',regulation:'M-D',coachCount:8,
          pointCap:100,pickCount:10,freeAgentLimit:5,tradeLimitPerPartner:2,entries:[]}))});
      await panel.getByRole('button',{name:'Save and switch',exact:true}).click();
      await page.getByRole('button',{name:'Done',exact:true}).click();
      await prep.getByRole('heading',{name:'No matches scheduled',exact:true}).waitFor();
      await page.getByLabel('Switch league').selectOption('');
      await prep.getByRole('button',{name:'Week 2, SpikeShock',exact:true}).waitFor();
    }
    await prep.getByRole('button',{name:'Paste schedule',exact:true}).click();
    const drafteon = ['WEEK 1 OF 8','WEEK 3svg','| [Third](https://drafteon.com/users/usr_synth_3/stats) | versus | [SoupTest](https://drafteon.com/users/usr_synth_me/stats) |',
      'WEEK 4svg','| [SoupTest](https://drafteon.com/users/usr_synth_me/stats) | versus | [Fourth](https://drafteon.com/users/usr_synth_4/stats) |'].join('\n');
    await prep.getByLabel('Schedule rows').fill(drafteon);
    await prep.getByLabel('Your Drafteon username').fill('SoupTest');
    await prep.getByRole('button',{name:'Review schedule',exact:true}).click();
    await prep.getByText(/Not in this paste: Weeks 1, 2, 5, 6, 7, 8/).waitFor();
    assert.equal(await prep.getByLabel('Week for pasted match 2',{exact:true}).inputValue(),'4');
    await prep.getByRole('button',{name:'Remove pasted match 2',exact:true}).click();
    await prep.getByLabel('Opponent name for pasted match 1',{exact:true}).fill('Third edited');
    await prep.getByRole('button',{name:'Add 1 match',exact:true}).click();
    await prep.getByRole('heading',{name:'vs Third edited',exact:true}).waitFor();
    await page.close();
  }

  for (const width of [1440, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    page.on('pageerror', error => { throw error; });
    await page.goto(origin + base);
    await page.waitForFunction(() => window.DATA_BY_ID?.has('Arcanine'));
    await page.evaluate(() => {
      const coaches = Array.from({length:16}, (_,i) => ({id:'makeup-'+i,name:'Make-up Coach '+(i+1)}));
      const row = window.DATA_BY_ID.get('Heatran');
      window.state = {...window.defaultState(),mode:'live',coaches,userIndex:0,completedAt:new Date().toISOString(),
        liveLeagueRules:{pointCap:110,pickCount:16,freeAgentLimit:0,tradeLimitPerPartner:0},
        battleSix:['Heatran'],passedTurns:Array.from({length:255},(_,i)=>i+2),
        picks:[{pokemonId:row.id,species:row.s,cost:row.c,coachId:coaches[0].id,round:1}]};
    });
    const card = page.getByRole('article',{name:'Make-up Coach 1',exact:true});
    const showCoaches = page.getByRole('button',{name:'Show coaches',exact:true});
    if (await showCoaches.isVisible()) await showCoaches.click();
    await card.getByLabel('Roster for Make-up Coach 1',{exact:true}).click();
    await card.getByRole('button',{name:'Edit roster for Make-up Coach 1',exact:true}).click();
    const editor = page.getByRole('form',{name:'Edit current roster'});
    const monSearch = editor.getByRole('combobox',{name:'Pokémon to add'});
    await monSearch.fill('Arcanine');
    await editor.getByRole('listbox').getByText('Arcanine',{exact:true}).click();
    await editor.getByLabel('Pick number (optional)').fill('267');
    const overflow = await editor.evaluate(form => form.scrollWidth > form.clientWidth + 2);
    assert.equal(overflow,false,'Roster editor fits the viewport');
    await editor.getByRole('button',{name:'Add to roster'}).click();
    await page.getByText('Roster edit: Make-up Coach 1 added Arcanine (pick #267).',{exact:true}).waitFor();
    await monSearch.fill('Latios');
    await monSearch.press('Escape');
    assert.equal(await monSearch.getAttribute('aria-expanded'),'false');
    await monSearch.press('ArrowDown');
    assert.equal(await monSearch.getAttribute('aria-expanded'),'true');
    await monSearch.press('Enter');
    assert.equal(await monSearch.inputValue(),'Latios');
    assert.equal(await page.evaluate(() => window.state.transactions.length),1,'Enter reviews a selection, not a roster edit');
    await monSearch.fill('zz-no-matching-form');
    await editor.getByText('No matches. Try a shorter name.').waitFor();
    assert.equal(await editor.getByRole('button',{name:'Add to roster'}).isDisabled(),true);
    await monSearch.fill('Latios');
    await editor.getByRole('listbox').getByText('Latios',{exact:true}).click();
    await editor.getByRole('button',{name:'Add to roster'}).click();
    await editor.getByLabel('Roster action').selectOption('remove');
    await editor.getByLabel('Pokémon to remove').selectOption('Heatran');
    await editor.getByRole('button',{name:'Remove from roster'}).click();
    assert.deepEqual(await page.evaluate(() => [
      window.getRosters()['makeup-0'],window.state.picks.map(p=>p.pokemonId),window.state.passedTurns.length,
      window.state.battleSix,window.state.transactions.map(t=>[t.type,t.pickPosition??null])
    ]), [['Arcanine','Latios'],['Heatran'],255,[],[['roster-add',267],['roster-add',null],['roster-remove',null]]]);
    await page.reload();
    await page.waitForFunction(() => window.getRosters?.()['makeup-0']?.join(',') === 'Arcanine,Latios');

    // An empty coach's card also opens the editor before the first turn.
    await page.evaluate(() => {
      window.state = {...window.state,picks:[],passedTurns:[],transactions:[],completedAt:null};
    });
    const emptyCard = page.getByRole('article',{name:'Make-up Coach 2',exact:true});
    await emptyCard.getByLabel('Roster for Make-up Coach 2',{exact:true}).click();
    await emptyCard.getByRole('button',{name:'Edit roster for Make-up Coach 2',exact:true}).click();
    await monSearch.fill('Arcanine');
    await editor.getByRole('listbox').getByText('Arcanine',{exact:true}).click();
    await editor.getByRole('button',{name:'Add to roster'}).click();
    await page.getByRole('button',{name:'Live',exact:true}).click();
    await page.getByRole('button',{name:'Pass turn',exact:true}).click();
    assert.deepEqual(await page.evaluate(() => window.state.passedTurns),[1]);
    await page.getByRole('button',{name:'Undo pass',exact:true}).click();
    assert.deepEqual(await page.evaluate(() => [window.getRosters()['makeup-1'],window.state.passedTurns]),[['Arcanine'],[]]);
    await page.close();
  }

  for (const width of [1440, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 940 } });
    await page.goto(origin + base);
    await page.waitForFunction(() => window.DATA_BY_ID?.has('Arcanine-Hisui'));
    await page.getByRole('button', { name: 'Start live draft' }).click();
    const setup = page.getByRole('dialog', { name: 'Set up snake draft' });
    await setup.getByLabel('Seat 1, your coach name').fill('SpikeShock');
    await setup.getByLabel('Seat 2 coach name').fill('Xkix');
    await setup.getByLabel('Your draft position').selectOption('6');
    assert.equal(await setup.getByLabel('Seat 1 coach name').inputValue(), 'SpikeShock');
    assert.equal(await setup.getByLabel('Seat 2 coach name').inputValue(), 'Xkix');
    await setup.getByLabel('Seat 6, your coach name').fill('Soup');
    assert.match(await setup.locator('.own-seat').innerText(),/Seat 6[\s]*You/);
    await setup.getByText('Your first two picks: 6 and 27.', {exact:false}).waitFor();
    assert.ok(await setup.locator('.dialog-body').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await setup.getByRole('button',{name:'Start draft',exact:true}).click();
    await page.waitForFunction(() => window.state.userIndex === 5);
    assert.deepEqual(await page.evaluate(() => window.state.coaches.slice(0,6).map(c=>c.name)),
      ['SpikeShock','Xkix','Coach 3','Coach 4','Coach 5','Soup']);
    await page.getByRole('button',{name:'Live',exact:true}).click();
    await page.getByRole('button',{name:'Pass turn',exact:true}).click();
    await page.waitForFunction(() => document.activeElement?.id === 'quickPickInput');
    assert.equal(await page.locator('#quickPickInput').getAttribute('aria-expanded'),'false','Automatic focus does not move the Pass turn button');
    await page.getByRole('button',{name:'Pass turn',exact:true}).click();
    assert.deepEqual(await page.evaluate(() => window.state.passedTurns),[1,2]);
    await page.getByRole('button',{name:'View history',exact:true}).click();
    await page.getByRole('button',{name:'Fill passed pick 1 for SpikeShock',exact:true}).click();
    await page.getByRole('combobox',{name:'Replacement form'}).fill('Heatran');
    await page.getByRole('listbox',{name:'Matching Pokémon'}).getByText('Heatran',{exact:true}).click();
    await page.getByRole('button',{name:'Save correction',exact:true}).click();
    await page.getByRole('button',{name:'Correct pick 1 for SpikeShock',exact:true}).click();
    await page.getByRole('combobox',{name:'Replacement form'}).fill('Latios');
    await page.getByRole('combobox',{name:'Replacement form'}).press('Enter');
    await page.getByRole('button',{name:'Save correction',exact:true}).click();
    assert.deepEqual(await page.evaluate(() => [window.state.picks.map(p=>p.pokemonId),window.state.passedTurns]),[['Latios'],[2]]);
    await page.reload();
    await page.waitForFunction(()=>window.state?.picks[0]?.pokemonId==='Latios' && window.state.passedTurns[0]===2);
    await page.evaluate(() => {
      const rows = window.DATA_BY_ID;
      const coaches = ['First','Second','Soup'].map((name,index)=>({name,id:'edit-'+index}));
      window.state={...window.defaultState(),mode:'live',userIndex:2,coaches,
        liveLeagueRules:{pointCap:110,pickCount:1,freeAgentLimit:2,tradeLimitPerPartner:2},
        picks: ['Heatran','Latios','Gengar'].map((id,i)=>({round:1,coachId:coaches[i].id,pokemonId:id,species:rows.get(id).s,cost:rows.get(id).c})),
        completedAt:new Date().toISOString(),notes:'Keep my notes'};
    });
    const card=page.getByRole('article',{name:'First',exact:true});
    const showCoaches=page.getByRole('button',{name:'Show coaches',exact:true});
    if (await showCoaches.isVisible()) await showCoaches.click();
    await card.getByLabel('Roster for First',{exact:true}).click();
    await card.getByRole('button',{name:'Edit roster for First',exact:true}).click();
    const history=page.locator('#workspace-view');
    assert.equal(await history.locator('#history-coach').inputValue(),'edit-0');
    await history.getByText('Record a trade or free-agent swap',{exact:true}).click();
    assert.equal(await history.getByLabel('Editing roster for').inputValue(),'edit-0');
    await history.getByLabel('Drop',{exact:true}).selectOption('Heatran');
    await history.getByRole('combobox',{name:'Add',exact:true}).fill('Arcanine');
    await history.getByRole('listbox',{name:'Matching Pokémon'}).getByText('Arcanine',{exact:true}).click();
    await history.getByRole('button',{name:'Record free-agent move',exact:true}).click();
    await history.getByText('Trade',{exact:true}).click();
    await history.getByLabel('Partner',{exact:true}).selectOption('edit-1');
    await history.getByLabel('First sends',{exact:true}).selectOption('Arcanine');
    await history.getByLabel('Second sends',{exact:true}).selectOption('Latios');
    await history.getByRole('button',{name:'Record trade',exact:true}).click();
    assert.deepEqual(await page.evaluate(() => window.state.transactions.map(t=>[t.type,t.coachId ?? t.userId])),
      [['free-agent','edit-0'],['trade','edit-0']]);
    assert.deepEqual(await page.evaluate(() => window.state.picks.map(p=>p.pokemonId)),['Heatran','Latios','Gengar']);
    await page.reload();
    await page.waitForFunction(()=>window.state?.transactions.length===2 && window.state.notes==='Keep my notes');
    await page.close();
  }

  for (const width of [1440, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 940 } });
    await page.goto(origin + base);
    await page.waitForFunction(() => window.DATA_BY_ID?.has('Arcanine-Hisui'));
    await page.evaluate(() => {
      const coaches = Array.from({length:16}, (_,i) => ({id:'regional-'+i,name:'Regional Coach '+(i+1)}));
      const hisui = window.DATA_BY_ID.get('Arcanine-Hisui');
      window.state = {...window.defaultState(),mode:'live',coaches,userIndex:0,
        liveLeagueRules:{megaOwnership:'split',genderOwnership:'split',regionalOwnership:'species',
          otherFormOwnership:'species',pointCap:114,pickCount:10,freeAgentLimit:5,tradeLimitPerPartner:2},
        notes:'Preserve this draft',planRoster:['Rotom-Wash'],
        picks:[{pokemonId:hisui.id,species:hisui.s,cost:hisui.c,coachId:coaches[0].id,round:1}],
      };
    });
    assert.match(await page.evaluate(() => window.validatePick(window.DATA_BY_ID.get('Arcanine'),1)), /draft rights/);
    await page.reload();
    await page.waitForFunction(() => window.state?.picks[0]?.pokemonId === 'Arcanine-Hisui');
    assert.equal(await page.evaluate(() => window.POINT_CAP), 114);
    assert.equal(await page.evaluate(() => window.state.notes), 'Preserve this draft');
    assert.deepEqual(await page.evaluate(() => window.state.planRoster), ['Rotom-Wash']);
    assert.equal(await page.evaluate(() => window.state.liveLeagueRules.regionalOwnership), 'split');
    assert.equal(await page.evaluate(() => window.state.liveLeagueRules.otherFormOwnership), 'split');
    const search = page.locator('#quickPickInput');
    await search.fill('Arcanine');
    const options = page.getByRole('listbox', {name:'Matching Pok\u00e9mon'});
    assert.match(await options.getByRole('option').filter({has:page.getByText('Arcanine',{exact:true})}).innerText(), /11p/i);
    assert.match(await options.getByRole('option').filter({has:page.getByText('Arcanine-Hisui',{exact:true})}).innerText(), /Unavailable/i);
    await search.press('Enter');
    const review = page.getByRole('region', {name:'Review live pick'});
    assert.match(await review.innerText(), /Pick 2.*Regional Coach 2/s);
    await review.getByRole('button', {name:'Record pick',exact:true}).click();
    await page.reload();
    await page.waitForFunction(() => window.state?.picks.length === 2);
    assert.deepEqual(await page.evaluate(() => window.state.picks.map(p => [p.pokemonId,p.coachId,p.cost])),
      [['Arcanine-Hisui','regional-0',12],['Arcanine','regional-1',11]]);
    await page.close();
  }

  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 940 } });
    await page.goto(origin + base);
    await page.waitForFunction(() => window.DATA_BY_ID?.has('Mega Heatran'));
    await page.evaluate(() => {
      const ids = ['Heatran','Rillaboom','Sneasler','Garchomp','Kingambit','Farigiraf','Froslass-Mega'];
      const coaches = Array.from({length:16}, (_,i) => ({id:'coach-'+i,name:i===7?'Fixture Coach 8':'Coach '+(i+1)}));
      window.state = { ...window.defaultState(), mode:'live', coaches, userIndex:0,
        picks:ids.map((pokemonId,i) => {
          const row = window.DATA_BY_ID.get(pokemonId);
          return {pokemonId,round:1,coachId:coaches[i].id,species:row.s,cost:row.c};
        }) };
    });
    const review = page.getByRole('region', {name:'Review live pick'});
    const record = review.getByRole('button',{name:'Record pick',exact:true});
    const choose = async (mon) => {
      await page.locator('#quickPickInput').fill(mon);
      await page.locator('#quickPickInput').press('Enter');
      await review.waitFor();
    };
    await choose('Mega Heatran');
    assert.match(await review.innerText(), /Pick 8.*Fixture Coach 8/s);
    assert.ok(await record.isEnabled(), 'Fixture Coach 8 can draft the separate Mega at pick 8');
    const rules = await page.evaluate(() => {
      const mega = window.DATA_BY_ID.get('Mega Heatran');
      const before = window.validatePick(mega,0);
      const duplicate = window.validatePick(window.DATA_BY_ID.get('Heatran'),7);
      const item = window.requiredItem(window.DATA_BY_ID.get('Heatran'));
      return {before,duplicate,item};
    });
    assert.match(rules.before,/already on this coach/);
    assert.match(rules.duplicate,/Already drafted/);
    assert.equal(rules.item,null);
    await record.click();
    await page.waitForFunction(() => window.state.picks.length === 8);
    await page.reload();
    await page.waitForFunction(() => window.state?.picks?.length === 8);
    assert.deepEqual(await page.evaluate(() => window.state.picks.map(p => p.pokemonId).filter(id => /Heatran/.test(id))),
      ['Heatran','Mega Heatran']);
    assert.equal(await page.evaluate(() => window.state.items['Mega Heatran']),'Heatranite');
    assert.equal(await page.evaluate(() => window.state.items.Heatran ?? null),null);
    await page.evaluate(() => {
      const {picks,liveLeagueRules} = window.state;
      window.state = {...window.state,picks:picks.slice(0,7),liveLeagueRules:{...liveLeagueRules,megaOwnership:'species'}};
    });
    await choose('Mega Heatran');
    assert.match(await review.innerText(),/draft rights are already taken/);
    assert.ok(await record.isDisabled(), 'A strict league still rejects the second form');

    const gender = await page.evaluate(() => {
      const {picks,liveLeagueRules} = window.state;
      const male = window.DATA_BY_ID.get('Indeedee');
      const female = window.DATA_BY_ID.get('Indeedee-F');
      const seed = [{...picks[0],pokemonId:male.id,species:male.s,cost:male.c},...picks.slice(1)];
      window.state = {...window.state,picks:seed,liveLeagueRules:{...liveLeagueRules,genderOwnership:'species'}};
      const shared = window.validatePick(female,7);
      window.state = {...window.state,liveLeagueRules:{...window.state.liveLeagueRules,genderOwnership:'split'}};
      return {shared,self:window.validatePick(female,0),other:window.validatePick(female,7)};
    });
    assert.match(gender.shared,/draft rights are already taken/);
    assert.equal(gender.self,null);
    assert.equal(gender.other,null);
    await choose('Indeedee-F');
    assert.ok(await record.isEnabled(), 'A separately listed female can be picked after the male');
    await record.click();
    await page.waitForFunction(() => window.state.picks.length === 8);
    await page.reload();
    await page.waitForFunction(() => window.state?.picks?.length === 8);
    assert.deepEqual(await page.evaluate(() => window.state.picks.map(p => p.pokemonId).filter(id => /^Indeedee/.test(id))),
      ['Indeedee','Indeedee-F']);
    await page.close();
  }

  for (const width of [1440, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 940 } });
    const failures = [];
    page.on('pageerror', error => failures.push(error.message));
    await page.goto(origin + base);
    await page.waitForFunction(() => window.DATA_BY_ID?.has('Heatran'));
    await page.evaluate(() => {
      const coaches = Array.from({length:16}, (_,i) => ({id:'pass-coach-'+i,name:'Pass Coach '+(i+1)}));
      // The first 15 already picked. Seat 16 is on the clock twice at the snake wheel.
      const legal = window.DATA.filter(row => Number.isFinite(row.c) && row.c > 0 && row.l !== 0 && row.id !== 'Heatran');
      window.state = {...window.defaultState(),mode:'live',coaches,picks:legal.slice(0,15).map((row,i)=>({
        pokemonId:row.id,round:1,coachId:coaches[i].id,species:row.s,cost:row.c,
      }))};
    });
    const pass = page.getByRole('button',{name:'Pass turn',exact:true});
    await pass.waitFor();
    const buttonBox = await pass.boundingBox();
    assert.ok(buttonBox && buttonBox.x >= 0 && buttonBox.x + buttonBox.width <= width + 1);
    assert.match(await page.locator('#currentPick').innerText(), /Round 1.*Pick 16 of 160/);
    const rosterSnapshot = () => page.evaluate(() => JSON.stringify([window.state.picks,window.state.items]));
    const before = await rosterSnapshot();
    await pass.click();
    assert.match(await page.locator('#currentPick').innerText(), /Round 2.*Pick 17 of 160/);
    assert.equal(await rosterSnapshot(),before);
    assert.equal(await page.locator('[data-coach="pass-coach-15"] .scout-pick-budget').innerText(),(115 / 9).toFixed(1));
    assert.match(await page.getByRole('region',{name:'Recent draft picks'}).innerText(), /#16.*Passed.*Pass Coach 16/s);
    await page.reload();
    await pass.waitFor();
    assert.match(await page.locator('#currentPick').innerText(), /Round 2.*Pick 17 of 160/);
    await page.getByRole('button',{name:'View history',exact:true}).click();
    const history = page.getByRole('list',{name:'Recorded draft turns'});
    assert.match(await history.locator('li[value="16"]').innerText(), /Round 1.*Pass Coach 16.*Passed/s);
    const download = page.waitForEvent('download');
    await page.getByRole('button',{name:'Export draft history',exact:true}).click();
    const payload = JSON.parse(await fs.readFile(await (await download).path(),'utf8'));
    assert.equal(payload[15].kind,'pass');
    assert.equal(payload[15].pick,16);
    assert.ok(!('pokemonId' in payload[15]) && !('cost' in payload[15]));
    await page.getByRole('button',{name:'Undo pass',exact:true}).click();
    assert.match(await page.locator('#currentPick').innerText(), /Round 1.*Pick 16 of 160/);
    assert.equal(await rosterSnapshot(),before);
    assert.deepEqual(await page.evaluate(() => window.state.passedTurns),[]);
    if (width === 1440) {
      await page.evaluate(() => {
        window.state = {...window.state,liveLeagueRules:{...window.state.liveLeagueRules,pickCount:1}};
      });
      await page.getByRole('navigation',{name:'Draft workspace views'}).getByRole('button',{name:'Live',exact:true}).click();
      await pass.click();
      assert.equal(await page.locator('#currentPick').innerText(),'All turns recorded');
      assert.ok(await page.evaluate(() => Boolean(window.state.completedAt)));
      await page.getByRole('button',{name:'Undo pass',exact:true}).click();
      assert.equal(await page.evaluate(() => window.state.completedAt),null);
      assert.match(await page.locator('#currentPick').innerText(), /Pick 16 of 16/);
    }
    assert.deepEqual(failures,[]);
    await page.close();
  }
  for (const width of [2048, 1024, 390, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 940 } });
    await page.goto(origin + base);
    await page.waitForFunction(() => window.DATA?.length === 374);
    const icon = await page.locator('link[rel="icon"]').evaluate(async (link) => {
      const response = await fetch(link.href);
      const img = new Image();
      img.src = link.href;
      await img.decode();
      return { ok: response.ok, size: img.naturalWidth, content: await response.text() };
    });
    assert.ok(icon.ok && icon.size > 0 && /viewBox="0 0 32 32"/.test(icon.content));
    await page.evaluate(() => {
      const names = ['Rillaboom','Incineroar','Basculegion','Kingambit','Farigiraf','Regidrago','Froslass-Mega','Raichu-Mega-Y'];
      const coaches = names.map((_, i) => ({ id: 'coach-'+i, name: i === 0 ? 'You' : i === 7 ? 'Coach 8 With A Longer Name' : 'Coach '+(i+1) }));
      window.state = { ...window.defaultState(), mode: 'live', userIndex: 0, coaches,
        picks: names.map((pokemonId, i) => {
          const row = window.DATA_BY_ID.get(pokemonId);
          return { round: 1, coachId: coaches[i].id, pokemonId, species: row.s, cost: row.c + (i === 7 ? 1 : 0) };
        })
      };
    });
    const grid = page.getByRole('region', { name: 'Coach cards' });
    const active = grid.locator('[aria-current="step"]');
    assert.equal(await grid.locator('article').count(), 8);
    assert.match(await active.innerText(), /Coach 8 With A Longer Name.*On the clock/s);
    assert.match(await page.locator('#currentPick').innerText(), /Round 2.*Pick 9 of 80/);
    assert.equal(await grid.locator('details[open]').count(), 0);
    assert.equal(await grid.getByText('Next pick odds', {exact:true}).count(), 0);
    assert.equal(await grid.getByLabel(/Next pick outlook/).count(), 0);
    if (width <= 390) {
      assert.ok(await grid.evaluate((el) => el.scrollWidth > el.clientWidth));
      await page.getByRole('button', { name: 'Find Coach 8 With A Longer Name' }).click();
      await page.waitForFunction(() => {
        const e = document.querySelector('#scoutingGrid'), card = e.querySelector('.on-clock');
        const a = e.getBoundingClientRect(), b = card.getBoundingClientRect();
        return b.right <= a.right + 2 && b.left >= a.left - 2 && document.activeElement === card;
      });
    } else {
      assert.ok(await grid.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    }
    const canvas = grid.locator('article');
    assert.ok(await canvas.evaluateAll((items) => items.every((el) => el.scrollWidth <= el.clientWidth + 1)));
    if (process.env.VGC_POLISH_SCREENSHOTS) {
      await page.locator('#scoutingSection').screenshot({ path: path.join(process.env.VGC_POLISH_SCREENSHOTS, 'ctcl-live-' + width + '.png') });
    }

    await active.locator('.scout-roster > summary').click();
    const activeRoster = active.getByRole('list', { name: 'Roster', exact: true });
    assert.match(await activeRoster.innerText(), /Raichu-Mega-Y/);
    const acquisitionCost = await page.evaluate(() => window.DATA_BY_ID.get('Raichu-Mega-Y').c + 1);
    assert.equal(await activeRoster.locator('.roster-cost').innerText(), acquisitionCost + ' pts');
    assert.equal(await active.locator('.scout-pick-budget').innerText(), ((115 - acquisitionCost) / 9).toFixed(1));
    assert.ok(await activeRoster.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    assert.ok(await activeRoster.locator('.roster-member strong').evaluate(el => {
      const text = document.createRange();
      text.selectNodeContents(el);
      return new Set([...text.getClientRects()].map(rect => Math.round(rect.top))).size <= 2;
    }), 'A long form name stays readable beside its points');
    const latest = active.locator('.scout-last img').first();
    assert.ok(await latest.evaluate(async (img) => {
      await img.decode();
      const box = img.parentElement.getBoundingClientRect(), art = img.getBoundingClientRect();
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth; canvas.height = img.naturalHeight;
      const ctx = canvas.getContext('2d'); ctx.drawImage(img, 0, 0);
      const data = ctx.getImageData(0,0,canvas.width,canvas.height).data;
      let lo=canvas.width,hi=0,top=canvas.height,bottom=0;
      for(let y=0;y<canvas.height;y++) for(let x=0;x<canvas.width;x++) if(data[(y*canvas.width+x)*4+3]>=24) {
        lo=Math.min(lo,x);hi=Math.max(hi,x+1);top=Math.min(top,y);bottom=Math.max(bottom,y+1);
      }
      return Math.abs(art.left+art.width*(lo+hi)/(2*canvas.width)-(box.left+box.width/2))<1 &&
        Math.abs(art.top+art.height*(top+bottom)/(2*canvas.height)-(box.top+box.height/2))<1;
    }), 'Visible Pokémon pixels are centered inside their box');
    if (width === 2048) {
      const incin = grid.locator('[data-coach="coach-1"]');
      await incin.locator('.scout-roster > summary').click();
      const incinRoster = incin.getByRole('list', {name:'Roster', exact:true});
      assert.equal(await incinRoster.locator('img').count(),1);
      assert.equal(await incinRoster.getByRole('button').count(), 0);
      assert.equal(await incinRoster.getByRole('list').count(), 0);
      assert.equal(await incin.locator('.scout-roster > summary').textContent(), 'Roster');
    }

    const didPick = await page.evaluate(() => { window.selectMon('Garchomp'); return window.recordPick(); });
    assert.equal(didPick, true);
    assert.match(await active.innerText(), /Coach 7\b/);
    assert.match(await page.locator('#currentPick').innerText(), /Pick 10 of 80/);
    const garchompCost = await page.evaluate(() => window.DATA_BY_ID.get('Garchomp').c);
    assert.equal(await grid.locator('[data-coach="coach-7"] .scout-pick-budget').innerText(),
      ((115 - acquisitionCost - garchompCost) / 8).toFixed(1));
    if (width <= 390) {
      await page.evaluate(() => {
        const draft = window.defaultState();
        const coaches = [{id:'full',name:'Ten-Pick Coach'},{id:'next',name:'Next Coach'}];
        const ids = ['Garchomp','Incineroar','Rillaboom','Pelipper','Gengar','Arcanine','Umbreon','Altaria','Ampharos','Abomasnow'];
        window.state = {...draft,mode:'live',coaches,picks:ids.map((id,i)=>{
          const row=window.DATA_BY_ID.get(id);
          return {round:i+1,coachId:'full',pokemonId:id,species:row.s,cost:row.c};
        })};
      });
      const full=grid.locator('[data-coach="full"]');
      await full.locator('.scout-roster > summary').click();
      const list=full.getByRole('list',{name:'Roster',exact:true});
      assert.equal(await list.locator('li.roster-member').count(),10);
      assert.equal(await list.locator('.roster-cost').count(),10);
      assert.equal(await full.locator('.scout-pick-budget').innerText(),'—');
      assert.equal(await grid.locator('[data-coach="next"] .scout-pick-budget').innerText(),'11.5');
      assert.equal(await list.locator('img').count(),10);
      assert.equal(await list.getByRole('button').count(), 0);
      assert.equal(await list.getByRole('list').count(), 0);
      assert.ok(await list.locator('.roster-member').evaluateAll((rows) => {
        const first = rows[0].getBoundingClientRect();
        return rows.every((row) => {
          const box = row.getBoundingClientRect();
          return Math.abs(box.height - first.height) < 0.5 && Math.abs(box.width - first.width) < 0.5 &&
            row.scrollWidth <= row.clientWidth + 1;
        });
      }), 'A full roster has uniform rows and stays within the card');
      assert.ok(await full.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      if (process.env.VGC_POLISH_SCREENSHOTS)
        await full.screenshot({path:path.join(process.env.VGC_POLISH_SCREENSHOTS,'ctcl-ten-roster-' + width + '.png')});
    }

    if (width === 2048) {
      await page.evaluate(() => {
        const coaches = Array.from({length: 16}, (_, i) => ({
          id: 'layout-' + i, name: i % 2 ? 'Coach With An Extra Long Display Name ' + i : 'Coach ' + i
        }));
        const ids = ['Heatran', 'Rillaboom', 'Primarina', 'Pikachu', 'Garchomp-Mega-Z', 'Basculegion-F',
          'Raichu-Mega-Y', 'Mega Tatsugiri', 'Latios', 'Vanilluxe', 'Scrafty', 'Rotom-Wash',
          'Gallade', 'Golurk-Mega', 'Excadrill', 'Regice', 'Regieleki', 'Gholdengo', 'Scizor', 'Aurorus'];
        const picks = ids.map((id, i) => {
          const row = window.DATA_BY_ID.get(id);
          const coach = coaches[i < 16 ? i : 31 - i];
          return {round: i < 16 ? 1 : 2, coachId: coach.id, pokemonId: id, species: row.s, cost: row.c};
        });
        window.state = {...window.defaultState(), mode: 'live', userIndex: 0, coaches, picks};
      });
      await grid.locator('article').last().waitFor();
      const summaries = await grid.locator('.scout-roster > summary').all();
      assert.equal(summaries.length, 16);
      for (const summary of summaries) await summary.click();
      assert.ok(await grid.locator('.roster-member').evaluateAll((rows) => {
        const height = rows[0].getBoundingClientRect().height;
        return rows.length === 20 && rows.every((row) =>
          Math.abs(row.getBoundingClientRect().height - height) < 0.5 &&
          !!row.querySelector('img') && !!row.querySelector('.roster-cost'));
      }), 'Short and long Pokémon names occupy the same height in a 16-coach league');
      const bands = await grid.locator('article').evaluateAll((cards) => {
        const bands = new Map();
        for (const card of cards) {
          const top = Math.round(card.getBoundingClientRect().top);
          const rowTop = card.querySelector('.roster-member').getBoundingClientRect().top;
          if (bands.has(top) && Math.abs(rowTop - bands.get(top)) > 0.5) return false;
          bands.set(top, rowTop);
        }
        return true;
      });
      assert.ok(bands, 'Coach names and latest picks do not push roster rows out of alignment');
      if (process.env.VGC_POLISH_SCREENSHOTS) {
        await grid.screenshot({path: path.join(process.env.VGC_POLISH_SCREENSHOTS,'uniform-16-coach-rosters.png')});
      }
    }

    await page.close();
  }

  for (const width of [1440, 320]) {
    const source = await browser.newPage({ viewport: { width, height: 900 } });
    const target = await browser.newPage({ viewport: { width, height: 900 } });
    const openSettings = page => page.getByRole('button', {name:'Settings',exact:true}).click();
    const plansTab = page => page.getByRole('tab', {name:'Plans',exact:true}).click();
    const closeSettings = page => page.getByRole('button', {name:'Done',exact:true}).click();
    const uploadJson = (input, json) => input.setInputFiles({
      name:'yellow-backup.json', mimeType:'application/json', buffer:Buffer.from(JSON.stringify(json)),
    });
    const exportBackup = async page => {
      const download = page.waitForEvent('download');
      await page.getByRole('button',{name:'Export Backup (.json)',exact:true}).click();
      return JSON.parse(await fs.readFile(await (await download).path(), 'utf8'));
    };
    const pack = { schemaVersion:1, name:'Yellow Portable Test', regulation:'M-D', coachCount:16,
      pointCap:110, minPickCount:10, pickCount:12, freeAgentLimit:1, tradeLimitPerPartner:0,
      draftNotes:'Yellow rules', entries:[
        {formId:'Garchomp',status:'priced',points:23},{formId:'Heatran',status:'priced',points:29},
        {formId:'Gengar',status:'banned',points:null},
      ] };
    await source.goto(origin + base);
    await source.waitForFunction(() => window.DATA_BY_ID?.has('Heatran'));
    await openSettings(source);
    await source.getByRole('tab',{name:'Leagues',exact:true}).click();
    await uploadJson(source.getByLabel('Import league JSON'), pack);
    await source.getByRole('button',{name:'Save and switch'}).click();
    await source.evaluate(() => {
      const coaches = Array.from({length:16}, (_, i) => ({id:'yellow-' + i,name:'Coach ' + i}));
      window.state = {...window.defaultState(), mode:'live', coaches, userIndex:0, notes:'Private prep',
        picks:[{round:1,coachId:coaches[0].id,pokemonId:'Garchomp',species:'Garchomp',cost:23}],
        planRoster:['Heatran'], watchlist:['Heatran'], queue:['Heatran'],
        schedule:[{id:'game-1', week:1, opponentName:'Coach 1', opponentId:coaches[1].id, date:null, startsAt:null, notes:'Scouting', played:false}]};
    });
    await plansTab(source);
    await source.getByLabel('Plan name').fill('Yellow plan');
    await source.getByRole('button',{name:'Save plan',exact:true}).click();
    await source.getByRole('button',{name:'Yellow plan',exact:true}).waitFor();
    const backup = await exportBackup(source);
    assert.equal(backup.backupVersion,3);
    assert.equal(backup.league.pack.entries.length,374);
    assert.deepEqual(backup.namedPlans.map(plan=>plan.name),['Yellow plan']);
    assert.equal(backup.state.picks[0].cost,23);
    assert.equal(backup.state.schedule[0].notes,'Scouting');

    await target.goto(origin + base);
    await target.waitForFunction(() => window.DATA_BY_ID?.has('Heatran'));
    await target.evaluate(() => { window.state = {...window.defaultState(), notes:'Keep existing league'}; });
    await openSettings(target);
    await plansTab(target);
    const input = target.getByLabel('Import Backup (.json)');
    const review = target.getByRole('region',{name:'Review replacement'});
    const legacy = {...backup, backupVersion:2, league:undefined, namedPlans:undefined};
    await uploadJson(input, legacy);
    await target.getByRole('status').filter({hasText:'budget or roster limit does not match'}).waitFor();
    await uploadJson(input, {...legacy, state:{...legacy.state, liveLeagueRules:undefined}});
    await review.waitFor();
    assert.match(await review.innerText(),/Older backup: no league name, prices, or eligibility/);
    await review.getByRole('button',{name:'Cancel',exact:true}).click();
    const bad = structuredClone(backup);
    bad.league.pack.entries.push({formId:'DoesNotExist',points:26,status:'priced'});
    await uploadJson(input,bad);
    await target.getByRole('status').filter({hasText:'cannot restore every priced form'}).waitFor();
    assert.equal(await target.evaluate(() => window.state.notes),'Keep existing league');
    await uploadJson(input,backup);
    await review.getByRole('heading',{name:'Import Yellow Portable Test'}).waitFor();
    assert.match(await review.innerText(),/16 coaches, 110 points. 2 priced/);
    assert.equal(await review.getByRole('checkbox').isChecked(),false);
    assert.ok(await review.evaluate(el=>el.scrollWidth <= el.clientWidth + 1),'Backup review fits narrow screens');
    if (width === 1440) {
      await target.evaluate(() => {
        const write = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) {
          if (key.endsWith('vgc-active-league-v1')) {
            Storage.prototype.setItem = write;
            throw new Error('Simulated save failure');
          }
          return write.call(this, key, value);
        };
      });
      await review.getByRole('button',{name:'Import as separate league',exact:true}).click();
      await target.getByRole('status').filter({hasText:'Simulated save failure'}).waitFor();
      assert.equal(await target.getByRole('combobox',{name:'Switch league'}).locator('option').count(),1);
      assert.equal(await target.evaluate(() => window.state.notes),'Keep existing league');
      // Retrying the same ID also verifies that no saved plan was left behind.
      await uploadJson(input,backup);
    }
    await review.getByRole('button',{name:'Import as separate league',exact:true}).click();
    await target.getByRole('status').filter({hasText:'League imported separately'}).waitFor();
    assert.deepEqual(await target.evaluate(() => [
      window.POINT_CAP, window.PICK_COUNT, window.DATA_BY_ID.get('Heatran').c,
      window.DATA_BY_ID.get('Gengar').leagueStatus, window.DATA_BY_ID.get('Pelipper').leagueStatus,
      window.state.picks[0].cost, window.state.schedule[0].opponentId, window.state.notes,
      window.state.watchlist, window.state.queue,
    ]),[110,12,29,'banned','unpriced',23,'yellow-1','Private prep',['Heatran'],['Heatran']]);
    assert.equal(await target.getByRole('combobox',{name:'Switch league'}).inputValue(),backup.league.id);
    await target.getByRole('button',{name:'Yellow plan',exact:true}).waitFor();
    const restored = await exportBackup(target);
    assert.deepEqual(restored.league,backup.league);
    assert.deepEqual(restored.state,backup.state);

    await target.getByRole('button',{name:'Yellow plan',exact:true}).click();
    await target.getByRole('button',{name:'Load plan',exact:true}).click();
    await review.getByRole('button',{name:'Load this plan',exact:true}).click();
    await target.getByRole('status').filter({hasText:'Prior draft in Recovery copy'}).waitFor();
    assert.equal(await target.evaluate(() => window.state.schedule[0].id),'game-1');

    await uploadJson(input,backup);
    await review.getByRole('button',{name:'Import as separate league',exact:true}).click();
    await target.getByRole('status').filter({hasText:'League imported separately'}).waitFor();
    await closeSettings(target);
    const chooser = target.getByRole('combobox',{name:'Switch league'});
    assert.notEqual(await chooser.inputValue(),backup.league.id);
    assert.equal(await chooser.locator('option:checked').innerText(),'Yellow Portable Test (copy 2)');
    await target.reload();
    await target.waitForFunction(() => window.DATA_BY_ID?.get('Heatran')?.c === 29);
    await chooser.selectOption('');
    assert.equal(await target.evaluate(() => window.state.notes),'Keep existing league');
    assert.equal(await target.evaluate(() => window.POINT_CAP),115);
    await target.close();
    await source.close();
  }
  console.log('Pages passed under ' + base + ' at desktop and mobile widths; persisted watch and portable league backups verified.');
} finally {
  await browser?.close();
  await new Promise((resolve) => server.close(resolve));
}
