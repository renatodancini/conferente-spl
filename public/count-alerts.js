(() => {
  const buttons=document.querySelectorAll('[data-count-alert]');
  const supported='Notification' in window&&'serviceWorker' in navigator&&'PushManager' in window;
  const status=text=>buttons.forEach(b=>b.nextElementSibling.textContent=text);
  let enabled=false;
  function display(value){
    enabled=value;
    buttons.forEach(b=>b.textContent=value?'Desativar notificações de estoque':'Ativar notificações de estoque');
  }
  const send=body=>api('/count-push',{method:'POST',body});
  async function subscription(){
    const reg=await navigator.serviceWorker.getRegistration();
    return reg?.pushManager.getSubscription();
  }
  async function sync(){
    if(!supported||!user)return;
    const owner=user.id;
    const sub=await subscription();
    if(!user||owner!==user.id)return;
    if(sub&&localStorage.getItem('stock-alerts')===owner&&Notification.permission==='granted'){
      await send(sub.toJSON());display(true);
    }else display(false);
  }
  async function detach(){
    display(false);status('');
    localStorage.removeItem('stock-alerts');
    if(!supported)return;
    const sub=await subscription();
    if(sub){
      try{await send({endpoint:sub.endpoint,remove:true});}
      finally{await sub.unsubscribe();}
    }
  }
  async function toggle(){
    if(!supported)return status('Abra o app instalado na tela de início de um celular compatível.');
    buttons.forEach(b=>b.disabled=true);
    try{
      if(enabled){await detach();return status('Notificações desativadas neste aparelho.');}
      const permission=await Notification.requestPermission();
      if(permission!=='granted')return status('Permita notificações nas configurações do aparelho para receber avisos.');
      const {publicKey}=await api('/count-push');
      if(!publicKey)return status('Notificações ainda não configuradas no servidor.');
      const reg=await navigator.serviceWorker.ready;
      const sub=await reg.pushManager.getSubscription()||await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:Uint8Array.from(atob(publicKey.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0))});
      await send(sub.toJSON());
      localStorage.setItem('stock-alerts',user.id);
      display(true);status('Este aparelho receberá avisos de novas contagens.');
    }catch{status('Falha ao ativar ou desativar notificações. Verifique as permissões e tente novamente.');}
    finally{buttons.forEach(b=>b.disabled=false);}
  }
  for(const button of buttons)button.onclick=toggle;
  navigator.serviceWorker?.addEventListener('message',event=>{
    if(event.data?.type==='counts-updated'&&!window.countTasks.testing&&(!document.querySelector('dialog[open]')||(user?.role==='counter'&&$('#count-confirm').hidden)))window.countTasks.refresh();
  });
  window.countAlerts={sync:()=>sync().catch(()=>display(false)),detach};
  if(user)window.countAlerts.sync();
})();
