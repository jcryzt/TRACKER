/* Tracker — Calendário */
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
  var fSize = compact ? '11px' : '12px';

  for(var i=0;i<first;i++){
    var e=document.createElement('div');
    e.style.cssText='background:var(--bg);padding:'+(compact?'4px':'8px')+';min-height:'+cellH;
    grid.appendChild(e);
  }
  for(var d=1;d<=days;d++){
    var dateStr = _calYear+'-'+String(_calMonth+1).padStart(2,'0')+'-'+String(d).padStart(2,'0');
    var dayEntries = _calEntries.filter(function(e){return e.data===dateStr;});
    var isToday = new Date(_calYear,_calMonth,d).getTime()===today.getTime();
    var cell = document.createElement('div');
    cell.style.cssText='background:'+(isToday?'var(--accent-bg)':'var(--bg2)')+';padding:'+(compact?'4px':'8px')+';min-height:'+cellH+';cursor:pointer;transition:background .15s;position:relative';
    cell.onmouseenter=function(){this.style.background='var(--bg3)';};
    cell.onmouseleave=(function(it){return function(){this.style.background=it?'var(--accent-bg)':'var(--bg2)';};})(isToday);
    var dayNum = document.createElement('div');
    dayNum.style.cssText='font-size:'+(compact?'10px':'12px')+';font-weight:'+(isToday?'700':'500')+';color:'+(isToday?'var(--cyan)':'var(--muted)')+';margin-bottom:3px';
    dayNum.textContent = d;
    cell.appendChild(dayNum);
    dayEntries.forEach(function(ev){
      var tag=document.createElement('div');
      var c=CRIT_COLOR[ev.criticidade]||'#64748b';
      tag.className='cal-tag'+(compact?' cal-tag-compact':'');
      tag.style.cssText='font-size:'+fSize+';border-left-color:'+c;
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
      cell.onmouseleave=(function(btn,it){return function(){btn.style.opacity='0';this.style.background=it?'var(--accent-bg)':'var(--bg2)';};})(addBtn,isToday);
      cell.appendChild(addBtn);
    }
    grid.appendChild(cell);
  }
  // completa a última semana para a grade não ficar com buraco
  var resto=(7-(first+days)%7)%7;
  for(var k=0;k<resto;k++){
    var f=document.createElement('div');
    f.style.cssText='background:var(--bg);padding:'+(compact?'4px':'8px')+';min-height:'+cellH;
    grid.appendChild(f);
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
