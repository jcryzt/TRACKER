/* Tracker — Mapa */
// ── MAPA ──────────────────────────────────────────────────────────────────────
var _mapaId=null;
var _mapaDefs=[];
var _mapaFilterBU=null;
var _mapaFilterResp=null;
var _mapaBtnsOn=true;
var _mapaHideFields=new Set();

function toggleMapaHideDD(e){
  e.stopPropagation();
  var dd=document.getElementById('mapa-hide-dd');
  dd.classList.toggle('open');
}
document.addEventListener('click',function(e){
  var dd=document.getElementById('mapa-hide-dd');
  if(dd&&!dd.contains(e.target))dd.classList.remove('open');
});

function applyMapaHide(field,hide){
  var grid=document.getElementById('mapa-grid');
  if(hide){_mapaHideFields.add(field);grid.classList.add('hide-'+field);}
  else{_mapaHideFields.delete(field);grid.classList.remove('hide-'+field);}
}

function mapaHideAll(hide){
  var fields=['mc-icon','mc-desc','mc-resp','mc-bu','mc-badges','mc-subs','mc-flags'];
  var grid=document.getElementById('mapa-grid');
  fields.forEach(function(f){
    if(hide){_mapaHideFields.add(f);grid.classList.add('hide-'+f);}
    else{_mapaHideFields.delete(f);grid.classList.remove('hide-'+f);}
  });
  document.querySelectorAll('#mapa-hide-dd input[type=checkbox]').forEach(function(cb){cb.checked=hide;});
}

function renderMapaRespBar(){
  var bar=document.getElementById('mapa-resp-bar'); bar.innerHTML='';
  var names=[...new Set(_mapaCards.map(function(c){return (c.responsavel||'').trim();}).filter(Boolean))].sort();
  if(!names.length){bar.style.display='none';return;}
  bar.style.display='flex';
  var all=document.createElement('span');
  all.className='mapa-resp-chip'+(!_mapaFilterResp?' active':'');
  all.textContent='👥 Todos';
  all.onclick=function(){_mapaFilterResp=null;renderMapaRespBar();renderMapa();};
  bar.appendChild(all);
  names.forEach(function(name){
    var chip=document.createElement('span');
    chip.className='mapa-resp-chip'+(_mapaFilterResp===name?' active':'');
    chip.textContent='👤 '+name;
    chip.onclick=function(){_mapaFilterResp=(_mapaFilterResp===name)?null:name;renderMapaRespBar();renderMapa();};
    bar.appendChild(chip);
  });
}

function renderMapaBuBar(){
  var bar=document.getElementById('mapa-bu-bar'); bar.innerHTML='';
  // descobre quais BUs existem nos cards atuais
  var present=new Set(_mapaCards.map(function(c){return c.bu||'';}));
  var hasBu=BU_LIST.filter(function(b){return b.v&&present.has(b.v);});
  if(!hasBu.length){bar.style.display='none';return;}
  bar.style.display='flex';
  // chip "Todos"
  var all=document.createElement('span');
  all.className='mapa-bu-chip'+(!_mapaFilterBU?' active':'');
  all.textContent='Todos';
  all.style.background='rgba(100,116,139,.15)';
  all.style.borderColor='var(--border2)';
  all.style.color='var(--muted)';
  all.onclick=function(){_mapaFilterBU=null;renderMapaBuBar();renderMapa();};
  bar.appendChild(all);
  hasBu.forEach(function(b){
    var chip=document.createElement('span');
    chip.className='mapa-bu-chip'+(_mapaFilterBU===b.v?' active':'');
    chip.textContent=b.lbl;
    chip.style.background=b.color+'18';
    chip.style.borderColor=b.color+'66';
    chip.style.color=b.color;
    chip.onclick=function(){
      _mapaFilterBU=(_mapaFilterBU===b.v)?null:b.v;
      renderMapaBuBar(); renderMapa();
    };
    bar.appendChild(chip);
  });
}

async function loadMapaDefs(){
  if(!_pid)return;
  _mapaDefs=await api('GET','/api/mapas?project='+_pid);
  var sel=document.getElementById('mapa-def-sel'),cur=sel.value;
  sel.innerHTML='<option value="">— Selecione um mapa —</option>';
  _mapaDefs.forEach(function(m){var o=document.createElement('option');o.value=m.id;o.textContent=m.name;sel.appendChild(o);});
  if(cur&&_mapaDefs.find(function(m){return m.id===cur;})){sel.value=cur;mapaSelLoad(cur);}
  else{_mapaId=null;_mapaSetUI(null);renderMapa();}
}

