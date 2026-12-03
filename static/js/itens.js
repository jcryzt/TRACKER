/* Tracker — Itens, Kanban e Processos */
// ── ITEMS ─────────────────────────────────────────────────────────────────────
async function loadItems(){
  if(!_pid)return;
  _items=await api('GET','/api/items?project='+_pid);
  // Rebuild sprint dropdown
  var sprints=Array.from(new Set(_items.map(function(i){return i.sprint||'';}).filter(Boolean))).sort();
  var kfSprint=document.getElementById('kf-sprint');
  var curSprint=kfSprint.value;
  kfSprint.innerHTML='<option value="">Todos sprints</option>';
  sprints.forEach(function(s){var o=document.createElement('option');o.value=s;o.textContent=s;kfSprint.appendChild(o);});
  if(curSprint)kfSprint.value=curSprint;
  // Rebuild specialist dropdowns (kanban + colunas)
  function buildSpecialistOpts(selId,curVal){
    var sel=document.getElementById(selId); if(!sel)return;
    sel.innerHTML='<option value="">Todos</option>';
    var seen={};
    _users.forEach(function(u){
      var o=document.createElement('option');o.value=u.id;o.textContent=u.name;sel.appendChild(o);seen[u.id]=1;
    });
    if(curVal)sel.value=curVal;
  }
  buildSpecialistOpts('kf-specialist',_filterSpecialist);
  buildSpecialistOpts('col-specialist',_filterSpecialist);
  renderKanban();
}

