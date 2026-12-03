import type {Lead, LeadStatus} from '../types/campaign';
import {getGuestToken} from './createCampaign';

export interface CsvColumn {
  key: string;
  label: string;
  occurrence: number;
}
type StoredRow = {id: string; values: Record<string,string>; status: LeadStatus; verified: boolean};
const aliases = {
  firstName: ['firstname', 'givenname'], lastName: ['lastname', 'surname', 'familyname'],
  email: ['email', 'emailaddress', 'workemail'], jobTitle: ['jobtitle', 'title', 'designation', 'role'],
  company: ['company', 'companyname', 'organization'], location: ['location', 'city', 'region', 'country'],
};

export function displayLabel(col: CsvColumn) {
  return (col.label || '(unnamed)') + (col.occurrence > 1 ? ` (${col.occurrence})` : '');
}

// The email preview uses six named traits; the grid always uses the original fields.
function asLead(row: StoredRow, cols: CsvColumn[]): Lead {
  const result: Lead = {id: row.id, csvValues: row.values, status: row.status, verified: row.verified,
    firstName: '', lastName: '', email: '', jobTitle: '', company: '', location: ''};
  for (const trait of Object.keys(aliases) as (keyof typeof aliases)[]) {
    const match = cols.find(c => aliases[trait].includes(c.label.toLowerCase().replace(/[^a-z0-9]/g, '')));
    if (match) result[trait] = cellValue(result, match.key);
  }
  return result;
}
export function cellValue(row: Lead, key: string): string {
  const values = row.csvValues;
  return values && Object.hasOwn(values,key) ? values[key] : '';
}

async function call(id: string, query: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  headers.set('Authorization', 'Bearer ' + await getGuestToken());
  const res = await fetch('/api/campaigns/' + encodeURIComponent(id) + '/leads' + query,
    {...init, headers, cache: 'no-store'});
  if (!res.headers.get('content-type')?.includes('application/json'))
    throw new Error('The CSV service is unavailable. Check that the updated Python backend is running.');
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Unable to access campaign leads.');
  return data;
}

export async function fetchLeads(id: string) {
  const leads: Lead[] = [];
  let after = '0';
  for (;;) {
    const page: {columns: CsvColumn[]; rows: StoredRow[]} = await call(id, '?after=' + after);
    leads.push(...page.rows.map(r => asLead(r,page.columns)));
    if (page.rows.length < 500) return {columns: page.columns, leads};
    after = page.rows[page.rows.length - 1].id;
  }
}

export async function importLeads(id: string, file: File) {
  if (file.size > 16 * 1024 * 1024) throw new Error('Choose a CSV of 16 MiB or less.');
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  const hex = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2,'0')).join('');
  const key = `outreachlab_pending_upload:${id}:${hex}`;
  const uploadId = sessionStorage.getItem(key) || crypto.randomUUID();
  sessionStorage.setItem(key,uploadId);
  await call(id,'',{method:'POST', headers:{'Content-Type':'text/csv','X-Upload-ID':uploadId}, body:file});
  const saved = await fetchLeads(id);
  sessionStorage.removeItem(key);
  return saved;
}

export async function changeLeads(id: string, before: Lead[], after: Lead[]) {
  const next = new Map(after.map(row => [row.id,row]));
  const changes = [];
  const removed: string[] = [];
  for (const row of before) {
    const update = next.get(row.id);
    if (!update) { removed.push(row.id); continue; }
    if (row === update) continue;
    const patch: {id:string; verified?:boolean; status?:LeadStatus; values?:Record<string,string>} = {id:row.id};
    if (update.status !== row.status) patch.status = update.status;
    if (update.verified !== row.verified) patch.verified = update.verified;
    const values = Object.entries(update.csvValues || {}).filter(([k,v]) => cellValue(row,k) !== v);
    if (values.length) patch.values = Object.fromEntries(values);
    if (Object.keys(patch).length > 1) changes.push(patch);
  }
  if (changes.length || removed.length)
    await call(id,'',{method:'PATCH', headers:{'Content-Type':'application/json'},
      body:JSON.stringify({changes,delete:removed})});
  return fetchLeads(id);
}

export const legacyFields = {firstName:'First Name', lastName:'Last Name', email:'Email', jobTitle:'Job Title',
  company:'Company', location:'Location'};

export function legacyValue(row: Lead, key: string) {
  const field = (Object.keys(legacyFields) as (keyof typeof legacyFields)[]).find(f => legacyFields[f]===key);
  return field ? row[field] : '';
}


export function encodeLeadCsv(cols: CsvColumn[], rows: Lead[]) {
  const quote = (v: string) => '"' + v.replace(/"/g, '""') + '"';
  return [cols.map(c => c.label), ...rows.map(row => cols.map(c =>
    row.csvValues ? cellValue(row,c.key) : legacyValue(row,c.key)))]
    .map(record => record.map(quote).join(',')).join('\r\n');
}
