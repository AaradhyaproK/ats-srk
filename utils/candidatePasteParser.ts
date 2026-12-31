export interface ParsedPastedCandidate {
  enrollmentNumber?: string;
  name?: string;
  email?: string;
  phone?: string;
  whatsappNo?: string;
  location?: string;
  state?: string;
  residentialAddress?: string;
  educationDegree?: string;
  totalExperienceYears?: string;
  experienceMonths?: string;
  currentTitle?: string;
  currentCompanyName?: string;
  reference1Name?: string;
  reference1Mobile?: string;
  reference2Name?: string;
  reference2Mobile?: string;
  referenceGivenBy?: string;
  currentSalary?: string;
  currentSalaryAmount?: string;
  currentSalaryType?: 'CTC' | 'In-Hand';
  currentSalaryPeriod?: 'Per Month' | 'Per Year';
  expectedSalary?: string;
  expectedSalaryAmount?: string;
  expectedSalaryType?: 'CTC' | 'In-Hand';
  expectedSalaryPeriod?: 'Per Month' | 'Per Year';
  noticePeriod?: string;
  skills?: string;
  dob?: string;
  gender?: string;
  maritalStatus?: string;
  registrationAmount?: string;
  paymentMode?: string;
  summary?: string;
}

const normalizeTenDigits = (raw?: string): string => {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  if (digits.length > 10) return digits.slice(-10);
  return digits;
};

const parseSalaryValue = (
  raw: string,
  keyHint = ''
): { amount: string; type: 'CTC' | 'In-Hand'; period: 'Per Month' | 'Per Year' } => {
  const lower = `${keyHint} ${raw}`.toLowerCase();
  const isCtc = /\bctc\b|\blpa\b|\bpackage\b|\boverall\b/i.test(lower);
  const isYearly = /\blpa\b|\blac\b|\blakh\b|\byear\b|\byr\b|\bannum\b|\bp\.?a\.?\b/i.test(lower);
  const numMatch = raw.replace(/,/g, '').match(/(\d+(?:\.\d+)?)/);
  let amount = '';
  if (numMatch) {
    let val = parseFloat(numMatch[1]);
    if (/\blpa\b|\blac\b|\blakh\b/i.test(raw) && val < 200) {
      val = Math.round(val * 100000);
    } else if (/\bk\b/i.test(raw) && val < 1000) {
      val = Math.round(val * 1000);
    }
    amount = String(Math.round(val));
  }
  return {
    amount,
    type: isCtc ? 'CTC' : 'In-Hand',
    period: isYearly ? 'Per Year' : 'Per Month',
  };
};

export function parsePastedCandidateDetails(rawText: string): ParsedPastedCandidate {
  const result: ParsedPastedCandidate = {};
  if (!rawText || !rawText.trim()) return result;

  const lines = rawText.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    const sepIdx = line.indexOf(':');
    if (sepIdx === -1) continue;

    const key = line.slice(0, sepIdx).trim().toLowerCase();
    const val = line.slice(sepIdx + 1).trim();
    if (!val) continue;

    if (/enrollment\s*(no|number|id)|register\s*(no|number)/i.test(key)) {
      result.enrollmentNumber = val;
    } else if (/candidate\s*name|^name$|^full\s*name$/i.test(key)) {
      result.name = val;
    } else if (/whatsapp/i.test(key)) {
      result.whatsappNo = normalizeTenDigits(val);
    } else if (/hr\s*(contact|mob|mobile|phone|no)|reference\s*1\s*(mob|mobile|phone|contact)/i.test(key)) {
      result.reference1Mobile = normalizeTenDigits(val);
    } else if (/hr\s*name|reference\s*1\s*name/i.test(key)) {
      result.reference1Name = val;
      if (!result.referenceGivenBy) result.referenceGivenBy = val;
    } else if (/reference\s*2\s*(mob|mobile|phone|contact)/i.test(key)) {
      result.reference2Mobile = normalizeTenDigits(val);
    } else if (/reference\s*2\s*name/i.test(key)) {
      result.reference2Name = val;
    } else if (/referred\s*by|reference\s*given/i.test(key)) {
      result.referenceGivenBy = val;
    } else if (/mob|mobile|phone|contact/i.test(key)) {
      result.phone = normalizeTenDigits(val);
    } else if (/email|e-mail|mail/i.test(key)) {
      const emailMatch = val.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
      result.email = emailMatch ? emailMatch[0].toLowerCase() : val.toLowerCase();
    } else if (/permanent\s*location|permanent\s*address|residential\s*address|address/i.test(key)) {
      result.residentialAddress = val;
    } else if (/current\s*location|^location$|^city$/i.test(key)) {
      const parts = val.split(',').map((p) => p.trim()).filter(Boolean);
      result.location = parts[0] || val;
      if (parts[1]) result.state = parts[1];
    } else if (/education|qualification|degree/i.test(key)) {
      result.educationDegree = val;
    } else if (/work\s*experience|experience|\bexp\b/i.test(key)) {
      const expMatch = val.match(/(\d+(?:\.\d+)?)\s*(?:yrs?|years?)?/i);
      if (expMatch) {
        const total = parseFloat(expMatch[1]);
        const yrs = Math.floor(total);
        const mos = Math.round((total - yrs) * 12);
        result.totalExperienceYears = String(yrs);
        result.experienceMonths = String(mos >= 12 ? 0 : mos);
      }
      const slashParts = val.split('/').map((s) => s.trim()).filter(Boolean);
      if (slashParts.length > 1) {
        result.skills = slashParts.slice(1).join(', ');
      }
    } else if (/designation|role|job\s*profile|title/i.test(key)) {
      result.currentTitle = val;
    } else if (/company|employer|organization/i.test(key)) {
      result.currentCompanyName = val;
    } else if (/current\s*(ctc|salary|sal)/i.test(key)) {
      const parsed = parseSalaryValue(val, key);
      result.currentSalary = val;
      result.currentSalaryAmount = parsed.amount;
      result.currentSalaryType = parsed.type;
      result.currentSalaryPeriod = parsed.period;
    } else if (/expected\s*(ctc|salary|sal)|ectc/i.test(key)) {
      const parsed = parseSalaryValue(val, key);
      result.expectedSalary = val;
      result.expectedSalaryAmount = parsed.amount;
      result.expectedSalaryType = parsed.type;
      result.expectedSalaryPeriod = parsed.period;
    } else if (/notice/i.test(key)) {
      result.noticePeriod = val;
    } else if (/skills?/i.test(key)) {
      result.skills = result.skills ? `${result.skills}, ${val}` : val;
    } else if (/dob|birth/i.test(key)) {
      result.dob = val;
    } else if (/gender/i.test(key)) {
      result.gender = val;
    } else if (/marital/i.test(key)) {
      result.maritalStatus = val;
    } else if (/enrollment\s*amount|registration\s*amount|amount|fees?/i.test(key)) {
      result.registrationAmount = val.replace(/[^\d.]/g, '') || val;
    } else if (/payment|mode/i.test(key)) {
      result.paymentMode = val;
    }
  }

  // Fallback regex extraction if email/phone were present without standard labels
  if (!result.email) {
    const m = rawText.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
    if (m) result.email = m[0].toLowerCase();
  }
  if (!result.phone) {
    const m = rawText.match(/(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}/);
    if (m) result.phone = normalizeTenDigits(m[0]);
  }

  return result;
}
