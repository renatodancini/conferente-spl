(() => {
  const endpoint='http://127.0.0.1:18191';
  async function request(path,{method='GET',body,authorize=true}={}){
    const token=localStorage.getItem('printer-agent-token');
    let response;
    try{response=await fetch(endpoint+path,{method,headers:{'Content-Type':'application/json',...(authorize&&token?{Authorization:'Bearer '+token}:{})},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(path==='/pair'?120000:path==='/print'?90000:path==='/printers'?20000:5000)});}
    catch{throw new Error('Conector de impressão indisponível. Instale/inicie o conector neste PC e permita o acesso local solicitado pelo navegador.');}
    const data=await response.json();if(response.status===401)localStorage.removeItem('printer-agent-token');if(!response.ok)throw new Error(data.error||'Não foi possível enviar a impressão. Não será repetida automaticamente.');return data;
  }
  async function connect(remote=false){
    const health=await request('/health',{authorize:false});
    if((remote&&health.version!==5)||![2,3,4,5].includes(health.version)||(health.version===2&&document.documentElement.dataset.manufacturer==="MASSEY_FERGUSON"))throw new Error('Atualize o conector Windows para imprimir com código de barras ou use a impressão pelo navegador.');
    if(!localStorage.getItem('printer-agent-token')){const pair=await request('/pair',{method:'POST',body:{},authorize:false});localStorage.setItem('printer-agent-token',pair.token);}
    try{return await request('/printers');}
    catch(error){
      if(localStorage.getItem('printer-agent-token'))throw error;
      const pair=await request('/pair',{method:'POST',body:{},authorize:false});
      localStorage.setItem('printer-agent-token',pair.token);
      return request('/printers');
    }
  }
  globalThis.ConferenciaPrinter={
    connect,
    remote:(printer,token)=>request('/remote',{method:'POST',body:{printer,token}}),
    select:printer=>request('/settings',{method:'POST',body:{printer}}),
    print:(labels,id=crypto.randomUUID())=>request('/print',{method:'POST',body:{id,labels:labels.map(label=>({...label,layout:window.conferenciaLayout(label)}))}}),
  };
})();
