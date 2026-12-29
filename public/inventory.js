(() => {
  const dialog=$('#stock'), list=$('#stock-list'), create=$('#stock-create');
  const scan=$('#stock-scan'), field=scan.elements.code, message=$('#stock-message');
  const branch=$('#stock-branch'),manage=$('#stock-management'),personal=$('#my-counts');
  const request=(path='',body)=>api('/inventory'+path,{unitId:branch.value,...(body===undefined?{}:{method:'POST',body})});
  const format=n=>n==null?'—':Number(n).toLocaleString('pt-BR',{maximumFractionDigits:6});
  let record, pending=0, queue=Promise.resolve();
  function run(action){
    pending++;
    branch.disabled=$('#stock-new').disabled=list.disabled=true;
    queue=queue.then(async()=>{
      message.classList.remove('error');
      message.textContent='';
      try{await action();}
      catch(error){if(team.open)resultText.textContent=error.message;message.classList.add('error');message.textContent=error.message;}
      finally{branch.disabled=$('#stock-new').disabled=list.disabled=--pending>0;}
    });
  }
  let page=0;
  const search=$('#stock-pages input');
  $('#stock-prev').onclick=()=>{page--;drawTable();};
  $('#stock-next').onclick=()=>{page++;drawTable();};
  search.oninput=()=>{page=0;drawTable();};
  const team=$('#team'), people=$('#team-people');
  function progress(){
    const assigned=record.lines.filter(i=>i.assigned_to);
    const done=assigned.filter(i=>i.verified_at);
    const errors=done.filter(i=>Number(i.difference)!==0);
    team.querySelector('summary').textContent='Equipe de contagem'+(assigned.length?' · '+done.length+'/'+assigned.length+' conferidos · '+errors.length+' divergências':'');
    for(const mark of people.querySelectorAll('input')){
      const own=assigned.filter(i=>i.assigned_to===mark.value);
      mark.parentElement.querySelector('small').textContent=own.filter(i=>i.verified_at).length+' / '+own.length;
    }
    estimate();
  }
  const resultText=$('#team-result');
  const chosen=()=>Array.from(people.querySelectorAll('input:checked'),el=>el.value);
  const matchingPlan=ids=>ids.length===record.team_plan.length&&ids.every((id,i)=>id===record.team_plan[i]);
  const remaining=()=>record.lines.filter(i=>i.expected!=null&&!i.verified_at&&!Number(i.counted)).length;
  function estimate(){
    const ids=chosen(),size=ids.length,n=remaining();
    const ready=!!size&&size<=n&&!record.closed;
    const existing=record.lines.some(i=>i.assigned_to);
    let position=0;
    for(const mark of people.querySelectorAll('input')){
      mark.closest('label').querySelector('b').textContent=mark.checked?(Math.floor(n/size)+(position++<n%size?1:0))+' códigos':'';
    }
    $('#team-info').textContent=n+' pendentes · '+size+' selecionados'+(size>n?' · Reduza a equipe':'');
    const sameAssignments=existing&&ids.length===people.querySelectorAll('[data-assigned="true"]').length&&ids.every(id=>people.querySelector('[value="'+id+'"]').dataset.assigned==='true');
    $('#team-assign').disabled=!ready||matchingPlan(ids)||sameAssignments;
    $('#team-start').disabled=!ready||sameAssignments;
    $('#team-start').textContent=existing?'▶ Redistribuir e avisar':'▶ Iniciar contagem';
  }
  async function loadPeople(keep=null){
    const data=await request('/'+record.id+'/team');
    const selection=keep||record.team_plan;
    if(!keep)resultText.textContent=record.team_plan.length?'Equipe salva. Confira as quantidades antes de iniciar.':'';
    people.innerHTML=data.map(p=>'<label><input type="checkbox" data-assigned="'+(p.total>p.done)+'" value="'+esc(p.id)+'" '+((keep||selection.length?selection.includes(p.id):p.total>p.done)?'checked':'')+'><span>'+esc(p.email)+'<br>'+esc(ConferenciaBrands.companies[p.company]||p.company)+' · '+esc(p.unit)+' · '+(p.push?'Push ativo':'Sem push')+'</span><small></small><b></b></label>').join('');
    const testList=$('#team-preview-person');
    const last=testList.value;
    testList.replaceChildren(new Option('Selecionar usuário para teste',''),...data.map(p=>new Option(p.email,p.id)));
    if(last)testList.value=last;
    $('#team-preview').disabled=!testList.value;
    $('#team-search').value='';
    $('#team-available').textContent=data.length+' usuários ativos · Todas as empresas e filiais';
    progress();
  }
  $('#team-search').oninput=e=>{
    const clean=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
    const term=clean(e.target.value.trim());
    for(const label of people.children)label.hidden=!clean(label.textContent).includes(term);
  };
  people.onchange=()=>{resultText.textContent='';estimate();};
  team.ontoggle=()=>{if(team.open&&record&&!people.children.length)run(loadPeople);};
  $('#team-refresh').onclick=()=>{if(!pending)run(async()=>{const keep=chosen();record=await request('/'+record.id);draw();await loadPeople(keep);});};
  async function saveTeam(ids){
    const result=await request('/'+record.id+'/team',{people:ids,version:record.team_version});
    record.team_plan=ids;
    record.team_version=result.version;
    estimate();
    resultText.textContent='Equipe salva. As novas listas serão liberadas ao iniciar.';
  }
  $('#team-assign').onclick=()=>{if(!pending)run(()=>saveTeam(chosen()));};
  $('#team-start').onclick=async()=>{
    const ids=chosen(),total=remaining();
    if(pending||!await window.stockQuestion('Liberar '+total+' tarefas para '+ids.length+' participantes e enviar as notificações? Somente as pendências serão distribuídas.'))return;
    run(async()=>{
      resultText.textContent='Preparando as listas…';
      if(!matchingPlan(ids))await saveTeam(ids);
      const result=await request('/'+record.id+'/start',{version:record.team_version,total});
      record=await request('/'+record.id);
      draw();await loadPeople();
      message.textContent=resultText.textContent=result.total+' tarefas distribuídas. Push aceito para '+result.notified+' de '+result.participants+' participantes.';
      window.countTasks?.refresh();
    });
  };
  setInterval(async()=>{
    if(document.hidden||answer||manage.hidden||!dialog.open||pending||!record||record.closed||!record.lines.some(i=>i.assigned_to&&!i.verified_at))return;
    const snapshot=record;
    try{
      const next=await request('/'+record.id);
      if(record===snapshot&&!pending&&dialog.open){record=next;draw();}
    }catch(e){message.textContent=e.message;}
  },20000);
  function draw(){
    progress();
    warehouse.render(record.lines);
    drawTable();
  }
  function drawTable(){
    const lines=record.lines;

    const imported=lines.some(i=>i.expected!=null);
    const untouched=i=>!record.closed&&!i.verified_at&&Number(i.counted)===0&&Number(i.expected)>0;
    const divergent=i=>untouched(i)?false:i.difference==null ? imported && Number(i.counted)>0 : Number(i.difference)!==0;
    const count=lines.filter(divergent).length;
    $('#stock-summary').textContent=lines.length+' códigos · '+lines.filter(untouched).length+' pendentes · '+count+' divergências · '+lines.filter(i=>i.expected==null).length+' sem saldo informado';
    const term=search.value.trim().toLowerCase();
    const matches=[];
    lines.forEach((i,index)=>{
      if($('#stock-filter').checked&&!divergent(i))return;
      if(term&&!(i.code+' '+i.description).toLowerCase().includes(term))return;
      matches.push(index);
    });
    const size=80,pages=Math.max(1,Math.ceil(matches.length/size));
    page=Math.max(0,Math.min(page,pages-1));
    $('#stock-pages').hidden=lines.length<=size&&!term;
    $('#stock-pages span').textContent=(page+1)+' / '+pages+' · '+matches.length+' itens';
    $('#stock-prev').disabled=page===0;
    $('#stock-next').disabled=page===pages-1;
    $('#stock-lines').innerHTML=matches.slice(page*size,(page+1)*size).map(index=>{
      const i=lines[index];
      return '<tr><td>'+esc(i.code)+'</td><td>'+esc(i.description||'—')+'</td><td>'+format(i.expected)+'</td><td>'+format(i.counted)+'</td><td class="'+(divergent(i)?'variance':'')+'">'+(untouched(i)?'Pendente':imported&&i.expected==null?'Fora da lista':format(i.difference))+'</td><td>'+esc(i.counter||'—')+(i.count_note?'<br>'+esc(i.count_note):'')+'</td><td>'+(record.closed||i.assigned_to?'':'<button data-index="'+index+'">Corrigir</button>')+'</td></tr>';
    }).join('')||'<tr><td colspan="7">'+(term?'Nenhum resultado.':lines.length?'Nenhuma divergência.':'Aguardando a primeira leitura.')+'</td></tr>';
  }
  async function select(id){
    team.open=false;people.replaceChildren();resultText.textContent='';
    warehouse.reset();
    record=null;
    list.value=id;
    create.hidden=!!id;
    $('#stock-detail').hidden=true;
    page=0;search.value='';
    $('#stock-filter').checked=false;
    field.value='';
    if(!id){create.elements.name.focus();return;}
    record=await request('/'+id);
    team.hidden=!!record.closed||!record.lines.some(i=>i.expected!=null);
    $('#stock-detail').hidden=false;
    scan.hidden=$('#stock-close').hidden=!!record.closed;
    draw();
    if(!record.closed)field.focus();
  }
  async function load(id){
    const records=await request();
    list.replaceChildren(new Option('Novo inventário',''),...records.map(i=>new Option(i.name+' · '+new Date(i.created).toLocaleDateString('pt-BR')+(i.closed?' · Encerrado':' · Aberto'),i.id)));
    await select(id??records[0]?.id??'');
  }
  const action=$('#stock-action'),shell=dialog.querySelector('.stock-shell');
  let answer;
  function resolveAction(value){
    action.hidden=true;
    shell.inert=false;
    answer?.(value);
    answer=null;
  }
  window.stockQuestion=(question,initial)=>new Promise(resolve=>{
    if(answer||!dialog.open)return resolve(null);
    const previous=document.activeElement;
    answer=value=>{previous?.focus({preventScroll:true});resolve(value);};
    $('#stock-question').textContent=question;
    const input=action.elements.value;
    input.disabled=input.hidden=initial===undefined;
    input.required=!input.hidden;
    input.value=initial??'';
    shell.inert=true;
    action.hidden=false;
    if(input.hidden)$('#stock-abort').focus();
    else{input.focus();input.select();}
  });
  action.onsubmit=e=>{e.preventDefault();resolveAction(action.elements.value.hidden?true:action.elements.value.value);};
  $('#stock-abort').onclick=()=>resolveAction(null);
  const locked=()=>pending||answer||window.countTasks?.saving;
  function showOverview(){
    if(locked()||!user?.canInventory)return;
    manage.hidden=personal.hidden=true;
    $('#stock-unit').textContent='VISÃO GERAL';
    for(const b of $('#stock-views').querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.id==='stock-overview-view'));
    dialog.scrollTop=0;
    stockOverview.show(row=>{
      if(locked())return;
      showView(true,row);
    });
  }
  $('#stock-overview-view').onclick=showOverview;
  function showView(admin,choice){
    if(locked())return;
    stockOverview.close();
    $('#stock-overview-view').setAttribute('aria-pressed','false');
    admin=admin&&user?.canInventory&&!conferenceOnly();
    manage.hidden=!admin;
    personal.hidden=!!admin;
    $('#stock-admin-view').setAttribute('aria-pressed',String(!!admin));
    $('#stock-personal-view').setAttribute('aria-pressed',String(!admin));
    $('#stock-unit').textContent=admin?'GESTÃO DE ESTOQUE':user.email;
    dialog.scrollTop=0;
    if(admin){
      if(choice!==undefined||!branch.options.length){
        branch.replaceChildren(new Option('Selecione uma filial',''),...units.map(u=>new Option(u.name,u.id)));
        branch.value=choice?.unit_id||(activeUnit==='all'?'':activeUnit);
        resetManagement();
        $('#stock-work').hidden=!branch.value;
        if(branch.value)run(async()=>{await load(choice?.id??(choice===null?'':undefined));if(choice&&!team.hidden){team.open=true;dialog.scrollTop=0;}});
      }else if(record){
        run(async()=>{record=await request('/'+record.id);draw();});
      }
    }else if($('#count-confirm').hidden){loadPreviewOptions();window.countTasks.refresh();}
  }
  let previewOrigin='',optionRequest=0;
  const previewBox=$('#app-preview'),chooseUser=$('#app-preview-user'),testButton=$('#app-preview-start');
  const previewInfo=$('#app-preview-info');
  async function loadPreviewOptions(){
    const stamp=++optionRequest;
    previewBox.hidden=user?.role!=='superadmin'||window.countTasks.testing;
    if(previewBox.hidden)return;
    testButton.disabled=true;
    chooseUser.replaceChildren(new Option('Carregando usuários…',''));
    previewInfo.textContent='';
    try{
      const options=await api('/count-preview-options');
      if(stamp!==optionRequest||!dialog.open||previewBox.hidden)return;
      chooseUser.replaceChildren(new Option('Selecione uma conta ativa',''));
      for(const p of options){
        const label=p.pending?p.pending.toLocaleString('pt-BR')+' pendentes':p.jobs?'Sem pendências':'Sem inventário';
        const option=new Option(p.email+' · '+label+' · '+p.unit,p.id);
        option.dataset.email=p.email;
        chooseUser.add(option);
      }
      const total=options.filter(p=>p.pending).length;
      previewInfo.textContent=(total?total+' com pendências · ':'')+'A simulação não altera as contagens reais.';
    }catch(error){if(stamp===optionRequest)previewInfo.textContent=error.message;}
  }
  chooseUser.onchange=()=>{testButton.disabled=!chooseUser.value;};
  testButton.onclick=()=>window.previewCounts(chooseUser.value,chooseUser.selectedOptions[0]?.dataset.email);
  const previewList=$('#team-preview-person');
  previewList.onchange=()=>{$('#team-preview').disabled=!previewList.value;};
  $('#team-preview').onclick=()=>window.previewCounts(previewList.value,previewList.selectedOptions[0].textContent);
  function sessionControls(counter,testing){
    $('#preview-notice').hidden=!testing;
    $('#stock-views').hidden=testing||counter;
    $('#stock-navigation').hidden=true;
    $('#stock-dismiss').hidden=testing;
    $('#stock-dismiss').textContent=counter?'Sair':'Fechar';
    $('#counter-account').hidden=!counter;
    $('#my-counts .count-notify').hidden=testing;
    $('#count-save').textContent=testing?'Simular contagem':'Confirmar contagem';
  }
  window.counterEntry=()=>{
    sessionControls(true,false);
    if(!dialog.open)dialog.showModal();
    showView(false);
  };
  $('#counter-account').onclick=()=>$('#account-dialog').showModal();
  window.previewCounts=(id,email)=>{
    if(!id||locked()||!isAdmin())return;
    previewOrigin=!dialog.open?'users':!manage.hidden?'team':!$('#stock-navigation').hidden?'app':'personal';
    const chosen=previewOrigin==='team'?record?.id:null;
    window.countTasks.clear();
    window.countTasks.preview(id,chosen);
    sessionControls(false,true);
    $('#preview-person').textContent='Conferente em teste · '+email;
    if(!dialog.open)dialog.showModal();
    showView(false);
    $('#stock-unit').textContent='TESTE DE ESTOQUE';
  };
  function endPreview(){
    if(locked())return;
    if(previewOrigin==='users'){dialog.close();return;}
    window.countTasks.clear();
    sessionControls(false,false);
    const fromApp=previewOrigin==='app';
    $('#stock-navigation').hidden=!fromApp;
    $('#stock-views').hidden=fromApp;
    $('#stock-dismiss').hidden=fromApp;
    showView(previewOrigin==='team');
    previewOrigin='';
  }
  $('#preview-end').onclick=endPreview;
  function openScreen(e){
    e.preventDefault();
    if(!user||user.role==='counter'||busy||locked()||dialog.open)return;
    const fromApp=e.currentTarget===$('#my-counts-open')&&(conferenceOnly()||ConferenciaDevice.standalone.matches||navigator.standalone===true);
    const admin=!!user.canInventory&&!conferenceOnly()&&!fromApp;
    if(!admin&&!fromApp&&!window.countTasks.available)return;
    sessionControls(false,false);
    $('#stock-navigation').hidden=!fromApp;
    $('#stock-views').hidden=fromApp;
    if(fromApp){
      $('#stock-dismiss').hidden=true;
      $('#count-list').hidden=true;
      $('#count-empty').hidden=true;
    }
    $('#stock-overview-view').hidden=$('#stock-admin-view').hidden=!admin;
    dialog.showModal();
    if(admin&&!location.hash.startsWith('#contagem/'))showOverview();else showView(false);
  }
  $('#stock-link').onclick=$('#my-counts-open').onclick=openScreen;
  $('#stock-admin-view').onclick=()=>{if(manage.hidden)showView(true);};
  $('#stock-personal-view').onclick=()=>{if(personal.hidden)showView(false);};
  branch.onchange=()=>{
    resetManagement();
    $('#stock-work').hidden=!branch.value;
    if(branch.value)run(()=>load());
  };
  dialog.oncancel=e=>{
    if(locked()||user?.role==='counter'||window.countTasks.testing)e.preventDefault();
    if(answer)resolveAction(null);
    else if(window.countTasks.testing)endPreview();
  };
  $('#return-nf').onclick=()=>{if(!locked()&&user?.role!=='counter')dialog.close();};
  $('#stock-dismiss').onclick=()=>{
    if(locked())return;
    if(user?.role==='counter')$('#logout').click();
    else dialog.close();
  };
  dialog.onclose=()=>{
    resolveAction(null);
    sessionControls(false,false);
    optionRequest++;
    previewOrigin='';
    previewBox.hidden=true;
    chooseUser.replaceChildren();
    previewList.replaceChildren();
    $('#preview-person').textContent='';
    stockOverview.reset();
    personal.hidden=manage.hidden=true;
    branch.replaceChildren();
    resetManagement();
    window.countTasks.clear();
    if(user)window.countTasks.refresh();
  };
  function resetManagement(){
    team.open=false;people.replaceChildren();resultText.textContent='';
    warehouse.reset();
    record=null;
    create.reset();
    scan.reset();
    list.replaceChildren();
    $('#stock-lines').replaceChildren();
    $('#stock-detail').hidden=create.hidden=true;
    message.textContent='';
  };
  list.onchange=()=>run(()=>select(list.value));
  $('#stock-new').onclick=()=>{if(!pending)run(()=>select(''));};
  create.onsubmit=e=>{
    e.preventDefault();
    if(pending)return;
    run(async()=>{
      const result=await request('',await inventorySource());
      create.reset();
      await load(result.id);
    });
  };
  function change(code,total){
    const id=record.id;
    run(async()=>{
      const line=await request('/'+id+'/scan',{code,total});
      record.lines=[line,...record.lines.filter(i=>i.code!==line.code)];
      page=0;
      warehouse.reveal(line.code);
      draw();
      message.textContent=line.code+' · Total contado: '+format(line.counted);
      field.focus();
    });
  }
  scan.onsubmit=e=>{
    e.preventDefault();
    if(!field.value.trim()||!record||record.closed)return;
    const code=field.value;
    field.value='';
    change(code);
  };
  field.onkeydown=e=>{
    if(e.key==='Tab'&&field.value){e.preventDefault();scan.requestSubmit();}
  };
  $('#stock-lines').onclick=async e=>{
    if(pending||!e.target.matches('[data-index]'))return;
    const line=record.lines[e.target.dataset.index];
    const total=await window.stockQuestion('Total contado para '+line.code,line.counted);
    if(total!==null)change(line.code,total);
  };
  $('#stock-filter').onchange=()=>{page=0;drawTable();};
  $('#stock-close').onclick=async()=>{
    if(pending||!await window.stockQuestion('Encerrar o inventário? A contagem ficará disponível somente para consulta e exportação.'))return;
    run(async()=>{await request('/'+record.id+'/close',{});await load(record.id);});
  };
  $('#stock-export').onclick=()=>{
    if(pending)return;
    run(async()=>{
      const response=await fetch('/api/inventory/'+record.id+'?csv=1',{headers:{'X-Unit-Id':branch.value}});
      if(!response.ok)throw Error('Não foi possível exportar a contagem.');
      const link=document.createElement('a');
      link.href=URL.createObjectURL(await response.blob());
      link.download='estoque.csv';
      link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),10000);
    });
  };
})();
