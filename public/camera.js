(() => {
  const dialog = $('#camera');
  const openButton = $('#open-camera');
  const {standalone, cameraAllowed} = ConferenciaDevice;
  function syncCamera() {
    openButton.hidden = !cameraAllowed();
    if (openButton.hidden && dialog.open) close();
  }
  standalone.addEventListener('change', syncCamera);
  syncCamera();
  const video = dialog.querySelector('video');
  const status = dialog.querySelector('p');
  const torch = $('#torch');
  const manual = $('#manual-beep');
  const auto = $('#auto-beep');
  const mode = $('#auto-beep-mode');
  const automatic = () => mode.hidden || auto.checked;
  let session, loading;

  function updateMode() {
    manual.hidden = automatic();
    manual.disabled = !session?.ready;
    if (session?.ready) status.textContent = automatic() ? guidance : 'Enquadre o código e toque em Bipar.';
  }
  auto.onchange = () => {
    localStorage.setItem('camera-autobip', String(auto.checked));
    if (session) session.until = 0;
    finish.disabled=!session?.onRead?.pending();
    updateMode();
  };
  manual.onclick = () => {
    if (!session?.ready || automatic() || manual.disabled) return;
    session.until = performance.now() + 1500;
    manual.disabled = true;
    if(session.onRead)finish.disabled=true;
    status.textContent = 'Lendo código…';
  };
  const finder = dialog.querySelector('.viewfinder');
  const active = current => session === current && dialog.open;
  const guidance = 'Alinhe as barras com a linha. Toque na imagem para focar.';

  async function focus(current,point) {
    const track=current.stream.getVideoTracks()[0];
    const modes=track.getCapabilities?.().focusMode || [];
    const mode=point && modes.includes('single-shot') ? 'single-shot'
      : modes.includes('continuous') ? 'continuous'
      : modes.includes('single-shot') ? 'single-shot' : null;
    const settings=mode ? {focusMode:mode} : {};
    if (point && navigator.mediaDevices.getSupportedConstraints?.().pointsOfInterest)
      settings.pointsOfInterest=[point];
    if (!Object.keys(settings).length) {
      status.textContent='Ajuste a distância até as barras ficarem nítidas.';
      return;
    }
    try {
      await track.applyConstraints({advanced:[settings]});
      if (active(current) && mode==='single-shot' && modes.includes('continuous')) {
        clearTimeout(current.refocus);
        current.refocus=setTimeout(()=>{if(active(current))focus(current);},1200);
      }
    } catch {
      if (active(current)) status.textContent='Afaste um pouco o celular e mantenha a etiqueta centralizada.';
    }
  }

  finder.onclick = event => {
    const current=session;
    if (!current?.stream || !video.videoWidth) return;
    const box=video.getBoundingClientRect();
    const scale=Math.max(box.width/video.videoWidth,box.height/video.videoHeight);
    const x=event.clientX-box.left,y=event.clientY-box.top;
    finder.style.setProperty('--fx',x+'px');
    finder.style.setProperty('--fy',y+'px');
    finder.classList.add('focusing');
    clearTimeout(current.ring);
    current.ring=setTimeout(()=>finder.classList.remove('focusing'),800);
    focus(current,{x:.5+(x-box.width/2)/(scale*video.videoWidth),y:.5+(y-box.height/2)/(scale*video.videoHeight)});
  };

  async function nativeReader(current) {
    if (!window.BarcodeDetector) return;
    try {
      const supported=await BarcodeDetector.getSupportedFormats();
      const formats=(!current.onRead&&isMassey()?['code_128']:['code_128','code_39','code_93','ean_13','ean_8','itf','data_matrix','qr_code','pdf417','upc_a','upc_e']).filter(f=>supported.includes(f));
      if (formats.length) current.detector=new BarcodeDetector({formats});
    } catch { /* ZXing permanece disponível. */ }
  }

  function loadReader() {
    if (!loading) loading = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = '/vendor/zxing-browser.min.js';
      script.onload = resolve;
      script.onerror = () => { loading = null; reject(new Error()); };
      document.head.append(script);
    });
    return loading;
  }

  function stop() {
    if (!session) return;
    session.onRead?.interrupt();
    clearTimeout(session.timer);
    clearTimeout(session.ring);
    clearTimeout(session.refocus);
    finder.classList.remove('focusing');
    session.stream?.getTracks().forEach(track => track.stop());
    session = null;
    manual.disabled = true;
    video.srcObject = null;
    torch.hidden = true;
  }
  function close() {
    stop();
    dialog.close();
  }
  dialog.onclose = () => { if (!dialog.open) stop(); };

  document.body.append(dialog);
  const finish=$('#camera-finish'), exit=$('#stop-camera'), counter=$('#camera-count');
  async function processCount(current,raw,leave=false){
    if(current.processing)return;
    current.processing=true;
    manual.disabled=finish.disabled=exit.disabled=auto.disabled=true;
    current.until=0;
    try{
      const result=await current.onRead(raw,leave);
      if(!active(current))return;
      if(result.close){
        close();
        const reason=$('#count-confirm textarea');
        if(reason.required&&reason.offsetHeight)reason.focus();
        return;
      }
      if(result.line)counter.textContent=result.line;
      status.textContent=result.message||(automatic()?'Retire a etiqueta antes de repetir o código.':'Toque em Bipar para continuar.');
      if(result.line)navigator.vibrate?.(60);
    }finally{
      current.processing=false;
      if(active(current)){
        manual.disabled=!current.ready;
        finish.disabled=!current.onRead.pending();
        exit.disabled=auto.disabled=false;
      }
    }
  }
  finish.onclick=()=>{if(session?.onRead)processCount(session,null);};
  exit.onclick=()=>session?.onRead?processCount(session,null,true):close();
  dialog.oncancel=e=>{e.preventDefault();exit.click();};

  window.addEventListener('pagehide', close);
  document.addEventListener('visibilitychange', () => { if (document.hidden) close(); });

  torch.onclick = async () => {
    const current = session;
    if (!current) return;
    const track = current.stream.getVideoTracks()[0];
    const enabled = !track.getSettings().torch;
    try {
      await track.applyConstraints({advanced:[{torch:enabled}]});
      if (current === session) torch.textContent = enabled ? 'Apagar lanterna' : 'Ligar lanterna';
    } catch {
      if (current === session) status.textContent = 'Lanterna indisponível. A leitura continua ativa.';
    }
  };

  openButton.onclick = () => startCamera();
  window.countCamera = callback => startCamera(callback);
  async function startCamera(onRead) {
    if (!cameraAllowed()) return;
    if (busy || drainingScans) return toast('Aguarde a conclusão da leitura anterior.', true);
    const selected = $('#batch').value;
    const open = state.batches.filter(b => b.status === 'open' && (!selected || b.id === selected));
    if (!onRead && open.length !== 1) return toast('Selecione uma conferência aberta.', true);
    $('#camera-title').textContent=onRead?'Ler código de estoque':'Ler etiqueta '+ConferenciaBrands.profile(user.company).name;
    const current = session = {onRead,batch:open[0]?.id, unit:user.unit_id};

    dialog.classList.toggle('stock-reader',!!onRead);
    counter.hidden=finish.hidden=!onRead;
    counter.textContent=onRead?.initial||'Bipe a primeira peça';
    finish.disabled=!onRead?.pending();
    exit.disabled=auto.disabled=false;
    exit.textContent=onRead?'Voltar':'Fechar';
    mode.hidden = false;
    auto.checked = localStorage.getItem('camera-autobip') === 'true';
    updateMode();
    dialog.showModal();
    status.textContent = 'Abrindo câmera…';
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      stop();
      status.textContent = 'Use HTTPS e um navegador com acesso à câmera ou digite o código.';
      return;
    }
    try {

      nativeReader(current);
      await loadReader();
      if (session !== current || !dialog.open) return;
      const reader = new ZXingBrowser.BrowserMultiFormatReader();
      if(!onRead&&isMassey())reader.possibleFormats=[ZXingBrowser.BarcodeFormat.CODE_128];
      const stream = await navigator.mediaDevices.getUserMedia({
        audio:false, video:{facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1080}}
      });
      if (session !== current || !dialog.open) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      current.stream = stream;
      video.srcObject = stream;
      await video.play();
      if (session !== current || !dialog.open) return;
      current.ready = true;
      updateMode();
      focus(current);
      torch.hidden = !stream.getVideoTracks()[0].getCapabilities?.().torch;
      torch.textContent = 'Ligar lanterna';

      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d',{willReadFrequently:true});
      let frame=0;
      async function scan() {
        if (!active(current)) return;
        if(current.processing){current.timer=setTimeout(scan,110);return;}
        if (!automatic() && !(current.until > performance.now())) {
          if (current.until) {
            current.until = 0;
            manual.disabled = false;
            finish.disabled=!current.onRead?.pending();
            status.textContent = 'Código não lido. Ajuste o foco e toque em Bipar novamente.';
          }
          current.timer = setTimeout(scan,100);
          return;
        }
        if (video.readyState >= 2 && video.videoWidth && video.clientHeight) {
          const w=video.videoWidth,h=video.videoHeight;
          const scale=Math.max(video.clientWidth/w,video.clientHeight/h);
          const width=Math.min(w,Math.round(video.clientWidth/scale));
          const height=Math.min(h,Math.round(video.clientHeight/scale));
          // Intercalar o visor inteiro e uma faixa de alta resolução para códigos lineares.
          const strip=frame++%2===1;
          const crop=strip?Math.min(height,Math.round(width*.2)):height;
          const target=Math.min(width,strip?2200:1440);
          const rows=Math.max(1,Math.round(crop*target/width));
          if(canvas.width!==target || canvas.height!==rows){canvas.width=target;canvas.height=rows;}
          let raw;
          try {
            ctx.drawImage(video,(w-width)/2,(h-crop)/2,width,crop,0,0,target,rows);
            if(current.detector){
              try {
                const codes=await current.detector.detect(canvas);
                if(!active(current))return;
                if(codes.length>1){
                  status.textContent='Enquadre apenas um código por vez.';
                  current.timer=setTimeout(scan,200);
                  return;
                }
                raw=codes[0]?.rawValue;
              } catch { current.detector=null; }
            }
            if (!active(current)) return;
            if (!raw) raw=reader.decodeFromCanvas(canvas).getText();
          } catch { /* Próximo quadro. */ }

          if(current.processing||!active(current))return;
          if(onRead&&!raw&&current.last){
            current.absent??=performance.now();
            if(performance.now()-current.absent>=450)current.last=null;
          }
          if(raw)current.absent=null;
          if (raw && active(current) && (automatic() || current.until > performance.now())) {
            if(onRead){
              if(!automatic()||current.last!==raw){
                current.last=raw;
                await processCount(current,raw);
              }
              if(active(current))current.timer=setTimeout(scan,110);
              return;
            }
            close();
            if (current.unit !== user?.unit_id || selected !== $('#batch').value ||
                !state.batches.some(b => b.id === current.batch && b.status === 'open')) {
              return toast('Conferência alterada. Leia a etiqueta novamente.',true);
            }
            $('#batch').value = current.batch;
            render();
            enqueueScan(raw);
            return;
          }
        }
        current.timer = setTimeout(scan,110);
      }
      scan();
    } catch (error) {
      if (session !== current) return;
      stop();
      status.textContent = error.name === 'NotAllowedError'
        ? 'Permita o acesso à câmera nas configurações do navegador e tente novamente.'
        : 'Não foi possível iniciar o leitor. Feche outros aplicativos que usam a câmera ou digite o código.';
    }
  };
})();
