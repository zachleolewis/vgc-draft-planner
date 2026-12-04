import './styles/nethack.tokens.css';
import './styles/px437.css';
import './styles/app.css';
import './styles/themes.css';
import './styles/type-colors.css';
import { mount } from 'svelte';
import App from './App.svelte';

const target = document.getElementById('app');
if (!target) {
  throw new Error('Missing #app mount target');
}

mount<Record<string, unknown>, Record<string, unknown>, false>(App, { target });
