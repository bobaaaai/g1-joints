import('./app.js').catch((error) => {
  console.error(error);
  document.documentElement.dataset.ready = 'failed';
});
