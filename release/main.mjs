import catalog from 'virtual:public-catalog';

// Bootstrap the same app and stylesheet entry used by the local server.
window.publicPlanner = true;
window.offlineBundle = catalog;
await import('../src/main.ts');
