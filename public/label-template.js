// MAG Paraná 50 × 30 mm. Demais modelos 100 × 25 mm por padrão. Coordenadas em 1/16 de mm para SVG e conector Windows.
(() => {
  // Larguras padronizadas de barras e espaços Code 128, símbolos 0 a 106.
  const patterns = '212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112'.split(' ');
  const ctx = globalThis.document?.createElement('canvas').getContext('2d');
  const escape = value => String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');

  function encode(code) {
    if (!/^[ -~]+$/.test(code)) throw new Error('Código da peça incompatível com Code 128. Confira os caracteres.');
    const words=[];
    let numeric=false;
    for(let i=0;i<code.length;){
      const digits=code.slice(i).match(/^\d+/)?.[0].length || 0;
      if(digits>=4 && digits%2===0){
        words.push(i===0?105:99);
        numeric=true;
        for(let end=i+digits;i<end;i+=2) words.push(Number(code.slice(i,i+2)));
      } else {
        if(!i||numeric)words.push(i===0?104:100);
        numeric=false;
        words.push(code.charCodeAt(i++)-32);
      }
    }
    const checksum=words.reduce((sum,n,i)=>sum+n*(i||1),0)%103;
    return [...words,checksum,106].map(n=>patterns[n]).join('');
  }

  function width(text,size){
    if(!ctx)return String(text).length*size*0.69;
    ctx.font='bold '+size+'px Arial';
    return ctx.measureText(text).width;
  }
  function fit(text,size){
    return Math.min(size,Math.floor(size*1150/Math.max(1,width(text,size))));
  }
  function describe(value){
    const text=value.trim().replace(/\s+/g,' ');
    if(width(text,42)<=1150)return {lines:[text],size:42};
    const words=text.split(' ');
    let split=1,best=Infinity;
    for(let i=1;i<words.length;i++){
      const longest=Math.max(width(words.slice(0,i).join(' '),33),width(words.slice(i).join(' '),33));
      if(longest<best){best=longest;split=i;}
    }
    const lines=[words.slice(0,split).join(' '),words.slice(split).join(' ')].filter(Boolean);
    const size=Math.max(28,Math.min(...lines.map(line=>fit(line,33))));
    return {size,lines:lines.map(line=>{
      if(width(line,size)<=1150)return line;
      let part=line;
      while(width(part+'…',size)>1150)part=part.slice(0,-1);
      return part.trimEnd()+'…';
    })};
  }
  // A faixa superior de 7,5 mm é reservada em ambos os rolos MAG.
  function magLayout(label,code,bars,modules){
    ConferenciaBrands.parse(code,label.company);
    if(modules>200)throw new Error('Código muito longo para a etiqueta MAG de 50 mm.');
    const text=[],preprinted=label.preprinted!==false;
    function add(value,x,y,size,limit){
      value=String(value);
      while(width(value,Math.min(size,28))>limit&&value.length>1)value=value.slice(0,-2)+'…';
      text.push({value,x,y,size:Math.min(size,Math.floor(size*limit/Math.max(1,width(value,size)))),limit,bold:true});
    }
    if(!preprinted)add('MAGPARANÁ',594,81,47,340);
    add(code,400,168,51,732);
    add(label.description||'',400,346,32,735);
    add('End. '+(label.location||'—'),267,401,41,478);
    add('Qtd. '+(label.quantity||'1'),643,401,37,230);
    add('NF '+(label.invoice||'—'),175,451,29,295);
    add('Entrada '+(label.entryDate||'—'),548,451,29,430);
    return {massey:true,mag:true,preprinted,widthMm:50,heightMm:30,bars,modules,text};
  }
  function masseyLayout(label,code,bars,modules){
    ConferenciaBrands.parse(code,label.company);
    const widthMm=Number(label.widthMm||100),heightMm=Number(label.heightMm||25);
    if(!(widthMm>=80&&widthMm<=120&&heightMm>=25&&heightMm<=70))throw new Error('Dimensões da etiqueta inválidas.');
    const text=[];
    function add(value,x,y,size,limit,bold=true){
      const str=String(value??'');
      text.push({value:str,x,y,size:Math.min(size,Math.floor(size*limit/Math.max(1,width(str,size)))),limit,bold});
    }
    add(code,954,86,88,1160);
    add(code,954,265,36,1170,false);
    const description=describe(label.description||'');
    if(description.lines.length===1)add(description.lines[0],954,326,48,1180);
    else description.lines.forEach((line,i)=>add(line,954,301+i*34,32,1180));
    add('ENDEREÇO',166,195,29,288);
    add(label.location||'—',166,249,53,295);
    add('QTD. '+(label.quantity||'1'),166,318,40,286);
    add('NF '+(label.invoice||'—'),183,384,32,320);
    add(label.branch?.toLowerCase().startsWith(label.dealer.toLowerCase())?label.branch:label.dealer+' • '+label.branch,775,384,32,765);
    add('Entrada '+(label.entryDate||'—'),1370,384,32,400);
    return {massey:true,widthMm,heightMm,bars,modules,text};
  }
  function masseySvg(m,rects){
    const texts=m.text.map(t=>'<text x="'+t.x+'" y="'+t.y+'" font-size="'+t.size+'" font-weight="'+(t.bold?'bold':'normal')+'">'+escape(t.value)+'</text>').join('');
    if(m.mag)return '<section class="print-label mf-label" style="width:50mm;height:30mm"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 480" role="img" aria-label="Etiqueta de peça">'+
      '<rect width="800" height="480" fill="white"/>'+
      (m.preprinted?'':'<image href="/print-agent/massey-logo.png" x="28" y="16" width="183" height="96" style="filter:brightness(0)"/>')+
      '<g class="label-barcode" transform="translate(80 184) scale('+(640/m.modules)+' 0.9)" shape-rendering="crispEdges">'+rects+'</g>'+
      '<g fill="black" text-anchor="middle" font-family="Arial">'+texts+'</g></svg></section>';
    return '<section class="print-label mf-label" style="width:'+m.widthMm+'mm;height:'+m.heightMm+'mm"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 400" preserveAspectRatio="none" role="img" aria-label="Etiqueta Massey Ferguson">'+
      '<rect width="1600" height="400" fill="white"/><path d="M23 346H1577M326 16V346M24 269H306" stroke="black" stroke-width="4"/>'+
      '<image href="/print-agent/massey-logo.png" x="28" y="12" width="276" height="145" style="filter:brightness(0)"/>'+
      '<g class="label-barcode" transform="translate(401 101) scale('+(1106/m.modules)+' 0.94)" shape-rendering="crispEdges">'+rects+'</g>'+
      '<g fill="black" text-anchor="middle" font-family="Arial">'+texts+'</g></svg></section>';
  }
  function layout(label){
    const code=String(label.code??'').trim();
    const bars=encode(code);
    const modules=Array.from(bars,Number).reduce((a,b)=>a+b,0);
    if(modules>350)throw new Error('Código longo demais para leitura segura nesta etiqueta.');
    if(label.company==='MAGPARANA')return magLayout(label,code,bars,modules);
    if(label.company&&ConferenciaBrands.profile(label.company).parser==='FULL_VALUE')return masseyLayout(label,code,bars,modules);
    const {lines,size}=describe(String(label.description??''));
    const two=lines.length===2;
    return {bars,modules,lines,size,codeSize:fit(code,two?86:101),codeY:two?93:109,
      barY:two?111:133,locationSize:Math.max(28,fit(String(label.location??''),54))};
  }
  globalThis.conferenciaLayout=layout;
  globalThis.conferenciaLabel=label=>{
    const m=layout(label);
    let x=0,rects='';
    for(let i=0;i<m.bars.length;i++){
      const w=Number(m.bars[i]);
      if(i%2===0)rects+='<rect x="'+x+'" width="'+w+'" height="137"/>';
      x+=w;
    }
    if(m.massey)return masseySvg(m,rects);
    const line=(value,y,size)=>'<text x="958" y="'+y+'" font-size="'+size+'" xml:space="preserve"'+(width(value,size)>1150?' textLength="1150" lengthAdjust="spacingAndGlyphs"':'')+'>'+escape(value)+'</text>';
    return '<section class="print-label"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 400" role="img" aria-label="Etiqueta da peça">'+
      '<rect width="1600" height="400" fill="white"/><rect x="7" y="7" width="1586" height="386" stroke="black" stroke-width="5" fill="none"/>'+
      '<rect x="24" y="24" width="304" height="352" rx="16"/><svg x="76" y="63" width="200" height="200" viewBox="0 0 100 100" aria-label="Mercedes-Benz" role="img"><circle cx="50" cy="50" r="43" fill="none" stroke="white" stroke-width="3"/><path d="M50 8 L55 47 L87 73 L50 55 L13 73 L45 47 Z" fill="white"/></svg>'+
      '<text x="176" y="324" text-anchor="middle" font-family="Times New Roman" font-size="40" fill="white">Mercedes-Benz</text>'+
      '<g fill="black" font-family="Arial" text-anchor="middle" font-weight="bold">'+
      line(label.code.trim(),m.codeY,m.codeSize)+
      '<g class="label-barcode" transform="translate(424 '+m.barY+') scale('+(1068/m.modules)+' 1)" shape-rendering="crispEdges">'+rects+'</g>'+
      m.lines.map((v,i)=>line(v,m.lines.length===1?317:284+36*i,m.size)).join('')+
      line(label.location??'',373,m.locationSize)+'</g></svg></section>';
  };
})();
