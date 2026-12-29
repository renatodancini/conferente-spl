(()=>{
  const panel=$('#remote-print'),auto=$('#station-auto'),roll=$('#station-roll');
  const printer=$('#station-printer'),stateLine=$('#station-state');
  const post=(url,body)=>api('/station'+url,{method:'POST',body});
  const params=new URLSearchParams(location.search);
  let requested=params.get('station')||params.get('magStation');
  let pairCode=new URLSearchParams(location.hash.slice(1)).get('pair'),qrUntil=0;
  if(pairCode)history.replaceState(null,'',location.pathname+location.search);
  let station,epoch=0,timer,loading,known=false;
  const statuses={queued:'Na fila',sending:'Enviando',submitted:'Aceita pelo Windows',failed:'Falha. Confira a impressora',unknown:'Sem confirmação. Verifique o papel'};
  const warning=$('#queue-warning');
  function monitor(st,mobile){
    warning.hidden=true;
    if(!st.id||!st.edge_mode||st.needsPair)return;
    if(!st.online||!st.ready){
      warning.hidden=false;
      warning.textContent=(st.online?'Central pausada. Clique em Retomar impressão na central.':'Central offline. Abra a central no PC e navegador vinculados.')+
        (st.pending?' Há '+st.pending+' na fila. O envio será automático ao retomar. Não bipe novamente nem desvincule a estação.':'');
    }
    if(mobile||!isAdmin()||!navigator.locks)return;
    let local;
    try{local=JSON.parse(localStorage.getItem('edge-mag-v1'));}catch{return;}
    if(local?.id!==st.id||local.unit!==user.unit_id)return;
    const existing=$('#queue-backup');
    if(existing?.dataset.station===st.id)return;
    existing?.remove();
    const frame=document.createElement('iframe');
    frame.id='queue-backup';frame.dataset.station=st.id;
    frame.title='Central de impressão automática';
    frame.style.cssText='position:fixed;width:1px;height:1px;left:-100px;top:0;border:0';
    frame.src='/central-edge.html?backup=1&unit='+encodeURIComponent(local.unit);
    document.body.append(frame);
  }
  function clear(){
    warning.hidden=true;
    epoch++;clearTimeout(timer);panel.hidden=true;$('#edge-option').hidden=true;
    $('#station-help').textContent='';
    station=null;known=false;auto.checked=false;loading=null;
    $('#station-jobs').replaceChildren();$('#station-qr').removeAttribute('src');
    $('#station-paired').hidden=$('#station-setup').hidden=$('#station-choose').hidden=true;
  }
  async function update(){
    if(panel.hidden||!user)return;
    if(loading)return loading;
    const version=epoch;
    clearTimeout(timer);
    loading=(async()=>{
      try{
        if(pairCode&&requested&&conferenceOnly()){
          const code=pairCode;pairCode=null;
          await post('/pair',{station:requested,code});
          history.replaceState(null,'',location.pathname);
          localStorage.setItem('unit:'+user.id,user.unit_id);requested=null;
        }
        const st=await api('/station');
        if(version!==epoch)return;
        const mobile=conferenceOnly();
        const mismatch=requested&&requested!==st.id&&mobile;
        const changed=st.id!==station?.id||station?.needsPair;
        station=st;known=true;monitor(st,mobile);
        $('#station-setup').hidden=mobile||!!st.id||!isAdmin();
        const showEdge=!mobile&&isAdmin()&&(!st.id||st.edge_mode);
        $('#edge-option').hidden=!showEdge;
        if(showEdge){
          $('#edge-open').href='/central-edge.html?unit='+encodeURIComponent(user.unit_id);
          $('#edge-open').textContent=st.id?'Reabrir central neste navegador':'Abrir central neste navegador';
          $('#edge-info').textContent=st.edge_mode?'Mantenha esta tela ou a central aberta no navegador vinculado. A fila é retomada automaticamente.':'Reserve o Chrome ou o Edge 144+ para a central. A impressão silenciosa afeta todos os sites desse navegador. Use o outro navegador para a conferência normal no PC.';
        }
        if(st.edge_mode&&mobile&&!st.needsPair)$('#station-mobile-note').textContent='Celular pareado. Com a opção marcada, a impressão é automática, sem confirmação no PC.';
        else $('#station-mobile-note').textContent='';
        statuses.submitted=st.edge_mode?'Enviada ao navegador':'Aceita pelo Windows';
        $('#station-remove').hidden=!isAdmin();
        if(!mobile&&!st.id&&!isAdmin()){stateLine.textContent=user.unit+' · Ainda não há QR Code. Peça ao administrador para vincular a impressora desta filial.';return;}
        $('#station-paired').hidden=!st.id||!!mismatch||!!st.needsPair;
        if(st.needsPair){
          auto.checked=false;
          stateLine.textContent='Contagem sem impressão. Para imprimir, leia o QR Code da Central de impressão do PC desta filial.';
          return;
        }
        $('#station-mobile').hidden=!mobile;
        $('#station-desktop').hidden=mobile;
        if(!st.id||mismatch){
          stateLine.textContent=mismatch?'QR Code inválido ou antigo. Abra o QR atual da estação.':user.unit+' · Nenhuma impressora vinculada. O QR Code aparece no PC após a configuração pelo administrador.';
          auto.checked=false;
          return;
        }
        if(changed)auto.checked=localStorage.getItem('auto:'+st.id)!=='off';
        if(!mobile&&(changed||Date.now()>=qrUntil||!$('#station-qr').hasAttribute('src'))){
          const qr=await api('/station/qr');
          if(version!==epoch)return;
          $('#station-qr').src=qr.image;qrUntil=Date.now()+240000;
        }
        const status=!st.online?'PC offline':st.ready?'Estação online':st.edge_mode?'Central pausada':'Impressora indisponível';
        const last=st.jobs[0];
        stateLine.textContent=user.unit+' · '+st.printer+' · '+status+' · '+st.pending+' na fila'+(last?' · '+last.code+' — '+statuses[last.status]:'');
        const html=st.jobs.map(j=>'<div>'+esc(new Date(j.created).toLocaleString('pt-BR'))+' · '+esc(j.code)+' · '+statuses[j.status]+
          (['failed','submitted','unknown'].includes(j.status)?' <button type="button" data-repeat="'+j.id+'">Reimprimir</button>':'')+'</div>').join('')||'Nenhuma etiqueta enviada pelo celular.';
        if($('#station-jobs').innerHTML!==html)$('#station-jobs').innerHTML=html;
      }catch(e){if(version===epoch)stateLine.textContent='Central sem conexão. '+e.message;}
      finally{
        if(version===epoch){
          loading=null;
          timer=setTimeout(update,station?.pending||station?.jobs?.[0]?.status==='sending'?2500:15000);
        }
      }
    })();
    return loading;
  }
  function configure(){
    clear();
    if(!user||user.role==='counter')return;
    if(user.all_units||activeUnit==='all'||user.role==='admin'&&user.unit_id!==user.home_unit_id){
      panel.hidden=false;
      stateLine.textContent='Selecione a filial do recebimento no topo da tela para configurar a impressora e ver o QR Code.';
      return;
    }
    roll.parentElement.hidden=user.company!=='MAGPARANA';
    $('#station-size').hidden=user.company!=='JUMASA';
    $('#remote-width').value=paper().widthMm;
    $('#remote-height').value=paper().heightMm;
    panel.hidden=false;
    stateLine.textContent='Buscando estação…';
    roll.value=localStorage.getItem(rollKey())==='blank'?'blank':'preprinted';
    update();
  }
  auto.onchange=()=>localStorage.setItem('auto:'+station.id,auto.checked?'on':'off');
  roll.onchange=()=>{
    localStorage.setItem(rollKey(),roll.value);
    for(const field of rollSelectors)field.value=roll.value;
  };
  $('#station-find').onclick=()=>task(async()=>{
    const help=$('#station-help');
    help.textContent='Buscando o conector local. Autorize a conexão se o Windows ou o navegador solicitar.';
    $('#station-choose').hidden=true;
    try{
    const data=await ConferenciaPrinter.connect(true);
    printer.replaceChildren(...data.printers.map(p=>new Option(p,p)));
    if(!printer.options.length)throw Error('Nenhuma impressora física instalada.');
    $('#station-choose').hidden=false;
    help.textContent='Conector ativo. Selecione a térmica da filial e clique em Vincular impressora.';
    }catch(error){help.textContent=error.message;throw error;}
  });
  $('#station-register').onclick=()=>task(async()=>{
    if(!printer.value)return;
    const name=printer.value;
    const binding=await post('',{printer:name});
    try{await ConferenciaPrinter.remote(name,binding.token);}
    catch(e){await post('/remove',{station:binding.id});throw e;}
    finally{await update();}
    $('#station-desktop details').open=true;
  });
  $('#station-remove').onclick=()=>task(async()=>{
    if(!confirm('Desvincular a estação e cancelar as etiquetas ainda na fila?'))return;
    await post('/remove',{station:station.id});
    configure();
  });
  $('#station-jobs').onclick=e=>{
    const id=e.target.dataset.repeat;
    if(id&&confirm('Enviar mais uma cópia? Confira antes se a etiqueta já saiu.'))task(async()=>{
      await post('/reprint',{station:station.id,id});await update();
    });
  };
  window.remotePrint={configure,clear,update,async options(){
    if(panel.hidden)return;
    if(!known)await update();
    if(!known||requested&&requested!==station.id)throw Error('Verifique a conexão da estação antes de bipar.');
    if(station.needsPair)return;
    if(station.id&&auto.checked){
      const options={station:station.id,preprinted:roll.value!=='blank'};
      if(user.company==='JUMASA'){
        const widthMm=Number($('#remote-width').value),heightMm=Number($('#remote-height').value);
        if(!(widthMm>=80&&widthMm<=120&&heightMm>=25&&heightMm<=70))throw Error('Confira o tamanho da etiqueta Jumasa.');
        localStorage.setItem(paperKey(),[widthMm,heightMm].join(','));
        Object.assign(options,{widthMm,heightMm});
      }
      return options;
    }
  }};
})();