function mapaSelLoad(id){
  _mapaId=id||null;
  _mapaFilterBU=null;
  _mapaFilterResp=null;
  _mapaSetUI(_mapaId);
  loadMapaCards();
}

function _mapaSetUI(id){
  var m=id?_mapaDefs.find(function(m){return m.id===id;}):null;
  document.getElementById('mapa-def-name').textContent=m?m.name:'';
  var btnR=document.getElementById('btn-mapa-rename'),btnD=document.getElementById('btn-mapa-del'),btnI=document.getElementById('btn-mapa-import');
  btnR.disabled=!id; btnR.style.opacity=id?'1':'.6';
  btnD.disabled=!id; btnD.style.opacity=id?'1':'.6';
  btnI.disabled=!id; btnI.style.opacity=id?'1':'.6';
}

async function mapaImportOrphans(){
  if(!_mapaId)return;
  var m=_mapaDefs.find(function(m){return m.id===_mapaId;});
  if(!confirm('Mover todos os cards sem mapa para "'+( m?m.name:'')+'"?'))return;
  var r=await api('POST','/api/mapas/'+_mapaId+'/import-orphans',{project_id:_pid});
  if(r.count===0){showToast('Nenhum card sem mapa encontrado.');}
  else{showToast('✅ '+r.count+' card(s) importado(s).');await loadMapaCards();}
}

async function mapaNew(){
  var name=prompt('Nome do mapa:');if(!name||!name.trim())return;
  var saved=await api('POST','/api/mapas',{name:name.trim(),project_id:_pid});
  _mapaDefs.push(saved);
  var sel=document.getElementById('mapa-def-sel');
  var o=document.createElement('option');o.value=saved.id;o.textContent=saved.name;sel.appendChild(o);sel.value=saved.id;
  mapaSelLoad(saved.id);
}

async function mapaRename(){
  if(!_mapaId)return;
  var m=_mapaDefs.find(function(m){return m.id===_mapaId;});
  var name=prompt('Novo nome:',m?m.name:'');if(!name||!name.trim())return;
  await api('PUT','/api/mapas/'+_mapaId,{name:name.trim()});
  m.name=name.trim();
  var sel=document.getElementById('mapa-def-sel');
  Array.from(sel.options).forEach(function(o){if(o.value===_mapaId)o.textContent=name.trim();});
  document.getElementById('mapa-def-name').textContent=name.trim();
}

async function mapaDeleteDef(){
  if(!_mapaId)return;
  var m=_mapaDefs.find(function(m){return m.id===_mapaId;});
  if(!confirm('Apagar mapa "'+( m?m.name:'')+'" e todos os seus cards?'))return;
  await api('DELETE','/api/mapas/'+_mapaId);
  _mapaDefs=_mapaDefs.filter(function(m){return m.id!==_mapaId;});
  _mapaCards=[];_mapaId=null;
  await loadMapaDefs();
}
var _calPanelOpen=false;
function toggleCalPanel(){
  _calPanelOpen=!_calPanelOpen;
  document.getElementById('cal-panel-body').classList.toggle('collapsed',!_calPanelOpen);
  var arrow=document.getElementById('cal-panel-arrow');
  arrow.textContent=_calPanelOpen?'▼':'▶';
  arrow.style.color=_calPanelOpen?'var(--cyan)':'var(--muted)';
}

