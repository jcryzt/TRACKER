
// ── STATE ─────────────────────────────────────────────────────────────────────
var _items=[],_projects=[],_versions=[],_fcs=[],_mapaCards=[];
var _pid=null,_dragId=null,_verGroups={};
var _filterSprint='',_filterPrio='',_search='';
var _fcSaveTimer=null;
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

// ── SP CONFIG MODAL ──────────────────────────────────────────────────────────
var _workMode='central';
var _spStatus={centralized:true};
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
// Sincroniza label do views-dd quando setView é chamado diretamente
(function(){
  var _origSetView = typeof setView === 'function' ? setView : null;
  // será sobrescrito após o carregamento — patch via hook na função setView original
})();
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
  loadItems();loadVersions();
  if(document.getElementById('view-mapa').classList.contains('on'))loadMapaDefs();
  if(document.getElementById('view-flowchart').classList.contains('on'))loadFlowcharts();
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
  // Sincroniza dropdown de views (telas pequenas)
  (function(){
    var _labels={'mapa':'🗺️ Mapa','kanban':'⬛ Kanban','colunas':'▦ Processos','versoes':'🏷️ Versões',
                 'uml':'🔷 UML','flowchart':'📊 Fluxograma','dash':'📊 Dashboard','contatos':'👤 Contatos','calendario':'📅 Calendário','bases':'📥 Bases','acessos':'🔐 Acessos','peers':'🔄 Peers'};
    var lbl=document.getElementById('nav-views-lbl');
    if(lbl&&_labels[v])lbl.textContent=_labels[v];
    document.querySelectorAll('#nav-views-menu .nav-dd-item').forEach(function(it){
      it.classList.toggle('on', it.getAttribute('onclick')&&it.getAttribute('onclick').indexOf("'"+v+"'")>-1);
    });
  })();
  document.querySelectorAll('.view').forEach(function(e){e.classList.remove('on');});
  document.querySelectorAll('.tab').forEach(function(e){e.classList.remove('on');});
  document.getElementById('view-'+v).classList.add('on'); if(btn)btn.classList.add('on');
  if(v==='colunas') renderColunas();
  if(v==='versoes') renderVersions();
  if(v==='uml'){loadUmlDiagrams();}
  if(v==='flowchart'){loadFlowcharts();buildFcLeg();}
  if(v==='mapa') loadMapaDefs();
  if(v==='kanban') loadCalendar();
  if(v==='dash') renderDash();
  if(v==='acessos') loadAcessos();
  if(v==='contatos') loadUsersAndContacts().then(function(){renderContactsList();renderContactsTab();});
  if(v==='calendario') loadCalendar();
  if(v==='config'){cfgInit();}
  if(v==='pptview'){pvInit();}
  if(v==='rotina'){rotInit();}
}

// ── CONFIG / EXPORTAÇÃO PPT ───────────────────────────────────────────────────
var _cfgInited=false;
function cfgInit(){
  if(_cfgInited)return; _cfgInited=true;
  // populate project dropdown
  var sel=document.getElementById('cfg-proj');
  if(!sel)return;
  (_projects||[]).forEach(function(p){
    var o=document.createElement('option');
    o.value=p.id; o.textContent=p.name||p.nome||p.id;
    sel.appendChild(o);
  });
  // populate sprint dropdown
  cfgPopulateSprints();
  cfgUpdatePreview();
}
function cfgPopulateSprints(){
  var sel=document.getElementById('cfg-sprint'); if(!sel)return;
  var pid=document.getElementById('cfg-proj').value;
  var items=(_items||[]).filter(function(i){return !pid||i.project_id===pid;});
  var sprints=[...new Set(items.map(function(i){return i.sprint||'';}).filter(Boolean))].sort();
  sel.innerHTML='<option value="">— Todos os sprints —</option>';
  sprints.forEach(function(s){
    var o=document.createElement('option'); o.value=s; o.textContent=s; sel.appendChild(o);
  });
}
function cfgUpdatePreview(){
  cfgPopulateSprints();
  var pid=document.getElementById('cfg-proj').value;
  var sprint=document.getElementById('cfg-sprint').value;
  var mode=document.getElementById('cfg-mode').value;
  var slides=[
    {id:'capa',lbl:'🎯 Capa do projeto'},
    {id:'overview',lbl:'📈 Visão geral & métricas'},
    {id:'concluido',lbl:'✅ O que foi concluído'},
    {id:'andamento',lbl:'🔄 Em progresso'},
    {id:'bloqueios',lbl:'🔴 Bloqueios & parados'},
    {id:'mapa',lbl:'🗺️ Mapa de Processos'},
    {id:'backlog',lbl:'📋 Próximos passos'},
    {id:'calendario',lbl:'📅 Calendário de entregas'}
  ];
  var sel=slides.filter(function(s){
    var cb=document.getElementById('cfg-sl-'+s.id); return cb&&cb.checked;
  });
  // update counter
  var cnt=document.getElementById('cfg-slide-count');
  if(cnt)cnt.textContent=sel.length+' slide'+(sel.length===1?'':'s');
  // update preview
  var pre=document.getElementById('cfg-preview');
  if(!pre)return;
  var projNome=pid?((_projects||[]).find(function(p){return p.id===pid;})||{}).nome||pid:'Todos os projetos';
  var items=(_items||[]).filter(function(i){
    if(pid&&i.project_id!==pid)return false;
    if(sprint&&(i.sprint||'')!==sprint)return false;
    return true;
  });
  var done=items.filter(function(i){return i.status==='done';}).length;
  var wip=items.filter(function(i){return i.status==='doing';}).length;
  var blocked=items.filter(function(i){return i.status==='blocked';}).length;
  var html='<div style="font-size:11px;color:var(--muted);margin-bottom:8px">Preview • '+projNome+(sprint?' / '+sprint:'')+(mode==='exec'?' • Executivo':' • Técnico')+'</div>';
  html+='<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px">';
  html+='<span style="background:var(--green);color:#fff;border-radius:6px;padding:3px 9px;font-size:12px">✅ '+done+' concluídos</span>';
  html+='<span style="background:#3b82f6;color:#fff;border-radius:6px;padding:3px 9px;font-size:12px">🔄 '+wip+' em progresso</span>';
  html+='<span style="background:var(--red);color:#fff;border-radius:6px;padding:3px 9px;font-size:12px">🔴 '+blocked+' bloqueios</span>';
  html+='<span style="background:var(--bg3);color:var(--muted);border-radius:6px;padding:3px 9px;font-size:12px">📋 '+items.length+' total</span>';
  html+='</div>';
  html+='<div style="font-size:11px;color:var(--muted);margin-bottom:4px">Ordem dos slides:</div>';
  html+='<div style="display:flex;flex-direction:column;gap:3px">';
  sel.forEach(function(s,i){
    html+='<div style="font-size:12px;color:var(--text);padding:4px 8px;background:var(--bg3);border-radius:6px">'+
      '<span style="color:var(--muted);margin-right:6px">'+(i+1)+'.</span>'+s.lbl+'</div>';
  });
  html+='</div>';
  pre.innerHTML=html;
  var btn=document.getElementById('cfg-gen-btn');
  if(btn)btn.disabled=sel.length===0;
}
function cfgGeneratePPT(){
  var pid=document.getElementById('cfg-proj').value;
  var sprint=document.getElementById('cfg-sprint').value;
  var mode=document.getElementById('cfg-mode').value;
  var team=document.getElementById('cfg-team-name').value||'';
  var slides=['capa','overview','concluido','andamento','bloqueios','mapa','backlog','calendario'].filter(function(s){
    var cb=document.getElementById('cfg-sl-'+s); return cb&&cb.checked;
  });
  _pptCall({project_id:pid||null,sprint:sprint||null,mode:mode,team_name:team,slides:slides},
    document.getElementById('cfg-gen-btn'));
}

// ── PPT VIEW (aba Apresentação) ───────────────────────────────────────────────
window._pvInited=false;
window._pvSlides=[
  {id:'capa',      emoji:'🎯', title:'Capa',           desc:'Título do projeto, equipe e data',             on:true,  opts:{}},
  {id:'dashboard', emoji:'📊', title:'Dashboard',      desc:'Visão executiva: % conclusão, KPIs e progresso por sprint', on:true, opts:{}},
  {id:'overview',  emoji:'📈', title:'Visão Geral',    desc:'Métricas: total, concluídos, progresso, bloqueios', on:true, opts:{show_chart:true}},
  {id:'concluido', emoji:'✅', title:'Concluídos',     desc:'Lista de itens finalizados',                   on:true,  opts:{limit:5,incl_revisao:false}},
  {id:'andamento', emoji:'🔄', title:'Em Progresso',   desc:'Itens em andamento com responsável',           on:true,  opts:{limit:5,incl_revisao:true}},
  {id:'bloqueios', emoji:'🗑️', title:'Descartados',    desc:'Itens descartados com motivo',                 on:true,  opts:{limit:4}},
  {id:'mapa',      emoji:'🗺️', title:'Mapa de Processos', desc:'Pipeline: Fontes → ETL → Validação → Report', on:false, opts:{}},
  {id:'backlog',   emoji:'📋', title:'Próximos Passos',desc:'Itens a fazer no próximo ciclo',               on:true,  opts:{limit:5}},
  {id:'calendario',emoji:'📅', title:'Calendário',     desc:'Prazos futuros dos próximos 2 meses',          on:false, opts:{limit:8}},
  {id:'final',     emoji:'🙌', title:'Encerramento',   desc:'Slide de agradecimento',                       on:true,  opts:{}},
];

window._pvAllItems=[];
window._pvAllMapa=[];
window.pvInit=async function pvInit(){
  if(!_pvInited){
    _pvInited=true;
    // Projetos
    var sel=document.getElementById('pv-proj');
    (_projects||[]).forEach(function(p){
      var o=document.createElement('option'); o.value=p.id; o.textContent=p.name||p.nome||p.id; sel.appendChild(o);
    });
    if(_pid)sel.value=_pid;
    pvBuildGrid();
  }
  // Sempre recarrega dados ao entrar na aba
  try{
    [_pvAllItems,_pvAllMapa]=await Promise.all([
      api('GET','/api/items'),
      api('GET','/api/mapa'),
    ]);
  }catch(e){console.warn('pvInit load err',e);}
  pvRefresh();
}

function _pvOptHtml(s){
  var o=s.opts||{};
  var h='<div class="psc-opts" onclick="event.stopPropagation()">';
  if(['concluido','andamento','bloqueios','backlog'].includes(s.id)){
    var lim=o.limit||5;
    h+='<div class="psc-opt-row"><label>Máx por pág</label><select onchange="pvSaveOpt(\''+s.id+'\',\'limit\',+this.value)">';
    [4,5,8,10,99].forEach(function(v){h+='<option value="'+v+'"'+(lim===v?' selected':'')+'>'+(v===99?'Todos':v)+'</option>';});
    h+='</select></div>';
  }
  if(['concluido','andamento','bloqueios','backlog'].includes(s.id)){
    h+='<div class="psc-opt-row"><label>Mostrar descrição</label><input type="checkbox" onchange="pvSaveOpt(\''+s.id+'\',\'show_desc\',this.checked)"'+(o.show_desc?' checked':'')+'></div>';
  }
  if(['concluido','andamento'].includes(s.id)){
    h+='<div class="psc-opt-row"><label>Incluir revisão</label><input type="checkbox" onchange="pvSaveOpt(\''+s.id+'\',\'incl_revisao\',this.checked)"'+(o.incl_revisao?' checked':'')+'></div>';
  }
  if(s.id==='overview'){
    h+='<div class="psc-opt-row"><label>Mostrar gráfico</label><input type="checkbox" onchange="pvSaveOpt(\''+s.id+'\',\'show_chart\',this.checked)"'+(o.show_chart!==false?' checked':'')+'></div>';
  }
  h+='</div>';
  return h;
}
window.pvSaveOpt=function pvSaveOpt(sid,key,val){
  var s=_pvSlides.find(function(x){return x.id===sid;});
  if(s){if(!s.opts)s.opts={};s.opts[key]=val;}
  pvRefresh();
}
window.pvBuildGrid=function pvBuildGrid(){
  var grid=document.getElementById('pv-slides-grid'); if(!grid)return;
  grid.innerHTML='';
  _pvSlides.forEach(function(s,idx){
    var d=document.createElement('div');
    d.className='ppt-slide-card'+(s.on?' on':'');
    d.draggable=true;
    d.dataset.idx=idx;
    d.innerHTML=
      '<div class="psc-check">'+(s.on?'✓':'')+'</div>'+
      '<span class="psc-emoji">'+s.emoji+'</span>'+
      '<div class="psc-title">'+s.title+'</div>'+
      '<div class="psc-desc">'+s.desc+'</div>'+
      '<span class="psc-count" id="psc-cnt-'+s.id+'">—</span>'+
      _pvOptHtml(s);
    d.onclick=function(){pvToggle(idx);};
    // drag
    d.addEventListener('dragstart',function(e){e.dataTransfer.setData('text/plain',idx);d.style.opacity='.4';});
    d.addEventListener('dragend',function(){d.style.opacity='';});
    d.addEventListener('dragover',function(e){e.preventDefault();d.style.border='2px solid #818cf8';});
    d.addEventListener('dragleave',function(){d.style.border='';});
    d.addEventListener('drop',function(e){
      e.preventDefault(); d.style.border='';
      var from=parseInt(e.dataTransfer.getData('text/plain'));
      var to=idx;
      if(from===to)return;
      var moved=_pvSlides.splice(from,1)[0];
      _pvSlides.splice(to,0,moved);
      pvBuildGrid(); pvRefresh();
    });
    grid.appendChild(d);
  });
}

window.pvToggle=function pvToggle(idx){
  _pvSlides[idx].on=!_pvSlides[idx].on;
  var cards=document.querySelectorAll('.ppt-slide-card');
  var card=cards[idx];
  card.classList.toggle('on',_pvSlides[idx].on);
  card.querySelector('.psc-check').textContent=_pvSlides[idx].on?'✓':'';
  pvRefresh();
}


window.pvRefresh=function pvRefresh(){
  var pid=document.getElementById('pv-proj').value;
  var sprint=(document.getElementById('pv-sprint')||{}).value||'';
  // atualiza sprints
  var ssel=document.getElementById('pv-sprint');
  var curSprint=ssel.value;
  var sitems=(_pvAllItems||[]).filter(function(i){return !pid||i.project_id===pid;});
  var sprints=[...new Set(sitems.map(function(i){return i.sprint||'';}).filter(Boolean))].sort();
  ssel.innerHTML='<option value="">— Todos —</option>';
  sprints.forEach(function(s){var o=document.createElement('option');o.value=s;o.textContent=s;ssel.appendChild(o);});
  if(curSprint)ssel.value=curSprint;
  sprint=ssel.value;
  // filtra itens
  var items=(_pvAllItems||[]).filter(function(i){
    if(pid&&i.project_id!==pid)return false;
    if(sprint&&(i.sprint||'')!==sprint)return false;
    return true;
  });
  // lê opts por slide para calcular contagens com incl_revisao
  var sOpts={}; _pvSlides.forEach(function(s){sOpts[s.id]=s.opts||{};});
  var doneFilter=['done','concluido','concluído']; if(sOpts.concluido&&sOpts.concluido.incl_revisao)doneFilter.push('revisao','revisão');
  var doingFilter=['doing','andamento']; if(sOpts.andamento&&sOpts.andamento.incl_revisao)doingFilter.push('revisao','revisão');
  var done=items.filter(function(i){return doneFilter.includes(i.status);});
  var doing=items.filter(function(i){return doingFilter.includes(i.status);});
  var discarded=items.filter(function(i){return ['descartado','discarded'].includes(i.status);});
  var backlog=items.filter(function(i){return !i.status||['todo','backlog'].includes(i.status);});
  var mapa=(_pvAllMapa||[]).filter(function(c){return !pid||c.project_id===pid;});
  // contagens por slide
  var counts={
    capa:'1 slide', dashboard:items.length+' itens', overview:items.length+' itens',
    concluido:done.length+' itens', andamento:doing.length+' itens',
    bloqueios:discarded.length+' itens', mapa:mapa.length+' cards',
    backlog:backlog.length+' itens', calendario:items.filter(function(i){return i.prazo&&!['done','concluido','concluído','descartado'].includes(i.status);}).length+' prazos',
    final:'1 slide'
  };
  _pvSlides.forEach(function(s){
    var el=document.getElementById('psc-cnt-'+s.id);
    if(el)el.textContent=counts[s.id]||'—';
  });
  // stats
  var statsEl=document.getElementById('pv-stats');
  if(statsEl){
    var selectedN=_pvSlides.filter(function(s){return s.on;}).length;
    statsEl.innerHTML=
      '<div><b style="color:var(--text)">'+selectedN+'</b> slides selecionados</div>'+
      '<div><b style="color:var(--green)">'+done.length+'</b> concluídos</div>'+
      '<div><b style="color:var(--cyan)">'+doing.length+'</b> em progresso</div>'+
      '<div><b style="color:#FBBF24">'+discarded.length+'</b> descartados</div>'+
      '<div><b style="color:var(--text)">'+items.length+'</b> total</div>';
  }
  // botão
  var btn=document.getElementById('pv-gen-btn');
  if(btn)btn.disabled=_pvSlides.filter(function(s){return s.on;}).length===0;
}

window.pvGenerate=function pvGenerate(){
  var pid=document.getElementById('pv-proj').value;
  var sprint=(document.getElementById('pv-sprint')||{}).value||'';
  var team=(document.getElementById('pv-team')||{}).value||'';
  var slides=_pvSlides.filter(function(s){return s.on;}).map(function(s){return s.id;});
  var slide_opts={};
  _pvSlides.forEach(function(s){if(Object.keys(s.opts||{}).length)slide_opts[s.id]=s.opts;});
  _pptCall({project_id:pid||null,sprint:sprint||null,team_name:team,slides:slides,slide_opts:slide_opts},
    document.getElementById('pv-gen-btn'));
}

