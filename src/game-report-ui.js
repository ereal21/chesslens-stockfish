'use strict';
// Imported game reports are separate from screen capture and single-position engine searches.
(() => {
  const el = id => document.getElementById(id);
  const api = window.chessCapture;
  const node = (tag, text, cls) => { const n=document.createElement(tag); if (text != null) n.textContent=text; if (cls) n.className=cls; return n; };
  const quality = {best:'Best',close:'Close',inaccuracy:'Inaccuracy',mistake:'Mistake',blunder:'Blunder',
    'missed-mate':'Missed mate','allowed-mate':'Allowed mate','mate-line':'Mate line',unscored:'Unscored'};
  const label = r => r.moveNumber+(r.color==='w'?'. ':'... ')+r.san;
  const fmt = s => !s ? 'Unscored' : s.type==='mate' ? (s.value<0?'−':'')+'M'+Math.abs(s.value) : (s.value>0?'+':'')+(s.value/100).toFixed(2);
  const scoreText = (r,s) => r.forcedDrawReply ? 'Forced draw' : r.terminal==='checkmate' ? (r.color==='w'?'White mates':'Black mates') : (r.terminal==='stalemate'||r.terminal==='insufficient-material')?'Draw':fmt(s);
  const rowsEl=el('gameReviewRows'), detail=el('gameReviewDetail'), chart=el('gameReviewChart');
  let game=null, run=0, busy=false, stopping=false, rows=[], active=0, summary=null, timer=0, fenRecord=null;
  const turns = () => summary?.turningPoints || [];
  function controls() {
    el('gameReviewStart').disabled=busy || !game?.moves.length;
    el('gameReviewMode').disabled=busy;
    el('gameReviewCancel').disabled=!busy || stopping;
    el('gameReviewNext').disabled=!turns().length;
    el('practiceStart').disabled=busy || !turns().length;
    el('exportReview').disabled=busy || !summary?.reviewed;
  }
  function reset(next) {
    for(const id of ['practiceDialog','exportDialog'])if(el(id).open)el(id).close();
    clearTimeout(timer); timer=0; ++run; busy=false; stopping=false; game=next; rows=[]; active=0; summary=null;
    el('gameReviewPanel').hidden=!game; el('gameReviewResults').hidden=true;
    el('gameReviewStart').textContent='Review whole game';
    el('gameReviewProgress').max=Math.max(1,game?.moves.length||0); el('gameReviewProgress').value=0;
    el('gameReviewStatus').textContent=game?'Ready to review '+game.moves.length+' half-moves. Nothing is uploaded.':'';
    el('gameReviewFilter').value='all'; el('gameReviewSummary').replaceChildren(); chart.replaceChildren(); rowsEl.replaceChildren(); detail.replaceChildren(); controls();
  }
  function position(fen,notes) { fenRecord={fen,notes}; }
  function refreshPosition(s,step) {
    const n=el('fenNotes'), ok=!!(fenRecord?.notes && (s.source==='fen'||s.source==='sample') && s.previousFen===fenRecord.fen && !s.stateEdited && !step && !s.live);
    n.hidden=!ok;
    if(ok && n.dataset.fen!==fenRecord.fen) {
      n.dataset.fen=fenRecord.fen; const m=fenRecord.notes;
      n.replaceChildren(node('h3','Position notes'),node('strong',m.headline),...(m.details||[]).map(t=>node('p',t)));
    }
  }
  function details() {
    const r=rows[active-1];
    if(!r) { detail.replaceChildren(node('p',active?'This move has not been reviewed yet.':'Select a move from the report or graph.')); return; }
    const e=r.explanation||{}, block=document.createDocumentFragment();
    block.append(node('p','PLY '+r.ply+' / '+(r.color==='w'?'WHITE':'BLACK'),'report-kicker'),node('h3',label(r)+' · '+(quality[r.quality]||'Unscored')));
    if(e.headline) block.append(node('p',e.headline,'report-headline'));
    for(const fact of e.facts||[]) block.append(node('p',fact));
    if(r.terminal) block.append(node('p','Recorded result on the board: '+r.terminal.replace(/-/g,' ')+'.'));
    const mover=r.color==='w'?'White':'Black';
    block.append(node('p','Recorded move evaluation (White’s perspective): '+scoreText(r,r.whiteScore)+'.'));
    const scores=node('dl',null,'report-comparison');
    for(const [title,body] of [['Recorded · '+r.san,fmt(r.playedScore)],
      ['Engine choice · '+(r.bestSan||'unavailable'),fmt(r.bestScore)]]) {
      scores.append(node('dt',title),node('dd',body+' for '+mover));
    }
    block.append(scores);
    for(const t of e.details||[]) { if (!/^One possible (alternative|continuation):/.test(t)) block.append(node('p',t)); }
    for(const [t,line] of [['If the recorded move is played',r.playedLine],['If the engine choice is played',r.bestLine]]) {
      block.append(node('h4',t),node('p',line?.length?line.join('  '):'No verified line available.','report-line'));
    }
    detail.replaceChildren(block);
  }
  function select(index) {
    const prev=active; active=index;
    if(prev) rowsEl.querySelector('[data-ply="'+prev+'"]')?.removeAttribute('aria-current');
    if(index) rowsEl.querySelector('[data-ply="'+index+'"]')?.setAttribute('aria-current','step');
    details(); if(rows.length) schedule();
  }
  function addRow(r) {
    const b=node('button',null,'report-move'); b.type='button'; b.dataset.ply=r.ply; b.dataset.quality=r.quality;
    const c=node('span',quality[r.quality]||'Unscored','report-grade');
    b.append(node('strong',label(r)),c,node('span',scoreText(r,r.whiteScore),'report-score'));
    b.title='Show the position after '+label(r)+'; White evaluation '+scoreText(r,r.whiteScore);
    if(active===r.ply) b.setAttribute('aria-current','step');
    rowsEl.append(b);
  }
  rowsEl.addEventListener('click',event=>{const b=event.target.closest('button[data-ply]'); if(b) showGamePly(Number(b.dataset.ply));});
  function filter() {
    const f=el('gameReviewFilter').value, points=turns(); let visible=0;
    for(const b of rowsEl.querySelectorAll('button[data-ply]')) {
      const match=f==='all'||(f==='turn'?points.includes(Number(b.dataset.ply)):b.dataset.quality==='unscored');
      b.hidden=!match; if(match) visible++;
    }
    rowsEl.querySelector('.report-empty')?.remove();
    if(!visible) rowsEl.append(node('p',f==='turn'?'No turning points identified in the reviewed moves.':f==='unscored'?'No unscored moves.':'Waiting for the first move.','report-empty'));
  }
  function counts() {
    const container=el('gameReviewSummary');
    if(!summary) { container.replaceChildren(); return; }
    const out=document.createDocumentFragment();
    for(const [side,name] of [['w','White'],['b','Black']]) {
      const map=summary.counts?.[side]||{}, n=Object.values(map).reduce((a,b)=>a+b,0), card=node('div',null,'report-side');
      card.append(node('strong',name+' · '+n+' reviewed'));
      const text=Object.entries(quality).filter(([k])=>map[k]>0||k==='unscored').map(([k,v])=>v+' '+(map[k]||0)).join(' · ');
      card.append(node('p',text)); out.append(card);
    }
    container.replaceChildren(out);
  }
  const NS='http://www.w3.org/2000/svg';
  function svg(name,attrs) { const g=document.createElementNS(NS,name); for(const [k,v] of Object.entries(attrs))g.setAttribute(k,v); return g; }
  const x = ply => rows.length<=1?320:6+628*(ply-1)/(rows.length-1);
  function plot() {
    const out=document.createDocumentFragment();
    out.append(svg('line',{x1:0,x2:640,y1:56,y2:56,class:'report-axis'}));
    let path='',pending=false; const lone=[];
    for(const r of rows) {
      const s=r.whiteScore;
      if(!s || !Number.isFinite(s.value)) { pending=false; continue; }
      const sign=s.type==='mate' && s.value===0 && r.terminal==='checkmate'?(r.color==='w'?1:-1):Math.sign(s.value);
      const y=s.type==='mate'?56-sign*52:56-Math.max(-500,Math.min(500,s.value))*0.09;
      const xx=x(r.ply);
      path+=(pending?'L':'M')+xx.toFixed(2)+' '+y.toFixed(2)+' '; if(!pending) lone.push([xx,y]); pending=true;
      if(r.ply===active) out.append(svg('line',{x1:xx,x2:xx,y1:3,y2:109,class:'report-marker'}));
    }
    out.append(svg('path',{d:path,class:'report-trend'}));
    for(const [cx,cy] of lone)out.append(svg('circle',{cx,cy,r:2.5,class:'report-dot'}));
    chart.replaceChildren(out);
  }
  chart.addEventListener('click',e=>{
    if(!rows.length) return;
    const matrix=chart.getScreenCTM(); if(!matrix)return;
    const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix.inverse());
    const ix=rows.length===1?0:Math.round((p.x-6)*(rows.length-1)/628);
    showGamePly(rows[Math.max(0,Math.min(rows.length-1,ix))].ply);
  });
  function flush() { clearTimeout(timer); timer=0; plot(); if(el('gameReviewFilter').value!=='all')filter(); }
  function schedule() { if(!timer)timer=setTimeout(flush,90); }
  el('gameReviewFilter').addEventListener('change',filter);
  el('gameReviewNext').addEventListener('click',()=>{
    const points=[...turns()].sort((a,b)=>a-b);
    if(points.length)showGamePly(points.find(p=>p>active)||points[0]);
  });
  api.onReviewProgress(p=>{
    if(!busy || !game || p.id!==game.studyId || p.run!==run || !p.row || p.row.ply!==rows.length+1)return;
    rows.push(p.row); addRow(p.row); el('gameReviewResults').hidden=false;
    if(active===p.row.ply)details();
    el('gameReviewProgress').value=p.completed; el('gameReviewStatus').textContent='Reviewing '+p.completed+' of '+p.total+' half-moves…';
    schedule();
  });
  el('gameReviewStart').addEventListener('click',async()=>{
    if(!game || busy)return;
    const id=game.studyId, token=++run;
    clearTimeout(timer);timer=0;rows=[];summary=null;busy=true;stopping=false;rowsEl.replaceChildren();chart.replaceChildren();counts();details();
    el('gameReviewFilter').value='all'; el('gameReviewResults').hidden=true; el('gameReviewProgress').value=0;
    el('gameReviewStatus').textContent='Starting local Stockfish…'; controls();
    try {
      const r=await api.reviewGame({id,run:token,mode:el('gameReviewMode').value});
      if(!game || game.studyId!==id || token!==run)return;
      summary=r.summary;counts();filter();flush();
      el('gameReviewStatus').textContent=(r.status==='complete'?'Review complete':r.status==='budget'?'Time limit reached':'Review canceled')+
        ': '+r.completed+' of '+r.total+' half-moves reviewed.';
      if(active===0 && rows.length)showGamePly(turns()[0]||rows[0].ply);
    }catch(error){if(game?.studyId===id && token===run)el('gameReviewStatus').textContent=error.message;}
    finally{if(game?.studyId===id && token===run){busy=false;stopping=false;el('gameReviewStart').textContent='Restart review';controls();}}
  });
  el('gameReviewCancel').addEventListener('click',async()=>{
    if(!busy||!game)return;const id=game.studyId,token=run;stopping=true;controls();
    try{await api.cancelReview({id,run:token});}catch(error){if(game?.studyId===id && token===run){stopping=false;controls();el('gameReviewStatus').textContent=error.message;}}
  });
  let drills=[], sequence=[], drillIndex=0, question=0, selectedSquare=null;
  const drill=()=>sequence[drillIndex];
  function showDrill() {
    ++question; selectedSquare=null;
    const d=drill(),b=el('practiceBoard'); b.replaceChildren();
    el('practiceStatus').textContent='';el('practiceSolution').hidden=true;el('practiceSolution').textContent='';
    el('practiceAnswer').value=''; el('practiceAnswer').disabled=el('practiceCheck').disabled=el('practiceReveal').disabled=!d;
    el('practiceNext').disabled=sequence.length<2;
    el('practiceCount').textContent=d?'Position '+(drillIndex+1)+' of '+sequence.length:'';
    el('practicePrompt').textContent=d?d.prompt:'No practice positions for this side in the reviewed moves.';
    if(!d)return;
    const map=squaresForPreview(d.positionFen)||{}, files=d.color==='b'?'hgfedcba':'abcdefgh';
    const names={p:'pawn',n:'knight',b:'bishop',r:'rook',q:'queen',k:'king'};
    for(let i=0;i<8;i++)for(let j=0;j<8;j++){
      const sq=files[j]+(d.color==='b'?i+1:8-i), code=map[sq];
      const tile=node('span',null,'square '+((i+j)%2?'dark':'light')); tile.dataset.practiceSquare=sq;
      tile.title=sq+(code?' '+(code[0]==='w'?'white ':'black ')+names[code[1]]:' empty');
      if(code){ const img=node('img');img.src='../assets/diagram/'+code+'.svg'; img.alt=tile.title;tile.append(img); }
      if(j===0)tile.append(node('span',sq[1],'coord rank'));
      if(i===7)tile.append(node('span',sq[0],'coord file'));
      b.append(tile);
    }
    el('practiceAnswer').focus();
  }
  function filterDrills(){const side=el('practiceSide').value;sequence=drills.filter(d=>side==='both'||d.color===side);drillIndex=0;showDrill();}
  el('practiceStart').addEventListener('click',async()=>{
    if(!game || busy)return;const id=game.studyId,token=run;
    try{const values=await api.practicePositions(id);if(game?.studyId!==id||run!==token)return;
      drills=values;el('practiceSide').value='both';el('practiceDialog').showModal();filterDrills();
    }catch(error){if(game?.studyId===id && token===run)el('gameReviewStatus').textContent=error.message;}
  });
  el('practiceSide').addEventListener('change',filterDrills);
  el('practiceNext').addEventListener('click',()=>{if(sequence.length){drillIndex=(drillIndex+1)%sequence.length;showDrill();}});
  el('practiceBoard').addEventListener('click',e=>{
    const sq=e.target.closest('[data-practice-square]')?.dataset.practiceSquare;if(!sq||!drill())return;
    if(!selectedSquare){selectedSquare=sq;el('practiceAnswer').value=sq;}
    else{el('practiceAnswer').value=selectedSquare+sq;selectedSquare=null;el('practiceAnswer').focus();}
  });
  async function answer(action){
    if(!drill()||!game)return;const d=drill(), k=++question;
    try {const result=await api.practiceResponse({id:game.studyId,ply:d.ply,action,input:el('practiceAnswer').value});
      if(question!==k || !el('practiceDialog').open)return;
      if(action==='check'){el('practiceStatus').textContent=result.message;return;}
      el('practiceSolution').hidden=false;
      const ex=result.explanation||{};
      el('practiceSolution').textContent='Reference: '+result.san+'. '+(result.line?.length?'Possible line: '+result.line.join(' ')+'. ':'')+
        (result.solutions?.length>1?'Mating moves: '+result.solutions.map(m=>m.san).join(', ')+'. ':'')+
        (result.actualSan?'Recorded: '+result.actualSan+'. ':'') + (ex.facts||[]).slice(0,1).join(' ');
      el('practiceStatus').textContent='Reference line revealed.';
    }catch(err){if(question===k)el('practiceStatus').textContent=err.message;}
  }
  el('practiceCheck').addEventListener('click',()=>answer('check'));
  el('practiceReveal').addEventListener('click',()=>answer('reveal'));
  el('practiceAnswer').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();answer('check');}});
  el('practiceClose').addEventListener('click',()=>el('practiceDialog').close());
  el('practiceDialog').addEventListener('close',()=>{question++;drills=[];sequence=[];el('practiceBoard').replaceChildren();el('practiceAnswer').value='';el('practiceSolution').textContent='';});
  el('exportReview').addEventListener('click',async()=>{
    if(!game || busy)return;const id=game.studyId,token=run;
    try{const text=await api.reportText(id);if(game?.studyId!==id||run!==token)return;
      el('reviewExportText').value=text;el('exportStatus').textContent='';el('exportDialog').showModal();
    }catch(err){if(game?.studyId===id && token===run)el('gameReviewStatus').textContent=err.message;}
  });
  for(const [id,method] of [['copyExport','copyReport'],['saveExport','saveReport']]){
    el(id).addEventListener('click',async()=>{if(!game)return;try{
      const success=await api[method](game.studyId); el('exportStatus').textContent=success?(method==='copyReport'?'Report copied.':'Report saved.'):'No file saved.';
    }catch(error){el('exportStatus').textContent=error.message;}});
  }
  el('closeExport').addEventListener('click',()=>el('exportDialog').close());
  el('exportDialog').addEventListener('close',()=>{el('reviewExportText').value='';});
  window.gameReport={reset,select,position,refreshPosition}; reset(null);
})();
