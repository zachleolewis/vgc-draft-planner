import catalog from 'virtual:public-catalog';
import '../src/styles/app.css';
import '../src/styles/themes.css';
// The public profile uses text labels and system fonts for type chips.
import './public.css';

window.publicPlanner = true;
window.offlineBundle = catalog;
const status = document.getElementById('source-status');
if (catalog.generated) {
  status.append(
    'Doubles leading moves for Garchomp, Pelipper and Gengar on ' + catalog.generated + '. Battle data provided by '
  );
  const source = document.createElement('a');
  source.href = 'https://championsbattledata.com/';
  source.textContent = 'Pokémon Champions Battle Data';
  status.append(source, '. ');
} else {
  status.textContent = 'Practice catalog without ranked observations. ';
}

// Initialize browser storage only after setting the profile and loading the complete catalog.
const { mount } = await import('svelte');
const { default: App } = await import('../src/App.svelte');
mount(App, { target: document.getElementById('app') });
