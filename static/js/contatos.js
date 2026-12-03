/* Tracker — Contatos (modal usado pelo cadastro de itens) */
// ── CONTACTS ──────────────────────────────────────────────────────────────────
function openContactModal(){
  if(!_contacts.length) loadUsersAndContacts().then(function(){renderContactsList();});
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
}
