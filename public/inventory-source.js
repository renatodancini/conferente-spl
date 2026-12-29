(() => {
  const form=$('#stock-create'), file=form.elements.file, branch=$('#stock-source');
  const note=$('#stock-source-note'), panel=$('#stock-origin');
  let current, groups, simple, parser;
  function reset(){
    current=groups=simple=undefined;
    panel.hidden=true;
    branch.required=false;
    branch.replaceChildren();
    note.textContent='';
  }
  form.addEventListener('reset',reset);
  async function parseFile(input){
    if(!input.size||input.size>20000000)throw Error('Escolha um CSV de até 20 MB com produtos.');
    const bytes=await input.arrayBuffer();
    let text;
    try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}
    catch{text=new TextDecoder('windows-1252').decode(bytes);}
    if(input!==file.files[0])return;
    const header=text.split(/\r?\n/,1)[0].toUpperCase();
    if(!header.includes('CODIGO_ITEM')){
      simple=text;
      return;
    }
    if(!parser)parser=new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      script.src='/vendor/csv-parse-sync.js';
      script.onload=resolve;
      script.onerror=()=>{parser=null;reject(Error('Não foi possível carregar o leitor CSV.'));};
      document.head.append(script);
    });
    await parser;
    if(input!==file.files[0])return;
    let rows;
    try{rows=csv_parse_sync.parse(text,{delimiter:';',bom:true,trim:true,skip_empty_lines:true});}
    catch(err){throw Error('CSV inválido. Verifique a linha '+(err.lines||'indicada')+'.');}
    const fields=rows.shift().map(v=>v.toUpperCase());
    const indexes=['EMPRESA','REVENDA','FILIAL','CODIGO_ITEM','DESCRICAO_ITEM','UNIDADE_MEDIDA','QUANTIDADE_ESTOQUE'].map(key=>{
      if(!fields.includes(key))throw Error('Coluna ausente: '+key);
      return fields.indexOf(key);
    });
    const map=new Map();
    rows.forEach((row,i)=>{
      const [company,dealer,unit,code,description,measure,qty]=indexes.map(j=>row[j]);
      if(!company||!dealer||!unit||!code||!qty)throw Error('Filial, código ou saldo ausente na linha '+(i+2));
      const key=JSON.stringify([company,dealer,unit]);
      if(!map.has(key))map.set(key,{title:unit+' ('+company+'/'+dealer+')',items:[]});
      map.get(key).items.push([code,description+(measure?' ['+measure+']':''),qty]);
    });
    if(!map.size)throw Error('Arquivo sem peças.');
    groups=Array.from(map.values());
    branch.replaceChildren(new Option('Selecione uma das '+groups.length+' filiais',''),...groups.map((g,i)=>new Option(g.title+' · '+g.items.length+' itens',String(i))));
    branch.required=true;
    panel.hidden=false;
    if(groups.length===1)branch.value='0';
    branch.onchange();
  }
  branch.onchange=()=>{
    const group=groups?.[branch.value];
    note.textContent=group?'Destino: '+$('#stock-branch').selectedOptions[0].textContent+'. Confira se corresponde à filial escolhida. Saldo físico sem desconto de reservas. Bipe o código interno do item.':'Os saldos das filiais serão mantidos separados.';
  };
  file.onchange=()=>{
    reset();
    const input=file.files[0];
    if(!input)return;
    const button=form.querySelector('button');
    button.disabled=true;
    note.textContent='Lendo arquivo…';
    current=parseFile(input).then(()=>{
      if(input===file.files[0]&&!groups)note.textContent='CSV simples · código, descrição e saldo.';
    }).catch(error=>{
      if(input===file.files[0])note.textContent=error.message;
    }).finally(()=>{button.disabled=false;});
  };
  window.inventorySource=async()=>{
    const name=form.elements.name.value.trim();
    if(!file.files.length)return {name};
    await current;
    if(!groups&&simple===undefined)throw Error(note.textContent||'Selecione o CSV novamente.');
    let content=simple,title=name;
    if(groups){
      const group=groups[branch.value];
      if(!group)throw Error('Selecione a filial do arquivo.');
      const quote=v=>'"'+v.replaceAll('"','""')+'"';
      content='codigo;descricao;saldo\n'+group.items.map(row=>row.map(quote).join(';')).join('\n');
      title=group.title+' · '+name;
    }
    if(new Blob([JSON.stringify({name:title,content})]).size>3000000)throw Error('A filial selecionada excede 3 MB. Divida o arquivo.');
    return {name:title.slice(0,120),content};
  };
})();
