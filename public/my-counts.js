(() => {
  const open=$('#my-counts-open'), dialog=$('#stock'),job=$('#count-job'),list=$('#count-list');
  const form=$('#count-confirm'), {amount,code,missing,note}=form.elements;
  const msg=$('#count-msg'), status=$('#count-status'), search=$('#count-search');
  const visible=()=>dialog.open&&!$('#my-counts').hidden;
  let available=false,previewId='',preferred='';
  const simulated=new Map();
  let rows=[],selected,limit=40,saving=false,epoch=0;
  const fmt=n=>Number(n).toLocaleString('pt-BR',{maximumFractionDigits:6});
  const warn=text=>{msg.textContent=text;msg.className='error';};
  const info=text=>{msg.textContent=text;msg.className='';};
  const key=s=>ConferenciaBarcode.normalize(s);
  const delta=row=>scaled(row.counted)-scaled(row.expected);
  const difference=n=>n===0n?'Saldo exato':(n>0n?'Sobra de ':'Falta de ')+fmt(Number(n>0n?n:-n)/1e6);
  async function request(path='',body){
    const prefix=previewId?'/api/count-preview/'+encodeURIComponent(previewId):'/api/my-counts';
    const response=await fetch(prefix+path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});
    const data=await response.json();
    if(response.status===401)showLogin();
    if(!response.ok)throw Error(data.error);
    return data;
  }
  async function refresh(){
    if(!user||document.hidden||saving||$('#camera').open)return;
    const token=++epoch;
    try{
      const jobs=await request();
      if(token!==epoch)return;
      const left=jobs.reduce((n,j)=>n+j.total-j.done,0);
      available=jobs.length>0;
      if(!previewId){
        $('#stock-link').hidden=!user?.canInventory&&!available;
        $('#count-badge').hidden=!left;
        $('#count-badge').textContent=left.toLocaleString('pt-BR');
        $('#count-badge').setAttribute('aria-label',left+' pendentes');
        $('#stock-personal-view').textContent='Minhas contagens'+(available?' · '+left:'');
      }
      const target=!previewId&&location.hash.match(/^#contagem\/([0-9a-f-]{36})$/)?.[1];
      if(target&&available&&!dialog.open&&busy){setTimeout(()=>{if(user&&!dialog.open)refresh();},600);return;}
      if(target&&available&&!dialog.open&&!busy&&!document.querySelector('dialog[open]')){
        open.click();
        if(!$('#my-counts').hidden)return;
        if(dialog.open)$('#stock-personal-view').click();
        return;
      }
      if(!visible())return;
      $('#count-empty').hidden=available;
      $('#count-empty').textContent=previewId?'A conta selecionada não tem inventários em aberto.':user.role==='superadmin'?'Sua conta não tem inventários atribuídos. Selecione um participante acima para testar a contagem dele.':'Você não tem inventários atribuídos no momento. As próximas contagens aparecerão aqui assim que forem iniciadas.';
      list.hidden=!available;
      if(!available){rows=[];job.replaceChildren();info('');draw();return;}
      const previous=preferred||target||job.value;preferred='';
      if(target)history.replaceState(null,'',location.pathname+location.search);
      job.replaceChildren(...jobs.map(j=>new Option(j.name+' · '+j.unit,j.id)));
      if(jobs.some(j=>j.id===previous))job.value=previous;
      await load();
    }catch(e){if(visible())warn(e.message);}
  }
  async function load(){
    const token=++epoch;
    rows=[];limit=40;search.value='';status.value='pending';info('');
    draw();
    if(!job.value)return;
    try{
      const data=await request('/'+job.value);
      if(token!==epoch)return;
      rows=data.map(row=>simulated.get(job.value+'|'+row.code)||row);
      draw();
    }catch(e){warn(e.message);}
  }
  function draw(){
    const done=rows.filter(i=>i.verified_at);
    const errors=done.filter(i=>delta(i)!==0n);
    $('#count-progress').textContent=done.length+' de '+rows.length+' · '+errors.length+' divergências';
    const source=status.value==='pending'?rows.filter(i=>!i.verified_at):status.value==='diff'?errors:done;
    const term=key(search.value);
    const matches=source.filter(i=>key(i.code+' '+i.description).includes(term));
    $('#count-items').innerHTML=matches.slice(0,limit).map(i=>'<button data-code="'+esc(i.code)+'"><b>'+esc(i.code)+'</b> · '+esc(i.description)+'<small>Previsto: '+fmt(i.expected)+(i.verified_at?' · Contado: '+fmt(i.counted)+' · '+difference(delta(i))+' '+esc(i.count_note):' · Conferir ›')+'</small></button>').join('')||'<p>Nenhuma tarefa nesta seleção.</p>';
    $('#count-more').hidden=matches.length<=limit;
    $('#count-camera').hidden=!ConferenciaDevice.cameraAllowed()||status.value!=='pending';
    $('#count-scan').hidden=status.value!=='pending';
  }
  function update(){
    if(!selected)return;
    const value=amount.value.trim().replace(',','.');
    const valid=/^\d+(\.\d{1,6})?$/.test(value);
    const diff=valid?scaled(value)-scaled(selected.expected):0n;
    note.required=missing.checked||diff!==0n;
    $('#count-delta').textContent=valid?difference(diff)+(note.required?' · Informe o motivo.':''):'';
    $('#count-save').disabled=saving||!valid;
  }
  function back(){
    selected=null;form.reset();form.hidden=true;list.hidden=false;
    amount.readOnly=false;code.disabled=false;
    info('');draw();
  }
  function choose(row,read=''){
    if(!row)return warn('O código não está na sua lista. Confira a peça e o inventário.');
    if(row.verified_at)return warn('Peça já conferida: '+difference(delta(row))+' '+(row.count_note||''));
    selected=row;form.reset();$('#count-read').hidden=false;list.hidden=true;form.hidden=false;info('');
    $('#count-title').textContent=row.code+' · '+row.description;
    $('#count-expected').textContent='Saldo previsto: '+fmt(row.expected);
    $('#count-read-camera').hidden=!ConferenciaDevice.cameraAllowed();
    code.value=read;code.required=true;
    amount.readOnly=false;code.disabled=false;
    update();(read?amount:code).focus();
  }
  function parse(raw){
    const direct=rows.find(i=>key(i.code)===key(raw));
    if(direct)return direct;
    try{return rows.find(i=>key(i.code)===key(ConferenciaBarcode.parse(raw).code));}catch{return null;}
  }
  function read(raw){
    if(!visible())return;
    if(!selected)return choose(parse(raw),raw);
    code.value=raw;
    if(parse(raw)!==selected)return warn('Código diferente da peça selecionada.');
    info('Código conferido.');amount.focus();
  }

  async function record(row,scan,value,reason='',absent=false){
    const id=job.value;
    const result=await request('/'+id,{code:row.code,scan,amount:value,note:reason,missing:absent});
    if(!visible()||id!==job.value||!rows.includes(row))return;
    if(result.preview)simulated.set(id+'|'+result.code,result);
    Object.assign(row,result);
    return result;
  }
  function startCounting(){
    if(saving||!job.value||!rows.length)return;
    if(selected&&amount.value&&(!/^\d+([.,]\d{1,6})?$/.test(amount.value)||parse(code.value)!==selected)){
      return warn('Confira o código e a quantidade ou limpe a quantidade antes de bipar.');
    }
    epoch++;
    let draft=null,required=selected,interrupted=false;
    const line=()=>draft.row.code+' · '+fmt(draft.value)+' de '+fmt(draft.row.expected)+' · '+draft.row.description;
    if(selected&&amount.value){
      draft={row:selected,raw:code.value,value:amount.value.replace(',','.')};
    }
    function review(message){
      if(!draft||!visible()||!rows.includes(draft.row))return;
      const {row,raw,value}=draft;
      draft=null;
      const reason=selected===row?note.value:'';
      choose(row,raw);
      amount.value=value;note.value=reason;update();
      warn(message);
      if(note.required)note.focus();
    }
    async function scan(raw,leave){
      if(!visible())return {close:true};
      const row=raw?parse(raw):null;
      if(raw&&!row)return {message:'Código fora da sua lista. Leitura ignorada.'};
      if(row?.verified_at)return {message:row.code+' já conferido.'};
      if(row&&required&&!draft&&row!==required)return {message:'Bipe a peça selecionada: '+required.code};
      if(draft&&row!==draft.row){
        if(scaled(draft.value)!==scaled(draft.row.expected)){
          review('Confirme a divergência após informar o motivo.'+(row?' Depois, bipe novamente '+row.code+'.':''));
          return {close:true};
        }
        saving=true;
        try{
          const result=await record(draft.row,draft.raw,draft.value);
          if(!result)return {close:true};
          draft=null;required=null;
          back();
        }catch(error){
          review(error.message);
          return {close:true};
        }finally{saving=false;update();}
      }
      if(leave){
        status.value='done';search.value='';limit=40;back();
        return {close:true};
      }
      if(!row)return {line:previewId?'Simulação concluída · Próximo código':'Código salvo · Bipe a próxima peça'};
      const qty=key(row.code)===key(raw)?'1':ConferenciaBarcode.parse(raw).quantity;
      draft={row,raw,value:ConferenciaBarcode.add(draft?.value||'0',qty)};
      if(interrupted)review('Leitura interrompida. Confira a quantidade antes de salvar.');
      return interrupted?{close:true}:{line:line()};
    }
    scan.pending=()=>!!draft;
    scan.initial=draft?line():required?'Bipe '+required.code:'';
    scan.interrupt=()=>{interrupted=true;if(!saving)review('Leitura interrompida. Confira a quantidade antes de salvar.');};
    window.countCamera(scan);
  }
  $('#count-camera').onclick=$('#count-read-camera').onclick=startCounting;
  $('#count-scan').onsubmit=e=>{e.preventDefault();read(e.target.elements.raw.value);e.target.reset();};
  code.onkeydown=e=>{if(e.key==='Enter'||e.key==='Tab'){e.preventDefault();read(code.value);}};
  $('#count-items').onclick=e=>{const el=e.target.closest('[data-code]');if(el)choose(rows.find(i=>i.code===el.dataset.code));};
  $('#count-more').onclick=()=>{limit+=40;draw();};
  search.oninput=status.onchange=()=>{limit=40;draw();};
  missing.onchange=()=>{
    amount.readOnly=code.disabled=missing.checked;
    $('#count-read').hidden=missing.checked;
    amount.value=missing.checked?'0':'';
    update();
  };
  amount.oninput=update;
  form.onsubmit=async e=>{
    e.preventDefault();
    if(saving||!selected)return;
    if(!missing.checked&&parse(code.value)!==selected)return warn('Código diferente da peça selecionada.');
    const value=amount.value.trim().replace(',','.');
    if(!/^\d+(\.\d{1,6})?$/.test(value))return warn('Quantidade inválida.');
    if(scaled(value)!==scaled(selected.expected)&&!await window.stockQuestion(difference(scaled(value)-scaled(selected.expected))+'. Registrar divergência?'))return;
    saving=true;update();
    try{
      const result=await record(selected,code.value,value,note.value,missing.checked);
      if(!result)return;
      back();info(result.code+' · '+difference(delta(result))+(result.preview?' · Simulação sem gravação':' · Salvo'));
    }catch(err){warn(err.message);}finally{saving=false;update();}
  };
  $('#count-back').onclick=()=>{if(!saving)back();};
  $('#count-refresh').onclick=refresh;
  job.onchange=load;
  function clear(){
    previewId=preferred='';simulated.clear();$('#count-empty').hidden=true;
    epoch++;$('#count-badge').hidden=true;
    available=false;rows=[];job.replaceChildren();back();list.hidden=true;
    $('#count-title').textContent=$('#count-expected').textContent=$('#count-delta').textContent='';
    search.value='';$('#count-scan').reset();
  }

  window.countTasks={clear,refresh,preview(id,inventory){previewId=id;preferred=inventory;},get testing(){return !!previewId;},get saving(){return saving;},get available(){return available;}};
  async function refreshIfChanged(){
    const token=epoch;
    try{
      const jobs=await request();
      if(epoch!==token||selected||saving||!visible())return;
      const active=jobs.find(i=>i.id===job.value);
      if(jobs.length!==job.options.length||active&&(active.total!==rows.length||active.done!==rows.filter(i=>i.verified_at).length)||(!active&&job.value))await refresh();
    }catch(e){if(visible())warn(e.message);}
  }
  const check=()=>{if(!dialog.open&&user&&!$('#workspace').hidden)refresh();else if(visible()&&user&&!previewId&&!selected&&!saving&&!document.querySelector('#camera[open]'))refreshIfChanged();};
  document.addEventListener('visibilitychange',check);
  window.addEventListener('hashchange',check);
  setInterval(check,15000);
  check();
})();
