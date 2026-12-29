(()=>{
  const $=id=>document.getElementById(id);
  const tell=s=>$('status').textContent=s;
  const configKey='edge-mag-v1';
  const params=new URLSearchParams(location.search);
  const backup=params.has('backup')&&window!==window.top;
  const saved=()=>JSON.parse(localStorage.getItem(configKey)||'null');
  const unit=params.get('unit')||saved()?.unit;
  let profile,branch,station,ack,paused=false,printing=false,qrTimer,ended=false;
  async function api(path,body){
    const response=await fetch('/api/station'+path,{
      method:body?'POST':'GET',headers:{'Content-Type':'application/json','X-Unit-Id':unit},
      body:body?JSON.stringify(body):undefined,cache:'no-store',signal:AbortSignal.timeout(15000)
    });
    const result=await response.json();
    if(!response.ok)throw Object.assign(Error(result.error),{status:response.status});
    return result;
  }
  async function print(label){
    if(printing||label.company!==profile.company)throw Error('Etiqueta inválida ou impressão em andamento.');
    printing=true;
    try{
      if(label.company==='MAGPARANA'&&!label.preprinted){
        const logo=new Image();logo.src='/print-agent/massey-logo.png';await logo.decode();
      }
      $('print-area').innerHTML=conferenciaLabel(label);
      const rule=document.createElement('style');
      rule.id='paper';
      const style=$('print-area').firstElementChild.style;
      rule.textContent='@page{size:'+(style.width||'100mm')+' '+(style.height||'25mm')+';margin:0}';
      $('paper')?.remove();document.head.append(rule);
      await document.fonts.ready;
      await new Promise((resolve,reject)=>{
        const clean=()=>{clearTimeout(timeout);window.removeEventListener('afterprint',finished);};
        const finished=()=>{clean();resolve();};
        const timeout=setTimeout(()=>{clean();reject(Error('O navegador não confirmou o fim da impressão. Confira a térmica.'));},45000);
        window.addEventListener('afterprint',finished);
        try{window.print();}catch(e){clean();reject(e);}
      });
    }finally{printing=false;$('print-area').replaceChildren();}
  }
  async function qr(){
    clearTimeout(qrTimer);
    try{
      const data=await api('/qr');
      if(ended)return;
      $('qr').src=data.image;$('qr').hidden=false;$('qr-help').textContent='';
    }catch{
      $('qr').hidden=true;
      $('qr-help').textContent='Para conectar outro celular, entre novamente no Conferente neste navegador. Os celulares pareados continuam funcionando.';
    }
    if(!ended)qrTimer=setTimeout(qr,$('qr').hidden?30000:240000);
  }
  async function poll(){
    let delay=2500;
    try{
      const {job}=await api('/poll',{edge:true,printer:station.printer,station:station.id,ready:!paused,ack});
      ack=undefined;
      tell(paused?'Central pausada. As etiquetas permanecem na fila.':'Central ativa • impressão automática sem confirmação no PC');
      if(job){
        try{
          tell('Enviando '+job.payload.code+' à impressora padrão…');
          await print(job.payload.label);
          ack={id:job.id,status:'submitted'};
          $('last').textContent='Último envio ao navegador · '+job.payload.code+' · '+new Date().toLocaleTimeString('pt-BR');
        }catch(e){
          ack={id:job.id,status:'failed'};
          $('last').textContent=e.message+' Verifique o papel antes de reimprimir.';
          pause(true);
        }
        delay=100;
      }
    }catch(e){
      if(e.status===401){
        ended=true;release?.();clearTimeout(qrTimer);$('running').hidden=true;if(saved()?.id===station.id)localStorage.removeItem(configKey);
        tell('Esta central foi desvinculada ou perdeu a autorização. Volte ao Conferente para configurá-la.');
        return;
      }
      tell('Sem conexão com a fila. Tentando novamente…');delay=6000;
    }
    if(handOver&&!ack){release();return;}
    timer=setTimeout(()=>{timer=null;poll();},delay);
  }
  function pause(value){
    paused=value;$('stop').textContent=paused?'Retomar impressão':'Pausar esta central';
    localStorage.setItem('edge-paused:'+station.id,String(paused));
    tell(paused?'Pausando após o pedido em andamento…':'Retomando a fila…');
  }
  $('stop').onclick=()=>pause(!paused);
  function start(st){
    station=st;
    profile??=ConferenciaBrands.profile(st.company||'MAGPARANA');
    branch??=st.branch;
    $('branch').textContent=branch||profile.dealer;
    localStorage.setItem(configKey,JSON.stringify({id:st.id,unit,printer:st.printer,company:profile.company,branch}));
    $('setup').hidden=true;$('running').hidden=false;
    pause(localStorage.getItem('edge-paused:'+st.id)==='true');
    poll();if(!backup)qr();
  }
  $('test').onclick=async()=>{
    $('test').disabled=true;$('verify').hidden=true;$('confirmed').checked=false;$('activate').disabled=true;
    try{
      await print({...profile,branch,code:'TESTE',description:'TESTE DE IMPRESSÃO',location:'TESTE',quantity:'1',preprinted:true});
      $('verify').hidden=false;tell('Confira se saiu uma etiqueta de teste sem intervenção no PC.');
    }catch(e){tell(e.message);}finally{$('test').disabled=false;}
  };
  $('confirmed').onchange=()=>{$('activate').disabled=!$('confirmed').checked;};
  $('activate').onclick=async()=>{
    if(!$('confirmed').checked||$('verify').hidden)return;
    $('activate').disabled=true;
    try{start(await api('',{edge:true,tested:true}));}
    catch(e){tell(e.message);$('activate').disabled=false;}
  };
  async function init(){
    if(!unit)return tell('Abra a central pelo menu de impressão da filial.');
    if(!navigator.userAgent.includes('Windows')||Number(navigator.userAgent.match(/(?:Edg|Chrome)\/(\d+)/)?.[1]||0)<144)
      return tell('Abra este endereço no Chrome ou Edge 144 ou superior no Windows.');
    if(saved()?.unit===unit)return start(saved());
    try{
      const current=await api('');
      if(current.id)return tell('Já existe uma estação nesta filial. Use o PC vinculado ou desvincule a estação no Conferente antes de trocar.');
      profile=ConferenciaBrands.profile(current.company);
      branch=current.branch;
      $('branch').textContent=branch||profile.dealer;
      $('size').textContent=profile.widthMm+' × '+profile.heightMm+' mm'+(profile.company==='JUMASA'?' (padrão, ajuste conforme o rolo no celular e no driver)':'');
      tell('Teste inicial necessário. O site não consegue ler a política de impressão do navegador.');
      $('setup').hidden=false;
    }catch(e){tell(e.message+' Entre no Conferente e abra a central na filial.');}
  }
  const channel=new BroadcastChannel('conferente-print-control');
  let release,timer,handOver=false;
  channel.onmessage=({data})=>{
    if(backup&&data==='foreground'&&release){
      handOver=true;
      if(timer&&!ack){clearTimeout(timer);release();}
    }
  };
  async function ownQueue(){
    await navigator.locks.request('conferente-edge-print',{ifAvailable:!backup},async lock=>{
    if(!lock){
      tell('A central já está aberta em outra janela deste navegador.');
      channel.postMessage('foreground');
      if(!backup)setTimeout(ownQueue,3500);
      return;
    }
    if(backup&&saved()?.unit!==unit)return;
    handOver=false;timer=null;
    const done=new Promise(resolve=>{release=resolve;});
    await init();
    if(!$('setup').hidden||station)await done;
    release=null;
    });
    if(backup&&handOver)setTimeout(ownQueue,5500);
  }
  if(backup)ownQueue();
  else{channel.postMessage('foreground');setTimeout(ownQueue,250);}
})();