// ── PPT MODAL ────────────────────────────────────────────────────────────────
var _pptInited=false;
function openPptModal(){
  document.getElementById('ov-ppt').classList.remove('hide');
  if(!_pptInited){
    _pptInited=true;
    var sel=document.getElementById('ppt-proj');
    (_projects||[]).forEach(function(p){
      var o=document.createElement('option'); o.value=p.id; o.textContent=p.name||p.nome||p.id; sel.appendChild(o);
    });
    // pre-select current project
    if(_pid){sel.value=_pid;}
  }
  pptPopulateSprints();
  pptUpdatePreview();
}
function pptPopulateSprints(){
  var sel=document.getElementById('ppt-sprint'); if(!sel)return;
  var pid=document.getElementById('ppt-proj').value;
  var items=(_items||[]).filter(function(i){return !pid||i.project_id===pid;});
  var sprints=[...new Set(items.map(function(i){return i.sprint||'';}).filter(Boolean))].sort();
  sel.innerHTML='<option value="">— Todos —</option>';
  sprints.forEach(function(s){var o=document.createElement('option');o.value=s;o.textContent=s;sel.appendChild(o);});
}
function pptUpdatePreview(){
  pptPopulateSprints();
  var pid=document.getElementById('ppt-proj').value;
  var sprint=document.getElementById('ppt-sprint').value;
  var slideIds=['capa','overview','concluido','andamento','bloqueios','mapa','backlog','calendario'];
  var count=slideIds.filter(function(s){var cb=document.getElementById('ppt-sl-'+s);return cb&&cb.checked;}).length;
  var cnt=document.getElementById('ppt-slide-count'); if(cnt)cnt.textContent='('+count+')';
  var pre=document.getElementById('ppt-preview'); if(!pre)return;
  var items=(_items||[]).filter(function(i){
    if(pid&&i.project_id!==pid)return false;
    if(sprint&&(i.sprint||'')!==sprint)return false;
    return true;
  });
  var done=items.filter(function(i){return i.status==='done';}).length;
  var wip=items.filter(function(i){return i.status==='doing';}).length;
  var blocked=items.filter(function(i){return i.status==='blocked';}).length;
  pre.innerHTML='<div style="display:flex;gap:6px;flex-wrap:wrap">'
    +'<span style="background:var(--green);color:#fff;border-radius:5px;padding:2px 8px">✅ '+done+'</span>'
    +'<span style="background:#3b82f6;color:#fff;border-radius:5px;padding:2px 8px">🔄 '+wip+'</span>'
    +'<span style="background:var(--red);color:#fff;border-radius:5px;padding:2px 8px">🔴 '+blocked+'</span>'
    +'<span style="background:var(--bg2);color:var(--muted);border-radius:5px;padding:2px 8px">📋 '+items.length+' total</span>'
    +'</div>';
  var btn=document.getElementById('ppt-gen-btn'); if(btn)btn.disabled=count===0;
}
function pptGenerate(){
  var pid=document.getElementById('ppt-proj').value;
  var sprint=document.getElementById('ppt-sprint').value;
  var modeEl=document.querySelector('input[name="ppt-mode"]:checked');
  var mode=modeEl?modeEl.value:'exec';
  var team=(document.getElementById('ppt-team')||{}).value||'';
  var slides=['capa','overview','concluido','andamento','bloqueios','mapa','backlog','calendario']
    .filter(function(s){var cb=document.getElementById('ppt-sl-'+s);return cb&&cb.checked;});
  _pptCall({project_id:pid||null,sprint:sprint||null,mode:mode,team_name:team,slides:slides},
    document.getElementById('ppt-gen-btn'));
}
function _pptCall(payload, btn){
  btn.disabled=true; btn.textContent='⏳ Gerando...';
  api('POST','/api/export/ppt',payload).then(function(res){
    if(res&&res.url){
      var a=document.createElement('a');a.href=res.url;a.download=res.filename||'apresentacao.pptx';
      document.body.appendChild(a);a.click();a.remove();
      btn.textContent='✅ Download iniciado!';
      setTimeout(function(){btn.disabled=false;btn.textContent='⬇ Gerar Apresentação (.pptx)';},3000);
    } else {
      var msg=res&&res.error?res.error:'Erro desconhecido';
      showToast('❌ '+msg);
      btn.disabled=false; btn.textContent='⬇ Gerar Apresentação (.pptx)';
    }
  }).catch(function(e){
    showToast('❌ Erro: '+(e&&e.message?e.message:e));
    btn.disabled=false; btn.textContent='⬇ Gerar Apresentação (.pptx)';
  });
}

// ── ACESSOS (Project Permissions) ────────────────────────────────────────────
var _allPerms = {};
var _permProjects = [];

async function loadAcessos(){
  try{
    var [projs, perms] = await Promise.all([
      api('GET', '/api/projects'),
      api('GET', '/api/project-permissions')
    ]);
    _permProjects = projs || [];
    _allPerms = perms || {};
    renderAcessos();
  } catch(e){ console.error('loadAcessos', e); }
}

function renderAcessos(){
  var wrap = document.getElementById('acessos-list');
  if(!wrap) return;
  if(!_permProjects.length){ wrap.innerHTML='<div style="color:var(--muted);font-size:13px">Nenhum projeto encontrado.</div>'; return; }
  var myEmail = (_authUser && _authUser.email || '').toLowerCase();
  var myRole  = (_authUser && _authUser.role  || 'membro');
  var isAdmin = myRole === 'admin' || myRole === 'lider';
  wrap.innerHTML = _permProjects.map(function(proj){
    var pp    = _allPerms[proj.id] || {owners:[], allowed:[]};
    var owners  = pp.owners  || [];
    var allowed = pp.allowed || [];
    // auto include owner_email from project if not in config
    if(proj.owner_email && !owners.map(function(e){return e.toLowerCase();}).includes(proj.owner_email.toLowerCase())){
      owners = owners.concat([proj.owner_email]);
    }
    var isOwner = isAdmin || owners.map(function(e){return e.toLowerCase();}).includes(myEmail);
    var ownerChips = owners.map(function(em){
      var rmBtn = isAdmin ? '<button class="rm" onclick="removePermUser(&quot;'+proj.id+'&quot;,&quot;'+em+'&quot;)">✕</button>' : '';
      return '<span class="perm-chip">👑 '+em+rmBtn+'</span>';
    }).join('') || '<span style="color:var(--muted);font-size:12px">—</span>';
    var allowedChips = allowed.map(function(em){
      var rmBtn = isOwner ? '<button class="rm" onclick="removePermUser(&quot;'+proj.id+'&quot;,&quot;'+em+'&quot;)">✕</button>' : '';
      return '<span class="perm-chip">✅ '+em+rmBtn+'</span>';
    }).join('') || '<span style="color:var(--muted);font-size:12px">—</span>';
    var addRow = '';
    if(isOwner){
      var userOpts = (_users||[]).map(function(u){
        return '<option value="'+(u.email||'')+'">'+(u.name||u.email||u.id)+'</option>';
      }).join('');
      addRow = '<div class="perm-add-row">'
        + '<select id="perm-sel-type-'+proj.id+'"><option value="allowed">Autorizado</option><option value="owners">Dono</option></select>'
        + '<select id="perm-sel-user-'+proj.id+'"><option value="">— selecionar usuário —</option>'+userOpts+'</select>'
        + '<input type="email" id="perm-inp-'+proj.id+'" placeholder="ou digitar email">'
        + '<button onclick="addPermUser(&quot;'+proj.id+'&quot;)">+ Adicionar</button>'
        + '</div>';
    }
    return '<div class="perm-card">'
      + '<div class="perm-card-hdr"><div class="perm-card-title">📁 '+escHtml(proj.name||proj.id)+'</div>'
      + '<div style="font-size:11px;color:var(--muted)">'+proj.id.slice(0,8)+'…</div></div>'
      + '<div class="perm-section"><div class="perm-section-lbl">👑 Donos</div><div>'+ownerChips+'</div></div>'
      + '<div class="perm-section"><div class="perm-section-lbl">✅ Autorizados</div><div>'+allowedChips+'</div></div>'
      + addRow
      + '</div>';
  }).join('');
}

async function addPermUser(pid){
  var selType = document.getElementById('perm-sel-type-'+pid);
  var selUser = document.getElementById('perm-sel-user-'+pid);
  var inp     = document.getElementById('perm-inp-'+pid);
  var email   = (inp && inp.value.trim()) || (selUser && selUser.value) || '';
  var type    = (selType && selType.value) || 'allowed';
  if(!email){ showToast('⚠️ Selecione ou digite um email'); return; }
  try{
    var r = await api('POST','/api/project-permissions/'+pid+'/add',{email:email, type:type});
    if(r && r.ok){
      _allPerms[pid] = r.perms;
      if(inp) inp.value = '';
      renderAcessos();
      showToast('✅ Acesso adicionado');
    } else { showToast('⚠️ '+(r&&r.error||'Erro')); }
  } catch(e){ showToast('⚠️ Erro: '+e.message); }
}

async function removePermUser(pid, email){
  if(!confirm('Remover acesso de '+email+'?')) return;
  try{
    var r = await api('POST','/api/project-permissions/'+pid+'/remove',{email:email});
    if(r && r.ok){
      _allPerms[pid] = r.perms;
      renderAcessos();
      showToast('🗑️ Acesso removido');
    } else { showToast('⚠️ '+(r&&r.error||'Erro')); }
  } catch(e){ showToast('⚠️ Erro: '+e.message); }
}