function toggleMapaBtns(){
  _mapaBtnsOn=!_mapaBtnsOn;
  document.querySelectorAll('.mapa-add-btn').forEach(function(b){b.style.display=_mapaBtnsOn?'':'none';});
  document.getElementById('btn-hide-mapa').textContent=_mapaBtnsOn?'Ocultar botões':'Mostrar botões';
}
async function loadMapaCards(){
  if(!_pid)return;
  var url='/api/mapa?project='+_pid;
  if(_mapaId)url+='&mapa_id='+_mapaId;
  _mapaCards=await api('GET',url);
  renderMapa();
}
function renderMapa(){
  renderMapaBuBar();
  renderMapaRespBar();
  var visCards=_mapaCards.filter(function(c){
    if(_mapaFilterBU&&(c.bu||'')!==_mapaFilterBU)return false;
    if(_mapaFilterResp&&(c.responsavel||'').trim()!==_mapaFilterResp)return false;
    return true;
  });
  var grid=document.getElementById('mapa-grid'); grid.innerHTML='';
  if(_compactMapa)grid.classList.add('mapa-compact');
  _mapaHideFields.forEach(function(f){grid.classList.add('hide-'+f);});
  MROWS.forEach(function(row,ri){
    var bg=ROW_BG[row]||'r1';
    var lbl=document.createElement('div'); lbl.className='row-lbl '+bg;
    lbl.innerHTML='<div class="row-lbl-inner">'+MROW_LBL[row]+'</div>';
    grid.appendChild(lbl);
    MCOLS.forEach(function(col,ci){
      var cell=document.createElement('div'); cell.className='mapa-cell '+bg;
      visCards.filter(function(c){return c.coluna===col&&c.linha===row;}).forEach(function(card){cell.appendChild(makeMapaCard(card));});
      var abtn=document.createElement('button'); abtn.className='mapa-add-btn'; abtn.textContent='+ card';
      if(!_mapaBtnsOn)abtn.style.display='none';
      (function(c,r){abtn.onclick=function(){openMapaModal(c,r,null);};})(col,row);
      cell.appendChild(abtn);
      grid.appendChild(cell);
      if(ci<MCOLS.length-1){
        var div=document.createElement('div'); div.className='mapa-div '+bg;

        grid.appendChild(div);
      }
    });
  });
}
function makeMapaCard(card){
  var d=document.createElement('div'); d.className='mc t-'+(card.tipo||'fonte');
  var badges=(card.badges||[]).map(function(b){return '<span class="cbadge '+(b.cls||'')+'">'+esc(b.label)+'</span>';}).join('');
  var buHtml='';
  if(card.bu){var buObj=BU_LIST.find(function(b){return b.v===card.bu;});if(buObj&&buObj.v){buHtml='<span class="cbadge" style="background:'+buObj.color+'22;color:'+buObj.color+';border:1px solid '+buObj.color+'44;letter-spacing:.8px">'+esc(buObj.lbl)+'</span>';}}
  var acts='<div class="mc-act"><button title="Editar" data-id="'+card.id+'" data-col="'+card.coluna+'" data-row="'+card.linha+'" onclick="openMapaModal(this.dataset.col,this.dataset.row,this.dataset.id)">✏️</button><button class="del-btn" data-id="'+card.id+'" onclick="delMapaCard(this.dataset.id)">✕</button></div>';
  var subs=card.subs||[];
  var doneCount=subs.filter(function(s){return s.done;}).length;
  var subsToggleLabel=(subs.length?'▶ '+doneCount+'/'+subs.length+' sub-itens':'＋ sub-item');
  // flags — só renderiza na coluna Validação
  var flagsHtml='';
  if(card.coluna==='validacao'){
    var cardFlags=card.flags||{};
    var flagItems=BU_LIST.filter(function(b){return b.v;}).map(function(b){
      var on=!!cardFlags[b.v];
      return '<div class="mc-flag'+(on?' on':'')+'" style="background:'+(on?b.color+'22':'transparent')+';border-color:'+(on?b.color+'88':b.color+'33')+';color:'+b.color+'" onclick="mapaToggleFlag(\''+card.id+'\',\''+b.v+'\')" title="'+(on?'✔ Validado':'Pendente')+'">'+
        '<span class="flag-check">'+(on?'✔':'◯')+'</span>'+esc(b.lbl)+
      '</div>';
    }).join('');
    if(flagItems)flagsHtml='<div class="mc-flags">'+flagItems+'</div>';
  }
  d.innerHTML=acts+
    '<div class="mc-icon">'+esc(card.icon||'📄')+'</div>'+
    '<div class="mc-title">'+esc(card.title||'')+'</div>'+
    (card.responsavel?'<div class="mc-resp">👤 '+esc(card.responsavel)+'</div>':'')+
    (card.desc?'<div class="mc-desc">'+esc(card.desc)+'</div>':'')+
    (buHtml?'<div class="mc-bu">'+buHtml+'</div>':'')+
    (badges?'<div class="mc-badges">'+badges+'</div>':'')+
    flagsHtml+
    '<button class="mc-subs-toggle" data-id="'+card.id+'" onclick="mapaToggleSubs(this)">'+subsToggleLabel+'</button>'+
    '<div class="mc-subs-wrap" id="mc-subs-'+card.id+'" style="display:none">'+
      subs.map(function(s,i){
        var TIPO_COLORS={fonte:'#06b6d4',manual:'var(--red)',automatico:'var(--green)',robo:'#f97316',ia:'var(--purple)',ext:'var(--muted2)',store:'var(--blue)'};
        var bc=TIPO_COLORS[s.tipo||'fonte']||'var(--border2)';
        return '<div class="mc-sub'+(s.done?' done':'')+'" style="border-left-color:'+bc+'">'+
          '<input type="checkbox" '+(s.done?'checked':'')+' onchange="mapaToggleSubDone(\''+card.id+'\','+i+',this.checked)" style="accent-color:var(--cyan);cursor:pointer;flex-shrink:0">'+
          '<span class="mc-sub-lbl">'+esc(s.title)+'</span>'+
          '<button class="mc-sub-del" onclick="mapaDelSub(\''+card.id+'\','+i+')" title="Remover">✕</button>'+
        '</div>';
      }).join('')+
      '<div class="mc-sub-add">'+
        '<input type="text" placeholder="Novo sub-item..." onkeydown="if(event.key===\'Enter\'){mapaAddSub(\''+card.id+'\',this);}">'+
        '<button onclick="mapaAddSub(\''+card.id+'\',this.previousElementSibling)">＋</button>'+
      '</div>'+
    '</div>';
  return d;
}

