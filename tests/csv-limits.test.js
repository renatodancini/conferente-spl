import {test} from 'node:test';import assert from 'node:assert/strict';import {readCsv} from '../src/domain.js';
test('allocation CSV accepts 100000 rows and rejects 100001; labels retain 5000 limit',()=>{
 const allocations=n=>'barcode_code;custom_message\n'+Array.from({length:n},(_,i)=>'CODE'+i+';Shelf '+i).join('\n');
 const rows=readCsv(allocations(100000),'locations');assert.equal(rows.length,100000);assert.equal(rows[99999].code,'CODE99999');assert.throws(()=>readCsv(allocations(100001),'locations'),/100000/);
 const labels='codigo;descricao;alocacao\n'+Array.from({length:5001},(_,i)=>'CODE'+i+';Part;A1').join('\n');assert.throws(()=>readCsv(labels,'labels'),/5000/);
});
