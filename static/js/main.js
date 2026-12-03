/* Tracker — Atalhos de teclado e inicialização — carregar por último */
// ── KEYBOARD ──────────────────────────────────────────────────────────────────
document.addEventListener('keydown',function(e){
  if(e.key==='Escape'){
    ['ov-item','ov-proj','ov-mapa','ov-seeds','ov-contacts','ov-calendario','ov-users'].forEach(function(id){document.getElementById(id).classList.add('hide');});
  }
  if((e.metaKey||e.ctrlKey)&&e.key==='n'){e.preventDefault();openItemModal();}
});
['ov-item','ov-proj','ov-mapa'].forEach(function(id){document.getElementById(id).addEventListener('click',function(e){if(e.target===this)this.classList.add('hide');});});

checkAuth();

// Polling: atualiza last_seen a cada 60s (mantém presença online)
setInterval(async function(){
  try{ await api('GET','/api/me'); }catch(e){}
}, 60000);

window.addEventListener('unhandledrejection',function(event){console.error(event.reason);});
window.addEventListener('focus',async function(){
  var editing=Array.from(document.querySelectorAll('.ov')).some(function(el){return !el.classList.contains('hide');});
  if(_authUser&&!editing)try{await loadAll();}catch(error){console.error(error);}
});
