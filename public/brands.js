(() => {
  const companies = {INGA:'Ingá Veículos',MAGPARANA:'MagParaná',JUMASA:'Jumasa'};
  const profiles = {
    MERCEDES_BENZ:{name:'Mercedes-Benz',companies:['INGA'],parser:'MERCEDES',widthMm:100,heightMm:25},
    MASSEY_FERGUSON:{name:'Massey Ferguson',companies:['MAGPARANA','JUMASA'],brand:'AGCO_PARTS',
      parser:'FULL_VALUE',format:'CODE128',widthMm:100,heightMm:25,extractQuantity:false,extractBatch:false}
  };
  function profile(company){
    const entry=Object.entries(profiles).find(([,p])=>p.companies.includes(company));
    if(!entry)throw new Error('Empresa não cadastrada.');
    return {...entry[1],...(company==='MAGPARANA'?{widthMm:50,heightMm:30}:{}),manufacturer:entry[0],company,dealer:companies[company]};
  }
  function parse(raw,company){
    if(profile(company).parser==='MERCEDES')return globalThis.ConferenciaBarcode.parse(raw);
    const code=String(raw??'').replace(/[\r\n\t]+$/g,'');
    if(!/^[a-zA-Z0-9]+$/.test(code)||code.length>1000)throw new Error('Use o código alfanumérico completo da peça Massey Ferguson.');
    return {code,quantity:'1',structured:false};
  }
  globalThis.ConferenciaBrands={profile,companies,parse};
})();
