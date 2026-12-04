import { nextPickOdds, type PickOddsInput } from './pickOdds.ts';
globalThis.onmessage = (event: MessageEvent<{id:number;input:PickOddsInput}>) => {
  const {id,input} = event.data;
  try { globalThis.postMessage({ id, result: nextPickOdds(input) }); }
  catch { globalThis.postMessage({ id, error: true }); }
};