function mapaToggleSubs(btn){
  var id=btn.dataset.id;
  var wrap=document.getElementById('mc-subs-'+id);
  var open=wrap.style.display==='none';
  wrap.style.display=open?'flex':'none';
  wrap.style.flexDirection='column';
  var card=_mapaCards.find(function(c){return c.id===id;});
  var subs=card?card.subs||[]:[];
  var doneCount=subs.filter(function(s){return s.done;}).length;
  btn.textContent=open?(subs.length?'▼ '+doneCount+'/'+subs.length+' sub-itens':'▼ sub-itens'):(subs.length?'▶ '+doneCount+'/'+subs.length+' sub-itens':'＋ sub-item');
  btn.style.color=open?'var(--cyan)':'';
}

async function mapaAddSub(cardId,inp){
  var title=inp.value.trim(); if(!title)return;
  var card=_mapaCards.find(function(c){return c.id===cardId;}); if(!card)return;
  if(!card.subs)card.subs=[];
  card.subs.push({id:Date.now().toString(36),title:title,tipo:card.tipo||'fonte',done:false});
  inp.value='';
  await api('PUT','/api/mapa/'+cardId,card);
  renderMapa();
  // reabre o painel após re-render
  var wrap=document.getElementById('mc-subs-'+cardId);
  if(wrap){wrap.style.display='flex';wrap.style.flexDirection='column';}
  var tog=document.querySelector('.mc-subs-toggle[data-id="'+cardId+'"]');
  if(tog){var s=card.subs,dc=s.filter(function(x){return x.done;}).length;tog.textContent='▼ '+dc+'/'+s.length+' sub-itens';tog.style.color='var(--cyan)';}
}

async function mapaDelSub(cardId,idx){
  var card=_mapaCards.find(function(c){return c.id===cardId;}); if(!card)return;
  card.subs.splice(idx,1);
  await api('PUT','/api/mapa/'+cardId,card);
  renderMapa();
  var wrap=document.getElementById('mc-subs-'+cardId);
  if(wrap){wrap.style.display='flex';wrap.style.flexDirection='column';}
  var tog=document.querySelector('.mc-subs-toggle[data-id="'+cardId+'"]');
  if(tog){var s=card.subs||[],dc=s.filter(function(x){return x.done;}).length;tog.textContent=s.length?'▼ '+dc+'/'+s.length+' sub-itens':'▼ sub-itens';tog.style.color='var(--cyan)';}
}

async function mapaToggleFlag(cardId, buKey){
  var card=_mapaCards.find(function(c){return c.id===cardId;}); if(!card)return;
  if(!card.flags)card.flags={};
  card.flags[buKey]=!card.flags[buKey];
  await api('PUT','/api/mapa/'+cardId,card);
  // atualiza o flag visualmente sem re-render completo
  var buObj=BU_LIST.find(function(b){return b.v===buKey;});
  if(!buObj)return;
  var on=card.flags[buKey];
  // localiza o flag no DOM — procura dentro do card pelo buKey no título
  var allFlags=document.querySelectorAll('.mc-flag');
  allFlags.forEach(function(el){
    if(el.getAttribute('onclick')==="mapaToggleFlag('"+cardId+"','"+buKey+"')"){
      el.classList.toggle('on',on);
      el.style.background=on?buObj.color+'22':'transparent';
      el.style.borderColor=on?buObj.color+'88':buObj.color+'33';
      el.querySelector('.flag-check').textContent=on?'✔':'◯';
      el.title=on?'✔ Validado':'Pendente';
    }
  });
}

