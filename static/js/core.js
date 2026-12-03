/* Tracker — Estado, API, sessão, navegação, usuários, filtros e projetos */
// ── STATE ─────────────────────────────────────────────────────────────────────
var _items=[],_projects=[],_mapaCards=[];
var _pid=null,_dragId=null;
var _filterSprint='',_filterPrio='',_search='';
var _dragOverCard=null,_dragOverPos='bot';
var _authUser=null,_users=[],_contacts=[],_filterAnalyst=null,_filterMine=false;
var _filterSpecialist='';

var COLS=['backlog','andamento','parado','revisao','concluido','descartado'];
var CATS=['UX / Interface','Performance','Dados','Integração','Processo','Tecnologia'];
var CAT_COLOR={'UX / Interface':'#22d3ee','Performance':'#f59e0b','Dados':'#8b5cf6','Integração':'#06b6d4','Processo':'#22c55e','Tecnologia':'#f97316'};
var TIPO_ICON={feature:'🔵',melhoria:'🟢',bug:'🔴',refactor:'🟣'};
var TIPO_LABEL={feature:'Feature',melhoria:'Melhoria',bug:'Bug',refactor:'Refactor'};
var TIPO_CLS={feature:'tb-feature',melhoria:'tb-melhoria',bug:'tb-bug',refactor:'tb-refactor'};
var ST_COLOR={backlog:'#475569',andamento:'#f59e0b',parado:'#f97316',revisao:'#8b5cf6',concluido:'#22c55e',descartado:'#ef4444'};
var ST_LABEL={backlog:'Backlog',andamento:'Em andamento',parado:'Parado',revisao:'Em Revisão',concluido:'Concluído',descartado:'Descartado'};
var PRIO_LABEL={'P1':'🔴 P1','P2':'🟡 P2','P3':'🔵 P3'};
var MCOLS=['fontes','etl','cache','validacao','ia','saida'];
var MROWS=['dados'];
var MCOL_LBL={fontes:'Fontes',etl:'ETL / Cálculo',cache:'Base',validacao:'Validação',ia:'Mailing',saida:'Report'};
var MROW_LBL={dados:'Dados'};
var ROW_BG={dados:'r1'};
var MROW_COLOR={dados:'var(--muted2)'};
var BU_LIST=[{v:'',lbl:'— Sem BU —',color:''},{v:'azzas',lbl:'AZZAS',color:'#818cf8'},{v:'shoes',lbl:'Shoes & Bags',color:'#22d3ee'},{v:'hering',lbl:'HERING',color:'#f59e0b'},{v:'flwomen',lbl:'F&L WOMEN',color:'#f472b6'},{v:'flmen',lbl:'F&L MEN',color:'#60a5fa'},{v:'plataforma',lbl:'PLATAFORMA',color:'#94a3b8'}];
var DIV_COLORS=['#22d3ee','#f59e0b','#f97316','#22c55e'];

