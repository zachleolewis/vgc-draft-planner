import catalog from 'virtual:public-catalog';

// Bootstrap the same app and stylesheet entry used by the local server.
window.publicPlanner = true;
window.offlineBundle = catalog;
// Apply the same namespaced appearance settings before mounting the app.
const { applyTheme, readTheme, readSpriteTheme, DARK_SCHEME_QUERY } = await import('../src/lib/appearance.ts');
applyTheme(readTheme(), matchMedia(DARK_SCHEME_QUERY).matches, readSpriteTheme());
await import('../src/main.ts');
