const warehouse=(()=>{
  let page=0, ordered=[], selected='', follow=false;
  const perPage=24;
  const fmt=n=>Number(n).toLocaleString('pt-BR',{maximumFractionDigits:6});
  const units=n=>fmt(Number(n)/1e6);
  const colors={variance:'#ff7784',pending:'#53738f',partial:'#47caff',done:'#38e7ad',extra:'#ffb655',free:'#bf9aff'};
  function state(row){
    if(row.assigned_to&&!row.verified_at)return 'pending';
    if(row.verified_at&&scaled(row.counted)!==scaled(row.expected))return 'variance';
    if(row.expected==null)return 'free';
    const delta=scaled(row.counted)-scaled(row.expected);
    return delta>0n?'extra':delta===0n?'done':scaled(row.counted)>0n?'partial':'pending';
  }
  function detail(row){
    return row.code+' · '+(row.description||'Sem descrição')+' · '+fmt(row.counted)+(row.expected==null?' contadas':' de '+fmt(row.expected));
  }
  function rack(side,rows){
    let boxes='';
    for(let i=0;i<12;i++){
      const x=9+i%4*54, y=13+Math.floor(i/4)*46, row=rows[i];
      if(!row)continue;
      const color=colors[state(row)], index=page*perPage+side*12+i;
      const active=row.code===selected;
      boxes+='<g transform="translate('+x+' '+y+')" color="'+color+'" data-slot="'+index+'" role="button" aria-label="'+esc(detail(row))+'" tabindex="0"><title>'+esc(detail(row))+'</title>'+
        '<path d="M0 7L8 0H48L40 7Z" fill="currentColor" opacity=".92"/><path d="M40 7L48 0V29L40 36Z" fill="currentColor" opacity=".44"/>'+
        '<rect y="7" width="40" height="29" rx="1" fill="currentColor" fill-opacity=".62" stroke="'+(active?'white':'currentColor')+'" stroke-width="'+(active?2.5:1)+'"/>'+
        '<path d="M16 7L24 0H31L23 7V16L20 14L16 16Z" fill="#06192c" opacity=".58"/><rect x="4" y="23" width="15" height="8" rx="1" fill="#f2fbff"/><path d="M6 25v4m2 0v-4m1 0v4m3 0v-4m2 0v4m2 0v-4" stroke="#15334a"/>'+
        (state(row)==='done'?'<path d="M25 23l4 4 7-9" stroke="white" stroke-width="2.6" fill="none"/>':'')+'</g>';
    }
    return '<g transform="translate('+(side?596:14)+' 14) scale('+(side?-1:1)+' 1) skewY(9)">'+
      '<path d="M0 0l14-10h226L226 0Z" fill="#43667c"/><path d="M226 0l14-10v159l-14 10Z" fill="#17374e" stroke="#597e97"/>'+
      '<rect width="226" height="157" fill="#061726" stroke="#6d9cb7" stroke-width="2"/>'+
      [0,1,2,3].map(i=>'<rect x="0" y="'+(5+i*46)+'" width="226" height="5" fill="#41617d" stroke="#75a4bd"/>').join('')+
      [0,1,2,3,4].map(i=>'<path d="M'+(5+i*54)+' 0v157" stroke="#597d94" stroke-width="4"/>').join('')+boxes+'</g>';
  }
  function paint(){
    const rows=ordered.slice(page*perPage,(page+1)*perPage);
    $('#wh-art').innerHTML='<svg viewBox="0 0 610 220" aria-label="Representação das prateleiras do inventário">'+
      '<defs><pattern id="wh-grid" width="42" height="18" patternUnits="userSpaceOnUse"><path d="M0 9L21 0l21 9-21 9Z" fill="none" stroke="#254866" stroke-width=".7"/></pattern></defs>'+
      '<rect width="610" height="220" fill="url(#wh-grid)"/><path d="M262 220L289 50M348 220L321 50" stroke="#46cde8" stroke-dasharray="10 7" opacity=".7"/>'+
      '<path d="M294 88l11-7 11 7m-22 11l11-7 11 7" fill="none" stroke="#60d8ec" stroke-width="3"/>'+
      rack(0,rows.slice(0,12))+rack(1,rows.slice(12))+
      '<g transform="translate(305 165)"><ellipse rx="40" ry="16" fill="#051321"/><path d="M-20 0v-46h40V0" stroke="#7fa6c1" stroke-width="5" fill="#142c42"/><rect x="-24" y="-54" width="48" height="7" rx="2" fill="#fdba57"/><path d="M-14-42h28v20h-28Z" fill="#2d5870"/><path d="M-13-26L0-41h6L-7-26Z" fill="#8bd8ee" opacity=".45"/><rect x="-25" y="-15" width="50" height="27" rx="4" fill="#ffae43"/><path d="M-20 4v11m40 0V4" stroke="#47637a" stroke-width="10"/><path d="M-10-21v49h-5m25-49v49h5" stroke="#aec8d8" stroke-width="4" fill="none"/><path d="M-4-4h8" stroke="#152933" stroke-width="3"/></g></svg>';
    const pages=Math.max(1,Math.ceil(ordered.length/perPage));
    $('#wh-back').hidden=$('#wh-next').hidden=pages===1;
    $('#wh-back').disabled=page===0;
    $('#wh-next').disabled=page+1===pages;
    const hit=rows.find(i=>i.code===selected);
    $('#wh-caption').textContent=(pages>1?'Setor '+(page+1)+'/'+pages+' · ':'')+(hit?detail(hit):rows.length?'Mapa ilustrativo · Selecione uma caixa para ver a peça':'As caixas aparecem ao contar as peças');
  }
  function render(lines){
    ordered=lines.slice().sort((a,b)=>a.code<b.code?-1:a.code>b.code?1:0);
    if(follow){page=Math.max(0,Math.floor(ordered.findIndex(i=>i.code===selected)/perPage));follow=false;}
    let total=0n,covered=0n,all=0n,imported=false;
    const counts={variance:0,pending:0,partial:0,done:0,extra:0,free:0};
    for(const row of lines){
      counts[state(row)]++;
      const counted=scaled(row.counted);
      all+=counted;
      if(row.expected==null)continue;
      imported=true;
      const expected=scaled(row.expected);
      total+=expected;
      covered+=expected<counted?expected:counted;
    }
    // Different units cannot be added. Show exact matches by SKU instead.
    const measures=new Set(lines.filter(i=>i.expected!=null).map(i=>i.description.match(/\[([^\]]+)\]$/)?.[1]||''));
    const mixed=measures.size>1;
    if(mixed){
      total=BigInt(lines.filter(i=>i.expected!=null).length);
      covered=BigInt(counts.done);
    }
    const team=lines.some(i=>i.assigned_to);
    if(team){
      total=BigInt(lines.filter(i=>i.expected!=null).length);
      covered=BigInt(lines.filter(i=>i.expected!=null&&(i.verified_at||(!i.assigned_to&&Number(i.counted)>0))).length);
    }
    const percent=!total?0:covered===total?100:Math.min(99.9,Number((covered*1000n+total/2n)/total)/10);
    $('#wh-percent').textContent=total?fmt(percent)+'%':units(all);
    $('#wh-units').textContent=team?covered+' de '+total+' códigos conferidos':mixed?covered+' de '+total+' códigos com saldo exato · medidas diferentes':total?units(covered)+' de '+units(total)+' unidades previstas':'Unidades contadas · sem meta';
    $('#warehouse .wh-track div').style.width=percent+'%';
    $('#warehouse .wh-track').hidden=!total;
    const labels={done:'Saldo exato',partial:'Parcial',pending:'Pendente',extra:'Excedente',free:imported?'Fora da lista':'Contagem livre'};
    if(team)labels.variance='Divergente';
    $('#wh-stats').innerHTML=Object.keys(labels).filter(k=>k==='free'?counts.free||!imported:imported).map(k=>'<span><i style="background:'+colors[k]+'"></i>'+labels[k]+' <b>'+counts[k]+'</b></span>').join('');
    paint();
  }
  $('#wh-back').onclick=()=>{page--;paint();};
  $('#wh-next').onclick=()=>{page++;paint();};
  function inspect(e){
    const box=e.target.closest('[data-slot]');
    if(!box)return;
    e.preventDefault();
    const row=ordered[box.dataset.slot];
    selected=row.code;
    $('#wh-caption').textContent=detail(row);
    $('#wh-art').querySelectorAll('[data-slot]').forEach(el=>el.classList.toggle('chosen',el===box));
  }
  $('#wh-art').onclick=inspect;
  $('#wh-art').onkeydown=e=>{if(['Enter',' '].includes(e.key)){e.stopPropagation();inspect(e);}};
  return {render,reveal(code){selected=code;follow=true;},reset(){page=0;ordered=[];selected='';follow=false;$('#wh-art').replaceChildren();$('#wh-caption').textContent='';}};
})();
