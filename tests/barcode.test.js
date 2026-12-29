import {test} from 'node:test';
import assert from 'node:assert/strict';
await import('../public/barcode.js');
test('quantidade P/Q é independente do número de etiquetas',()=>{
  const parser=globalThis.ConferenciaBarcode;
  assert.deepEqual(parser.parse('[)>\x1E06\x1DPA  00022005950012\x1DQ100\x1E\x04'),{code:'A  00022005950012',quantity:'100',structured:true});
  assert.equal(parser.parse('A9584620296').quantity,'1');
  assert.equal(parser.parse('@PA9584620296@Q5@').quantity,'5');
  assert.equal(parser.add('1.250000','5'),'6.250000');
  assert.throws(()=>parser.parse('Q100'));
});
test('Mercedes: dois espaços após A, oito antes da quantidade e vírgula decimal',()=>{
  const parser=globalThis.ConferenciaBarcode;
  assert.deepEqual(parser.parse('A  0009973612        00005,00'),{code:'A  0009973612',quantity:'00005.00',structured:true});
  assert.equal(parser.parse('A  0009973612        00001,00').quantity,'00001.00');
  assert.equal(parser.parse('A  0009973612        00100,00').quantity,'00100.00');
  assert.equal(parser.add('1','00005.00'),'6.000000');
  assert.equal(parser.parse('A  0009973612        00000,25').quantity,'00000.25');
  assert.throws(()=>parser.parse('A  0009973612       00005,00'));
  assert.throws(()=>parser.parse('A  0009973612        00000,00'));
});