// ── API ───────────────────────────────────────────────────────────────────────
async function api(method,url,body){
  var opts={method:method,headers:{'Content-Type':'application/json'}};
  if(!['GET','HEAD'].includes(method))opts.headers['X-CSRF-Token']=window.TRACKER_CSRF;
  if(body!==undefined)opts.body=JSON.stringify(body);
  var response=await fetch(url,opts);
  var result=await response.json();
  if(!response.ok){
    if(response.status===401)window.location.href='/auth';
    var message=result.error||('HTTP '+response.status);
    showToast(message);
    throw new Error(message);
  }
  return result;
}
function esc(s){return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');}

// ── AUTH / LOGIN ────────────────────────────────────────────────────────────────
function isAdmin(){return _authUser&&_authUser.role==='admin';}
function isPrivileged(){return _authUser&&(_authUser.role==='admin'||_authUser.role==='lider');}

// ── SESSÃO ──────────────────────────────────────────────────────────
async function checkAuth(){
  try{
    var data=await api('GET','/api/auth/status');
    if(!data.connected){window.location.href='/auth';return;}
    window.TRACKER_CSRF=data.csrf_token;
    _authUser=data.user;
    await loadCurrentUser();
    await loadAll();
  }catch(error){console.error(error);}
}
function showToast(msg){
  var t = document.createElement('div');
  t.textContent = msg;
  t.style.cssText = 'position:fixed;bottom:24px;left:50%;transform:translateX(-50%);' +
    'background:#1e293b;border:1px solid #334155;color:#e2e8f0;padding:10px 20px;' +
    'border-radius:8px;font-size:13px;z-index:9999;box-shadow:0 4px 16px #0008;' +
    'transition:opacity .4s';
  document.body.appendChild(t);
  setTimeout(function(){ t.style.opacity='0'; setTimeout(function(){ t.remove(); }, 400); }, 2800);
}

async function doLogout(){
  await api('POST','/api/auth/logout');
  _authUser=null;_users=[];
  window.location.href='/auth';
}
async function loadCurrentUser(){
  try{var u=await api('GET','/api/me');_authUser=u;await loadUsers();renderUserBadge();applyRoleUI();}catch(e){}
}
async function loadUsers(){
  try{_users=await api('GET','/api/users');}catch(e){_users=[];}
  try{_contacts=await api('GET','/api/contacts');}catch(e){_contacts=[];}
}
function renderUserBadge(){
  if(!_authUser)return;
  var badge=document.getElementById('user-badge');if(!badge)return;
  badge.style.display='flex';
  document.getElementById('user-av').textContent=_authUser.initials||'?';
  document.getElementById('user-nm').textContent=_authUser.name||'Usuário';
  var rb=document.getElementById('user-role-badge');
  var roleLabels={'admin':'Admin','lider':'Líder','membro':'Membro'};
  var roleClasses={'admin':'role-admin','lider':'role-lider','membro':'role-membro'};
  var r=_authUser.role||'membro';
  rb.textContent=roleLabels[r]||'Membro';
  rb.className=roleClasses[r]||'role-membro';
}
function applyRoleUI(){
  var isAdm=isAdmin();
  document.querySelectorAll('[data-admin-only]').forEach(function(el){el.style.display=isAdm?'':'none';});
}
function toggleUserMenu(){var m=document.getElementById('user-menu');if(m)m.classList.toggle('open');}
// ── Nav dropdowns ──────────────────────────────────────────────────────────
function toggleNavDD(id){
  var el=document.getElementById(id);
  if(!el)return;
  var wasOpen=el.classList.contains('open');
  // fecha todos
  document.querySelectorAll('.nav-dd-wrap.open').forEach(function(d){d.classList.remove('open');});
  if(!wasOpen)el.classList.add('open');
}
function closeNavDD(id){var el=document.getElementById(id);if(el)el.classList.remove('open');}
function setViewDD(view,label){
  // Fecha dropdown de views
  closeNavDD('nav-views-dd');
  // Atualiza label do botão
  var lbl=document.getElementById('nav-views-lbl');
  if(lbl)lbl.textContent=label;
  // Marca item ativo no dropdown
  document.querySelectorAll('#nav-views-menu .nav-dd-item').forEach(function(it){
    it.classList.toggle('on', it.textContent.trim()===label.trim());
  });
  // Navega para a view
  var fakeTab=document.getElementById('tab-'+view);
  setView(view, fakeTab);
}
// Fecha dropdowns ao clicar fora
document.addEventListener('click', function(e){
  document.querySelectorAll('.nav-dd-wrap.open').forEach(function(d){
    if(!d.contains(e.target))d.classList.remove('open');
  });
});
document.addEventListener('click',function(e){
  var badge=document.getElementById('user-badge');
  if(badge&&!badge.contains(e.target)){var m=document.getElementById('user-menu');if(m)m.classList.remove('open');}
});
function openUsersModal(){renderUsersList();document.getElementById('ov-users').classList.remove('hide');}
function closeUsersModal(){document.getElementById('ov-users').classList.add('hide');}
function isOnline(u){
  if(!u.last_seen)return false;
  return (Date.now()-new Date(u.last_seen).getTime())<5*60*1000;
}
function renderUsersList(){
  var wrap=document.getElementById('users-list');wrap.innerHTML='';
  var isAdm=isAdmin();
  var rl={'admin':'Admin','lider':'Líder','membro':'Membro'};
  var rc={'admin':'role-admin','lider':'role-lider','membro':'role-membro'};
  var sorted=_users.slice().sort(function(a,b){return isOnline(b)-isOnline(a);});
  // Botão "Ver tudo"
  var btnTudo=document.getElementById('btn-ver-tudo');
  if(btnTudo)btnTudo.style.display=_filterAnalyst?'':'none';
  if(!sorted.length){
    wrap.innerHTML='<div style="color:var(--muted);font-size:13px;text-align:center;padding:20px">Nenhum usuário encontrado</div>';
    return;
  }
  sorted.forEach(function(u){
    var isSelf=_authUser&&u.id===_authUser.id;
    var online=isOnline(u);
    var isFiltered=_filterAnalyst&&_filterAnalyst===(u.email||'').toLowerCase();
    var lastSeenTxt='';
    if(u.last_seen){
      var diff=Math.round((Date.now()-new Date(u.last_seen).getTime())/60000);
      lastSeenTxt=online?'online agora':(diff<60?diff+'min atrás':Math.round(diff/60)+'h atrás');
    }
    var row=document.createElement('div');
    row.className='user-filter-row'+(isFiltered?' active':'');
    var r=u.role||'membro';
    row.innerHTML='<div style="position:relative;flex-shrink:0">'
      +'<div style="width:32px;height:32px;border-radius:50%;background:linear-gradient(135deg,var(--cyan-d),var(--blue));display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:800;color:#fff">'+esc(u.initials||'?')+'</div>'
      +'<span class="'+(online?'online-dot':'offline-dot')+'" style="position:absolute;bottom:1px;right:1px;border:2px solid var(--bg3)"></span>'
      +'</div>'
      +'<div style="flex:1"><div style="font-size:13px;font-weight:700">'+esc(u.name)+(isSelf?' <span style="font-size:9px;color:var(--muted)">(você)</span>':'')+'</div>'
      +'<div style="font-size:11px;color:'+(online?'#22c55e':'var(--muted)')+'">'+esc(u.email||'')+(lastSeenTxt?' · '+lastSeenTxt:'')+'</div></div>'
      +(isAdm&&!isSelf
        ?'<select onclick="event.stopPropagation()" onchange="setUserRole(\''+esc(u.id)+'\',this.value)" style="background:var(--bg2);border:1px solid var(--border2);border-radius:6px;color:var(--text);padding:4px 8px;font-size:11px">'
          +'<option value="admin"'+(u.role==='admin'?' selected':'')+'>Admin</option>'
          +'<option value="lider"'+(u.role==='lider'?' selected':'')+'>Líder</option>'
          +'<option value="membro"'+(u.role==='membro'?' selected':'')+'>Membro</option>'
          +'</select>'
        :'<span class="'+(rc[r]||'role-membro')+'">'+(rl[r]||'Membro')+'</span>')
      +(isFiltered
        ?'<span style="font-size:10px;color:var(--cyan);font-weight:700">● filtrado</span>'
        :'<button class="btn-s" onclick="applyAnalystFilter(\''+esc((u.email||'').toLowerCase())+'\',\''+esc(u.name)+'\');event.stopPropagation()" style="font-size:10px;padding:3px 8px">🔍 Filtrar</button>');
    wrap.appendChild(row);
  });
}
function applySearch(q){
  var s=q.trim().toLowerCase();
  document.querySelectorAll('.card').forEach(function(c){
    var txt=(c.textContent||'').toLowerCase();
    c.style.display=(!s||txt.includes(s))?'':'none';
  });
  var clr=document.getElementById('search-inp');
  if(clr)clr.parentNode.querySelector('.search-clr').style.display=s?'':'none';
}
function clearSearch(){
  var inp=document.getElementById('search-inp');
  if(inp){inp.value='';applySearch('');}
}
function applyAnalystFilter(email, name){
  _filterAnalyst = email;
  var banner=document.getElementById('analyst-filter-banner');
  var nm=document.getElementById('analyst-filter-name');
  if(banner) banner.classList.add('on');
  if(nm) nm.textContent=name;
  closeUsersModal();
  // Refaz a view atual
  var activeView=document.querySelector('.view.on');
  if(activeView){
    var vid=activeView.id.replace('view-','');
    var fakeBtn=document.getElementById('tab-'+vid);
    setView(vid, fakeBtn||activeView);
  }
  showToast('🔍 Filtrando por '+name);
}
function clearAnalystFilter(){
  _filterAnalyst=null;
  var banner=document.getElementById('analyst-filter-banner');
  if(banner) banner.classList.remove('on');
  var btnTudo=document.getElementById('btn-ver-tudo');
  if(btnTudo) btnTudo.style.display='none';
  var activeView=document.querySelector('.view.on');
  if(activeView){
    var vid=activeView.id.replace('view-','');
    var fakeBtn=document.getElementById('tab-'+vid);
    setView(vid, fakeBtn||activeView);
  }
}
function toggleMineFilter(){
  _filterMine = !_filterMine;
  var icon = document.getElementById('proj-mine-icon');
  var toggle = document.getElementById('proj-mine-toggle');
  if(icon) icon.textContent = _filterMine ? '☑' : '☐';
  if(toggle) toggle.style.color = _filterMine ? 'var(--accent)' : 'var(--muted)';
  renderProjDD();
  if(_filterMine) showToast('📁 Exibindo só seus projetos');
  else showToast('📁 Exibindo todos os projetos');
}

function _filteredProjects(projects){
  var list = projects || [];
  if(_filterAnalyst){
    list = list.filter(function(p){
      return (p.owner_email||'').toLowerCase()===_filterAnalyst;
    });
  }
  if(_filterMine && _authUser){
    var myId = _authUser.id;
    var myEmail = (_authUser.email||'').toLowerCase();
    list = list.filter(function(p){
      return p.owner_id === myId || (p.owner_email||'').toLowerCase() === myEmail;
    });
  }
  return list;
}
function _filteredItems(items, projects){
  if(!_filterAnalyst) return items;
  var pids=new Set(_filteredProjects(projects||[]).map(function(p){return p.id;}));
  return (items||[]).filter(function(it){return pids.has(it.project_id);});
}
async function setUserRole(uid,role){
  try{var u=await api('PUT','/api/users/'+uid+'/role',{role:role});var idx=_users.findIndex(function(x){return x.id===uid;});if(idx>=0)_users[idx]=u;renderUsersList();}
  catch(e){alert('Erro: '+e);}
}
function buildAssigneeOptions(selectedId){
  var opts='<option value="">— Sem responsável —</option>';
  _users.forEach(function(u){opts+='<option value="'+esc(u.id)+'"'+(u.id===selectedId?' selected':'')+'>'+esc(u.name)+'</option>';});
  return opts;
}
function buildContactOptions(selectedId){
  var opts='<option value="">— Nenhum —</option>';
  _contacts.forEach(function(c){
    var lbl=c.nome+(c.marca?' ('+c.marca+')':c.bu?' ('+c.bu+')':'');
    opts+='<option value="'+esc(c.id)+'"'+(c.id===selectedId?' selected':'')+'>'+esc(lbl)+'</option>';
  });
  return opts;
}
async function loadAll(){await loadProjects();}
// ── PROJECTS ──────────────────────────────────────────────────────────────────
async function loadProjects(){
  _projects=await api('GET','/api/projects');
  renderProjDD();
  if(_projects.length&&!_pid) switchProj(_projects[0].id);
  else if(!_projects.length) document.getElementById('mapa-sub').textContent='Nenhum projeto — clique em Seed';
}
function renderProjDD(){
  var list=document.getElementById('proj-list'); list.innerHTML='';
  var visProj=_filteredProjects(_projects);
  // Se o projeto atual não está na lista filtrada, troca para o primeiro visível
  var hasFilter = _filterAnalyst || _filterMine;
  if(hasFilter&&visProj.length&&!visProj.find(function(p){return p.id===_pid;})){
    switchProj(visProj[0].id);
  }
  visProj.forEach(function(p){
    var d=document.createElement('div'); d.className='proj-opt'+(_pid===p.id?' active':'');
    d.innerHTML='<div class="proj-dot" style="background:'+p.color+'"></div>'+(p.icon||'')+'  '+esc(p.name);
    d.onclick=function(e){e.stopPropagation();switchProj(p.id);toggleDD();};
    list.appendChild(d);
  });
}
function toggleDD(){document.getElementById('proj-dd').classList.toggle('open');}
document.addEventListener('click',function(e){if(!document.getElementById('proj-pill').contains(e.target))document.getElementById('proj-dd').classList.remove('open');});
function switchProj(pid){
  _pid=pid;
  var p=_projects.find(function(x){return x.id===pid;});
  if(p){document.getElementById('proj-dot').style.background=p.color;document.getElementById('proj-name').textContent=(p.icon||'')+'  '+p.name;document.getElementById('mapa-sub').textContent=p.name;updateProjInfoBar(p);document.getElementById('proj-edit-opt').style.display='';document.getElementById('proj-del-opt').style.display='';}
  renderProjDD();
  _mapaId=null;_mapaDefs=[];_mapaCards=[];
  loadItems();
  if(document.getElementById('view-mapa').classList.contains('on'))loadMapaDefs();
}
async function deleteProj(pid){
  var proj = _projects.find(function(p){ return p.id === pid; });
  var name = proj ? proj.name : pid;
  if(!confirm('Apagar o projeto "' + name + '" e todos os seus itens? Esta ação não pode ser desfeita.')) return;
  try {
    var r = await api('DELETE', '/api/projects/' + pid);
    if(r && r.ok){
      _projects = _projects.filter(function(p){ return p.id !== pid; });
      _pid = null;
      document.getElementById('proj-edit-opt').style.display = 'none';
      document.getElementById('proj-del-opt').style.display  = 'none';
      document.getElementById('proj-name').textContent = 'Nenhum projeto';
      showToast('🗑 Projeto "' + name + '" apagado');
      renderProjDD();
      if(_projects.length) switchProj(_projects[0].id);
    } else {
      showToast('❌ ' + ((r && r.error) || 'Erro ao apagar projeto'));
    }
  } catch(e) {
    showToast('❌ Erro: ' + (e.message || e));
  }
}

function openProjModal(editId){
  closeProjModal();
  document.getElementById('p-id').value=editId||'';
  document.getElementById('proj-modal-t').textContent=editId?'Editar Projeto':'Novo Projeto';
  if(editId){
    var p=_projects.find(function(x){return x.id===editId;});
    if(p){
      document.getElementById('p-name').value=p.name||'';
      document.getElementById('p-color').value=p.color||'#22d3ee';
      document.getElementById('p-icon').value=p.icon||'';
      document.getElementById('p-objetivo').value=p.objetivo||'';
      document.getElementById('p-repo').value=p.repo||'';
      document.getElementById('p-responsavel').value=p.responsavel||'';
    }
  } else {
    document.getElementById('p-name').value='';
    document.getElementById('p-color').value='#22d3ee';
    document.getElementById('p-icon').value='';
    document.getElementById('p-objetivo').value='';
    document.getElementById('p-repo').value='';
    document.getElementById('p-responsavel').value='';
  }
  document.getElementById('ov-proj').classList.remove('hide');
  setTimeout(function(){document.getElementById('p-name').focus();},50);
}
function closeProjModal(){document.getElementById('ov-proj').classList.add('hide');}
async function saveProject(){
  var name=document.getElementById('p-name').value.trim(); if(!name)return;
  var payload={name:name,color:document.getElementById('p-color').value,icon:document.getElementById('p-icon').value||'📁',objetivo:document.getElementById('p-objetivo').value.trim(),repo:document.getElementById('p-repo').value.trim(),responsavel:document.getElementById('p-responsavel').value.trim()};
  var eid=document.getElementById('p-id').value;
  if(eid){
    var upd=await api('PUT','/api/projects/'+eid,payload);
    var idx=_projects.findIndex(function(x){return x.id===eid;});if(idx>=0)_projects[idx]=upd;
    closeProjModal();renderProjDD();switchProj(eid);
  } else {
    var p=await api('POST','/api/projects',payload);
    _projects.push(p);closeProjModal();renderProjDD();switchProj(p.id);
  }
}
function updateProjInfoBar(p){
  var bar=document.getElementById('proj-info-bar');
  if(!p||(!(p.objetivo||'').trim()&&!(p.repo||'').trim()&&!(p.responsavel||'').trim())){bar.classList.add('hide');return;}
  bar.classList.remove('hide');
  var resp=document.getElementById('pib-resp');
  resp.textContent=(p.responsavel||'').trim()?(('👤 '+(p.responsavel||'').trim())):'';
  var obj=document.getElementById('pib-obj');
  var repo=document.getElementById('pib-repo');
  obj.textContent=(p.objetivo||'').trim();
  if((p.repo||'').trim()){
    var href=(p.repo.startsWith('http')?p.repo:'#');
    repo.innerHTML='<a href="'+esc(href)+'" target="_blank" title="'+esc(p.repo)+'">📎 '+esc(p.repo.replace(/^https?:\/\//,'').substring(0,50))+'</a>';
  } else {
    repo.innerHTML='';
  }
}

// ── VIEWS ─────────────────────────────────────────────────────────────────────
function setView(v,btn){
  var labels={mapa:'🗺️ Mapa',kanban:'⬛ Kanban',colunas:'▦ Processos',calendario:'📅 Calendário'};
  var lbl=document.getElementById('nav-views-lbl');
  if(lbl&&labels[v])lbl.textContent=labels[v];
  document.querySelectorAll('#nav-views-menu .nav-dd-item').forEach(function(it){
    it.classList.toggle('on', (it.getAttribute('onclick')||'').indexOf("'"+v+"'")>-1);
  });
  document.querySelectorAll('.view').forEach(function(e){e.classList.remove('on');});
  document.querySelectorAll('.tab').forEach(function(e){e.classList.remove('on');});
  document.getElementById('view-'+v).classList.add('on'); if(btn)btn.classList.add('on');
  if(v==='colunas') renderColunas();
  if(v==='mapa') loadMapaDefs();
  if(v==='kanban'||v==='calendario') loadCalendar();
}

async function logoutUser(){await doLogout();}

var _compactMapa=false;
function toggleCompact(board){
  if(board==='kanban'){
    _compactKanban=!_compactKanban;
    document.getElementById('kanban-board').classList.toggle('compact',_compactKanban);
    document.getElementById('btn-compact-kanban').style.opacity=_compactKanban?'1':'.7';
    document.getElementById('btn-compact-kanban').style.borderColor=_compactKanban?'var(--cyan)':'';
    document.getElementById('btn-compact-kanban').style.color=_compactKanban?'var(--cyan)':'';
  } else if(board==='mapa'){
    _compactMapa=!_compactMapa;
    document.getElementById('mapa-grid').classList.toggle('mapa-compact',_compactMapa);
    var btn=document.getElementById('btn-compact-mapa');
    btn.style.opacity=_compactMapa?'1':'.7';
    btn.style.borderColor=_compactMapa?'var(--cyan)':'';
    btn.style.color=_compactMapa?'var(--cyan)':'';
    btn.textContent=_compactMapa?'⊞ Expandir':'⊟ Compacto';
  } else {
    _compactCol=!_compactCol;
    document.getElementById('colboard').classList.toggle('compact',_compactCol);
    document.getElementById('btn-compact-col').style.opacity=_compactCol?'1':'.7';
    document.getElementById('btn-compact-col').style.borderColor=_compactCol?'var(--cyan)':'';
    document.getElementById('btn-compact-col').style.color=_compactCol?'var(--cyan)':'';
  }
}
