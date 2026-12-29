const stockOverview=(()=>{
  const panel=$('#stock-overview'),list=$('#ov-list'),filter=$('#ov-filter'),search=$('#ov-search');
  const fmt=value=>Number(value).toLocaleString('pt-BR',{maximumFractionDigits:6});
  const percent=(n,total)=>!total?0:n>=total?100:Math.min(99.9,Math.round(n*1000/total)/10);
  const normalize=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  const status=r=>r.planned&&r.done===r.planned?'review':r.started||r.team_started?'running':'waiting';
  const labels={running:'Em andamento',waiting:'Não iniciada',review:'Contagem completa'};
  const errors=r=>r.differences+(r.planned?r.unlisted:0);
  let data=[],cycle=0,choose;
  function render(){
    const term=normalize(search.value.trim());
    const visible=data.filter(r=>normalize(r.name+' '+r.unit).includes(term)&&
      (filter.value==='all'||(filter.value==='diff'?errors(r)>0:status(r)===filter.value)));
    const selected=document.activeElement?.dataset?.inventory;
    list.innerHTML=visible.map(r=>{
      const st=status(r),diff=errors(r);
      const byUnit=r.measures===1&&!r.people&&Number(r.target)>0;
      const pct=byUnit?percent(+r.covered,+r.target):percent(r.done,r.planned);
      const units=byUnit?fmt(r.covered)+' de '+fmt(r.target)+' unidades':r.planned?'Progresso por código':'Contagem livre · sem meta';
      const codes=r.planned?fmt(r.done)+' de '+fmt(r.planned)+' códigos':fmt(r.unlisted)+' códigos lidos';
      return '<button class="ov-item '+st+'" data-inventory="'+r.id+'">'+
        '<span class="ov-name"><b>'+esc(r.name)+'</b><small>'+esc(r.unit)+' · '+new Date(r.created).toLocaleDateString('pt-BR')+'</small></span>'+
        '<span class="ov-progress"><span>'+(byUnit?units:codes)+'<b>'+(r.planned?fmt(pct)+'%':'—')+'</b></span>'+
        '<progress max="100" value="'+pct+'" aria-label="Progresso"></progress><small>'+(byUnit?codes:units)+(r.partial?' · '+fmt(r.partial)+(r.partial===1?' parcial':' parciais'):'')+'</small></span>'+
        '<span class="ov-state"><b>'+labels[st]+'</b><small>'+fmt(r.people||r.prepared)+(r.prepared?' na preparação':' na equipe')+'</small></span>'+
        '<span class="ov-diff'+(diff?' flagged':'')+'"><b>'+fmt(diff)+'</b><small>Divergências</small></span><span aria-hidden="true">›</span></button>';
    }).join('')||'<p class="ov-empty">'+(data.length?'Nenhum inventário corresponde à busca.':'Não há conferências de estoque em aberto.')+'</p>';
    if(selected)list.querySelector('[data-inventory="'+selected+'"]')?.focus({preventScroll:true});
  }
  async function refresh(){
    if(panel.hidden||!$('#stock').open||document.hidden)return;
    const stamp=++cycle;
    try{
      const rows=await api('/inventory/overview');
      if(stamp!==cycle||panel.hidden)return;
      data=rows.sort((a,b)=>['running','review','waiting'].indexOf(status(a))-['running','review','waiting'].indexOf(status(b)));
      const sum=fn=>data.reduce((n,r)=>n+fn(r),0);
      const done=sum(r=>r.done),planned=sum(r=>r.planned),pct=percent(done,planned);
      $('#ov-percent').textContent=planned?fmt(pct)+'%':'—';
      $('#stock-overview .ov-ring').style.setProperty('--covered',pct+'%');
      $('#ov-done').textContent=fmt(done)+' / '+fmt(planned);
      $('#ov-pending').textContent=fmt(planned-done);
      $('#ov-active').textContent=fmt(data.length);
      $('#ov-errors').textContent=fmt(sum(errors));
      $('#ov-update').textContent='Todas as filiais · Atualizado às '+new Date().toLocaleTimeString('pt-BR')+' · A cada 20 s';
      render();
    }catch(e){if(stamp===cycle)$('#ov-update').textContent='Falha ao atualizar. '+e.message;}
  }
  function close(){
    cycle++;panel.hidden=true;
    data=[];list.replaceChildren();
    for(const el of panel.querySelectorAll('.ov-hero strong'))el.textContent='—';
    $('#stock-overview .ov-ring').style.setProperty('--covered','0%');
  }
  function show(onSelect){
    choose=onSelect;panel.hidden=false;
    $('#ov-update').textContent='Carregando inventários…';
    refresh();
  }
  list.onclick=e=>{
    const button=e.target.closest('[data-inventory]');
    if(button)choose(data.find(r=>r.id===button.dataset.inventory));
  };
  $('#ov-new').onclick=()=>choose(null);
  $('#ov-reload').onclick=refresh;
  search.oninput=filter.onchange=render;
  setInterval(refresh,20000);
  document.addEventListener('visibilitychange',refresh);
  return {show,close,reset(){close();search.value='';filter.value='all';}};
})();
