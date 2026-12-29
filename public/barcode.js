(() => {
  const normalize=value=>String(value??'').replace(/[\s\u200B-\u200D\uFEFF]/g,'').toUpperCase();
  const micro=value=>{const [whole,fraction='']=String(value).split('.');return BigInt(whole)*1000000n+BigInt(fraction.padEnd(6,'0'));};
  const decimal=value=>{const number=String(value).trim().replace(',','.');if(!/^\d+(?:\.\d{1,6})?$/.test(number)||micro(number)<=0n||micro(number)>=100000000000000000000n)throw new Error('Quantidade do código inválida.');return number;};
  function parse(value){
    let raw=String(value??'').trim().replace(/^\][A-Za-z]\d/,'');
    if(!raw||raw.length>4096)throw new Error('Código de leitura vazio ou muito longo.');
    // Mercedes: letra + dois espaços + peça + oito espaços + quantidade.
    // Separar os campos antes de remover espaços ou zeros significativos da peça.
    const mercedes=raw.match(/^([A-Z]) {2}([A-Z0-9]+) {8}(\d+[,\.]\d{2})$/i);
    if(mercedes)return {code:mercedes[1].toUpperCase()+'  '+mercedes[2],quantity:decimal(mercedes[3]),structured:true};
    if(/^[A-Z] {2}[A-Z0-9]+ {2,}\d+[,\.]\d+/i.test(raw))throw new Error('Código Mercedes fora do padrão: são dois espaços após a letra e oito antes da quantidade.');
    const fields=raw.split(/[\x1D\x1E\x04@|;]/).map(s=>s.trim()).filter(Boolean);
    const parts=fields.filter(s=>/^P.+/i.test(s));const quantities=fields.filter(s=>/^Q.+/i.test(s));
    if(fields.length>1&&parts.length){
      if(parts.length!==1||quantities.length>1)throw new Error('Código com mais de uma peça ou quantidade. Confira a etiqueta de origem.');
      return {code:parts[0].slice(1).trim(),quantity:quantities.length?decimal(quantities[0].slice(1)):'1',structured:true};
    }
    if(/^Q\d/i.test(raw))throw new Error('Leitura contém somente quantidade. Bipe o código da peça ou o código 2D completo.');
    if(raw.startsWith('[)>'))throw new Error('Código 2D sem identificador de peça reconhecido.');
    return {code:raw,quantity:'1',structured:false};
  }
  function add(a,b){const value=micro(a)+micro(b);return String(value/1000000n)+'.'+String(value%1000000n).padStart(6,'0');}
  globalThis.ConferenciaBarcode={normalize,parse,add};
})();