function renderKanban(){
  var _afPids=_filterAnalyst?new Set(_filteredProjects(_projects).map(function(p){return p.id;})):null;
  COLS.forEach(function(s){
    var col=document.getElementById('col-'+s);
        var q=_search.toLowerCase();
    var its=_items.filter(function(i){
      if(i.status!==s)return false;
      if(_afPids&&!_afPids.has(i.project_id))return false;
      if(_filterPrio&&i.prioridade!==_filterPrio)return false;
      if(_filterSprint&&i.sprint!==_filterSprint)return false;
      if(_filterSpecialist&&i.assignee_id!==_filterSpecialist)return false;
      if(q&&!(i.titulo||'').toLowerCase().includes(q)&&!(i.descricao||'').toLowerCase().includes(q))return false;
      return true;
    }).sort(function(a,b){return(a.order||0)-(b.order||0);});
    document.getElementById('cnt-'+s).textContent=its.length;
    col.innerHTML=its.length?'':'<div class="kol-empty">Arraste itens aqui</div>';
    // Show root items first, then subtasks indented below their parent
    var roots=its.filter(function(i){return !i.parent_id;});
    var subs=its.filter(function(i){return !!i.parent_id;});
    roots.forEach(function(item){
      col.appendChild(makeCard(item));
      subs.filter(function(c){return c.parent_id===item.id;}).forEach(function(sub){col.appendChild(makeCard(sub));});
    });
    // Subtasks whose parent is in a different column still appear
    subs.filter(function(c){return !roots.find(function(r){return r.id===c.parent_id;});}).forEach(function(sub){col.appendChild(makeCard(sub));});
  });
  renderStats();
  if(document.getElementById('view-colunas').classList.contains('on')) renderColunas();
  // reaplica hide fields após re-render
  var board=document.getElementById('kanban-board');
  if(board)_kanbanHideFields.forEach(function(f){board.classList.add('hide-'+f);});
}
function applyKFilters(){
  _filterPrio=document.getElementById('kf-prio').value;
  _filterSprint=document.getElementById('kf-sprint').value;
  _filterSpecialist=document.getElementById('kf-specialist').value;
  renderKanban();
}
function clearKFilters(){
  _filterPrio='';_filterSprint='';_filterSpecialist='';
  document.getElementById('kf-specialist').value='';
  document.getElementById('kf-prio').value='';
  document.getElementById('kf-sprint').value='';
  renderKanban();
}
function makeCard(item){
  var isSub=!!item.parent_id;
  var d=document.createElement('div'); d.className='card'+(isSub?' is-sub':''); d.draggable=true;
  d.dataset.id=item.id; d.dataset.tipo=item.tipo||'feature';
  d.addEventListener('dragstart',function(){_dragId=item.id;d.classList.add('dragging');});
  d.addEventListener('dragend',function(){d.classList.remove('dragging');document.querySelectorAll('.card.drag-over-top,.card.drag-over-bot').forEach(function(c){c.classList.remove('drag-over-top','drag-over-bot');});});
  d.addEventListener('dragover',function(e){cardDragOver(e,item.id);});
  d.addEventListener('dragleave',cardDragLeave);
  var cls=TIPO_CLS[item.tipo]||'tb-feature';
  // Controle de propriedade: só dono ou admin pode editar/apagar
  var isOwner=_authUser&&item.owner_id&&item.owner_id===_authUser.id;
  var canEdit=isOwner||isPrivileged();
  var canDel=isOwner||isPrivileged();
  var acts='<div class="card-act">'+(canEdit?'<button title="Editar" data-id="'+item.id+'" onclick="editItemById(this.dataset.id)">✏️</button>':'')+(canDel?'<button style="color:var(--red)" title="Apagar" data-id="'+item.id+'" onclick="delItem(this.dataset.id)">✕</button>':'')+'</div>';
  // Owner badge (mostra quem criou se não for o usuário atual — compara por email)
  var ownerBadge='';
  var _ownerEmail=(item.owner_email||'').toLowerCase();
  var _myEmail=(_authUser&&(_authUser.email||_authUser.mail||'')).toLowerCase();
  if(item.owner_name&&_ownerEmail&&_myEmail&&_ownerEmail!==_myEmail){
    var _ini=''.concat(...(item.owner_name||'?').split(' ').slice(0,2).map(function(w){return w[0]?w[0].toUpperCase():''}));
    ownerBadge='<span class="owner-badge" title="Criado por '+esc(item.owner_name)+'">'+_ini+'</span>';
  }
  // Priority badge
  var prioBadge=item.prioridade?'<span class="prio-badge prio-'+item.prioridade+'">'+(PRIO_LABEL[item.prioridade]||item.prioridade)+'</span>':'';
  // Sprint pill
  var sprintPill=item.sprint?'<span class="sprint-pill">'+esc(item.sprint)+'</span>':'';
  var esfBadge=item.esforco?'<span class="esf-badge">'+esc(item.esforco)+'</span>':'';
  var prazoBadge='';
  if(item.prazo&&item.status!=='concluido'){
    var _today=new Date();_today.setHours(0,0,0,0);
    var _pd=new Date(item.prazo+'T00:00:00');
    var _diff=Math.round((_pd-_today)/(1000*60*60*24));
    var _pcls,_picon;
    if(_diff<0){_pcls='prazo-late';_picon='!!';d.classList.add('overdue');}
    else if(_diff<=3){_pcls='prazo-soon';_picon='~';}
    else{_pcls='prazo-ok';_picon='-';}
    var _pLabel=_diff===0?'Hoje':_diff===1?'Amanha':_diff<0?Math.abs(_diff)+'d atraso':_pd.toLocaleDateString('pt-BR',{day:'2-digit',month:'2-digit'});
    prazoBadge='<span class="prazo-badge '+_pcls+'">'+esc(_pLabel)+'</span>';
  }
  // Subtask count
  var subCount=_items.filter(function(c){return c.parent_id===item.id;}).length;
  var subBadge=subCount?'<span class="sub-count">⤷ '+subCount+'</span>':'';
  // Parent label for subtasks
  var parentLabel='';
  if(isSub){var par=_items.find(function(p){return p.id===item.parent_id;});if(par)parentLabel='<div style="font-size:9px;color:var(--muted2);margin-bottom:4px">⤷ '+esc((par.titulo||'').substring(0,40))+'</div>';}
  var assigneeBadge=item.assignee_name?'<span class="assignee-badge">👤 '+esc(item.assignee_name)+'</span>':'';
  var solicitBadge=item.solicitante_nome?'<span class="solicit-badge" title="Solicitante">📥 '+esc(item.solicitante_nome)+'</span>':'';
  var fonteBadge=item.fonte_nome?'<span class="fonte-badge" title="Fonte da informação">📎 '+esc(item.fonte_nome)+'</span>':'';
  // Updates
  var updates=item.updates||[];
  var updCount=updates.length;
  var updTypes={blocker:'🔴 Bloqueio',progress:'✅ Progresso',note:'💬 Nota',review:'🔁 Revisão'};
  var updClasses={blocker:'upd-blocker',progress:'upd-progress',note:'upd-note',review:'upd-review'};
  var updToggleClass='card-updates-toggle'+(updCount?' has-updates':'');
  var updToggleLabel=updCount?'💬 '+updCount+' update'+(updCount>1?'s':''):'💬 Adicionar update';
  var updEntriesHtml=updates.map(function(u,i){
    var tLabel=updTypes[u.type]||'💬 Nota';
    var tCls=updClasses[u.type]||'upd-note';
    var ts=u.ts?new Date(u.ts).toLocaleDateString('pt-BR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}):'';
    var canDel2=u.author_email===(_authUser&&(_authUser.email||_authUser.mail||''))||isPrivileged();
    return '<div class="card-update-entry '+tCls+'">'+
      '<div class="card-update-meta"><span class="card-update-author">'+esc(u.author||'?')+'</span><span>'+tLabel+'</span><span>'+ts+'</span>'+(canDel2?'<button class="card-update-del" onclick="cardDelUpdate(\''+item.id+'\','+i+')">✕</button>':'')+'</div>'+
      '<div class="card-update-text">'+esc(u.text)+'</div>'+
    '</div>';
  }).join('');
  d.innerHTML=acts+parentLabel+
    '<span class="tipo-badge '+cls+'">'+TIPO_ICON[item.tipo]+' '+(TIPO_LABEL[item.tipo]||item.tipo)+'</span>'+prioBadge+esfBadge+
    '<div class="card-title">'+esc(item.titulo)+'</div>'+
    (item.descricao?'<div class="card-desc">'+esc(item.descricao)+'</div>':'')+
    '<div class="card-foot">'+sprintPill+prazoBadge+assigneeBadge+solicitBadge+fonteBadge+ownerBadge+'<span class="cat-tag">'+esc(item.categoria||'')+'</span>'+subBadge+'<span class="card-date">'+esc(item.created_at||'')+'</span></div>'+
    '<button class="'+updToggleClass+'" data-id="'+item.id+'" onclick="cardToggleUpdates(this)">'+updToggleLabel+'</button>'+
    '<div class="card-updates-wrap" id="card-upd-'+item.id+'">'+
      updEntriesHtml+
      '<div class="card-upd-add">'+
        '<textarea placeholder="O que aconteceu? Por que está parado?..." rows="2" id="card-upd-txt-'+item.id+'"></textarea>'+
        '<div class="card-upd-add-row">'+
          '<select id="card-upd-type-'+item.id+'">'+
            '<option value="note">💬 Nota</option>'+
            '<option value="blocker">🔴 Bloqueio</option>'+
            '<option value="progress">✅ Progresso</option>'+
            '<option value="review">🔁 Revisão</option>'+
          '</select>'+
          '<button onclick="cardAddUpdate(\''+item.id+'\')">＋ Salvar</button>'+
        '</div>'+
      '</div>'+
    '</div>';
  return d;
}
function cardToggleUpdates(btn){
  var id=btn.dataset.id;
  var wrap=document.getElementById('card-upd-'+id);
  var open=wrap.style.display==='none'||!wrap.style.display;
  wrap.style.display=open?'flex':'none';
  if(open){wrap.style.flexDirection='column'; setTimeout(function(){var ta=document.getElementById('card-upd-txt-'+id);if(ta)ta.focus();},50);}
  btn.style.color=open?'var(--cyan)':'';
}

async function cardAddUpdate(itemId){
  var ta=document.getElementById('card-upd-txt-'+itemId);
  var text=(ta?ta.value:'').trim(); if(!text)return;
  var type=document.getElementById('card-upd-type-'+itemId).value;
  var item=_items.find(function(i){return i.id===itemId;}); if(!item)return;
  if(!item.updates)item.updates=[];
  var authorName=_authUser?(_authUser.name||_authUser.displayName||'Eu'):'Eu';
  var authorEmail=_authUser?(_authUser.email||_authUser.mail||''):'';
  item.updates.unshift({id:Date.now().toString(36),text:text,type:type,author:authorName,author_email:authorEmail,ts:new Date().toISOString()});
  ta.value='';
  await api('PUT','/api/items/'+itemId,item);
  renderKanban();
  // reabre o painel após re-render
  var wrap=document.getElementById('card-upd-'+itemId);
  if(wrap){wrap.style.display='flex';wrap.style.flexDirection='column';}
  var tog=document.querySelector('.card-updates-toggle[data-id="'+itemId+'"]');
  if(tog){tog.style.color='var(--cyan)';}
}

async function cardDelUpdate(itemId,idx){
  var item=_items.find(function(i){return i.id===itemId;}); if(!item)return;
  item.updates.splice(idx,1);
  await api('PUT','/api/items/'+itemId,item);
  renderKanban();
  var wrap=document.getElementById('card-upd-'+itemId);
  if(wrap){wrap.style.display='flex';wrap.style.flexDirection='column';}
}

function renderStats(){
  var t=_items.length,c=_items.filter(function(i){return i.status==='concluido';}).length,
      a=_items.filter(function(i){return i.status==='andamento';}).length,
      b=_items.filter(function(i){return i.status==='backlog';}).length,
      p=_items.filter(function(i){return i.status==='parado';}).length,
      r=_items.filter(function(i){return i.status==='revisao';}).length,
      pct=t?Math.round(c/t*100):0;
  document.getElementById('stats').innerHTML=
    mkChip(t,'Total','var(--cyan)')+mkChip(b,'Backlog','var(--muted2)')+mkChip(a,'Em Andamento','var(--amber)')+
    (p?mkChip(p,'Parado','#f97316'):'')+
    (r?mkChip(r,'Em Revisão','#8b5cf6'):'')+
    mkChip(c,'Concluído','var(--green)')+
    '<div class="chip"><div><div class="chip-n" style="color:var(--cyan)">'+pct+'%</div><div class="chip-l">Conclusão</div></div><div class="prog-w"><div class="prog-b" style="width:'+pct+'%"></div></div></div>';
}
function mkChip(v,l,c){return '<div class="chip"><div><div class="chip-n" style="color:'+c+'">'+v+'</div><div class="chip-l">'+l+'</div></div></div>';}

// ── COLUNAS ───────────────────────────────────────────────────────────────────
function applyColFilter(){
  _filterSpecialist=document.getElementById('col-specialist').value;
  document.getElementById('col-clr').style.display=_filterSpecialist?'':'none';
  renderColunas();
}
function clearColFilter(){
  _filterSpecialist='';
  document.getElementById('col-specialist').value='';
  document.getElementById('col-clr').style.display='none';
  renderColunas();
}
function renderColunas(){
  var board=document.getElementById('colboard'); board.innerHTML='';
  var _afPids2=_filterAnalyst?new Set(_filteredProjects(_projects).map(function(p){return p.id;})):null;
  CATS.forEach(function(cat){
    var q2=_search.toLowerCase();
    var catItems=_items.filter(function(i){
      if(i.categoria!==cat)return false;
      if(_afPids2&&!_afPids2.has(i.project_id))return false;
      if(q2&&!(i.titulo||'').toLowerCase().includes(q2)&&!(i.descricao||'').toLowerCase().includes(q2))return false;
      if(_filterSpecialist&&i.assignee_id!==_filterSpecialist)return false;
      return true;
    });
    var color=CAT_COLOR[cat]||'#64748b';
    var col=document.createElement('div'); col.className='colcol';
    col.innerHTML='<div class="colhdr"><div class="colhdr-dot" style="background:'+color+'"></div><span class="colhdr-t">'+cat+'</span><span class="colhdr-n">'+catItems.length+'</span></div><div class="colbody"></div>';
    board.appendChild(col);
    var body=col.querySelector('.colbody');
    if(!catItems.length){body.innerHTML='<div class="colempty">Nenhum item</div>';return;}
    catItems.forEach(function(item){
      var sc=ST_COLOR[item.status]||'#64748b';
      var cls=TIPO_CLS[item.tipo]||'tb-feature';
      var prioBadge=item.prioridade?'<span class="prio-badge prio-'+item.prioridade+'" style="margin-left:4px">'+(PRIO_LABEL[item.prioridade]||item.prioridade)+'</span>':'';
      var sprintPill=item.sprint?'<span class="sprint-pill" style="margin-left:4px">'+esc(item.sprint)+'</span>':'';
      var d=document.createElement('div'); d.className='colcard';
      d.innerHTML='<button data-id="'+item.id+'" onclick="editItemById(this.dataset.id)" style="color:var(--muted)">✏️</button>'+
        '<span class="colcard-tipo '+cls+'">'+TIPO_ICON[item.tipo]+' '+(TIPO_LABEL[item.tipo]||'')+'</span>'+prioBadge+
        '<div class="colcard-t">'+esc(item.titulo)+'</div>'+
        '<div class="colcard-st"><div class="st-dot" style="background:'+sc+'"></div><span style="font-size:10px;color:var(--muted)">'+(ST_LABEL[item.status]||item.status)+'</span>'+sprintPill+'</div>';
      body.appendChild(d);
    });
  });
}

// ── KANBAN DRAG ───────────────────────────────────────────────────────────────
function dOver(e){e.preventDefault();e.currentTarget.classList.add('drag-on');}
function dLeave(e){e.currentTarget.classList.remove('drag-on');}
async function dDrop(e,status){
  e.preventDefault();e.currentTarget.classList.remove('drag-on');
  document.querySelectorAll('.card.drag-over-top,.card.drag-over-bot').forEach(function(c){c.classList.remove('drag-over-top','drag-over-bot');});
  if(!_dragId)return;
  var item=_items.find(function(i){return i.id===_dragId;});
  if(!item){_dragId=null;return;}
  var colItems=_items.filter(function(i){return i.status===status&&i.id!==_dragId;}).sort(function(a,b){return(a.order||0)-(b.order||0);});
  var newOrder=0;
  if(_dragOverCard&&_dragOverCard!==_dragId){
    var targetIdx=colItems.findIndex(function(i){return i.id===_dragOverCard;});
    if(targetIdx>=0){
      var before=_dragOverPos==='top'?targetIdx-1:targetIdx;
      var oa=before>=0?(colItems[before].order||before*10+10):0;
      var ob=before+1<colItems.length?(colItems[before+1].order||(before+2)*10):(oa+20);
      newOrder=Math.round((oa+ob)/2);
    }
  } else {
    newOrder=colItems.length>0?(colItems[colItems.length-1].order||colItems.length*10)+10:10;
  }
  item.status=status;item.order=newOrder;
  await api('PUT','/api/items/'+_dragId,{status:status,order:newOrder});
  _dragOverCard=null;_dragId=null;
  renderKanban();
}
function cardDragOver(e,id){
  e.preventDefault();e.stopPropagation();
  var card=e.currentTarget;
  var mid=card.getBoundingClientRect().top+card.getBoundingClientRect().height/2;
  var pos=e.clientY<mid?'top':'bot';
  document.querySelectorAll('.card.drag-over-top,.card.drag-over-bot').forEach(function(c){c.classList.remove('drag-over-top','drag-over-bot');});
  card.classList.add('drag-over-'+pos);
  _dragOverCard=id;_dragOverPos=pos;
}
function cardDragLeave(e){e.currentTarget.classList.remove('drag-over-top','drag-over-bot');}
function buildParentOptions(excludeId){
  var sel=document.getElementById('f-parent');
  sel.innerHTML='<option value="">— Nenhum (item raiz) —</option>';
  _items.filter(function(i){return i.id!==excludeId&&!i.parent_id;}).forEach(function(i){
    var o=document.createElement('option');o.value=i.id;
    o.textContent=(TIPO_ICON[i.tipo]||'')+'  '+(i.titulo||'').substring(0,60)+' ['+( ST_LABEL[i.status]||i.status)+']';
    sel.appendChild(o);
  });
}
function openItemModal(id){
  document.getElementById('item-id').value='';
  document.getElementById('item-modal-t').textContent='Nova Feature / Melhoria';
  document.getElementById('f-titulo').value=''; document.getElementById('f-desc').value='';
  document.getElementById('f-tipo').value='feature'; document.getElementById('f-status').value='backlog';
  document.getElementById('f-cat').value='UX / Interface';
  document.getElementById('f-prio').value='';
  document.getElementById('f-assignee').innerHTML=buildAssigneeOptions('');
  document.getElementById('f-solicitante').innerHTML=buildContactOptions('');
  document.getElementById('f-fonte').innerHTML=buildContactOptions('');
  document.getElementById('f-sprint').value='';
  document.getElementById('f-esforco').value='';
  document.getElementById('f-prazo').value='';
  buildParentOptions(null);
  if(id){
    var item=_items.find(function(i){return i.id===id;});
    if(item){
      document.getElementById('item-id').value=id;
      document.getElementById('item-modal-t').textContent='Editar Item';
      document.getElementById('f-titulo').value=item.titulo||'';
      document.getElementById('f-desc').value=item.descricao||'';
      document.getElementById('f-tipo').value=item.tipo||'feature';
      document.getElementById('f-status').value=item.status||'backlog';
      document.getElementById('f-cat').value=item.categoria||'UX / Interface';
      document.getElementById('f-prio').value=item.prioridade||'';
      document.getElementById('f-sprint').value=item.sprint||'';
      document.getElementById('f-assignee').innerHTML=buildAssigneeOptions(item.assignee_id||'');
      document.getElementById('f-solicitante').innerHTML=buildContactOptions(item.solicitante_id||'');
      document.getElementById('f-fonte').innerHTML=buildContactOptions(item.fonte_id||'');
      document.getElementById('f-esforco').value=item.esforco||'';
      document.getElementById('f-prazo').value=item.prazo||'';
      buildParentOptions(id);
      document.getElementById('f-parent').value=item.parent_id||'';
    }
  }
  document.getElementById('ov-item').classList.remove('hide');
  setTimeout(function(){document.getElementById('f-titulo').focus();},50);
}
function editItemById(id){openItemModal(id);}
function closeItemModal(){document.getElementById('ov-item').classList.add('hide');}
async function saveItem(){
  var titulo=document.getElementById('f-titulo').value.trim(); if(!titulo)return;
  var parentVal=document.getElementById('f-parent').value;
  var asgId=document.getElementById('f-assignee').value;
  var asgUser=_users.find(function(u){return u.id===asgId;});
  var payload={
    titulo:titulo,
    descricao:document.getElementById('f-desc').value.trim(),
    tipo:document.getElementById('f-tipo').value,
    status:document.getElementById('f-status').value,
    categoria:document.getElementById('f-cat').value,
    prioridade:document.getElementById('f-prio').value||null,
    sprint:document.getElementById('f-sprint').value.trim()||null,
    esforco:document.getElementById('f-esforco').value||null,
    prazo:document.getElementById('f-prazo').value||null,
    assignee_id:asgId||null,assignee_name:asgUser?asgUser.name:'',
    solicitante_id:(function(){var v=document.getElementById('f-solicitante').value;return v||null;})(),
    solicitante_nome:(function(){var v=document.getElementById('f-solicitante').value;var c=_contacts.find(function(x){return x.id===v;});return c?c.nome:'';})(),
    fonte_id:(function(){var v=document.getElementById('f-fonte').value;return v||null;})(),
    fonte_nome:(function(){var v=document.getElementById('f-fonte').value;var c=_contacts.find(function(x){return x.id===v;});return c?c.nome:'';})(),
    parent_id:parentVal||null,
    project_id:_pid
  };
  var eid=document.getElementById('item-id').value;
  if(eid){var upd=await api('PUT','/api/items/'+eid,payload);var idx=_items.findIndex(function(i){return i.id===eid;});if(idx>=0)_items[idx]=upd;}
  else{_items.push(await api('POST','/api/items',payload));}
  closeItemModal(); await loadItems();
}
async function delItem(id){if(!confirm('Apagar?'))return;await api('DELETE','/api/items/'+id);_items=_items.filter(function(i){return i.id!==id;});renderKanban();}
async function seedData(){var d=await api('POST','/api/seed');if(d.count){alert('✅ '+d.count+' itens!');await loadProjects();}else alert('Seed já executado.');}


var _compactKanban=false,_compactCol=false;
var _kanbanHideFields=new Set();

function toggleKanbanHideDD(e){
  e.stopPropagation();
  var dd=document.getElementById('kanban-hide-dd');
  dd.classList.toggle('open');
}
document.addEventListener('click',function(e){
  var dd=document.getElementById('kanban-hide-dd');
  if(dd&&!dd.contains(e.target))dd.classList.remove('open');
});

function applyKanbanHide(field,hide){
  var board=document.getElementById('kanban-board');
  if(hide){_kanbanHideFields.add(field);board.classList.add('hide-'+field);}
  else{_kanbanHideFields.delete(field);board.classList.remove('hide-'+field);}
}

function kanbanHideAll(hide){
  var fields=['kcard-tipo','kcard-prio','kcard-esf','kcard-desc','kcard-sprint','kcard-prazo','kcard-foot','kcard-updates','kcard-owner'];
  var board=document.getElementById('kanban-board');
  fields.forEach(function(f){
    if(hide){_kanbanHideFields.add(f);board.classList.add('hide-'+f);}
    else{_kanbanHideFields.delete(f);board.classList.remove('hide-'+f);}
  });
  // sincroniza checkboxes
  document.querySelectorAll('#kanban-hide-dd input[type=checkbox]').forEach(function(cb){cb.checked=hide;});
}