async function mapaToggleSubDone(cardId,idx,val){
  var card=_mapaCards.find(function(c){return c.id===cardId;}); if(!card)return;
  card.subs[idx].done=val;
  await api('PUT','/api/mapa/'+cardId,card);
  // atualiza só o toggle sem re-render completo
  var s=card.subs,dc=s.filter(function(x){return x.done;}).length;
  var tog=document.querySelector('.mc-subs-toggle[data-id="'+cardId+'"]');
  if(tog)tog.textContent='▼ '+dc+'/'+s.length+' sub-itens';
  // aplica classe done no sub
  var wrap=document.getElementById('mc-subs-'+cardId);
  if(wrap){var subEls=wrap.querySelectorAll('.mc-sub');if(subEls[idx])subEls[idx].classList.toggle('done',val);}
}
var _mapaBadges=[];
function renderMapaBadgesPreview(){
  var box=document.getElementById('mc-badges-preview'); box.innerHTML='';
  if(!_mapaBadges.length){box.innerHTML='<span class="badge-preview-empty">Nenhum badge</span>';return;}
  _mapaBadges.forEach(function(b,i){
    var sp=document.createElement('span'); sp.className='cbadge '+b.cls;
    sp.innerHTML=esc(b.label)+'<span class="cbadge-rm" onclick="mapaRemoveBadge('+i+')" title="Remover">✕</span>';
    box.appendChild(sp);
  });
}
function mapaAddBadge(){
  var lbl=document.getElementById('mc-badge-lbl').value.trim();
  if(!lbl)return;
  var cls=document.getElementById('mc-badge-cls').value;
  _mapaBadges.push({label:lbl,cls:cls});
  document.getElementById('mc-badge-lbl').value='';
  document.getElementById('mc-badge-lbl').focus();
  renderMapaBadgesPreview();
}
function mapaRemoveBadge(i){_mapaBadges.splice(i,1);renderMapaBadgesPreview();}

function openMapaModal(col,row,editId){
  if(!_mapaId){showToast('⚠️ Selecione ou crie um mapa primeiro.');return;}
  _mapaBadges=[];
  document.getElementById('mc-id').value=editId||'';
  document.getElementById('mc-col').value=col;
  if(editId){
    var c=_mapaCards.find(function(x){return x.id===editId;});
    if(c){
      document.getElementById('mapa-modal-t').textContent='Editar Card';
      document.getElementById('mc-icon').value=c.icon||'';
      document.getElementById('mc-tipo').value=c.tipo||'fonte';
      document.getElementById('mc-title').value=c.title||'';
      document.getElementById('mc-desc').value=c.desc||'';
      document.getElementById('mc-bu').value=c.bu||'';
      document.getElementById('mc-responsavel').value=c.responsavel||'';
      _mapaBadges=(c.badges||[]).map(function(b){return{label:b.label,cls:b.cls};});
      document.getElementById('mc-col').value=c.coluna||col;
    }
  } else {
    document.getElementById('mapa-modal-t').textContent='Novo Card — '+MCOL_LBL[col]+(MROW_LBL[row]?' / '+MROW_LBL[row]:'');
    ['mc-icon','mc-title','mc-desc','mc-responsavel'].forEach(function(x){document.getElementById(x).value='';});
    document.getElementById('mc-tipo').value='fonte';
    document.getElementById('mc-bu').value='';
  }
  renderMapaBadgesPreview();
  document.getElementById('ov-mapa').classList.remove('hide');
  setTimeout(function(){document.getElementById('mc-title').focus();},50);
}
function closeMapaModal(){document.getElementById('ov-mapa').classList.add('hide');}
async function saveMapaCard(){
  var title=document.getElementById('mc-title').value.trim(); if(!title)return;
  var payload={icon:document.getElementById('mc-icon').value.trim(),tipo:document.getElementById('mc-tipo').value,title:title,desc:document.getElementById('mc-desc').value.trim(),bu:document.getElementById('mc-bu').value,responsavel:document.getElementById('mc-responsavel').value.trim(),badges:_mapaBadges.slice(),coluna:document.getElementById('mc-col').value,linha:'dados',project_id:_pid,mapa_id:_mapaId};
  var eid=document.getElementById('mc-id').value;
  if(eid){var upd=await api('PUT','/api/mapa/'+eid,payload);var idx=_mapaCards.findIndex(function(c){return c.id===eid;});if(idx>=0)_mapaCards[idx]=upd;else _mapaCards.push(upd);}
  else _mapaCards.push(await api('POST','/api/mapa',payload));
  closeMapaModal(); renderMapa();
}
async function delMapaCard(id){if(!confirm('Apagar card?'))return;await api('DELETE','/api/mapa/'+id);_mapaCards=_mapaCards.filter(function(c){return c.id!==id;});renderMapa();}
