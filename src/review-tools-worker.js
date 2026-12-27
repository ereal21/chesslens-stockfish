'use strict';
const { parentPort, workerData } = require('node:worker_threads');
const { buildDrills, serializeReview } = require('./review-practice');
try {
  const {key,rows,total,status}=workerData;
  if(!['drills','markdown'].includes(key))throw Error();
  const value=key==='drills' ? buildDrills(rows) : serializeReview(rows,{format:'markdown',total,status});
  parentPort.postMessage({ok:true,value});
} catch { parentPort.postMessage({ok:false}); }
