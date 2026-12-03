import type {Lead} from '../types/campaign';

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