function escHtml(s){ return (s||'').replace(/[&<>"']/g,function(c){return({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]);}); }



// ── PEERS (Seeds de Colegas) ─────────────────────────────────────────────────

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
async function loadVersions(){if(!_pid)return;_versions=await api('GET','/api/versions?project='+_pid);renderVersions();}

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
  if(document.getElementById('view-dash').classList.contains('on')) renderDash();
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

// ── VERSÕES ───────────────────────────────────────────────────────────────────
function parseVer(str){
  if(!str)return{major:'?',minor:0};
  var m=str.match(/^(V?\d+)[\.\-](\d+)/i);
  if(m)return{major:m[1].toUpperCase(),minor:parseInt(m[2],10)};
  var m2=str.match(/^(V?\d+)$/i);
  if(m2)return{major:m2[1].toUpperCase(),minor:0};
  return{major:str,minor:0};
}
function renderVersions(){
  var list=document.getElementById('ver-list'); list.innerHTML='';
  var groups={},order=[];
  _versions.forEach(function(v){
    var p=parseVer(v.version);
    if(!groups[p.major]){groups[p.major]=[];order.push(p.major);}
    groups[p.major].push({v:v,minor:p.minor});
  });
  if(!order.length){
    list.innerHTML='<div style="text-align:center;padding:48px;color:var(--muted);font-size:13px">Nenhuma versão.<br><br><button class="btn-ver" onclick="openVerModal()">+ Criar primeira versão</button></div>';
    return;
  }
  order.forEach(function(major){
    var entries=groups[major].sort(function(a,b){return a.minor-b.minor;});
    var isOpen=_verGroups[major]!==false;
    var hasCur=entries.some(function(e){return e.v.status==='current';});
    var hasSta=entries.some(function(e){return e.v.status==='stable';});
    var gc=hasCur?'var(--cyan)':hasSta?'var(--green)':'var(--muted2)';
    var sbadge=hasCur?'<span style="font-size:9px;font-weight:800;padding:2px 7px;border-radius:4px;background:rgba(34,211,238,.15);color:var(--cyan)">CURRENT</span>':hasSta?'<span style="font-size:9px;font-weight:800;padding:2px 7px;border-radius:4px;background:rgba(34,197,94,.15);color:var(--green)">STABLE</span>':'';
    var hdr=document.createElement('div'); hdr.className='ver-grp-hdr';
    hdr.innerHTML='<div class="ver-grp-circle" style="border-color:'+gc+';color:'+gc+';background:rgba(34,211,238,.06)">'+major.replace('V','')+'</div>'+
      '<div><div style="font-size:13px;font-weight:800;display:flex;align-items:center;gap:7px">'+major+' '+sbadge+'</div><div style="font-size:10px;color:var(--muted);margin-top:2px">'+entries.length+(entries.length!==1?' versões':' versão')+'</div></div>'+
      '<div class="ver-grp-arrow" style="transform:rotate('+(isOpen?'0':'180')+'deg)">▾</div>';
    (function(m){hdr.onclick=function(){_verGroups[m]=!isOpen;renderVersions();};})(major);
    list.appendChild(hdr);
    if(!isOpen)return;
    var row=document.createElement('div'); row.className='ver-row';
    entries.forEach(function(e){
      var v=e.v,cls='is-'+(v.status||'deprecated');
      var bc={'current':'vb-current','stable':'vb-stable','deprecated':'vb-deprecated'}[v.status]||'vb-deprecated';
      var short=e.minor||v.version;
      var changes=(v.changes||[]).slice(0,4).map(function(c){return '<li>'+esc(c)+'</li>';}).join('');
      var node=document.createElement('div'); node.className='ver-node '+cls;
      var actBtns='<button class="ver-del" data-id="'+v.id+'" onclick="delVersion(this.dataset.id)" title="Apagar">✕</button>'+
        '<button class="ver-del" style="right:28px;background:rgba(34,211,238,.15);color:var(--cyan)" data-id="'+v.id+'" onclick="editVersion(this.dataset.id)" title="Editar">✎</button>';
      node.innerHTML='<div class="ver-dot-w"><div class="ver-dot">'+esc(String(short))+'</div></div>'+
        '<div class="ver-card">'+actBtns+
        '<div style="font-size:13px;font-weight:900;color:var(--text);margin-bottom:2px">'+esc(v.version)+'</div>'+
        '<div style="font-size:11px;color:var(--muted);margin-bottom:4px">'+esc(v.name||'')+'</div>'+
        '<div style="font-size:10px;color:var(--muted2);margin-bottom:6px">'+esc(v.date||v.created_at||'')+'</div>'+
        '<span class="ver-badge '+bc+'">'+esc(v.status||'')+'</span>'+
        '<ul class="ver-changes">'+changes+'</ul></div>';
      row.appendChild(node);
    });
    var addN=document.createElement('div'); addN.className='ver-add';
    addN.innerHTML='<div class="ver-add-btn" onclick="openVerModal()">+</div><span style="font-size:11px;color:var(--muted)">Nova</span>';
    row.appendChild(addN);
    list.appendChild(row);
  });
}
var _editVerId = null;
function openVerModal(vObj){
  _editVerId = vObj ? vObj.id : null;
  document.getElementById('v-num').value    = vObj ? (vObj.version||'') : '';
  document.getElementById('v-name').value   = vObj ? (vObj.name||'') : '';
  document.getElementById('v-date').value   = vObj ? (vObj.date||'') : '';
  document.getElementById('v-status').value = vObj ? (vObj.status||'current') : 'current';
  document.getElementById('v-changes').value= vObj ? (vObj.changes||[]).join('\n') : '';
  // Atualiza título do modal
  var h2 = document.querySelector('#ov-ver .modal h2');
  if(h2) h2.textContent = _editVerId ? '✏️ Editar Versão' : '🏷️ Nova Versão';
  document.getElementById('ov-ver').classList.remove('hide');
  setTimeout(function(){document.getElementById('v-num').focus();},50);
}
function closeVerModal(){document.getElementById('ov-ver').classList.add('hide'); _editVerId=null;}
async function saveVersion(){
  var num=document.getElementById('v-num').value.trim(); if(!num)return;
  var changes=document.getElementById('v-changes').value.split('\n').map(function(s){return s.trim();}).filter(Boolean);
  var payload={version:num,name:document.getElementById('v-name').value.trim(),date:document.getElementById('v-date').value.trim(),status:document.getElementById('v-status').value,changes:changes,project_id:_pid};
  if(_editVerId){
    var updated=await api('PUT','/api/versions/'+_editVerId, payload);
    _versions=_versions.map(function(v){return v.id===_editVerId?updated:v;});
  } else {
    var v=await api('POST','/api/versions',payload);
    _versions.push(v);
  }
  closeVerModal(); renderVersions();
}
function editVersion(id){
  var v=_versions.find(function(v){return v.id===id;});
  if(v) openVerModal(v);
}
async function delVersion(id){
  if(!confirm('Apagar esta versão?'))return;
  await api('DELETE','/api/versions/'+id);
  _versions=_versions.filter(function(v){return v.id!==id;}); renderVersions();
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

// ── GIT ───────────────────────────────────────────────────────────────────────
var _uml={id:null,name:'',nodes:[],edges:[],lanes:['Sistema']};
var _umls=[];
var _utool='select',_usel=null,_uselType=null,_uconnFrom=null,_udrag=null,_uSaveTimer=null;
var UNS='http://www.w3.org/2000/svg';
// Dimensões por tipo de nó
var UW={start:28,end:28,action:150,decision:110,fork:130,note:150};
var UH={start:28,end:28,action:46,decision:66,fork:14,note:80};
// Cores
var UFILL={start:'#312e81',end:'#1e1b4b',action:'#1a2535',decision:'#1f2a1a',fork:'#1e293b',note:'#2a2000'};
var USTROKE={start:'#818cf8',end:'#818cf8',action:'#818cf8',decision:'#818cf8',fork:'#818cf8',note:'#fbbf24'};
var ULABEL={start:'',end:'',action:'Ação',decision:'[condição]',fork:'',note:'Nota...'};

function uSvgEl(tag,attrs,txt){var e=document.createElementNS(UNS,tag);for(var k in attrs)e.setAttribute(k,attrs[k]);if(txt!==undefined)e.textContent=txt;return e;}
function uSvgPt(ev){var svg=document.getElementById('uml-svg'),r=svg.getBoundingClientRect();return{x:ev.clientX-r.left,y:ev.clientY-r.top};}

function uConnPt(node,tx,ty){
  var cx=node.x+UW[node.type]/2, cy=node.y+UH[node.type]/2;
  var dx=tx-cx, dy=ty-cy;
  if(node.type==='start'||node.type==='end'){var r=UW[node.type]/2;var ang=Math.atan2(dy,dx);return{x:cx+r*Math.cos(ang),y:cy+r*Math.sin(ang)};}
  if(node.type==='fork'){if(Math.abs(dx)>Math.abs(dy))return{x:dx>0?node.x+UW[node.type]:node.x,y:cy};return{x:cx,y:dy>0?node.y+UH[node.type]:node.y};}
  if(node.type==='decision'){var hw=UW[node.type]/2,hh=UH[node.type]/2;if(Math.abs(dx)<.01&&Math.abs(dy)<.01)return{x:cx,y:cy};if(Math.abs(dx)*hh>Math.abs(dy)*hw){var s=dx>0?1:-1;return{x:cx+s*hw,y:cy+dy*hw/Math.abs(dx)};}else{var s2=dy>0?1:-1;return{x:cx+dx*hh/Math.abs(dy),y:cy+s2*hh};}}
  var hw2=UW[node.type]/2,hh2=UH[node.type]/2,t=Math.min(hw2/Math.abs(dx||.001),hh2/Math.abs(dy||.001));return{x:cx+dx*t,y:cy+dy*t};
}

function uMkNodeShape(node){
  var x=node.x,y=node.y,w=UW[node.type],h=UH[node.type],fill=UFILL[node.type],stroke=USTROKE[node.type];
  if(node.type==='start'){var g=document.createElementNS(UNS,'g');g.appendChild(uSvgEl('circle',{cx:x+w/2,cy:y+h/2,r:w/2,fill:'#818cf8'}));return g;}
  if(node.type==='end'){var g=document.createElementNS(UNS,'g');g.appendChild(uSvgEl('circle',{cx:x+w/2,cy:y+h/2,r:w/2,fill:'none',stroke:'#818cf8','stroke-width':2}));g.appendChild(uSvgEl('circle',{cx:x+w/2,cy:y+h/2,r:w/2-5,fill:'#818cf8'}));return g;}
  if(node.type==='action')return uSvgEl('rect',{x:x,y:y,width:w,height:h,rx:8,fill:fill,stroke:stroke,'stroke-width':1.5});
  if(node.type==='decision'){var cx=x+w/2,cy=y+h/2;return uSvgEl('polygon',{points:cx+','+y+' '+(x+w)+','+cy+' '+cx+','+(y+h)+' '+x+','+cy,fill:fill,stroke:stroke,'stroke-width':1.5});}
  if(node.type==='fork')return uSvgEl('rect',{x:x,y:y,width:w,height:h,rx:2,fill:'#818cf8',stroke:'#818cf8','stroke-width':1});
  if(node.type==='note'){var g=document.createElementNS(UNS,'g');var fold=12;var d='M'+x+','+y+' L'+(x+w-fold)+','+y+' L'+(x+w)+','+(y+fold)+' L'+(x+w)+','+(y+h)+' L'+x+','+(y+h)+' Z';g.appendChild(uSvgEl('path',{d:d,fill:fill,stroke:stroke,'stroke-width':1.5,'stroke-dasharray':'5,3'}));g.appendChild(uSvgEl('path',{d:'M'+(x+w-fold)+','+y+' L'+(x+w-fold)+','+(y+fold)+' L'+(x+w)+','+(y+fold),fill:'none',stroke:stroke,'stroke-width':1,opacity:.5}));return g;}
  return uSvgEl('rect',{x:x,y:y,width:w,height:h,rx:4,fill:fill,stroke:stroke,'stroke-width':1.5});
}

function uRenderLanes(){
  var g=document.getElementById('uml-lanes-g'); g.innerHTML='';
  var lanes=_uml.lanes||[];
  if(!lanes.length)return;
  var svgW=Math.max(1400,lanes.length*260+40);
  var svgH=720;
  document.getElementById('uml-svg').setAttribute('min-width',svgW);
  var lw=Math.floor((svgW-40)/lanes.length);
  lanes.forEach(function(name,i){
    var lx=20+i*lw;
    g.appendChild(uSvgEl('rect',{x:lx,y:0,width:lw,height:svgH,fill:i%2===0?'rgba(30,41,59,.4)':'rgba(15,23,42,.4)',stroke:'#1e293b','stroke-width':1}));
    g.appendChild(uSvgEl('rect',{x:lx,y:0,width:lw,height:28,fill:'rgba(99,102,241,.12)',stroke:'#1e293b','stroke-width':1}));
    g.appendChild(uSvgEl('text',{x:lx+lw/2,y:18,'text-anchor':'middle','font-size':11,'font-weight':'700',fill:'#818cf8','pointer-events':'none','letter-spacing':1},name));
    if(i>0)g.appendChild(uSvgEl('line',{x1:lx,y1:0,x2:lx,y2:svgH,stroke:'#334155','stroke-width':1,'stroke-dasharray':'4,4'}));
  });
  document.getElementById('uml-lanes-info').textContent=lanes.length+' lane'+(lanes.length!==1?'s':'');
}

function uRenderDiagram(){
  var ng=document.getElementById('uml-nodes-g'), eg=document.getElementById('uml-edges-g');
  ng.innerHTML=''; eg.innerHTML='';
  uRenderLanes();
  // Arestas
  _uml.edges.forEach(function(edge){
    var src=_uml.nodes.find(function(n){return n.id===edge.from;}),dst=_uml.nodes.find(function(n){return n.id===edge.to;});
    if(!src||!dst)return;
    var sp=uConnPt(src,dst.x+UW[dst.type]/2,dst.y+UH[dst.type]/2);
    var dp=uConnPt(dst,src.x+UW[src.type]/2,src.y+UH[src.type]/2);
    var isSel=_usel===edge.id&&_uselType==='edge';
    var stroke=isSel?'#a78bfa':'#475569';
    var g=document.createElementNS(UNS,'g');
    var hit=uSvgEl('line',{x1:sp.x,y1:sp.y,x2:dp.x,y2:dp.y,stroke:'transparent','stroke-width':12,style:'cursor:pointer'});
    hit.addEventListener('click',function(ev){ev.stopPropagation();_usel=edge.id;_uselType='edge';uRenderDiagram();});
    g.appendChild(hit);
    g.appendChild(uSvgEl('line',{x1:sp.x,y1:sp.y,x2:dp.x,y2:dp.y,stroke:stroke,'stroke-width':isSel?2:1.5,'marker-end':'url(#'+(isSel?'uarrow-sel':'uarrow')+')'}));
    if(edge.label){
      var mx=(sp.x+dp.x)/2,my=(sp.y+dp.y)/2,lbl='['+edge.label+']';
      var tw=lbl.length*5.5+8;
      g.appendChild(uSvgEl('rect',{x:mx-tw/2,y:my-9,width:tw,height:14,fill:'#0f172a',rx:3,opacity:.9}));
      g.appendChild(uSvgEl('text',{x:mx,y:my+1,'text-anchor':'middle','font-size':10,fill:'#94a3b8','pointer-events':'none'},lbl));
    }
    eg.appendChild(g);
  });
  // Nós
  _uml.nodes.forEach(function(node){
    var g=document.createElementNS(UNS,'g');
    g.setAttribute('style','cursor:move');
    var shape=uMkNodeShape(node);
    if(_usel===node.id&&_uselType==='node'){
      var sel=shape.nodeName==='g'?shape.firstChild:shape;
      if(sel){sel.setAttribute('stroke','#a78bfa');sel.setAttribute('stroke-width','2.5');}
    }
    g.appendChild(shape);
    // Labels (action, decision, note)
    if(node.type==='action'||node.type==='decision'){
      var lines=(node.label||'').split('\n'),lh=14,total=lines.length*lh,cx=node.x+UW[node.type]/2,cy=node.y+UH[node.type]/2;
      lines.forEach(function(line,li){g.appendChild(uSvgEl('text',{x:cx,y:cy-total/2+li*lh+lh*.75,'text-anchor':'middle','font-size':11,'font-weight':'700',fill:'#e2e8f0','pointer-events':'none'},line));});
    }
    if(node.type==='note'){
      var lines2=(node.label||'').split('\n');
      lines2.slice(0,5).forEach(function(line,li){g.appendChild(uSvgEl('text',{x:node.x+8,y:node.y+16+li*14,'text-anchor':'start','font-size':11,'font-style':'italic',fill:'#fcd34d','pointer-events':'none'},line));});
    }
    if(_uconnFrom===node.id){var cx2=node.x+UW[node.type]/2,cy2=node.y+UH[node.type]/2;g.appendChild(uSvgEl('circle',{cx:cx2,cy:cy2,r:6,fill:'#a78bfa',opacity:.5,'pointer-events':'none'}));}
    g.addEventListener('mousedown',function(ev){ev.stopPropagation();if(_utool!=='connect')uNodeDown(ev,node.id);});
    g.addEventListener('click',function(ev){ev.stopPropagation();if(_utool==='connect')uNodeDown(ev,node.id);});
    g.addEventListener('dblclick',function(ev){ev.stopPropagation();uEditLabel(node.id);});
    ng.appendChild(g);
  });
}

function uSetTool(t){
  _utool=t;_uconnFrom=null;
  document.querySelectorAll('.uml-tool').forEach(function(b){b.classList.remove('on');});
  var btn=document.getElementById('utool-'+t);if(btn)btn.classList.add('on');
  var svg=document.getElementById('uml-svg');
  svg.style.cursor=t.startsWith('add-')?'crosshair':t==='connect'?'cell':'default';
  var hints={select:'Arraste para mover · Duplo clique para editar',connect:'Clique no nó origem → clique no destino',
    'add-start':'Clique no canvas para inserir nó inicial ●',
    'add-end':'Clique no canvas para inserir nó final ⊙',
    'add-action':'Clique no canvas para inserir Ação',
    'add-decision':'Clique no canvas para inserir Decisão ◇',
    'add-fork':'Clique no canvas para inserir Fork/Join',
    'add-note':'Clique no canvas para inserir Nota'};
  document.getElementById('uml-st').textContent=hints[t]||t;
  uRenderDiagram();
}

function uSvgClick(ev){
  if(_udrag)return;
  if(!_utool.startsWith('add-'))return;
  var type=_utool.replace('add-',''),p=uSvgPt(ev);
  var node={id:'u'+Date.now(),type:type,label:ULABEL[type]||'',x:Math.max(4,p.x-UW[type]/2),y:Math.max(30,p.y-UH[type]/2)};
  _uml.nodes.push(node);_usel=node.id;_uselType='node';uRenderDiagram();
  if(type==='action'||type==='decision'||type==='note')uEditLabel(node.id);
}

function uNodeDown(ev,id){
  ev.preventDefault();
  if(_utool==='connect'){
    if(!_uconnFrom){
      _uconnFrom=id;_usel=id;_uselType='node';uRenderDiagram();
      var n=_uml.nodes.find(function(n){return n.id===id;});
      if(n){var cx=n.x+UW[n.type]/2,cy=n.y+UH[n.type]/2;var prev=document.getElementById('uml-prev');prev.setAttribute('x1',cx);prev.setAttribute('y1',cy);prev.setAttribute('x2',cx);prev.setAttribute('y2',cy);prev.style.display='';}
    } else if(_uconnFrom!==id){
      // Perguntar guard label para arestas saindo de decisão
      var fromNode=_uml.nodes.find(function(n){return n.id===_uconnFrom;});
      var guard='';
      if(fromNode&&fromNode.type==='decision'){guard=prompt('Guard label (ex: sim, não, [x>0]) — deixe vazio para sem label:','')||'';}
      if(!_uml.edges.some(function(e){return e.from===_uconnFrom&&e.to===id;}))
        _uml.edges.push({id:'ue'+Date.now(),from:_uconnFrom,to:id,label:guard});
      _uconnFrom=null;_usel=null;document.getElementById('uml-prev').style.display='none';uRenderDiagram();
    } else {_uconnFrom=null;_usel=null;document.getElementById('uml-prev').style.display='none';uRenderDiagram();}
    return;
  }
  if(_utool!=='select')return;
  _usel=id;_uselType='node';
  var n=_uml.nodes.find(function(n){return n.id===id;});if(!n)return;
  var p=uSvgPt(ev);_udrag={id:id,ox:p.x-n.x,oy:p.y-n.y};uRenderDiagram();
}

function uSvgDown(ev){if(ev.target===document.getElementById('uml-svg')&&_utool==='select'){_usel=null;_uselType=null;uRenderDiagram();}}

function uSvgMove(ev){
  if(_utool==='connect'&&_uconnFrom){var p=uSvgPt(ev),prev=document.getElementById('uml-prev');prev.setAttribute('x2',p.x);prev.setAttribute('y2',p.y);}
  if(!_udrag)return;
  var p=uSvgPt(ev),n=_uml.nodes.find(function(n){return n.id===_udrag.id;});
  if(n){n.x=Math.max(0,p.x-_udrag.ox);n.y=Math.max(30,p.y-_udrag.oy);uRenderDiagram();}
}

function uSvgUp(){
  if(_udrag&&_uml.id){clearTimeout(_uSaveTimer);_uSaveTimer=setTimeout(function(){api('PUT','/api/uml/'+_uml.id,_uml);},1500);}
  _udrag=null;
}

function uDelSelected(){
  if(_uselType==='node'){_uml.nodes=_uml.nodes.filter(function(n){return n.id!==_usel;});_uml.edges=_uml.edges.filter(function(e){return e.from!==_usel&&e.to!==_usel;});}
  else if(_uselType==='edge'){_uml.edges=_uml.edges.filter(function(e){return e.id!==_usel;});}
  _usel=null;_uselType=null;uRenderDiagram();
}

function uEditLabel(id){
  var node=_uml.nodes.find(function(n){return n.id===id;});
  if(!node)return;
  var cur=node.label||'';
  if(node.type==='note'){
    var v=prompt('Texto da nota (\\n = nova linha):',cur.replace(/\n/g,'\\n'));
    if(v!==null){node.label=v.replace(/\\n/g,'\n');uRenderDiagram();}
  } else if(node.type==='decision'){
    var v2=prompt('Label da decisão:',cur);if(v2!==null){node.label=v2;uRenderDiagram();}
  } else if(node.type==='action'){
    var v3=prompt('Nome da ação:',cur);if(v3!==null){node.label=v3;uRenderDiagram();}
  }
}

function uRenameSelected(){
  if(!_usel){document.getElementById('uml-st').textContent='Selecione um nó primeiro.';return;}
  if(_uselType!=='node'){document.getElementById('uml-st').textContent='Selecione um nó (não uma seta).';return;}
  uEditLabel(_usel);
}

function uAddLane(){var name=prompt('Nome da swimlane:','Lane '+((_uml.lanes||[]).length+1));if(!name)return;_uml.lanes=(_uml.lanes||[]).concat([name]);uRenderDiagram();}
function uRemoveLane(){if((_uml.lanes||[]).length<=1)return;_uml.lanes=_uml.lanes.slice(0,-1);uRenderDiagram();}

async function loadUmlDiagrams(){
  if(!_pid)return;
  _umls=await api('GET','/api/uml?project='+_pid);
  var sel=document.getElementById('uml-sel'),cur=sel.value;
  sel.innerHTML='<option value="">— Selecione —</option>';
  _umls.forEach(function(d){var o=document.createElement('option');o.value=d.id;o.textContent=d.name;sel.appendChild(o);});
  if(cur){sel.value=cur;uLoad(cur);}
  uBuildLegend();
}

function uLoad(id){
  if(!id){_uml={id:null,name:'',nodes:[],edges:[],lanes:['Sistema']};uRenderDiagram();return;}
  var d=_umls.find(function(d){return d.id===id;});
  if(d){_uml=JSON.parse(JSON.stringify(d));if(!_uml.lanes)_uml.lanes=['Sistema'];_usel=null;_uconnFrom=null;uRenderDiagram();}
}

async function uNew(){
  var name=prompt('Nome do diagrama:');if(!name)return;
  var saved=await api('POST','/api/uml',{name:name,nodes:[],edges:[],lanes:['Sistema'],project_id:_pid});
  _umls.push(saved);_uml=JSON.parse(JSON.stringify(saved));
  var sel=document.getElementById('uml-sel'),o=document.createElement('option');
  o.value=saved.id;o.textContent=saved.name;sel.appendChild(o);sel.value=saved.id;
  _usel=null;uRenderDiagram();
}

async function uSave(){
  if(!_uml.id){showToast('⚠️ Selecione ou crie um diagrama.');return;}
  await api('PUT','/api/uml/'+_uml.id,_uml);
  var st=document.getElementById('uml-st');st.textContent='✅ Salvo!';setTimeout(function(){st.textContent='';},2000);
}

async function uDelete(){
  if(!_uml.id)return;
  if(!confirm('Apagar "'+_uml.name+'"?'))return;
  await api('DELETE','/api/uml/'+_uml.id);
  _umls=_umls.filter(function(d){return d.id!==_uml.id;});
  _uml={id:null,name:'',nodes:[],edges:[],lanes:['Sistema']};
  await loadUmlDiagrams();document.getElementById('uml-sel').value='';uRenderDiagram();
}

function uBuildLegend(){
  var items=[
    {type:'start',label:'Início'},
    {type:'end',label:'Fim'},
    {type:'action',label:'Ação'},
    {type:'decision',label:'Decisão'},
    {type:'fork',label:'Fork/Join'},
    {type:'note',label:'Nota'}
  ];
  var leg=document.getElementById('uml-legend');leg.innerHTML='';
  items.forEach(function(item){
    var svg=document.createElementNS(UNS,'svg');
    var w=UW[item.type],h=UH[item.type];
    svg.setAttribute('width',Math.max(w,28));svg.setAttribute('height',Math.max(h,28));
    svg.setAttribute('viewBox','-2 -2 '+(w+4)+' '+(h+4));
    var shape=uMkNodeShape({type:item.type,x:0,y:0});
    svg.appendChild(shape);
    var div=document.createElement('div');div.className='uml-leg-item';
    div.appendChild(svg);
    var lbl=document.createElement('span');lbl.textContent=item.label;div.appendChild(lbl);
    leg.appendChild(div);
  });
}

// Delete key no UML
document.addEventListener('keydown',function(e){
  if(!document.getElementById('view-uml').classList.contains('on'))return;
  if(document.activeElement.tagName==='INPUT'||document.activeElement.tagName==='TEXTAREA')return;
  if((e.key==='Delete'||e.key==='Backspace')&&_usel)uDelSelected();
  if((e.metaKey||e.ctrlKey)&&e.key==='s'){e.preventDefault();uSave();}
});

// ── FLOWCHART ─────────────────────────────────────────────────────────────────
var _fc={id:null,name:'',nodes:[],edges:[]};
var _ftool='select',_fsel=null,_fselType=null,_fconnFrom=null,_fdrag=null;
var NW={inicio:120,etapa:120,decisao:130,entrada:120,documento:120,link:100,comentario:160};
var NH={inicio:36,etapa:40,decisao:65,entrada:40,documento:52,link:40,comentario:80};
var NFILL={inicio:'#1a2535',etapa:'#1a2535',decisao:'#1f2a1a',entrada:'#1a251f',documento:'#1f1a2e',link:'#251a2e',comentario:'#2a1f00'};
var NSTROKE={inicio:'#22d3ee',etapa:'#3b82f6',decisao:'#f59e0b',entrada:'#22c55e',documento:'#a855f7',link:'#f97316',comentario:'#f59e0b'};
var NLABEL={inicio:'INÍCIO/FIM',etapa:'ETAPA',decisao:'DECISÃO',entrada:'ENTRADA/SAÍDA',documento:'DOCUMENTO',link:'LINK FLUXO',comentario:'Comentário...'};
var NS='http://www.w3.org/2000/svg';
function svgEl(tag,attrs,txt){var e=document.createElementNS(NS,tag);for(var k in attrs)e.setAttribute(k,attrs[k]);if(txt!==undefined)e.textContent=txt;return e;}
function svgPt(e){var svg=document.getElementById('fc-svg'),r=svg.getBoundingClientRect();return{x:e.clientX-r.left,y:e.clientY-r.top};}
function connPt(node,tx,ty){var cx=node.x+NW[node.type]/2,cy=node.y+NH[node.type]/2,dx=tx-cx,dy=ty-cy,hw=NW[node.type]/2,hh=NH[node.type]/2;if(Math.abs(dx)<.1&&Math.abs(dy)<.1)return{x:cx,y:cy};if(node.type==='decisao'){if(Math.abs(dx)*hh>Math.abs(dy)*hw){var s=dx>0?1:-1;return{x:cx+s*hw,y:cy+dy*hw/Math.abs(dx)};}else{var s2=dy>0?1:-1;return{x:cx+dx*hh/Math.abs(dy),y:cy+s2*hh};}}var t=Math.min(hw/Math.abs(dx||.001),hh/Math.abs(dy||.001));return{x:cx+dx*t,y:cy+dy*t};}
function renderFc(){
  var ng=document.getElementById('fc-nodes'),eg=document.getElementById('fc-edges');ng.innerHTML='';eg.innerHTML='';
  _fc.edges.forEach(function(edge){
    var src=_fc.nodes.find(function(n){return n.id===edge.from;}),dst=_fc.nodes.find(function(n){return n.id===edge.to;});if(!src||!dst)return;
    var sp=connPt(src,dst.x+NW[dst.type]/2,dst.y+NH[dst.type]/2),dp=connPt(dst,src.x+NW[src.type]/2,src.y+NH[src.type]/2);
    var isSel=_fsel===edge.id&&_fselType==='edge';
    var g=svgEl('g');
    var hit=svgEl('line',{x1:sp.x,y1:sp.y,x2:dp.x,y2:dp.y,stroke:'transparent','stroke-width':12,style:'cursor:pointer'});
    hit.addEventListener('click',function(e){e.stopPropagation();_fsel=edge.id;_fselType='edge';renderFc();});
    g.appendChild(hit);
    g.appendChild(svgEl('line',{x1:sp.x,y1:sp.y,x2:dp.x,y2:dp.y,stroke:isSel?'#22d3ee':'#475569','stroke-width':isSel?2:1.5,'marker-end':'url(#'+(isSel?'arrow-sel':'arrow')+')'}));
    if(edge.label){var mx=(sp.x+dp.x)/2,my=(sp.y+dp.y)/2;g.appendChild(svgEl('rect',{x:mx-22,y:my-9,width:44,height:14,fill:'#161c27',rx:3}));g.appendChild(svgEl('text',{x:mx,y:my+1,'text-anchor':'middle','font-size':10,fill:'#64748b'},edge.label));}
    eg.appendChild(g);
  });
  _fc.nodes.forEach(function(node){
    var g=svgEl('g',{style:'cursor:move'});
    var shape=mkNodeShape(node);
    if(_fsel===node.id&&_fselType==='node'){shape.setAttribute('stroke','#22d3ee');shape.setAttribute('stroke-width','2.5');}
    g.appendChild(shape);
    var lines=(node.label||'').split('\n'),lh=14,total=lines.length*lh,cx=node.x+NW[node.type]/2,cy=node.y+NH[node.type]/2;
    if(node.type==='comentario'){
      lines.slice(0,5).forEach(function(line,li){g.appendChild(svgEl('text',{x:node.x+8,y:node.y+16+li*lh,'text-anchor':'start','font-size':11,'font-style':'italic',fill:'#fcd34d','pointer-events':'none'},line));});
    } else {
      lines.forEach(function(line,li){g.appendChild(svgEl('text',{x:cx,y:cy-total/2+li*lh+lh*.75,'text-anchor':'middle','font-size':11,'font-weight':'700',fill:'#e2e8f0','pointer-events':'none'},line));});
    }
    if(_fconnFrom===node.id)g.appendChild(svgEl('circle',{cx:cx,cy:cy,r:6,fill:'#22d3ee',opacity:'.5','pointer-events':'none'}));
    g.addEventListener('mousedown',function(e){e.stopPropagation();if(_ftool!=='connect')fcNodeDown(e,node.id);});
    g.addEventListener('click',function(e){e.stopPropagation();if(_ftool==='connect')fcNodeDown(e,node.id);});
    g.addEventListener('dblclick',function(e){e.stopPropagation();
      if(node.type==='comentario'){openCommentModal(node.id);}
      else{openLabelModal(node.id);}
    });
    ng.appendChild(g);
  });
}
function mkNodeShape(node){var x=node.x,y=node.y,w=NW[node.type],h=NH[node.type],fill=NFILL[node.type]||'#1a2535',stroke=NSTROKE[node.type]||'#3b82f6';
  if(node.type==='inicio')return svgEl('rect',{x:x,y:y,width:w,height:h,rx:h/2,fill:fill,stroke:stroke,'stroke-width':1.5});
  if(node.type==='etapa')return svgEl('rect',{x:x,y:y,width:w,height:h,rx:5,fill:fill,stroke:stroke,'stroke-width':1.5});
  if(node.type==='decisao'){var cx=x+w/2,cy=y+h/2;return svgEl('polygon',{points:cx+','+y+' '+(x+w)+','+cy+' '+cx+','+(y+h)+' '+x+','+cy,fill:fill,stroke:stroke,'stroke-width':1.5});}
  if(node.type==='entrada'){var sk=12;return svgEl('polygon',{points:(x+sk)+','+y+' '+(x+w)+','+y+' '+(x+w-sk)+','+(y+h)+' '+x+','+(y+h),fill:fill,stroke:stroke,'stroke-width':1.5});}
  if(node.type==='documento'){var wv=9,d2='M'+x+','+y+' L'+(x+w)+','+y+' L'+(x+w)+','+(y+h-wv)+' Q'+(x+w*.75)+','+(y+h)+' '+(x+w*.5)+','+(y+h-wv)+' Q'+(x+w*.25)+','+(y+h-wv*2)+' '+x+','+(y+h-wv)+' Z';return svgEl('path',{d:d2,fill:fill,stroke:stroke,'stroke-width':1.5});}
  if(node.type==='link'){var sk2=10;return svgEl('polygon',{points:(x+sk2)+','+y+' '+(x+w-sk2)+','+y+' '+(x+w)+','+(y+h/2)+' '+(x+w-sk2)+','+(y+h)+' '+(x+sk2)+','+(y+h)+' '+x+','+(y+h/2),fill:fill,stroke:stroke,'stroke-width':1.5});}
  if(node.type==='comentario'){
    var g2=document.createElementNS(NS,'g');
    var fold=10;
    var d3='M'+x+','+y+' L'+(x+w-fold)+','+y+' L'+(x+w)+','+(y+fold)+' L'+(x+w)+','+(y+h)+' L'+x+','+(y+h)+' Z';
    var pth=svgEl('path',{d:d3,fill:fill,stroke:stroke,'stroke-width':1.5,'stroke-dasharray':'5,3'});
    var fold2='M'+(x+w-fold)+','+y+' L'+(x+w-fold)+','+(y+fold)+' L'+(x+w)+','+(y+fold);
    var pth2=svgEl('path',{d:fold2,fill:'none',stroke:stroke,'stroke-width':1,'opacity':'0.5'});
    g2.appendChild(pth); g2.appendChild(pth2); return g2;
  }
  return svgEl('rect',{x:x,y:y,width:w,height:h,rx:4,fill:fill,stroke:stroke,'stroke-width':1.5});
}
function setFTool(t){_ftool=t;_fconnFrom=null;document.querySelectorAll('.fc-btn').forEach(function(b){b.classList.remove('on');});var btn=document.getElementById('ftool-'+t);if(btn)btn.classList.add('on');document.getElementById('fc-svg').style.cursor=t.startsWith('add-')?'crosshair':t==='connect'?'cell':'default';document.getElementById('fc-st').textContent=t==='connect'?'Clique no nó origem, depois no destino':t.startsWith('add-')?'Clique no canvas para adicionar':'Arraste · Duplo clique para editar';renderFc();}
function fcSvgClick(e){if(_fdrag)return;if(!_ftool.startsWith('add-'))return;var type=_ftool.replace('add-',''),p=svgPt(e);var node={id:'n'+Date.now(),type:type,label:NLABEL[type]||type.toUpperCase(),x:Math.max(4,p.x-NW[type]/2),y:Math.max(4,p.y-NH[type]/2)};_fc.nodes.push(node);_fsel=node.id;_fselType='node';renderFc();if(node.type==='comentario'){openCommentModal(node.id);}else{openLabelModal(node.id);}}
function fcNodeDown(e,id){e.preventDefault();if(_ftool==='connect'){if(!_fconnFrom){_fconnFrom=id;_fsel=id;_fselType='node';renderFc();var node=_fc.nodes.find(function(n){return n.id===id;});if(node){var cx=node.x+NW[node.type]/2,cy=node.y+NH[node.type]/2;var prev=document.getElementById('fc-prev');prev.setAttribute('x1',cx);prev.setAttribute('y1',cy);prev.setAttribute('x2',cx);prev.setAttribute('y2',cy);prev.style.display='';}}else if(_fconnFrom!==id){if(!_fc.edges.some(function(ed){return ed.from===_fconnFrom&&ed.to===id;}))_fc.edges.push({id:'e'+Date.now(),from:_fconnFrom,to:id,label:''});_fconnFrom=null;_fsel=null;document.getElementById('fc-prev').style.display='none';renderFc();}else{_fconnFrom=null;_fsel=null;document.getElementById('fc-prev').style.display='none';renderFc();}return;}if(_ftool!=='select')return;_fsel=id;_fselType='node';var node=_fc.nodes.find(function(n){return n.id===id;});if(!node)return;var p=svgPt(e);_fdrag={id:id,ox:p.x-node.x,oy:p.y-node.y};renderFc();}
function fcSvgDown(e){if(e.target===document.getElementById('fc-svg')&&_ftool==='select'){_fsel=null;_fselType=null;renderFc();}}
function fcSvgMove(e){if(_ftool==='connect'&&_fconnFrom){var p=svgPt(e),prev=document.getElementById('fc-prev');prev.setAttribute('x2',p.x);prev.setAttribute('y2',p.y);}if(!_fdrag)return;var p=svgPt(e),node=_fc.nodes.find(function(n){return n.id===_fdrag.id;});if(node){node.x=Math.max(0,p.x-_fdrag.ox);node.y=Math.max(0,p.y-_fdrag.oy);renderFc();}}
function fcSvgUp(){
  if(_fdrag&&_fc.id){clearTimeout(_fcSaveTimer);_fcSaveTimer=setTimeout(function(){api('PUT','/api/flowcharts/'+_fc.id,_fc);},1200);}
  _fdrag=null;
}
function fcDelSel(){if(_fselType==='node'){_fc.nodes=_fc.nodes.filter(function(n){return n.id!==_fsel;});_fc.edges=_fc.edges.filter(function(e){return e.from!==_fsel&&e.to!==_fsel;});}else if(_fselType==='edge'){_fc.edges=_fc.edges.filter(function(e){return e.id!==_fsel;});}_fsel=null;_fselType=null;renderFc();}
function fcRenomearSel(){
  if(_ftool!=='select'){setFTool('select');document.getElementById('fc-st').textContent='Agora clique no elemento e depois em Renomear.';return;}
  if(!_fsel){document.getElementById('fc-st').textContent='Clique em um nó para selecioná-lo, depois clique Renomear.';return;}
  var node=_fc&&_fc.nodes?_fc.nodes.find(function(n){return n.id===_fsel;}):null;
  if(!node){document.getElementById('fc-st').textContent='Selecione um nó (não uma seta).';return;}
  if(node.type==='comentario'){openCommentModal(node.id);}else{openLabelModal(node.id);}
}
async function loadFlowcharts(){if(!_pid)return;_fcs=await api('GET','/api/flowcharts?project='+_pid);var sel=document.getElementById('fc-sel'),cur=sel.value;sel.innerHTML='<option value="">— Selecione —</option>';_fcs.forEach(function(fc){var o=document.createElement('option');o.value=fc.id;o.textContent=fc.name;sel.appendChild(o);});if(cur)sel.value=cur;}
function fcLoad(id){if(!id){_fc={id:null,name:'',nodes:[],edges:[]};renderFc();return;}var fc=_fcs.find(function(f){return f.id===id;});if(fc){_fc=JSON.parse(JSON.stringify(fc));_fsel=null;_fconnFrom=null;renderFc();}}
async function fcNew(){var name=prompt('Nome:');if(!name)return;var saved=await api('POST','/api/flowcharts',{name:name,nodes:[],edges:[],project_id:_pid});_fcs.push(saved);_fc=JSON.parse(JSON.stringify(saved));var sel=document.getElementById('fc-sel'),o=document.createElement('option');o.value=saved.id;o.textContent=saved.name;sel.appendChild(o);sel.value=saved.id;_fsel=null;renderFc();}
async function fcSave(){if(!_fc.id){alert('Selecione ou crie um fluxo.');return;}await api('PUT','/api/flowcharts/'+_fc.id,_fc);var st=document.getElementById('fc-st');st.textContent='✅ Salvo!';setTimeout(function(){st.textContent='';},2000);}
async function fcDelete(){if(!_fc.id)return;if(!confirm('Apagar "'+_fc.name+'"?'))return;await api('DELETE','/api/flowcharts/'+_fc.id);_fcs=_fcs.filter(function(f){return f.id!==_fc.id;});_fc={id:null,name:'',nodes:[],edges:[]};await loadFlowcharts();document.getElementById('fc-sel').value='';renderFc();}
function buildFcLeg(){var types=[{type:'inicio',label:'Início/Fim'},{type:'etapa',label:'Etapa'},{type:'decisao',label:'Decisão'},{type:'entrada',label:'E/S'},{type:'documento',label:'Documento'},{type:'link',label:'Link'},{type:'comentario',label:'Comentário'}];var leg=document.getElementById('fc-leg');leg.innerHTML='';types.forEach(function(t){var svg=document.createElementNS(NS,'svg');svg.setAttribute('width','40');svg.setAttribute('height','22');svg.setAttribute('viewBox','0 0 '+NW[t.type]+' '+NH[t.type]);svg.appendChild(mkNodeShape({type:t.type,x:0,y:0}));var div=document.createElement('div');div.className='fc-leg-item';div.appendChild(svg);var lbl=document.createElement('span');lbl.textContent=t.label;div.appendChild(lbl);leg.appendChild(div);});}

// ── AGENDA ────────────────────────────────────────────────────────────────────
// ── COMMENT MODAL ─────────────────────────────────────────────────────────────
var _commentNodeId = null;
async function logoutUser(){await doLogout();}
var _editLabelNodeId=null;
function openLabelModal(nodeId){
  _editLabelNodeId=nodeId;
  var node=_fc&&_fc.nodes?_fc.nodes.find(function(n){return n.id===nodeId;}):null;
  var inp=document.getElementById('fc-label-input');
  inp.value=node?(node.label===NLABEL[node.type]?'':node.label):'';
  document.getElementById('ov-fc-label').classList.remove('hide');
  setTimeout(function(){inp.focus();inp.select();},50);
}
function closeLabelModal(){document.getElementById('ov-fc-label').classList.add('hide');_editLabelNodeId=null;}
function saveLabelEdit(){
  var txt=document.getElementById('fc-label-input').value.trim();
  if(_editLabelNodeId&&_fc&&_fc.nodes){
    var node=_fc.nodes.find(function(n){return n.id===_editLabelNodeId;});
    if(node){node.label=txt||NLABEL[node.type];renderFc();}
  }
  closeLabelModal();
}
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
var _compactMapa=false, _compactRotina=false;
var _rotinaHideFields=[];
function toggleRotinaHideDD(e){
  e.stopPropagation();
  var dd=document.getElementById('rot-hide-dd');
  dd.classList.toggle('open');
  if(dd.classList.contains('open')){
    var close=function(ev){if(!dd.contains(ev.target)){dd.classList.remove('open');document.removeEventListener('click',close);}};
    setTimeout(function(){document.addEventListener('click',close);},10);
  }
}
function applyRotinaHide(cls,hide){
  var board=document.getElementById('rot-board');
  if(!board)return;
  board.classList.toggle(cls,hide);
  if(hide){if(!_rotinaHideFields.includes(cls))_rotinaHideFields.push(cls);}
  else{_rotinaHideFields=_rotinaHideFields.filter(function(f){return f!==cls;});}
}
function rotinaHideAll(hide){
  var fields=['rot-hide-desc','rot-hide-resp','rot-hide-prazo','rot-hide-subs','rot-hide-updates','rot-hide-foot'];
  var board=document.getElementById('rot-board');
  var dd=document.getElementById('rot-hide-dd');
  fields.forEach(function(f){
    if(board)board.classList.toggle(f,hide);
    if(dd){var cb=dd.querySelector('input[onchange*="\''+f+'\'"]');if(cb)cb.checked=hide;}
  });
  _rotinaHideFields=hide?fields.slice():[];
}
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
  } else if(board==='rotina'){
    _compactRotina=!_compactRotina;
    document.getElementById('rot-board').classList.toggle('compact',_compactRotina);
    var btnR=document.getElementById('btn-compact-rotina');
    btnR.style.opacity=_compactRotina?'1':'.7';
    btnR.style.borderColor=_compactRotina?'var(--cyan)':'';
    btnR.style.color=_compactRotina?'var(--cyan)':'';
    btnR.textContent=_compactRotina?'⊞ Expandir':'⊟ Compacto';
  } else {
    _compactCol=!_compactCol;
    document.getElementById('colboard').classList.toggle('compact',_compactCol);
    document.getElementById('btn-compact-col').style.opacity=_compactCol?'1':'.7';
    document.getElementById('btn-compact-col').style.borderColor=_compactCol?'var(--cyan)':'';
    document.getElementById('btn-compact-col').style.color=_compactCol?'var(--cyan)':'';
  }
}
function openCommentModal(nodeId){
  _commentNodeId = nodeId;
  var node = _fc.nodes.find(function(n){return n.id===nodeId;});
  document.getElementById('comment-text').value = node ? (node.label==='Comentário...'?'':node.label) : '';
  document.getElementById('ov-comment').classList.remove('hide');
  setTimeout(function(){document.getElementById('comment-text').focus();},50);
}
function closeCommentModal(){document.getElementById('ov-comment').classList.add('hide');}
function saveCommentEdit(){
  var txt = document.getElementById('comment-text').value.trim() || 'Comentário...';
  var node = _fc.nodes.find(function(n){return n.id===_commentNodeId;});
  if(node){node.label=txt;renderFc();}
  closeCommentModal();
}

// ── DASHBOARD ─────────────────────────────────────────────────────────────────
var STATUS_COLOR = {backlog:'var(--muted2)',andamento:'var(--amber)',parado:'#f97316',revisao:'#8b5cf6',concluido:'var(--green)',descartado:'var(--red)'};
var STATUS_LBL2  = {backlog:'Backlog',andamento:'Em Andamento',parado:'Parado',revisao:'Em Revisão',concluido:'Concluído',descartado:'Descartado'};
var PRIO_COLOR   = {P1:'var(--red)',P2:'var(--amber)',P3:'var(--blue)'};

function renderDash(){
  var items   = _items;
  var projMap = {};
  _projects.forEach(function(p){projMap[p.id]=p;});

  // ── Stats gerais ─────────────────────────────────────────────────────────
  var total   = items.length;
  var abertas = items.filter(function(i){return i.status==='backlog';}).length;
  var andando = items.filter(function(i){return i.status==='andamento';}).length;
  var parado  = items.filter(function(i){return i.status==='parado';}).length;
  var revisao = items.filter(function(i){return i.status==='revisao';}).length;
  var concl   = items.filter(function(i){return i.status==='concluido';}).length;
  var hoje    = new Date(); hoje.setHours(0,0,0,0);
  var atras   = items.filter(function(i){
    if(!i.prazo||i.status==='concluido'||i.status==='descartado')return false;
    return new Date(i.prazo+'T00:00:00')<hoje;
  }).length;

  function chip(n,lbl,color){
    return '<div class="db-chip"><div class="db-chip-n" style="color:'+color+'">'+n+'</div><div class="db-chip-l">'+lbl+'</div></div>';
  }
  document.getElementById('db-stats').innerHTML =
    chip(total,  'Total',        'var(--text)')+
    chip(abertas,'Backlog',      'var(--muted2)')+
    chip(andando,'Em Andamento', 'var(--cyan)')+
    (parado?chip(parado,'Parado','#f97316'):'')+
    (revisao?chip(revisao,'Em Revisão','#8b5cf6'):'')+
    chip(concl,  'Concluídos',   'var(--green)')+
    (atras?chip(atras,'Atrasados','var(--red)'):'');

  // ── Por especialista ──────────────────────────────────────────────────────
  var specMap = {};
  items.forEach(function(i){
    var name = (i.assignee_name||'').trim();
    if(!name) return;
    if(!specMap[name]) specMap[name]={name:name,open:[],prog:[],done:[],all:[]};
    specMap[name].all.push(i);
    if(i.status==='andamento'||i.status==='parado'||i.status==='revisao') specMap[name].prog.push(i);
    else if(i.status==='concluido')                                        specMap[name].done.push(i);
    else if(i.status==='backlog')                                          specMap[name].open.push(i);
  });

  var specNames = Object.keys(specMap).sort();
  var specHtml  = '';
  if(!specNames.length){
    specHtml = '<div class="db-empty">Nenhum item atribuído a especialistas.</div>';
  } else {
    specNames.forEach(function(name){
      var sp    = specMap[name];
      var ini   = name.split(' ').slice(0,2).map(function(w){return w[0]?w[0].toUpperCase():'';}).join('');
      // Demandas em destaque: priorizando andamento > P1 > backlog
      var topItems = sp.prog.concat(sp.open).sort(function(a,b){
        var pOrder={'P1':0,'P2':1,'P3':2,'':3};
        return (pOrder[a.prioridade||'']||3)-(pOrder[b.prioridade||'']||3);
      }).slice(0,4);
      var demandsHtml = topItems.map(function(i){
        var proj  = projMap[i.project_id];
        var color = STATUS_COLOR[i.status]||'var(--muted2)';
        return '<li class="db-demand" onclick="editItemById(\''+i.id+'\')">'+
          '<span class="db-demand-dot" style="background:'+color+'"></span>'+
          '<span class="db-demand-title">'+esc(i.titulo)+'</span>'+
          '<span class="db-demand-proj">'+esc(proj?proj.name:'')+'</span>'+
          '</li>';
      }).join('');

      specHtml += '<div class="db-spec-card">'+
        '<div class="db-spec-head">'+
          '<div class="db-spec-avatar">'+ini+'</div>'+
          '<div><div class="db-spec-name">'+esc(name)+'</div>'+
          '<div class="db-spec-sub">'+sp.all.length+' iten'+(sp.all.length!==1?'s':'')+'</div></div>'+
        '</div>'+
        '<div class="db-spec-stats">'+
          (sp.prog.length?'<span class="db-spec-badge prog">'+sp.prog.length+' andamento</span>':'')+
          (sp.open.length?'<span class="db-spec-badge open">'+sp.open.length+' backlog</span>':'')+
          (sp.done.length?'<span class="db-spec-badge done">'+sp.done.length+' concluído</span>':'')+
        '</div>'+
        (demandsHtml?'<ul class="db-demands">'+demandsHtml+'</ul>':'')+
        '</div>';
    });
  }
  document.getElementById('db-specialists').innerHTML = specHtml;

  // ── Principais demandas abertas (P1/P2, em andamento ou backlog) ──────────
  var openItems = items.filter(function(i){
    return (i.status==='andamento'||i.status==='parado'||i.status==='revisao'||i.status==='backlog') &&
           (i.prioridade==='P1'||i.prioridade==='P2');
  }).sort(function(a,b){
    var po={'P1':0,'P2':1};
    return (po[a.prioridade]||2)-(po[b.prioridade]||2);
  }).slice(0,12);

  var critHtml = '';
  if(!openItems.length){
    critHtml = '<div class="db-empty">Nenhuma demanda P1/P2 em aberto. 🎉</div>';
  } else {
    openItems.forEach(function(i){
      var proj  = projMap[i.project_id];
      critHtml += '<div class="db-crit-row" onclick="editItemById(\''+i.id+'\')">'+
        '<span class="db-crit-prio '+i.prioridade+'">'+i.prioridade+'</span>'+
        '<span class="db-crit-title">'+esc(i.titulo)+'</span>'+
        '<span style="font-size:10px;color:'+(STATUS_COLOR[i.status]||'var(--muted)')+'">'+esc(STATUS_LBL2[i.status]||i.status)+'</span>'+
        (i.assignee_name?'<span class="db-crit-who">👤 '+esc(i.assignee_name)+'</span>':'')+
        '<span class="db-crit-proj">'+esc(proj?proj.name:'')+'</span>'+
        '</div>';
    });
  }
  document.getElementById('db-critical').innerHTML = critHtml;

  // ── Radar: concluídos por categoria ──────────────────────────────────────────
  var concluidos = _items.filter(function(i){ return i.status === 'concluido'; });
  var radarData  = CATS.map(function(cat){
    return concluidos.filter(function(i){ return i.categoria === cat; }).length;
  });
  var maxVal = Math.max.apply(null, radarData.concat([1]));

  var canvas = document.getElementById('db-radar');
  if(!canvas) return;

  if(window._radarChart)    { window._radarChart.destroy();    window._radarChart=null; }
  if(window._andamentoChart){ window._andamentoChart.destroy(); window._andamentoChart=null; }
  if(window._backlogChart)  { window._backlogChart.destroy();   window._backlogChart=null; }

  if(typeof Chart === 'undefined') return;

  var catColors = CATS.map(function(c){return CAT_COLOR[c]||'#94a3b8';});
  var radarOpts = function(borderClr,bgClr){return {responsive:true,plugins:{legend:{display:false}},scales:{r:{ticks:{display:false,stepSize:1},grid:{color:'rgba(255,255,255,0.06)'},pointLabels:{color:catColors,font:{size:11,weight:'600'}},beginAtZero:true,angleLines:{color:'rgba(255,255,255,0.06)'}}}};};

  // ── Radar Concluídos ────────────────────────────────────────────────────
  var concluidos = items.filter(function(i){return i.status==='concluido';});
  var radarConc  = CATS.map(function(cat){return concluidos.filter(function(i){return i.categoria===cat;}).length;});
  var cConc=document.getElementById('db-radar');
  if(cConc)window._radarChart=new Chart(cConc,{type:'radar',data:{labels:CATS,datasets:[{label:'Concluídos',data:radarConc,backgroundColor:'rgba(34,197,94,0.12)',borderColor:'rgba(34,197,94,0.8)',borderWidth:2,pointBackgroundColor:catColors,pointBorderColor:'#0d1117',pointRadius:5,pointHoverRadius:7}]},options:radarOpts()});

  // ── Radar Em Andamento ──────────────────────────────────────────────────
  var andItems  = items.filter(function(i){return i.status==='andamento'||i.status==='parado'||i.status==='revisao';});
  var radarAnd  = CATS.map(function(cat){return andItems.filter(function(i){return i.categoria===cat;}).length;});
  var cAnd=document.getElementById('db-andamento');
  if(cAnd)window._andamentoChart=new Chart(cAnd,{type:'radar',data:{labels:CATS,datasets:[{label:'Andamento',data:radarAnd,backgroundColor:'rgba(34,211,238,0.12)',borderColor:'rgba(34,211,238,0.8)',borderWidth:2,pointBackgroundColor:catColors,pointBorderColor:'#0d1117',pointRadius:5,pointHoverRadius:7}]},options:radarOpts()});

  // ── Radar Backlog ────────────────────────────────────────────────────────
  var bklItems  = items.filter(function(i){return i.status==='backlog';});
  var radarBkl  = CATS.map(function(cat){return bklItems.filter(function(i){return i.categoria===cat;}).length;});
  var cBkl=document.getElementById('db-backlog');
  if(cBkl)window._backlogChart=new Chart(cBkl,{type:'radar',data:{labels:CATS,datasets:[{label:'Backlog',data:radarBkl,backgroundColor:'rgba(100,116,139,0.12)',borderColor:'rgba(100,116,139,0.7)',borderWidth:2,pointBackgroundColor:catColors,pointBorderColor:'#0d1117',pointRadius:5,pointHoverRadius:7}]},options:radarOpts()});


}


// ── CONTACTS ──────────────────────────────────────────────────────────────────
function openContactModal(){
  if(!_contacts.length) loadUsersAndContacts().then(function(){renderContactsList();renderContactsTab();});
  else renderContactsList();
  ctCancelEdit();
  document.getElementById('ov-contacts').classList.remove('hide');
}
function closeContactModal(){document.getElementById('ov-contacts').classList.add('hide');}
async function loadUsersAndContacts(){
  try{_contacts=await api('GET','/api/contacts');}catch(e){_contacts=[];}
}
function renderContactsList(){
  var wrap=document.getElementById('contacts-list'); wrap.innerHTML='';
  if(!_contacts.length){wrap.innerHTML='<div style="font-size:12px;color:var(--muted);text-align:center;padding:16px">Nenhum contato cadastrado</div>';return;}
  _contacts.forEach(function(c){
    var row=document.createElement('div');
    row.style.cssText='display:flex;align-items:center;gap:10px;background:var(--bg3);border:1px solid var(--border);border-radius:8px;padding:8px 12px';
    var ini=(c.nome||'?').split(' ').slice(0,2).map(function(w){return w[0]?w[0].toUpperCase():'';}).join('');
    row.innerHTML='<div style="width:30px;height:30px;border-radius:50%;background:linear-gradient(135deg,var(--amber),var(--blue));display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:800;color:#fff;flex-shrink:0">'+esc(ini)+'</div>'
      +'<div style="flex:1;min-width:0">'
        +'<div style="font-size:12px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">'+esc(c.nome)+'</div>'
        +'<div style="font-size:10px;color:var(--muted)">'+esc([c.cargo,c.marca,c.bu].filter(Boolean).join(' · '))+'</div>'
        +(c.email?'<div style="font-size:10px;color:var(--muted2)">'+esc(c.email)+(c.telefone?' · '+esc(c.telefone):'')+'</div>':'')
      +'</div>'
      +'<button data-cid="'+esc(c.id)+'" onclick="ctEdit(this.dataset.cid)" style="background:none;border:none;cursor:pointer;color:var(--muted);font-size:13px;padding:3px">✏️</button>'
      +(isAdmin()?'<button data-cid="'+esc(c.id)+'" onclick="ctDelete(this.dataset.cid)" style="background:none;border:none;cursor:pointer;color:var(--red);font-size:13px;padding:3px">✕</button>':'')
    wrap.appendChild(row);
  });
}
function ctCancelEdit(){
  document.getElementById('ct-id').value='';
  document.getElementById('ct-nome').value='';
  document.getElementById('ct-bu').value='';
  document.getElementById('ct-marca').value='';
  document.getElementById('ct-setor').value='';
  document.getElementById('ct-cargo').value='';
  document.getElementById('ct-telefone').value='';
  document.getElementById('ct-email').value='';
  document.getElementById('ct-form-title').textContent='Novo Contato';
  var cb=document.getElementById('ct-cancel-btn'); if(cb)cb.style.display='none';
}
function ctEdit(id){
  var c=_contacts.find(function(x){return x.id===id;}); if(!c)return;
  document.getElementById('ct-id').value=c.id;
  document.getElementById('ct-nome').value=c.nome||'';
  document.getElementById('ct-bu').value=c.bu||'';
  document.getElementById('ct-marca').value=c.marca||'';
  document.getElementById('ct-setor').value=c.setor||'';
  document.getElementById('ct-cargo').value=c.cargo||'';
  document.getElementById('ct-telefone').value=c.telefone||'';
  document.getElementById('ct-email').value=c.email||'';
  document.getElementById('ct-form-title').textContent='Editar Contato';
  var cb=document.getElementById('ct-cancel-btn'); if(cb)cb.style.display='';
  document.getElementById('ct-nome').focus();
  openContactModal();
}
async function ctSave(){
  var nome=document.getElementById('ct-nome').value.trim();
  if(!nome){alert('Nome obrigatório');return;}
  var payload={
    nome:nome,
    bu:document.getElementById('ct-bu').value.trim(),
    marca:document.getElementById('ct-marca').value.trim(),
    setor:document.getElementById('ct-setor').value.trim(),
    cargo:document.getElementById('ct-cargo').value.trim(),
    telefone:document.getElementById('ct-telefone').value.trim(),
    email:document.getElementById('ct-email').value.trim()
  };
  var eid=document.getElementById('ct-id').value;
  if(eid){
    var upd=await api('PUT','/api/contacts/'+eid,payload);
    var idx=_contacts.findIndex(function(x){return x.id===eid;});
    if(idx>=0)_contacts[idx]=upd;
  } else {
    var nc=await api('POST','/api/contacts',payload);
    if(nc.id)_contacts.push(nc);
  }
  ctCancelEdit();
  renderContactsList();
  renderContactsTab();
  // Refresh dropdowns in item modal if open
  var fSol=document.getElementById('f-solicitante');
  var fFon=document.getElementById('f-fonte');
  if(fSol){var vs=fSol.value;fSol.innerHTML=buildContactOptions(vs);}
  if(fFon){var vf=fFon.value;fFon.innerHTML=buildContactOptions(vf);}
}
async function ctDelete(id){
  if(!confirm('Apagar este contato?'))return;
  await api('DELETE','/api/contacts/'+id);
  _contacts=_contacts.filter(function(c){return c.id!==id;});
  renderContactsList();
  renderContactsTab();
}
function renderContactsTab(){
  var wrap=document.getElementById('view-contacts-list'); if(!wrap)return;
  wrap.innerHTML='';
  if(!_contacts.length){wrap.innerHTML='<div style="font-size:12px;color:var(--muted);text-align:center;padding:32px">Nenhum contato cadastrado. Clique em "+ Novo Contato" para adicionar.</div>';return;}
  _contacts.forEach(function(c){
    var row=document.createElement('div');
    row.style.cssText='display:flex;align-items:center;gap:12px;background:var(--bg3);border:1px solid var(--border);border-radius:10px;padding:10px 14px';
    var ini=(c.nome||'?').split(' ').slice(0,2).map(function(w){return w[0]?w[0].toUpperCase():'';}).join('');
    row.innerHTML='<div style="width:36px;height:36px;border-radius:50%;background:linear-gradient(135deg,var(--amber),var(--blue));display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:800;color:#fff;flex-shrink:0">'+esc(ini)+'</div>'
      +'<div style="flex:1;min-width:0">'
        +'<div style="font-size:13px;font-weight:700">'+esc(c.nome)+'</div>'
        +'<div style="font-size:11px;color:var(--muted)">'+esc([c.cargo,c.marca,c.bu].filter(Boolean).join(' · '))+'</div>'
        +(c.email?'<div style="font-size:11px;color:var(--muted2)">'+esc(c.email)+(c.telefone?' · '+esc(c.telefone):'')+'</div>':'')
      +'</div>'
      +'<button data-cid="'+esc(c.id)+'" onclick="ctEdit(this.dataset.cid)" style="background:none;border:none;cursor:pointer;color:var(--muted);font-size:14px;padding:4px" title="Editar">✏️</button>'
      +(isAdmin()?'<button data-cid="'+esc(c.id)+'" onclick="ctDelete(this.dataset.cid)" style="background:none;border:none;cursor:pointer;color:var(--red);font-size:14px;padding:4px" title="Apagar">✕</button>':'');
    wrap.appendChild(row);
  });
}


// ── CALENDÁRIO ────────────────────────────────────────────────────────────────
var _calYear=new Date().getFullYear(), _calMonth=new Date().getMonth();
var _calEntries=[], _calEditId=null, _calSelDate=null;
var CRIT_COLOR={Alta:'#ef4444',Média:'#f59e0b',Baixa:'#22c55e'};
var MESES_CAL=['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];

async function loadCalendar(){
  try{_calEntries=await api('GET','/api/calendario');}catch(e){_calEntries=[];}
  renderCalendar();
}
function calNav(dir){ _calMonth+=dir; if(_calMonth>11){_calMonth=0;_calYear++;}else if(_calMonth<0){_calMonth=11;_calYear--;} renderCalendar(); }
function calGoToday(){ _calYear=new Date().getFullYear(); _calMonth=new Date().getMonth(); renderCalendar(); }

function _renderCalGrid(grid, compact){
  grid.innerHTML = '';
  var first = new Date(_calYear, _calMonth, 1).getDay();
  var days  = new Date(_calYear, _calMonth+1, 0).getDate();
  var today = new Date(); today.setHours(0,0,0,0);
  var cellH = compact ? '60px' : '90px';
  var fSize = compact ? '9px' : '10px';

  for(var i=0;i<first;i++){
    var e=document.createElement('div');
    e.style.cssText='background:var(--bg1);padding:'+(compact?'4px':'8px')+';min-height:'+cellH;
    grid.appendChild(e);
  }
  for(var d=1;d<=days;d++){
    var dateStr = _calYear+'-'+String(_calMonth+1).padStart(2,'0')+'-'+String(d).padStart(2,'0');
    var dayEntries = _calEntries.filter(function(e){return e.data===dateStr;});
    var isToday = new Date(_calYear,_calMonth,d).getTime()===today.getTime();
    var cell = document.createElement('div');
    cell.style.cssText='background:'+(isToday?'rgba(34,211,238,0.07)':'var(--bg2)')+';padding:'+(compact?'4px':'8px')+';min-height:'+cellH+';cursor:pointer;transition:background .15s;position:relative';
    cell.onmouseenter=function(){this.style.background='var(--bg3)';};
    cell.onmouseleave=(function(it){return function(){this.style.background=it?'rgba(34,211,238,0.07)':'var(--bg2)';};})(isToday);
    var dayNum = document.createElement('div');
    dayNum.style.cssText='font-size:'+(compact?'10px':'12px')+';font-weight:'+(isToday?'900':'600')+';color:'+(isToday?'var(--cyan)':'var(--muted)')+';margin-bottom:3px';
    dayNum.textContent = d;
    cell.appendChild(dayNum);
    dayEntries.forEach(function(ev){
      var tag=document.createElement('div');
      var c=CRIT_COLOR[ev.criticidade]||'#64748b';
      tag.style.cssText='font-size:'+fSize+';font-weight:700;padding:1px 4px;border-radius:3px;margin-bottom:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;cursor:pointer;border-left:3px solid '+c+';background:rgba(0,0,0,0.3);color:var(--text)';
      tag.title=ev.nome+(ev.bu?' ['+ev.bu+']':'')+' — '+ev.criticidade;
      tag.textContent=ev.nome;
      tag.onclick=function(e2){e2.stopPropagation();openCalModal(dateStr,ev);};
      cell.appendChild(tag);
    });
    (function(ds){cell.onclick=function(){openCalModal(ds,null);};})(dateStr);
    if(!compact){
      var addBtn=document.createElement('div');
      addBtn.style.cssText='position:absolute;bottom:4px;right:6px;font-size:16px;color:var(--muted2);opacity:0;transition:opacity .15s;cursor:pointer;line-height:1';
      addBtn.textContent='+';
      cell.onmouseenter=(function(btn){return function(){btn.style.opacity='1';this.style.background='var(--bg3)';};})(addBtn);
      cell.onmouseleave=(function(btn,it){return function(){btn.style.opacity='0';this.style.background=it?'rgba(34,211,238,0.07)':'var(--bg2)';};})(addBtn,isToday);
      cell.appendChild(addBtn);
    }
    grid.appendChild(cell);
  }
}

function renderCalendar(){
  var title=MESES_CAL[_calMonth]+' '+_calYear;
  document.getElementById('cal-title').textContent = title;
  var titleK=document.getElementById('cal-title-k'); if(titleK)titleK.textContent=title;
  var grid = document.getElementById('cal-grid');
  _renderCalGrid(grid, false);
  var gridK=document.getElementById('cal-grid-k'); if(gridK)_renderCalGrid(gridK, true);
}

function openCalModal(dateStr, entry){
  _calSelDate=dateStr;
  _calEditId=entry?entry.id:null;
  var d=new Date(dateStr+'T12:00:00');
  document.getElementById('cal-modal-title').textContent=(entry?'Editar':'Novo Recebimento — ')+
    (entry?'':d.toLocaleDateString('pt-BR',{day:'2-digit',month:'long',year:'numeric'}));
  document.getElementById('cal-nome').value=entry?entry.nome||'':'';
  document.getElementById('cal-bu').value=entry?entry.bu||'':'';
  document.getElementById('cal-resp').value=entry?entry.responsavel||'':'';
  document.getElementById('cal-crit').value=entry?entry.criticidade||'Alta':'Alta';
  document.getElementById('cal-obs').value=entry?entry.obs||'':'';
  document.getElementById('cal-del-btn').style.display=entry?'':'none';
  document.getElementById('ov-calendario').classList.remove('hide');
  setTimeout(function(){document.getElementById('cal-nome').focus();},50);
}
function closeCalModal(){document.getElementById('ov-calendario').classList.add('hide');}

async function saveCal(){
  var nome=document.getElementById('cal-nome').value.trim();
  if(!nome){alert('Nome é obrigatório.');return;}
  var payload={
    nome:nome, bu:document.getElementById('cal-bu').value.trim(),
    responsavel:document.getElementById('cal-resp').value.trim(),
    criticidade:document.getElementById('cal-crit').value,
    obs:document.getElementById('cal-obs').value.trim(),
    data:_calSelDate
  };
  if(_calEditId){
    var upd=await api('PUT','/api/calendario/'+_calEditId,payload);
    var idx=_calEntries.findIndex(function(e){return e.id===_calEditId;});
    if(idx>=0)_calEntries[idx]=upd; else _calEntries.push(upd);
  } else {
    var nc=await api('POST','/api/calendario',payload);
    _calEntries.push(nc);
  }
  closeCalModal();
  renderCalendar();
}

async function delCal(){
  if(!_calEditId||!confirm('Apagar este recebimento?'))return;
  await api('DELETE','/api/calendario/'+_calEditId);
  _calEntries=_calEntries.filter(function(e){return e.id!==_calEditId;});
  closeCalModal();
  renderCalendar();
}

// ── KEYBOARD ──────────────────────────────────────────────────────────────────
document.addEventListener('keydown',function(e){
  if(e.key==='Escape'){
    ['ov-item','ov-ver','ov-proj','ov-mapa','ov-comment','ov-seeds','ov-fc-label','ov-contacts','ov-calendario','ov-users'].forEach(function(id){document.getElementById(id).classList.add('hide');});
    _fconnFrom=null;document.getElementById('fc-prev').style.display='none';
    if(_authPoll){clearInterval(_authPoll);_authPoll=null;}
  }
  if((e.metaKey||e.ctrlKey)&&e.key==='n'){e.preventDefault();openItemModal();}
  if((e.metaKey||e.ctrlKey)&&e.key==='s'&&document.getElementById('view-flowchart').classList.contains('on')){e.preventDefault();fcSave();}
  if((e.key==='Delete'||e.key==='Backspace')&&document.getElementById('view-flowchart').classList.contains('on')&&document.activeElement.tagName!=='INPUT'&&document.activeElement.tagName!=='TEXTAREA')fcDelSel();
});
['ov-item','ov-ver','ov-proj','ov-mapa'].forEach(function(id){document.getElementById(id).addEventListener('click',function(e){if(e.target===this)this.classList.add('hide');});});

checkAuth();

// Polling: atualiza last_seen a cada 60s (mantém presença online)
setInterval(async function(){
  try{ await api('GET','/api/me'); }catch(e){}
}, 60000);

// ══ SEEDS ════════════════════════════════════════════════════════════════
var _seedsData = [];
var _seedActivePpt = null;

function _seedAutoNome(esp) {
  var d = new Date();
  var meses=['JAN','FEV','MAR','ABR','MAI','JUN','JUL','AGO','SET','OUT','NOV','DEZ'];
  var mes = meses[d.getMonth()], ano = String(d.getFullYear()).slice(2);
  if (esp && esp.trim()) {
    var safe = esp.trim().toUpperCase().replace(/[^A-Z0-9]/g,'_').replace(/_+/g,'_').replace(/^_|_$/g,'');
    return 'SEED_' + safe + '_' + mes + '_' + ano;
  }
  return 'SEED_' + mes + '_' + ano;
}
function openSeedModal(){
  var espInput  = document.getElementById('seed-especialista');
  var nomeInput = document.getElementById('seed-nome');
  if (_authUser && _authUser.name) espInput.value = _authUser.name.split(' ')[0];
  nomeInput.value = _seedAutoNome(espInput.value);
  espInput.oninput = function(){ nomeInput.value = _seedAutoNome(this.value); };
  document.getElementById('ov-seeds').classList.remove('hide');
  seedTabSwitch('criar', document.getElementById('seed-tab-criar'));
  loadSeedsLista();
}
function closeSeedModal(){ document.getElementById('ov-seeds').classList.add('hide'); }

function seedTabSwitch(tab, btn){
  ['criar','seeds','diff'].forEach(function(t){
    document.getElementById('seed-pane-'+t).style.display = t===tab?'':'none';
    document.getElementById('seed-tab-'+t).classList.toggle('on', t===tab);
  });
  if(tab==='seeds') loadSeedsLista();
  if(tab==='diff')  populateDiffSelects();
}

function _seedRowHtml(snapshot){
  return '<div class="seed-row"><div class="sr-name">'+esc(snapshot.name)+'</div>'+
    '<div class="sr-meta">'+esc(snapshot.created_at)+'<br>'+snapshot.n_total+' itens</div>'+
    (isPrivileged()?'<button class="btn-ok" data-seed="'+esc(snapshot.name)+'" onclick="seedRestaurar(this.dataset.seed)">Restaurar</button>':'')+'</div>';
}
async function loadSeedsLista(){
  var wrap = document.getElementById('seeds-lista');
  wrap.innerHTML = '<p style="color:var(--muted);font-size:13px;padding:10px">Carregando...</p>';
  _seedsData = await api('GET','/api/seeds');
  if(!Array.isArray(_seedsData) || !_seedsData.length){
    wrap.innerHTML = '<p style="color:var(--muted);font-size:13px;padding:10px">Nenhum seed salvo ainda.</p>';
    return;
  }
  // Agrupar por especialista
  var groups = {}, order = [];
  _seedsData.forEach(function(s){
    var grp = (s.especialista || '').trim() || 'Geral';
    if(!groups[grp]){ groups[grp] = []; order.push(grp); }
    groups[grp].push(s);
  });
  order.sort(function(a,b){ return a==='Geral'?1:b==='Geral'?-1:a.localeCompare(b); });
  var html = '';
  order.forEach(function(grp){
    html += '<div style="margin-bottom:10px">' +
      '<div style="font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:.1em;' +
        'color:var(--cyan);padding:4px 0 6px;border-bottom:1px solid var(--border2);margin-bottom:4px">' +
        '👤 '+grp+' <span style="color:var(--muted);font-weight:400">('+groups[grp].length+')</span>' +
      '</div>' +
      groups[grp].map(_seedRowHtml).join('') +
    '</div>';
  });
  wrap.innerHTML = html;
}

async function seedCriarApenas(){
  var nome = document.getElementById('seed-nome').value.trim().toUpperCase();
  var esp  = document.getElementById('seed-especialista').value.trim();
  if(!nome) return;
  var r = await api('POST','/api/seeds',{name: nome, especialista: esp});
  if(r.ok) showSeedMsg('✅ Seed "'+r.name+'"'+(r.especialista?' ('+r.especialista+')':'')+' salvo com sucesso!');
  else showSeedMsg('Erro: '+(r.error||'desconhecido'));
}

async function seedFechar(){
  var nome  = document.getElementById('seed-nome').value.trim().toUpperCase();
  var esp   = document.getElementById('seed-especialista').value.trim();
  var levar = document.querySelector('input[name="seed-inacab"]:checked').value === 'levar';
  if(!nome) return;
  if(!confirm('Fechar período "'+nome+'"? Os itens '+(levar?'inacabados ficam no sistema':'são removidos')+'.')) return;
  var r = await api('POST','/api/seeds/fechar',{name: nome, especialista: esp, levar_inacabados: levar});
  if(r.ok){
    var msg = '✅ Seed "'+r.name+'"'+(r.especialista?' ('+r.especialista+')':'')+' salvo. ' + (levar ? r.n_levados+' itens inacabados levados adiante.' : 'Itens inacabados removidos.');
    showSeedMsg(msg);
    await loadProjects();
  } else showSeedMsg('Erro: '+(r.error||'desconhecido'));
}

async function seedRestaurar(nome){
  var levar = confirm('Ao restaurar "'+nome+'", deseja incluir também os itens inacabados do estado atual?');
  if(!confirm('Confirma a restauração? O estado atual será salvo como backup.')) return;
  var r = await api('POST','/api/seeds/'+encodeURIComponent(nome)+'/restaurar',{levar_inacabados: levar});
  if(r.ok){ alert('✅ Restaurado! Backup: '+r.backup); await loadProjects(); closeSeedModal(); }
  else alert('Erro: '+(r.error||'desconhecido'));
}

async function criarSeed(button){
  var name=document.getElementById('seed-nome').value.trim().toUpperCase();
  var specialist=document.getElementById('seed-especialista').value.trim();
  var option=document.querySelector('input[name="fechar-opt"]:checked');
  if(!name)return showSeedMsg('Informe o nome do snapshot.');
  var close=option&&option.value!=='nenhum';
  if(close&&!confirm('Fechar este periodo?'))return;
  if(button)button.disabled=true;
  try{
    await api('POST',close?'/api/seeds/fechar':'/api/seeds',{name:name,especialista:specialist,
      levar_inacabados:document.getElementById('seed-levar-inacab').checked});
    showSeedMsg('Snapshot salvo no servidor.');
    if(close)await loadProjects();
    await loadSeedsLista();
  }finally{if(button)button.disabled=false;}
}
function showSeedMsg(txt){
  var el = document.getElementById('seed-msg');
  el.textContent = txt; el.style.display = '';
  setTimeout(function(){ el.style.display = 'none'; }, 5000);
}

// SEED DIFF
async function populateDiffSelects(){
  var seeds=await api('GET','/api/seeds');
  ['diff-seed-a','diff-seed-b'].forEach(function(id){
    var sel=document.getElementById(id);sel.innerHTML='<option value="">-- selecione --</option>';
    seeds.forEach(function(s){var o=document.createElement('option');o.value=s.name;
      o.textContent=s.name+' ('+s.created_at+')';sel.appendChild(o);});
  });
  document.getElementById('seed-diff-result').innerHTML='';
}
async function runSeedDiff(){
  var na=document.getElementById('diff-seed-a').value;
  var nb=document.getElementById('diff-seed-b').value;
  var res=document.getElementById('seed-diff-result');
  if(!na||!nb){res.innerHTML='<div class="diff-empty">Selecione os dois seeds.</div>';return;}
  if(na===nb){res.innerHTML='<div class="diff-empty">Selecione seeds diferentes.</div>';return;}
  res.innerHTML='<div style="color:var(--muted);font-size:12px;padding:8px">Comparando...</div>';
  var sa=await api('GET','/api/seeds/'+encodeURIComponent(na));
  var sb=await api('GET','/api/seeds/'+encodeURIComponent(nb));
  var ia=sa.items||[];var ib=sb.items||[];
  var ida={};ia.forEach(function(x){ida[x.id]=x;});
  var idb={};ib.forEach(function(x){idb[x.id]=x;});
  var completed=ib.filter(function(x){var p=ida[x.id];return x.status==='concluido'&&(!p||p.status!=='concluido');});
  var added=ib.filter(function(x){return !ida[x.id];});
  var removed=ia.filter(function(x){return !idb[x.id];});
  var changed=ib.filter(function(x){
    var p=ida[x.id];return p&&p.status!==x.status&&x.status!=='concluido';
  });
  var h2='<div style="font-size:11px;color:var(--muted);margin-bottom:12px;font-style:italic">'+esc(na)+' to '+esc(nb)+'</div>';
  function sect(label,color,icon,items,cls){
    h2+='<div class="diff-section"><h4 style="color:'+color+'">'+icon+' '+label+' ('+items.length+')</h4>';
    if(!items.length){h2+='<div class="diff-empty">Nenhum</div>';}
    else items.forEach(function(i){
      h2+='<div class="diff-item '+cls+'"><span class="diff-icon">'+icon+'</span>'
        +'<div><div style="font-weight:700;font-size:12px">'+esc(i.titulo||'')+'</div>'
        +(i.categoria?'<div style="font-size:10px;color:var(--muted)">'+esc(i.categoria)+'</div>':'')
        +'</div></div>';
    });
    h2+='</div>';
  }
  sect('Concluidos neste periodo','var(--green)','[ok]',completed,'diff-add');
  sect('Itens novos','var(--cyan)','[+]',added,'diff-add');
  sect('Mudaram de status','var(--amber)','[~]',changed.map(function(x){
    return Object.assign({},x,{titulo:(x.titulo||'')+' ('+( ST_LABEL[ida[x.id].status]||ida[x.id].status)+' to '+(ST_LABEL[x.status]||x.status)+')'});
  }),'diff-chg');
  sect('Removidos','var(--red)','[x]',removed,'diff-del');
  res.innerHTML=h2;
}

// ── ROTINA MENSAL ────────────────────────────────────────────────────────────
var _rotCiclos=[], _rotTarefas=[], _rotCicloId=null, _rotDragId=null;

const ROT_FASES=['recebimento','processamento','validacao','entrega'];

const ROT_STATUS_COLORS={
  pendente:'var(--muted)', andamento:'var(--cyan)', concluido:'var(--green)', atrasado:'var(--red)'
};
const ROT_STATUS_BG={
  pendente:'rgba(100,116,139,.18)', andamento:'rgba(6,182,212,.15)', concluido:'rgba(34,197,94,.15)', atrasado:'rgba(239,68,68,.15)'
};
const ROT_STATUS_LABELS={
  pendente:'⏳ Pendente', andamento:'🔄 Em andamento', concluido:'✅ Concluído', atrasado:'🔴 Atrasado'
};

/* ── ROTINA PROCESSO MATRIX ─────────────────── */
var _rotBoardView = 'matrix';

var ROT_PROC_FASES = [
  {id:'recebimento',   color:'#0EA5E9'},
  {id:'processamento', color:'#818CF8'},
  {id:'validacao',     color:'#F59E0B'},
  {id:'entrega',       color:'#22C55E'},
];

var ROT_TIPO_BG = {
  fonte:  'rgba(34,211,238,.13)',
  robo:   'rgba(249,115,22,.13)',
  manual: 'rgba(239,68,68,.13)',
  ia:     'rgba(168,85,247,.13)',
  ext:    'rgba(100,116,139,.13)',
  '':     'rgba(100,116,139,.1)'
};

var ROT_TIPO_FG = {
  fonte:  '#22d3ee',
  robo:   '#f97316',
  manual: '#ef4444',
  ia:     '#a855f7',
  ext:    '#64748b',
  '':     '#64748b'
};

var ROT_ST_ICON = {pendente:'⏳',andamento:'🔄',concluido:'✅',atrasado:'🔴'};

function rotSetBoardView(v){
  _rotBoardView = v;
  var board  = document.getElementById('rot-board');
  var matrix = document.getElementById('rot-matrix');
  var bBtn   = document.getElementById('rot-vbtn-board');
  var mBtn   = document.getElementById('rot-vbtn-matrix');
  if(v === 'matrix'){
    board.style.display  = 'none';
    matrix.style.display = '';
    bBtn.classList.remove('active');
    mBtn.classList.add('active');
    rotRenderMatrix(_rotTarefas);
  } else {
    matrix.style.display = 'none';
    board.style.display  = '';
    bBtn.classList.add('active');
    mBtn.classList.remove('active');
  }
}

function rotRenderMatrix(tarefas){
  var tbody = document.getElementById('proc-tbody');
  if(!tbody) return;
  var faseIds = ROT_PROC_FASES.map(function(f){return f.id;});
  var rows = '';

  if(!tarefas || !tarefas.length){
    rows = '<tr><td colspan="5" style="padding:32px;text-align:center;color:var(--border2);font-size:12px;border-top:1px solid var(--border)">'
      + 'Nenhuma tarefa neste ciclo.</td></tr>';
    tbody.innerHTML = rows;
    return;
  }

  tarefas.forEach(function(t){
    var tc  = ROT_TIPO_FG[t.tipo||''] || '#64748b';
    var tbg = ROT_TIPO_BG[t.tipo||''] || 'rgba(100,116,139,.1)';
    var subs = (t.subitens||[]).filter(function(s){return (s.titulo||'').trim();});
    var stIcon = ROT_ST_ICON[t.status] || '⏳';

    // ── Group header (task title) ─────────────────────────
    rows += '<tr class="proc-grp-row" onclick="rotOpenModal(rotFindTarefa(\''+t.id+'\'),\''+_esc(t.fase||'recebimento')+'\')">'
      + '<td class="proc-grp-hdr" colspan="5" style="border-left-color:'+tc+'">'
      + stIcon+' '+_esc(t.titulo||'—')
      + (t.responsavel ? '<span style="font-size:10px;font-weight:400;color:var(--muted);margin-left:10px">'+_esc(t.responsavel)+'</span>' : '')
      + '</td></tr>';

    // ── Sub-item rows ─────────────────────────────────────
    if(subs.length){
      subs.forEach(function(s){
        var sIcon = ROT_ST_ICON[s.status] || '⏳';
        var cells = faseIds.map(function(fid){
          if(fid === (t.fase||'recebimento')){
            return '<td class="proc-phcell">'
              + '<span class="proc-chip" style="color:'+tc+';background:'+tbg+'" onclick="event.stopPropagation();rotOpenModal(rotFindTarefa(\''+t.id+'\'),\''+_esc(t.fase||'recebimento')+'\')">'
              + sIcon+' '+_esc(s.titulo)
              + '</span></td>';
          }
          return '<td class="proc-empty-cell"></td>';
        }).join('');
        rows += '<tr class="proc-item-row"><td class="proc-task-lbl" onclick="rotOpenModal(rotFindTarefa(\''+t.id+'\'),\''+_esc(t.fase||'recebimento')+'\')"></td>'+cells+'</tr>';
      });
    } else {
      // No sub-items — show task chip directly in its phase column
      var cells = faseIds.map(function(fid){
        if(fid === (t.fase||'recebimento')){
          return '<td class="proc-phcell">'
            + '<span class="proc-chip" style="color:'+tc+';background:'+tbg+'" onclick="event.stopPropagation();rotOpenModal(rotFindTarefa(\''+t.id+'\'),\''+_esc(t.fase||'recebimento')+'\')">'
            + stIcon+' '+_esc(t.titulo||'—')
            + '</span></td>';
        }
        return '<td class="proc-empty-cell"></td>';
      }).join('');
      rows += '<tr class="proc-item-row"><td class="proc-task-lbl"></td>'+cells+'</tr>';
    }
  });

  tbody.innerHTML = rows;
}
/* ────────────────────────────────────────────── */

/* ── ROTINA — títulos de coluna editáveis ─────── */
var _rotProcesso = {};
var _rotProcSaveTimer = null;

async function rotLoadProcesso(){
  try{ _rotProcesso = await api('GET','/api/rotina/processo') || {}; }catch(e){ _rotProcesso={}; }
  document.querySelectorAll('.rot-col-lbl').forEach(function(el){
    var id=el.dataset.procId;
    if(_rotProcesso[id]) el.textContent=_rotProcesso[id];
    el.addEventListener('blur',function(){
      clearTimeout(_rotProcSaveTimer);
      _rotProcSaveTimer=setTimeout(rotSaveProcesso,400);
    });
    el.addEventListener('keydown',function(e){if(e.key==='Enter'){e.preventDefault();el.blur();}});
  });
}

async function rotSaveProcesso(){
  var obj={};
  document.querySelectorAll('.rot-col-lbl').forEach(function(el){
    obj[el.dataset.procId]=el.textContent.trim();
  });
  _rotProcesso=obj;
  try{ await api('PUT','/api/rotina/processo',obj); }catch(e){}
}
/* ────────────────────────────────────────────── */

async function rotInit(){
  _rotCiclos = await api('GET','/api/rotina/ciclos');
  rotPopulateCiclos();
  if(_rotCiclos.length){
    _rotCicloId = _rotCiclos[0].id;
    document.getElementById('rot-ciclo-sel').value = _rotCicloId;
    await rotLoadCiclo();
  } else {
    rotRenderBoard([]);
    rotRenderMatrix([]);
  }
  await rotLoadProcesso();
}

function rotPopulateCiclos(){
  var sel=document.getElementById('rot-ciclo-sel');
  sel.innerHTML='<option value="">— Nenhum ciclo —</option>';
  _rotCiclos.forEach(function(c){
    var o=document.createElement('option');
    o.value=c.id; o.textContent=c.nome||c.mes;
    sel.appendChild(o);
  });
}

function rotAtualizaTitulo(){
  var titulo=document.getElementById('rot-ciclo-titulo');
  if(!titulo)return;
  if(!_rotCicloId){titulo.textContent='—';return;}
  var ciclo=_rotCiclos.find(function(c){return c.id===_rotCicloId;});
  titulo.textContent=ciclo?(ciclo.nome||ciclo.mes||'—'):'—';
}

async function rotLoadCiclo(){
  _rotCicloId=document.getElementById('rot-ciclo-sel').value||null;
  rotAtualizaTitulo();
  if(!_rotCicloId){rotRenderBoard([]);rotRenderMatrix([]);return;}
  _rotTarefas=await api('GET','/api/rotina/tarefas?ciclo_id='+_rotCicloId);
  rotRenderBoard(_rotTarefas);
  rotUpdateProgress();
  rotRenderMatrix(_rotTarefas);
}

function rotRenderBoard(tarefas){
  ROT_FASES.forEach(function(fase){
    var body=document.getElementById('rot-col-'+fase);
    var cnt=document.getElementById('rot-cnt-'+fase);
    var items=tarefas.filter(function(t){return t.fase===fase;});
    if(cnt) cnt.textContent=items.length;
    if(!body) return;
    body.innerHTML='';
    if(!items.length){
      body.innerHTML='<div class="kol-empty">Sem tarefas.<br>Clique em + para adicionar.</div>';
    } else {
      items.forEach(function(t){ body.appendChild(rotMakeCard(t)); });
    }
  });
}

function rotFindTarefa(tid){return _rotTarefas.find(function(t){return t.id===tid;});}

function rotMakeCard(t){
  var stColor=ROT_STATUS_COLORS[t.status]||'var(--muted)';
  var stBg=ROT_STATUS_BG[t.status]||'rgba(100,116,139,.18)';
  var ROT_TIPO_COLORS={fonte:'#22d3ee',manual:'var(--red)',robo:'#f97316',ia:'var(--purple)',ext:'var(--muted2)'};
  var borderColor=ROT_TIPO_COLORS[t.tipo]||'var(--border2)';
  var d=document.createElement('div');
  d.className='card';
  d.draggable=true;
  d.dataset.id=t.id;
  d.style.borderLeftColor=borderColor;
  if(t.status==='atrasado')d.classList.add('overdue');

  // Prazo com cores inteligentes
  var prazoBadge='';
  if(t.data_prevista){
    var today=new Date();today.setHours(0,0,0,0);
    var pd=new Date(t.data_prevista+'T00:00:00');
    var diff=Math.round((pd-today)/(1000*60*60*24));
    var pcls='prazo-ok', pLabel=_fmtDate(t.data_prevista);
    if(t.status!=='concluido'){
      if(diff<0){pcls='prazo-late';pLabel=Math.abs(diff)+'d atraso';d.classList.add('overdue');}
      else if(diff<=3){pcls='prazo-soon';pLabel=diff===0?'Hoje':diff===1?'Amanhã':_fmtDate(t.data_prevista);}
    }
    prazoBadge='<span class="prazo-badge '+pcls+'">📅 '+pLabel+'</span>';
  }

  // Subitens inline (estilo Mapa)
  var subs=t.subitens||[];
  var subsDone=subs.filter(function(s){return s.done;}).length;
  var subsToggleLabel=subs.length?'▼ '+subsDone+'/'+subs.length+' sub-itens':'▼ sub-itens';
  var subsToggleColor=subs.length?'var(--cyan)':'var(--muted)';
  var ROT_SUB_COLORS={fonte:'#22d3ee',manual:'var(--red)',robo:'#f97316',ia:'var(--purple)',ext:'var(--muted2)'};
  var subsHtml=subs.map(function(s,i){
    var bc=s.done?'var(--green)':(ROT_SUB_COLORS[s.tipo]||'var(--border2)');
    return '<div class="mc-sub'+(s.done?' done':'')+'" style="border-left-color:'+bc+'">'+
      '<input type="checkbox"'+(s.done?' checked':'')+' onchange="event.stopPropagation();rotCardToggleSubDone(\''+t.id+'\','+i+',this.checked)" style="accent-color:var(--cyan);cursor:pointer;flex-shrink:0">'+
      '<span class="mc-sub-lbl">'+_esc(s.texto||s.title||'')+'</span>'+
      (s.tipo?'<span style="font-size:9px;color:'+bc+';opacity:.7;flex-shrink:0">'+s.tipo+'</span>':'')+
      '<button class="mc-sub-del" onclick="event.stopPropagation();rotCardDelSub(\''+t.id+'\','+i+')" title="Remover">✕</button>'+
    '</div>';
  }).join('');

  // Assignee
  var assigneeBadge=t.responsavel?'<span class="assignee-badge">👤 '+_esc(t.responsavel)+'</span>':'';

  // Updates inline
  var updates=t.updates||[];
  var updCount=updates.length;
  var updToggleClass='card-updates-toggle'+(updCount?' has-updates':'');
  var updToggleLabel=updCount?'💬 '+updCount+' update'+(updCount>1?'s':''):'💬 Adicionar update';
  var updEntriesHtml=updates.map(function(u,i){
    var ts=u.ts?new Date(u.ts).toLocaleDateString('pt-BR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}):'';
    return '<div class="card-update-entry upd-note">'+
      '<div class="card-update-meta"><span class="card-update-author">'+_esc(u.author||'Eu')+'</span><span>💬 Nota</span><span>'+ts+'</span>'+
      '<button class="card-update-del" onclick="event.stopPropagation();rotCardDelUpdate(\''+t.id+'\','+i+')">✕</button>'+
      '</div><div class="card-update-text">'+_esc(u.text)+'</div></div>';
  }).join('');

  // Botão editar
  var acts='<div class="card-act"><button title="Editar" onclick="event.stopPropagation();rotOpenModal(rotFindTarefa(\''+t.id+'\'),\''+t.fase+'\')">✏️</button></div>';

  d.innerHTML=acts+
    '<span class="tipo-badge" style="background:'+stBg+';color:'+stColor+'">'+ROT_STATUS_LABELS[t.status]+'</span>'+
    '<div class="card-title">'+_esc(t.titulo||'(sem título)')+'</div>'+
    (t.nota?'<div class="card-desc">'+_esc(t.nota)+'</div>':'')+
    '<div class="card-foot">'+assigneeBadge+prazoBadge+'<span class="card-date">'+_esc(t.created_at||'')+'</span></div>'+
    '<button class="mc-subs-toggle" data-id="'+t.id+'" onclick="event.stopPropagation();rotCardToggleSubs(this)" style="color:'+subsToggleColor+'">'+subsToggleLabel+'</button>'+
    '<div class="mc-subs-wrap" id="rot-subs-'+t.id+'" style="display:none">'+
      subsHtml+
      '<div class="mc-sub-add">'+
        '<select id="rot-sub-tipo-'+t.id+'" onclick="event.stopPropagation()" style="font-size:10px;padding:2px 4px;border:1px solid var(--border2);border-radius:5px;background:#0f172a;color:var(--text);flex-shrink:0">'+
          '<option value="">cap.</option>'+
          '<option value="fonte">Fornec.</option>'+
          '<option value="robo">Operações</option>'+
          '<option value="manual">Curadoria</option>'+
          '<option value="ia">Analítica</option>'+
          '<option value="ext">Parceiros</option>'+
        '</select>'+
        '<input type="text" placeholder="Novo sub-item..." id="rot-sub-inp-'+t.id+'" onkeydown="if(event.key===\'Enter\'){event.stopPropagation();rotCardAddSub(\''+t.id+'\');}">'+
        '<button onclick="event.stopPropagation();rotCardAddSub(\''+t.id+'\')">＋</button>'+
      '</div>'+
    '</div>'+
    '<button class="'+updToggleClass+'" data-id="'+t.id+'" onclick="event.stopPropagation();rotCardToggleUpdates(this)">'+updToggleLabel+'</button>'+
    '<div class="card-updates-wrap" id="rot-upd-'+t.id+'">'+
      updEntriesHtml+
      '<div class="card-upd-add">'+
        '<textarea placeholder="O que aconteceu? Por que parou?..." rows="2" id="rot-upd-txt-'+t.id+'"></textarea>'+
        '<button onclick="event.stopPropagation();rotCardAddUpdate(\''+t.id+'\')">Adicionar</button>'+
      '</div>'+
    '</div>';

  d.addEventListener('dragstart',function(e){
    _rotDragId=t.id;d.classList.add('dragging');
    e.dataTransfer.effectAllowed='move';
  });
  d.addEventListener('dragend',function(){d.classList.remove('dragging');});
  d.onclick=function(e){
    if(e.target.closest('.card-updates-wrap,.card-updates-toggle,.card-act'))return;
    rotOpenModal(rotFindTarefa(t.id),t.fase);
  };
  return d;
}

// Sub-itens inline no card (igual Mapa)
function rotCardToggleSubs(btn){
  var id=btn.dataset.id;
  var wrap=document.getElementById('rot-subs-'+id); if(!wrap)return;
  var open=wrap.style.display==='flex';
  wrap.style.display=open?'none':'flex';
  if(!open)wrap.style.flexDirection='column';
}
async function _rotSaveSubsNow(tid){
  var t=_rotTarefas.find(function(x){return x.id===tid;}); if(!t)return;
  var updated=await api('PUT','/api/rotina/tarefas/'+tid,t);
  _rotTarefas=_rotTarefas.map(function(x){return x.id===updated.id?updated:x;});
  rotRenderBoard(_rotTarefas);
  // reabre o painel
  var wrap=document.getElementById('rot-subs-'+tid);
  if(wrap){wrap.style.display='flex';wrap.style.flexDirection='column';}
}
async function rotCardAddSub(tid){
  var inp=document.getElementById('rot-sub-inp-'+tid);
  var tipoSel=document.getElementById('rot-sub-tipo-'+tid);
  var txt=(inp?inp.value:'').trim(); if(!txt)return;
  var tipo=tipoSel?tipoSel.value:'';
  var t=_rotTarefas.find(function(x){return x.id===tid;}); if(!t)return;
  if(!t.subitens)t.subitens=[];
  t.subitens.push({id:Date.now().toString(36),texto:txt,done:false,tipo:tipo});
  if(inp)inp.value='';
  await _rotSaveSubsNow(tid);
}
async function rotCardToggleSubDone(tid,idx,done){
  var t=_rotTarefas.find(function(x){return x.id===tid;}); if(!t||!t.subitens)return;
  t.subitens[idx].done=done;
  await _rotSaveSubsNow(tid);
}
async function rotCardDelSub(tid,idx){
  var t=_rotTarefas.find(function(x){return x.id===tid;}); if(!t||!t.subitens)return;
  t.subitens.splice(idx,1);
  await _rotSaveSubsNow(tid);
}

// Updates inline no card (igual Kanban)
function rotCardToggleUpdates(btn){
  var id=btn.dataset.id;
  var wrap=document.getElementById('rot-upd-'+id); if(!wrap)return;
  var open=wrap.style.display==='flex';
  wrap.style.display=open?'none':'flex';
  if(!open)wrap.style.flexDirection='column';
}
async function rotCardAddUpdate(tid){
  var ta=document.getElementById('rot-upd-txt-'+tid);
  var text=(ta?ta.value:'').trim(); if(!text)return;
  var t=_rotTarefas.find(function(x){return x.id===tid;}); if(!t)return;
  if(!t.updates)t.updates=[];
  var author=_authUser?(_authUser.name||_authUser.displayName||'Eu'):'Eu';
  t.updates.unshift({id:Date.now().toString(36),text:text,author:author,ts:new Date().toISOString()});
  var updated=await api('PUT','/api/rotina/tarefas/'+tid,t);
  _rotTarefas=_rotTarefas.map(function(x){return x.id===updated.id?updated:x;});
  rotRenderBoard(_rotTarefas);
  var wrap=document.getElementById('rot-upd-'+tid);
  if(wrap){wrap.style.display='flex';wrap.style.flexDirection='column';}
}
async function rotCardDelUpdate(tid,idx){
  var t=_rotTarefas.find(function(x){return x.id===tid;}); if(!t)return;
  t.updates.splice(idx,1);
  var updated=await api('PUT','/api/rotina/tarefas/'+tid,t);
  _rotTarefas=_rotTarefas.map(function(x){return x.id===updated.id?updated:x;});
  rotRenderBoard(_rotTarefas);
}

// Drag-drop entre colunas
function rotDOver(e){e.preventDefault();e.currentTarget.classList.add('drag-on');}
function rotDLeave(e){e.currentTarget.classList.remove('drag-on');}
async function rotDrop(e,fase){
  e.preventDefault();e.currentTarget.classList.remove('drag-on');
  if(!_rotDragId)return;
  var t=_rotTarefas.find(function(x){return x.id===_rotDragId;}); _rotDragId=null;
  if(!t||t.fase===fase)return;
  var updated=await api('PUT','/api/rotina/tarefas/'+t.id,{...t,fase:fase});
  _rotTarefas=_rotTarefas.map(function(x){return x.id===updated.id?updated:x;});
  rotRenderBoard(_rotTarefas);
  rotUpdateProgress();
}

function _fmtDate(d){
  if(!d)return '';
  try{var p=d.split('-');return p[2]+'/'+p[1]+'/'+p[0];}catch(e){return d;}
}
function _esc(s){return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');}

function rotUpdateProgress(){
  var wrap=document.getElementById('rot-progress-wrap');
  var fill=document.getElementById('rot-progress-fill');
  var txt=document.getElementById('rot-progress-txt');
  if(!_rotTarefas.length){wrap.style.display='none';return;}
  var conc=_rotTarefas.filter(function(t){return t.status==='concluido';}).length;
  var pct=Math.round(conc/_rotTarefas.length*100);
  wrap.style.display='flex';
  fill.style.width=pct+'%';
  txt.textContent=pct+'% ('+conc+'/'+_rotTarefas.length+')';
}

function _rotTemplateTaskas(cicloId){
  return [
    // Recebimento
    {titulo:'DRE',                           fase:'recebimento',   tipo:'fonte',  nota:'Receber a base DRE do mês'},
    {titulo:'Árvore de Estoque',             fase:'recebimento',   tipo:'fonte',  nota:'Receber a base Árvore de Estoque'},
    {titulo:'Forecast de Compras — Marcas',  fase:'recebimento',   tipo:'fonte',  nota:'Forecast aberto por Marcas'},
    {titulo:'Forecast de Compras — BU',      fase:'recebimento',   tipo:'fonte',  nota:'Forecast aberto por BU'},
    {titulo:'Forecast de Compras — AZZAS',   fase:'recebimento',   tipo:'fonte',  nota:'Forecast aberto por AZZAS'},
    // Processamento
    {titulo:'Rodar robô',                    fase:'processamento', tipo:'robo',   nota:'Executar o robô para gerar a base consolidada'},
    {titulo:'Torre de Estoque — alimentar',  fase:'processamento', tipo:'robo',   nota:'Inserir a base gerada no report Torre de Estoque'},
    // Validação
    {titulo:'Validação própria',             fase:'validacao',     tipo:'manual', nota:'Revisar e validar os dados antes de enviar às BUs'},
    {titulo:'Validação BUs',                 fase:'validacao',     tipo:'manual', nota:'Aguardar e registrar validação das BUs'},
    // Entrega
    {titulo:'Report final',                  fase:'entrega',       tipo:'manual', nota:'Gerar e distribuir o report final'},
    {titulo:'Gerar PPT',                     fase:'entrega',       tipo:'robo',   nota:'Gerar apresentação PPT consolidada'},
  ].map(function(t){
    return Object.assign({},t,{
      ciclo_id:cicloId, status:'pendente',
      responsavel:'', data_prevista:'', subitens:[], updates:[]
    });
  });
}

async function rotNovoCiclo(){
  var hoje=new Date();
  var mes=hoje.toISOString().substring(0,7);
  var nome=prompt('Nome do ciclo (ex: Julho 2026):',
    hoje.toLocaleDateString('pt-BR',{month:'long',year:'numeric'}).replace(/^\w/,c=>c.toUpperCase()));
  if(!nome)return;
  var c=await api('POST','/api/rotina/ciclos',{mes:mes,nome:nome});
  _rotCiclos.unshift(c);
  rotPopulateCiclos();
  document.getElementById('rot-ciclo-sel').value=c.id;
  _rotCicloId=c.id;
  showToast('Criando tarefas do processo...');
  var criadas=await Promise.all(_rotTemplateTaskas(c.id).map(function(t){
    return api('POST','/api/rotina/tarefas',t);
  }));
  _rotTarefas=criadas;
  rotAtualizaTitulo();
  rotRenderBoard(_rotTarefas);
  rotUpdateProgress();
  showToast('Ciclo "'+nome+'" criado com '+criadas.length+' tarefas!');
}

async function rotClonarCiclo(){
  if(!_rotCicloId){showToast('Selecione um ciclo primeiro.');return;}
  if(_rotCiclos.length<2){showToast('Não há ciclo anterior para clonar.');return;}
  var idx=_rotCiclos.findIndex(function(c){return c.id===_rotCicloId;});
  var anterior=_rotCiclos[idx+1];
  if(!anterior){showToast('Nenhum ciclo anterior encontrado.');return;}
  if(!confirm('Clonar tarefas de "'+anterior.nome+'" para este ciclo?'))return;
  var novas=await api('POST','/api/rotina/ciclos/'+_rotCicloId+'/clonar',{origem_ciclo_id:anterior.id});
  _rotTarefas=_rotTarefas.concat(novas);
  rotRenderBoard(_rotTarefas);
  rotUpdateProgress();
  showToast('Tarefas clonadas com sucesso!');
}

async function rotDeletarCiclo(){
  if(!_rotCicloId)return;
  var ciclo=_rotCiclos.find(function(c){return c.id===_rotCicloId;});
  if(!confirm('Excluir ciclo "'+ciclo.nome+'" e todas as suas tarefas?'))return;
  await api('DELETE','/api/rotina/ciclos/'+_rotCicloId);
  _rotCiclos=_rotCiclos.filter(function(c){return c.id!==_rotCicloId;});
  rotPopulateCiclos();
  if(_rotCiclos.length){
    _rotCicloId=_rotCiclos[0].id;
    document.getElementById('rot-ciclo-sel').value=_rotCicloId;
    await rotLoadCiclo();
  } else {
    _rotCicloId=null; _rotTarefas=[];
    rotRenderBoard([]);
    rotUpdateProgress();
  }
}

var _rotEditTarefa=null;

function rotOpenModal(tarefa, fase){
  _rotEditTarefa=tarefa?JSON.parse(JSON.stringify(tarefa)):null;
  document.getElementById('ov-rotina').classList.remove('hide');
  document.getElementById('rot-modal-title').textContent=tarefa?'Editar Tarefa':'Nova Tarefa';
  document.getElementById('rot-tid').value=tarefa?tarefa.id:'';
  document.getElementById('rot-fase').value=fase||'recebimento';
  document.getElementById('rot-titulo').value=tarefa?tarefa.titulo:'';
  document.getElementById('rot-resp').value=tarefa?(tarefa.responsavel||''):'';
  document.getElementById('rot-data').value=tarefa?(tarefa.data_prevista||''):'';
  document.getElementById('rot-status').value=tarefa?(tarefa.status||'pendente'):'pendente';
  document.getElementById('rot-tipo').value=tarefa?(tarefa.tipo||''):'';
  document.getElementById('rot-nota').value=tarefa?(tarefa.nota||''):'';
  document.getElementById('rot-sub-input').value='';
  document.getElementById('rot-upd-input').value='';
  document.getElementById('rot-del-btn').style.display=tarefa?'inline-flex':'none';
  // Popula datalist de responsáveis a partir dos contatos
  var dl=document.getElementById('rot-resp-list');
  if(dl){
    dl.innerHTML=(_contacts||[]).map(function(c){
      var label=c.nome+(c.marca?' — '+c.marca:c.bu?' — '+c.bu:'');
      return '<option value="'+_esc(c.nome)+'">'+_esc(label)+'</option>';
    }).join('');
  }
  rotRenderSubitens();
  rotRenderUpdates();
  setTimeout(function(){document.getElementById('rot-titulo').focus();},80);
}

function rotCloseModal(){
  document.getElementById('ov-rotina').classList.add('hide');
  _rotEditTarefa=null;
}

// ── subitens ──
function rotRenderSubitens(){
  var subs=(_rotEditTarefa&&_rotEditTarefa.subitens)||[];
  var done=subs.filter(function(s){return s.done;}).length;
  document.getElementById('rot-sub-count').textContent=subs.length?done+'/'+subs.length+' feitos':'';
  document.getElementById('rot-subitens-list').innerHTML=subs.map(function(s,i){
    return '<div style="display:flex;align-items:center;gap:6px;padding:4px 6px;background:var(--bg3);border-radius:6px;border-left:3px solid '+(s.done?'var(--green)':'var(--border2)')+'">' +
      '<input type="checkbox"'+(s.done?' checked':'')+' onchange="rotToggleSub('+i+',this.checked)" style="cursor:pointer">' +
      '<span style="flex:1;font-size:12px;'+(s.done?'text-decoration:line-through;opacity:.45':'')+'">' + _esc(s.texto) + '</span>' +
      '<button onclick="rotRemoveSub('+i+')" style="background:none;border:none;color:var(--muted);cursor:pointer;font-size:14px;line-height:1;padding:0 2px">×</button>' +
    '</div>';
  }).join('');
}
function rotAddSubitem(){
  var inp=document.getElementById('rot-sub-input');
  var txt=inp.value.trim(); if(!txt)return;
  if(!_rotEditTarefa)_rotEditTarefa={subitens:[],updates:[]};
  if(!_rotEditTarefa.subitens)_rotEditTarefa.subitens=[];
  var tipoSel=document.getElementById('rot-sub-tipo-modal');
  var tipo=tipoSel?tipoSel.value:'';
  _rotEditTarefa.subitens.push({id:Date.now().toString(36),texto:txt,done:false,tipo:tipo});
  inp.value='';
  rotRenderSubitens();
}
function rotToggleSub(idx,done){
  if(_rotEditTarefa&&_rotEditTarefa.subitens&&_rotEditTarefa.subitens[idx]!=null)
    _rotEditTarefa.subitens[idx].done=done;
  rotRenderSubitens();
}
function rotRemoveSub(idx){
  if(_rotEditTarefa&&_rotEditTarefa.subitens)
    _rotEditTarefa.subitens.splice(idx,1);
  rotRenderSubitens();
}

// ── updates ──
function rotRenderUpdates(){
  var upds=(_rotEditTarefa&&_rotEditTarefa.updates)||[];
  document.getElementById('rot-upd-count').textContent=upds.length?'('+upds.length+')':'';
  document.getElementById('rot-updates-list').innerHTML=upds.map(function(u,i){
    var ts=u.ts?new Date(u.ts).toLocaleDateString('pt-BR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}):'';
    return '<div class="card-update-entry upd-note" style="font-size:12px">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:2px">' +
        '<span style="font-size:10px;font-weight:700;color:var(--cyan)">'+_esc(u.author||'Eu')+'</span>' +
        '<span style="font-size:10px;color:var(--muted)">'+ts+'</span>' +
        '<button onclick="rotRemoveUpdate('+i+')" style="background:none;border:none;color:var(--muted);cursor:pointer;font-size:13px;padding:0 2px;line-height:1">×</button>' +
      '</div>' +
      '<div>'+_esc(u.text)+'</div>' +
    '</div>';
  }).join('');
}
function rotAddUpdate(){
  var inp=document.getElementById('rot-upd-input');
  var text=inp.value.trim(); if(!text)return;
  if(!_rotEditTarefa)return;
  if(!_rotEditTarefa.updates)_rotEditTarefa.updates=[];
  var author=_authUser?(_authUser.name||_authUser.displayName||'Eu'):'Eu';
  _rotEditTarefa.updates.unshift({id:Date.now().toString(36),text:text,author:author,ts:new Date().toISOString()});
  inp.value='';
  rotRenderUpdates();
}
function rotRemoveUpdate(idx){
  if(_rotEditTarefa&&_rotEditTarefa.updates)
    _rotEditTarefa.updates.splice(idx,1);
  rotRenderUpdates();
}

async function rotSalvarTarefa(){
  var tid=document.getElementById('rot-tid').value;
  var body={
    titulo:document.getElementById('rot-titulo').value.trim(),
    fase:document.getElementById('rot-fase').value,
    responsavel:document.getElementById('rot-resp').value.trim(),
    data_prevista:document.getElementById('rot-data').value,
    status:document.getElementById('rot-status').value,
    tipo:document.getElementById('rot-tipo').value,
    nota:document.getElementById('rot-nota').value.trim(),
    ciclo_id:_rotCicloId,
    subitens:(_rotEditTarefa&&_rotEditTarefa.subitens)||[],
    updates:(_rotEditTarefa&&_rotEditTarefa.updates)||[],
  };
  if(!body.titulo){showToast('Título obrigatório.');return;}
  if(!_rotCicloId){showToast('Selecione um ciclo primeiro.');return;}
  if(tid){
    var updated=await api('PUT','/api/rotina/tarefas/'+tid,body);
    _rotTarefas=_rotTarefas.map(function(t){return t.id===tid?updated:t;});
  } else {
    var created=await api('POST','/api/rotina/tarefas',body);
    _rotTarefas.push(created);
  }
  rotCloseModal();
  rotRenderBoard(_rotTarefas);
  rotUpdateProgress();
}

async function rotDeletarTarefa(){
  var tid=document.getElementById('rot-tid').value;
  if(!tid||!confirm('Excluir esta tarefa?'))return;
  await api('DELETE','/api/rotina/tarefas/'+tid);
  _rotTarefas=_rotTarefas.filter(function(t){return t.id!==tid;});
  rotCloseModal();
  rotRenderBoard(_rotTarefas);
  rotUpdateProgress();
}


window.addEventListener('unhandledrejection',function(event){console.error(event.reason);});
window.addEventListener('focus',async function(){
  var editing=Array.from(document.querySelectorAll('.ov')).some(function(el){return !el.classList.contains('hide');});
  if(_authUser&&!editing)try{await loadAll();}catch(error){console.error(error);}
});
