import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { parse } from 'csv-parse/sync';
import Decimal from 'decimal.js';
import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
const scrypt = promisify(scryptCb);
export class InputError extends Error { constructor(message, status = 400) { super(message); this.status = status; } }
export function required(value, label = 'Código', max = 1000) { if (typeof value !== 'string' || !value.trim() || value.length > max) throw new InputError(`${label} obrigatório ou inválido`); return value.trim(); }
export function quantity(value) { try { const d = new Decimal(String(value)); if (!d.isFinite() || d.isNegative() || d.decimalPlaces() > 6 || d.gte('100000000000000')) throw 0; return d.toFixed(); } catch { throw new InputError('Quantidade inválida. Use até 6 casas decimais e ponto decimal.'); } }
export async function hashPassword(password) { required(password, 'Senha', 256); if (password.length < 12) throw new InputError('A senha deve ter pelo menos 12 caracteres.'); const salt = randomBytes(16).toString('hex'); return `${salt}:${(await scrypt(password, salt, 64)).toString('hex')}`; }
export async function verifyPassword(password, hash) { const [salt, expected] = hash.split(':'); const actual = await scrypt(String(password), salt, 64); return timingSafeEqual(actual, Buffer.from(expected, 'hex')); }
// O código de recuperação nunca funciona como senha de sessão.
export const isResetCode = hash => hash.startsWith('reset-v1$');
export async function hashResetCode(code) {
  required(code,'Código temporário',128);
  const salt = randomBytes(16).toString('hex');
  const key = await scrypt(code, 'reset-v1:'+salt, 64);
  return 'reset-v1$'+salt+':'+key.toString('hex');
}
export async function verifyResetCode(code,hash) {
  if (!isResetCode(hash)) return false;
  const [salt,expected]=hash.slice('reset-v1$'.length).split(':');
  const key=await scrypt(code,'reset-v1:'+salt,64);
  return timingSafeEqual(key,Buffer.from(expected,'hex'));
}
export const digest = value => createHash('sha256').update(value).digest('hex');
export function parseNfe(xml) {
  if (typeof xml !== 'string' || xml.length > 2000000 || /<!DOCTYPE|<!ENTITY/i.test(xml)) throw new InputError('XML inválido, muito grande ou contém entidades proibidas.');
  if (XMLValidator.validate(xml) !== true) throw new InputError('XML malformado.');
  const parsed = new XMLParser({ ignoreAttributes: false, removeNSPrefix: true, parseTagValue: false, trimValues: true }).parse(xml);
  const root = parsed.nfeProc?.NFe ?? parsed.NFe;
  const nfe = root?.infNFe;
  if (!nfe?.ide?.nNF || !nfe.det) throw new InputError('Arquivo não contém uma NF-e com itens.');
  if (nfe['@_versao'] && nfe['@_versao'] !== '4.00') throw new InputError('Somente NF-e versão 4.00 é aceita.');
  const status = parsed.nfeProc?.protNFe?.infProt?.cStat;
  if (status && status !== '100' && status !== '150') throw new InputError('NF-e sem autorização de uso.');
  const list = Array.isArray(nfe.det) ? nfe.det : [nfe.det];
  const identity = nfe['@_Id'] || `${nfe.emit?.CNPJ || nfe.emit?.CPF || ''}:${nfe.ide.serie}:${nfe.ide.nNF}`;
  if (!nfe['@_Id'] && !nfe.emit?.CNPJ && !nfe.emit?.CPF) throw new InputError('NF-e sem identificação do emitente.');
  return { identity, number: String(nfe.ide.nNF), items: list.map(({ prod }) => ({ code: required(prod?.cProd), barcode: prod?.cEAN && prod.cEAN !== 'SEM GTIN' ? prod.cEAN : null, description: required(prod?.xProd, 'Descrição'), expected: quantity(prod?.qCom), measure: prod?.uCom || '' })) };
}
export function readCsv(content, kind) {
  if (typeof content !== 'string' || content.length > (kind === 'locations' ? 32000000 : 2000000)) throw new InputError('CSV inválido ou muito grande.');
  const header = kind === 'locations' ? ['barcode_code','custom_message'] : ['codigo','descricao','alocacao'];
  let records;
  for (const delimiter of [';', ',']) {
    try { const rows = parse(content, { delimiter, bom: true, skip_empty_lines: true, trim: true }); if (header.every((h,i) => {const column=rows[0]?.[i]?.toLowerCase();return column===h||(kind==='labels'&&h==='alocacao'&&column==='locacao');})) { records = rows.slice(1); break; } } catch {}
  }
  if (!records) throw new InputError(`Cabeçalho esperado: ${header.join(';')}`);
  const limit = kind === 'locations' ? 100000 : 5000;
  if (!records.length || records.length > limit) throw new InputError(`CSV deve conter de 1 a ${limit} registros.`);
  return records.map((r, index) => { if (r.length !== header.length) throw new InputError(`Linha ${index+2}: número de colunas inválido.`); try { return { code: required(r[0]), ...(kind === 'locations' ? { message: required(r[1], 'Mensagem'), enabled: true } : { description: r[1], location: r[2] }) }; } catch(e) { throw new InputError(`Linha ${index+2}: ${e.message}`); } });
}
export function csv(rows) { return '\uFEFF' + rows.map(row => row.map(v => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replaceAll('"','""') + '"'; }).join(';')).join('\r\n'); }
