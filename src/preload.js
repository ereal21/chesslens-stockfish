const { contextBridge, ipcRenderer } = require('electron');
async function call(channel, ...args) {
  const result = await ipcRenderer.invoke(channel, ...args);
  if (!result.ok) throw new Error(result.error);
  return result.value;
}
contextBridge.exposeInMainWorld('chessCapture', {
  displays: () => call('displays'),
  capture: (displayId, region, live) => call('capture', displayId, region, live),
  watch: region => call('watch', region),
  pin: enabled => call('pin', enabled),
  cancel: () => call('cancel'),
  position: payload => call('position', payload),
  practicePositions: id => call('practice-positions',id),
  practiceResponse: req => call('practice-response',req),
  reportText: id => call('report-text',id),
  copyReport: id => call('copy-report',id),
  saveReport: id => call('save-report',id),
  activateStudy: id => call('activate-study', id),
  closeStudy: id => call('close-study', id),
  reviewGame: key => call('review-game', key),
  cancelReview: key => call('cancel-game-review', key),
  onReviewProgress: cb => {
    const fn = (_event, data) => cb(data);
    ipcRenderer.on('game-review-progress', fn);
    return () => ipcRenderer.removeListener('game-review-progress', fn);
  },
  importPgn: text => call('import-pgn', text),
  loadFen: fen => call('load-fen', fen),
  analyse: payload => call('analyse', payload)
});
