import QRCode from 'qrcode';
import {QRCodeReader,BinaryBitmap,HybridBinarizer,RGBLuminanceSource} from '@zxing/library';

// Some data patterns look like alignment markers. Check the final module grid
// with the same reader as the app before displaying the pairing link.
function readable(modules,scale,margin,url){
  const side=(modules.size+2*margin)*scale;
  const pixels=new Uint8ClampedArray(side*side).fill(255);
  for(let row=0;row<modules.size;row++){
    for(let col=0;col<modules.size;col++){
      if(!modules.get(row,col))continue;
      for(let i=0;i<scale;i++){
        const start=((row+margin)*scale+i)*side+(col+margin)*scale;
        pixels.fill(0,start,start+scale);
      }
    }
  }
  const bitmap=new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(pixels,side,side)));
  try{return new QRCodeReader().decode(bitmap).getText()===url;}catch{return false;}
}
export async function stationQr(url){
  const margin=5,base=QRCode.create(url).maskPattern;
  for(let i=0;i<8;i++){
    const maskPattern=(base+i)%8;
    const {modules}=QRCode.create(url,{maskPattern});
    if(readable(modules,4,margin,url)&&readable(modules,8,margin,url))
      return QRCode.toDataURL(url,{scale:4,margin,maskPattern});
  }
  return null;
}
