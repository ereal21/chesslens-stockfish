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
  importPgn: text => call('import-pgn', text),
  loadFen: fen => call('load-fen', fen),
  analyse: payload => call('analyse', payload)
});
