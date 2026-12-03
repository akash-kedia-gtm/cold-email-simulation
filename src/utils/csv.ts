import type {Lead} from '../types/campaign';

function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(cell.trim());
        cell = '';
      } else if (ch === '\r' && next === '\n') {
        row.push(cell.trim());
        if (row.some((v) => v.length > 0)) rows.push(row);
        row = [];
        cell = '';
        i++;
      } else if (ch === '\n' || ch === '\r') {
        row.push(cell.trim());
        if (row.some((v) => v.length > 0)) rows.push(row);
        row = [];
        cell = '';
      } else {
        cell += ch;
      }
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell.trim());
    if (row.some((v) => v.length > 0)) rows.push(row);
  }

  return rows;
}

function normalizeHeader(header: string): string {
  return header.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function findColumnIndex(headers: string[], candidates: string[]): number {
  const normalized = headers.map(normalizeHeader);
  for (const candidate of candidates) {
    const idx = normalized.findIndex((h) => h === candidate || h.includes(candidate));
    if (idx !== -1) return idx;
  }
  return -1;
}

export interface CsvParseResult {
  leads: Lead[];
  error?: string;
}

export function parseLeadsCsv(csvText: string): CsvParseResult {
  const rows = parseCsvRows(csvText);
  if (rows.length < 2) {
    return {
      leads: [],
      error: 'CSV file must contain a header row and at least one lead row.',
    };
  }

  const headers = rows[0];
  const emailIdx = findColumnIndex(headers, ['email', 'emailaddress', 'workemail', 'mail']);
  const firstNameIdx = findColumnIndex(headers, ['firstname', 'first', 'fname', 'givenname']);
  const lastNameIdx = findColumnIndex(headers, ['lastname', 'last', 'lname', 'surname', 'familyname']);
  const fullNameIdx = findColumnIndex(headers, ['fullname', 'name', 'contactname']);
  const titleIdx = findColumnIndex(headers, ['jobtitle', 'title', 'role', 'position']);
  const companyIdx = findColumnIndex(headers, ['company', 'companyname', 'organization', 'org']);
  const locationIdx = findColumnIndex(headers, ['location', 'city', 'region', 'country', 'address']);

  if (emailIdx === -1) {
    return {
      leads: [],
      error: 'CSV must include an email column (e.g. "email" or "Email Address").',
    };
  }

  const leads: Lead[] = [];
  for (let i = 1; i < rows.length; i++) {
    const cols = rows[i];
    const email = (cols[emailIdx] || '').trim();
    if (!email || !email.includes('@')) continue;

    let firstName = firstNameIdx !== -1 ? cols[firstNameIdx] || '' : '';
    let lastName = lastNameIdx !== -1 ? cols[lastNameIdx] || '' : '';

    if (!firstName && fullNameIdx !== -1 && cols[fullNameIdx]) {
      const parts = cols[fullNameIdx].trim().split(/\s+/);
      firstName = parts[0] || '';
      lastName = parts.slice(1).join(' ');
    }

    if (!firstName) {
      const localPart = email.split('@')[0] || 'Lead';
      const cleaned = localPart.replace(/[._-]/g, ' ').split(/\s+/);
      firstName = cleaned[0]
        ? cleaned[0].charAt(0).toUpperCase() + cleaned[0].slice(1)
        : 'Prospect';
      if (!lastName && cleaned[1]) {
        lastName = cleaned[1].charAt(0).toUpperCase() + cleaned[1].slice(1);
      }
    }

    leads.push({
      id: `lead_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 7)}`,
      firstName,
      lastName,
      email,
      jobTitle: titleIdx !== -1 ? cols[titleIdx] || '' : '',
      company: companyIdx !== -1 ? cols[companyIdx] || '' : '',
      location: locationIdx !== -1 ? cols[locationIdx] || '' : '',
      status: 'default',
      verified: false,
    });
  }

  if (leads.length === 0) {
    return {
      leads: [],
      error: 'No valid email addresses were found in the uploaded CSV.',
    };
  }

  return {leads};
}

export function interpolateTemplate(text: string, lead?: Lead): string {
  const fallback: Lead = lead || {
    id: 'sample',
    firstName: 'Kasib',
    lastName: 'Khan',
    email: 'kasib.khan@appypie.com',
    jobTitle: 'Billing & Revenue Operations Manager',
    company: 'Appy Pie',
    location: 'North West Delhi, Delhi',
    status: 'default',
    verified: true,
  };

  return text
    .replace(/\{\{\s*firstName\s*\}\}/gi, fallback.firstName || 'there')
    .replace(/\{\{\s*lastName\s*\}\}/gi, fallback.lastName || '')
    .replace(/\{\{\s*companyName\s*\}\}/gi, fallback.company || 'your company')
    .replace(/\{\{\s*company\s*\}\}/gi, fallback.company || 'your company')
    .replace(/\{\{\s*jobTitle\s*\}\}/gi, fallback.jobTitle || 'your role')
    .replace(/\{\{\s*location\s*\}\}/gi, fallback.location || 'your region');
}

export function leadsToCsv(leads: Lead[]): string {
  const header = ['First Name', 'Last Name', 'Email', 'Job Title', 'Company', 'Location'];
  const escape = (val: string) => `"${(val || '').replace(/"/g, '""')}"`;
  const rows = leads.map((l) =>
    [l.firstName, l.lastName, l.email, l.jobTitle, l.company, l.location].map(escape).join(','),
  );
  return [header.join(','), ...rows].join('\n');
}
