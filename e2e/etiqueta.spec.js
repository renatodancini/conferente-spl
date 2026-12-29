import {test,expect} from '@playwright/test';
import {writeFile} from 'node:fs/promises';

test('etiqueta 100 × 25 mm preserva o código da peça e ajusta a descrição',async({browser})=>{
  const page=await browser.newPage({deviceScaleFactor:4});
  await page.goto('/');
  await page.addScriptTag({url:'/vendor/zxing-browser.min.js'});
  for(const [code,description,count] of [
    ['A  0009973612','ANEL DE VEDAÇÃO',1],
    ['A  0009973612','ANEL DE VEDAÇÃO DA TAMPA DO FILTRO DE ÓLEO DO MOTOR PARA CAMINHÃO MERCEDES-BENZ',2],
    ['A  00022005950012 9B51','ACABAMENTO PRETO',1],
    ['000123','PEÇA DE TESTE',1]
  ]){
    const label={code,description,location:'DEMO-A01'};
    const layout=await page.evaluate(label=>{
      document.body.innerHTML=window.conferenciaLabel(label);
      return window.conferenciaLayout(label);
    },label);
    expect(layout.lines.length).toBe(count);
    expect(layout.lines.join(' ')).toBe(description);
    const png=await page.locator('.print-label').screenshot();
    const decoded=await page.evaluate(async data=>{
      const img=new Image();img.src='data:image/png;base64,'+data;await img.decode();
      const canvas=document.createElement('canvas');
      canvas.width=Math.round(img.width*.76);canvas.height=img.height;
      canvas.getContext('2d').drawImage(img,-Math.round(img.width*.22),0);
      return new ZXingBrowser.BrowserMultiFormatReader().decodeFromCanvas(canvas).getText();
    },png.toString('base64'));
    expect(decoded).toBe(code);
    if(code==='A  0009973612'){
      await writeFile('test-results/mercedes-'+count+'.png',png);
      await writeFile('test-results/mercedes-'+count+'.json',JSON.stringify({printer:'Microsoft Print to PDF',labels:[{...label,layout}]}));
    }
  }
  await page.close();
});
