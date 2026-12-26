'use strict';
const { parentPort, workerData } = require('node:worker_threads');
const { parsePgn } = require('./pgn');
try { parentPort.postMessage({ ok:true, value:parsePgn(workerData) }); }
catch (err) { parentPort.postMessage({ ok:false, error:err.message }); }
