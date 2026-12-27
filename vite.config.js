export default { base: './', worker: { format: 'es' }, build: { target: 'es2022', assetsInlineLimit: 0, chunkSizeWarningLimit: 900, rollupOptions: { input: ['index.html', 'open/index.html'] } } };
