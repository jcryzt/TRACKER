/* Tracker — Seeds (snapshots) */
// ══ SEEDS ════════════════════════════════════════════════════════════════
var _seedsData = [];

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
