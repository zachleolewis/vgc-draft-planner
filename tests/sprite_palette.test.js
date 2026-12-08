const {test} = require('node:test');
const assert = require('node:assert/strict');

test('sprite palettes ignore transparent pixels and black outlines', async () => {
  const {paletteFromPixels, typeAccent} = await import('../src/lib/spritePalette.ts');
  const rgba = new Uint8ClampedArray([
    ...Array(10).fill([0, 0, 0, 255]).flat(),
    ...Array(10).fill([0, 250, 0, 0]).flat(),
    ...Array(6).fill([223, 30, 15, 255]).flat(),
    ...Array(4).fill([39, 180, 233, 255]).flat(),
  ]);
  assert.deepEqual(paletteFromPixels(rgba), {color:'#df1e0f',secondary:'#27b4e9'});
  assert.equal(paletteFromPixels([0,0,0,255]),null);
  assert.notEqual(typeAccent('Fire'),typeAccent('Ice'));
});
