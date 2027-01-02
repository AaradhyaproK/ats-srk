import { collection, deleteDoc, doc, getDoc, getDocs, limit, query, serverTimestamp, setDoc, where } from 'firebase/firestore';
import * as mammoth from 'mammoth';
import * as pdfjsLib from 'pdfjs-dist';
import { db } from './firebase';
import { uploadToCloudinary } from './api';
import { generateUniqueEnrollmentNumber, generateSignatureToken } from './enrollmentService';
import { incrementAdminCounter } from './adminCounterService';
import { isEducationMatching } from '../utils/educationMatcher';
import { detectDomainFromText, resolveCandidateSectorsAndDepartments } from '../data/jobDomains';
import { normalizeDobToIso, normalizeMaritalStatusValue, parsePastedCandidateDetails } from '../utils/candidatePasteParser';

pdfjsLib.GlobalWorkerOptions.workerSrc = `//unpkg.com/pdfjs-dist@${pdfjsLib.version}/build/pdf.worker.min.mjs`;

export type ResumeSource = 'resume_dump' | 'interview_creation' | 'candidate_interview' | 'public_job_seeker_upload';

export interface ResumeExperienceEntry {
  title: string;
  company: string;
  startDate: string;
  endDate: string;
  highlights: string[];
  skills: string[];
}

export interface ResumeEducationEntry {
  degree: string;
  institution: string;
  year: string;
}

export interface ResumeProjectEntry {
  name: string;
  description: string;
  technologies: string[];
}

export interface ParsedResumeProfile {
  name: string;
  email: string;
  phone: string;
  gender?: string;
  location: string;
  domain?: string;
  preferredDomains?: string[];
  currentTitle: string;
  summary: string;
  totalExperienceYears: number;
  skills: string[];
  experience: ResumeExperienceEntry[];
  projects?: ResumeProjectEntry[];
  education: ResumeEducationEntry[];
  certifications: string[];
  languages: string[];
  keywords: string[];
  linkedinUrl: string;
  portfolioUrl: string;
  additionalText?: string;
  // Additional Candidate Registration & Profile Fields
  dob?: string;
  dateOfBirth?: string;
  maritalStatus?: string;
  whatsappNo?: string;
  residentialAddress?: string;
  reference1Name?: string;
  reference1Mobile?: string;
  reference2Name?: string;
  reference2Mobile?: string;
  hrName?: string;
  hrContactNo?: string;
  otherCourses?: string;
  referenceGivenBy?: string;
  photoUrl?: string;
  registrationAmount?: string;
  paymentMode?: string;
  currentCity?: string;
  city?: string;
  nativePlace?: string;
  qualificationBasic?: string;
  qualificationPG?: string;
  highestEducation?: string;
  isFresher?: boolean;
  experienceYears?: number | string;
  experienceMonths?: number | string;
  currentCompanyName?: string;
  company?: string;
  designation?: string;
  role?: string;
  currentSalary?: string;
  expectedSalary?: string;
  employmentStatus?: string;
  isWorking?: boolean;
  noticePeriod?: string;
  noticePeriodDays?: string;
  noticePeriodVal?: string;
  noticePeriodUnit?: string;
  reasonForJobChange?: string;
  employmentType?: string;
  employmentTypes?: string[];
  department?: string;
  departments?: string[];
  sector?: string;
  sectors?: string[];
  state?: string;
  aiCallConsentStatus?: 'granted' | 'pending' | 'declined' | 'revoked';
  aiCallConsentAt?: string;
  aiCallConsentId?: string;
  aiCallConsentMethod?: string;
  preferredScreeningLanguage?: 'English' | 'Hindi' | 'Marathi';
  parsingMethod: 'deterministic' | 'hybrid';
  parserVersion: number;
}

export const EMPLOYMENT_TYPE_OPTIONS = [
  'Full-time — Work from Office / On-site',
  'Full-time — Work from Home / Remote',
  'Part-time — Work from Office / On-site',
  'Part-time — Work from Home / Remote',
  'Hybrid — A mix of Office and Remote Work',
  'Open to Any Arrangement',
] as const;

export type EmploymentTypeOption = typeof EMPLOYMENT_TYPE_OPTIONS[number];

export const normalizeEmploymentTypes = (cand: any): string[] => {
  if (Array.isArray(cand?.employmentTypes) && cand.employmentTypes.length > 0) {
    return cand.employmentTypes;
  }
  if (typeof cand?.employmentType === 'string' && cand.employmentType.trim()) {
    return cand.employmentType.split(',').map((s: string) => s.trim()).filter(Boolean);
  }
  return [];
};

export interface ResumeDumpRecord extends ParsedResumeProfile {
  id: string;
  recruiterUID: string;
  resumeUrl: string;
  resumeFileName: string;
  resumeMimeType?: string;
  resumeSize?: number;
  resumeText?: string;
  additionalText?: string;
  source?: ResumeSource;
  sourceInterviewId?: string;
  sourceJobTitle?: string;
  openToApply?: boolean;
  isHired?: boolean;
  doNotSuggest?: boolean;
  isBlocked?: boolean;
  isBanned?: boolean;
  blockedAt?: unknown;
  blockedReason?: string;
  enrollmentNumber?: string;
  signatureToken?: string;
  enrollmentStatus?: 'pending_signature' | 'active';
  isEnrollmentSigned?: boolean;
  enrollmentConsentPdfUrl?: string;
  enrollmentSignedAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ResumeIngestionResult {
  profile: ParsedResumeProfile;
  resumeText: string;
  resumeUrl: string;
}

export interface CandidateMatch extends ResumeDumpRecord {
  matchScore: number;
  matchedSkills: string[];
  missingSkills: string[];
  matchReasons: string[];
  skillScore: number;
  experienceScore: number;
  roleScore: number;
}

const PARSER_VERSION = 2;
const MAX_RESUME_TEXT_CHARS = 25_000;
const EMAIL_REGEX = /([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/i;

/**
 * High-speed, non-AI deterministic email extraction from raw text (< 1ms execution time).
 * Handles standard emails, labeled email patterns, obfuscations ([at] / [dot]), and PDF text spacing artifacts.
 */
export function extractEmailFromText(text: string): string {
  if (!text || typeof text !== 'string') return '';

  const normalized = text
    .replace(/mailto:/gi, ' ')
    .replace(/\s*\[at\]\s*|\s*\(at\)\s*/gi, '@')
    .replace(/\s*\[dot\]\s*|\s*\(dot\)\s*/gi, '.');

  // 1. Labeled email pattern
  const labeledMatch = normalized.match(/(?:email|e-mail|mail|contact\s+email)[\s.:#-]*([a-zA-Z0-9._%+-]+\s*@\s*[a-zA-Z0-9.-]+\s*\.\s*[a-zA-Z]{2,})/i);
  if (labeledMatch && labeledMatch[1]) {
    const cleaned = labeledMatch[1].replace(/\s+/g, '').replace(/[.,;)>]+$/, '').toLowerCase();
    if (cleaned.length >= 5 && !/\.(png|jpg|jpeg|gif|pdf|docx?|svg|webp)$/i.test(cleaned)) {
      return cleaned;
    }
  }

  // 2. Direct regex match on standard email pattern
  const directMatches = normalized.match(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/gi) || [];
  for (const m of directMatches) {
    const email = m.trim().replace(/[.,;)>]+$/, '').toLowerCase();
    if (email.length >= 5 && !/\.(png|jpg|jpeg|gif|pdf|docx?|svg|webp)$/i.test(email)) {
      return email;
    }
  }

  // 3. Spaced email pattern in PDF text extractions (e.g., "john . doe @ gmail . com")
  const spacedMatch = normalized.match(/([a-zA-Z0-9._%+-]+(?:\s*\.\s*[a-zA-Z0-9._%+-]+)*\s*@\s*[a-zA-Z0-9.-]+\s*\.\s*[a-zA-Z]{2,})/i);
  if (spacedMatch && spacedMatch[1]) {
    const cleaned = spacedMatch[1].replace(/\s+/g, '').replace(/[.,;)>]+$/, '').toLowerCase();
    if (cleaned.includes('@') && cleaned.includes('.') && !/\.(png|jpg|jpeg|gif|pdf|docx?|svg|webp)$/i.test(cleaned)) {
      return cleaned;
    }
  }

  // 4. Header scan (first 3000 chars) with collapsed whitespace
  const headerText = normalized.slice(0, 3000).replace(/\s+/g, ' ');
  const headerMatch = headerText.match(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/i);
  if (headerMatch && headerMatch[1]) {
    const email = headerMatch[1].trim().replace(/[.,;)>]+$/, '').toLowerCase();
    if (!/\.(png|jpg|jpeg|gif|pdf|docx?|svg|webp)$/i.test(email)) return email;
  }

  return '';
}
const PHONE_REGEX = /(?:\+?\d{1,4}[\s.-]?)?(?:[6-9]\d{4}[\s.-]?\d{5}|(?:\(?\d{2,4}\)?[\s.-]?)?\d{3,5}[\s.-]?\d{4,5})/;
const URL_REGEX = /https?:\/\/[^\s)]+/gi;
const DATE_RANGE_REGEX = /(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|\d{1,2})?[\s/'-]*(?:19|20)\d{2}\s*(?:-|–|—|to)\s*(?:present|current|now|(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|\d{1,2})?[\s/'-]*(?:19|20)\d{2})/i;
const SECTION_HEADING_REGEX = /^(?:professional\s+|career\s+|executive\s+|key\s+|technical\s+|core\s+|academic\s+|personal\s+)?(summary|profile|objective|about|skills?|competencies|technologies|tools|work experience|experience|employment|projects?|education|background|qualifications?|certifications?|courses?|achievements?|languages?|interests?|details)\s*:?[\s]*$/i;

const isLikelyValidPhoneDigits = (raw: string): boolean => {
  const trimmed = raw.trim();
  // Reject year ranges like 2020-2024 or dates like 15/05/2001
  if (/^\d{4}\s*[-–—]\s*\d{4}$/.test(trimmed)) return false;
  if (/^\d{1,2}[/-]\d{1,2}[/-]\d{2,4}$/.test(trimmed)) return false;

  let digits = trimmed.replace(/\D/g, '');
  if (digits.startsWith('0091')) digits = digits.slice(4);
  else if (digits.startsWith('091')) digits = digits.slice(3);
  else if (digits.startsWith('91') && digits.length === 12) digits = digits.slice(2);
  else if (digits.startsWith('0') && digits.length === 11) digits = digits.slice(1);

  if (digits.length === 10) {
    // Reject obvious fake sequences or year-like numbers
    if (/^(19|20)\d{2}(19|20)\d{2}/.test(digits)) return false;
    return /^[6-9]\d{9}$/.test(digits) || /^[2-9]\d{9}$/.test(digits);
  }
  return digits.length >= 10 && digits.length <= 14;
};

export function extractPhoneFromText(text: string): string {
  if (!text) return '';

  // 1. Scan non-reference lines for explicit phone/mobile/whatsapp labels
  const lines = text.split(/\r?\n/);
  for (const line of lines.slice(0, 40)) {
    if (/reference/i.test(line)) continue;
    const labeledMatch = line.match(/(?:phone|mobile|mob|contact|cell|call|whatsapp|tel|ph)[\s.:#-]*([+\d][\d\s().-]{7,18}\d)/i);
    if (labeledMatch && isLikelyValidPhoneDigits(labeledMatch[1])) {
      return labeledMatch[1].trim();
    }
  }

  // 2. Prioritize Indian 10-digit mobile patterns in top 3000 chars
  const topText = text.slice(0, 3000);
  const topMatches = topText.match(/(?:\+?91[\s.-]?)?[6-9]\d{2}[\s.-]?\d{3}[\s.-]?\d{4}|(?:\+?91[\s.-]?)?[6-9]\d{4}[\s.-]?\d{5}|(?:\+?\d{1,3}[\s.-]?)?\(?\d{3,4}\)?[\s.-]?\d{3,4}[\s.-]?\d{3,5}/g) || [];
  for (const m of topMatches) {
    if (isLikelyValidPhoneDigits(m)) return m.trim();
  }

  // 3. Fallback across full text
  const allMatches = text.match(new RegExp(PHONE_REGEX.source, 'g')) || [];
  for (const m of allMatches) {
    if (isLikelyValidPhoneDigits(m)) return m.trim();
  }

  return '';
}

export function formatExtractedPhone(phone: string): string {
  if (!phone) return '';
  let digits = phone.replace(/[^0-9]/g, '');
  if (digits.startsWith('0091')) digits = digits.slice(4);
  else if (digits.startsWith('091')) digits = digits.slice(3);
  else if (digits.startsWith('0')) digits = digits.replace(/^0+/, '');
  
  if (digits.length === 10) return '+91 ' + digits;
  if (digits.length === 12 && digits.startsWith('91')) return '+91 ' + digits.slice(2);
  return phone.trim();
}

const SKILL_DEFINITIONS: Array<[string, RegExp[]]> = [
  ['JavaScript', [/\bjavascript\b/i, /\becmascript\b/i, /\bjs\b/i]],
  ['TypeScript', [/\btypescript\b/i, /\btype script\b/i]],
  ['React', [/\breact(?:\.js|js)?\b/i]],
  ['Next.js', [/\bnext(?:\.js|js)?\b/i]],
  ['Vue.js', [/\bvue(?:\.js|js)?\b/i]],
  ['Angular', [/\bangular\b/i]],
  ['Node.js', [/\bnode(?:\.js|js)?\b/i]],
  ['Express.js', [/\bexpress(?:\.js|js)?\b/i]],
  ['HTML', [/\bhtml5?\b/i]],
  ['CSS', [/\bcss3?\b/i]],
  ['Tailwind CSS', [/\btailwind(?:\s+css)?\b/i]],
  ['Bootstrap', [/\bbootstrap\b/i]],
  ['Redux', [/\bredux\b/i]],
  ['Python', [/\bpython\b/i]],
  ['Java', [/\bjava\b/i]],
  ['C++', [/\bc\+\+\b/i]],
  ['C#', [/\bc#\b/i, /\bc sharp\b/i]],
  ['PHP', [/\bphp\b/i]],
  ['.NET', [/\basp\.?net\b/i, /\bdotnet\b/i, /\b\.net\b/i]],
  ['Go', [/\bgolang\b/i, /\bgo language\b/i]],
  ['SQL', [/\bsql\b/i]],
  ['PostgreSQL', [/\bpostgres(?:ql)?\b/i]],
  ['MySQL', [/\bmysql\b/i]],
  ['MongoDB', [/\bmongo\s?db\b/i]],
  ['Redis', [/\bredis\b/i]],
  ['GraphQL', [/\bgraphql\b/i]],
  ['REST API', [/\brest(?:ful)?\s*(?:api|services?)\b/i]],
  ['Firebase', [/\bfirebase\b/i, /\bfirestore\b/i]],
  ['Supabase', [/\bsupabase\b/i]],
  ['AWS', [/\baws\b/i, /\bamazon web services\b/i]],
  ['Azure', [/\bmicrosoft azure\b/i, /\bazure\b/i]],
  ['Google Cloud', [/\bgcp\b/i, /\bgoogle cloud\b/i]],
  ['Docker', [/\bdocker\b/i]],
  ['Kubernetes', [/\bkubernetes\b/i, /\bk8s\b/i]],
  ['CI/CD', [/\bci\s*\/\s*cd\b/i, /\bcontinuous integration\b/i]],
  ['Git', [/\bgit\b/i]],
  ['Linux', [/\blinux\b/i]],
  ['Jest', [/\bjest\b/i]],
  ['Cypress', [/\bcypress\b/i]],
  ['Playwright', [/\bplaywright\b/i]],
  ['Selenium', [/\bselenium\b/i]],
  ['Machine Learning', [/\bmachine learning\b/i, /\bml\b/i]],
  ['Deep Learning', [/\bdeep learning\b/i, /\bdl\b/i]],
  ['Artificial Intelligence', [/\bartificial intelligence\b/i, /\bai\b/i]],
  ['Natural Language Processing', [/\bnlp\b/i, /\bnatural language processing\b/i]],
  ['Computer Vision', [/\bcomputer vision\b/i, /\bopencv\b/i]],
  ['Generative AI', [/\bgenerative ai\b/i, /\bgenai\b/i, /\bllms?\b/i, /\blarge language models?\b/i]],
  ['Pandas', [/\bpandas\b/i]],
  ['NumPy', [/\bnumpy\b/i]],
  ['Scikit-Learn', [/\bscikit[ -]?learn\b/i, /\bsklearn\b/i]],
  ['Keras', [/\bkeras\b/i]],
  ['TensorFlow', [/\btensorflow\b/i]],
  ['PyTorch', [/\bpytorch\b/i]],
  ['Neural Networks', [/\bneural networks?\b/i, /\bcnn\b/i, /\brnn\b/i, /\btransformers?\b/i]],
  ['MLOps', [/\bmlops\b/i]],
  ['Big Data', [/\bbig data\b/i, /\bspark\b/i, /\bpyspark\b/i, /\bhadoop\b/i]],
  ['Data Engineering', [/\bdata engineering\b/i, /\betl\b/i]],
  ['Data Analysis', [/\bdata analys(?:is|tics)\b/i]],
  ['Data Science', [/\bdata science\b/i, /\bdata scientist\b/i]],
  ['Statistical Modeling', [/\bstats?tistical modeling\b/i]],
  ['Matplotlib & Seaborn', [/\bmatplotlib\b/i, /\bseaborn\b/i]],
  ['Computer Engineering', [/\bcomputer engineering\b/i]],
  ['Power BI', [/\bpower\s*bi\b/i]],
  ['Tableau', [/\btableau\b/i]],
  ['Microsoft Excel', [/\bms\s*excel\b/i, /\bmicrosoft excel\b/i, /\badvanced excel\b/i]],
  ['Project Management', [/\bproject management\b/i]],
  ['Product Management', [/\bproduct management\b/i]],
  ['Agile', [/\bagile\b/i]],
  ['Scrum', [/\bscrum\b/i]],
  ['Jira', [/\bjira\b/i]],
  ['Figma', [/\bfigma\b/i]],
  ['UI/UX Design', [/\bui\s*\/\s*ux\b/i, /\buser experience design\b/i]],
  ['Digital Marketing', [/\bdigital marketing\b/i]],
  ['SEO', [/\bseo\b/i, /\bsearch engine optimi[sz]ation\b/i]],
  ['Content Marketing', [/\bcontent marketing\b/i]],
  ['Google Analytics', [/\bgoogle analytics\b/i]],
  ['Sales', [/\bsales\b/i]],
  ['Business Development', [/\bbusiness development\b/i]],
  ['CRM', [/\bcrm\b/i, /\bcustomer relationship management\b/i]],
  ['Salesforce', [/\bsalesforce\b/i]],
  ['Recruitment', [/\brecruitment\b/i, /\brecruiting\b/i]],
  ['Talent Acquisition', [/\btalent acquisition\b/i]],
  ['Human Resources', [/\bhuman resources\b/i, /\bhr operations\b/i]],
  ['Payroll', [/\bpayroll\b/i]],
  ['Accounting', [/\baccounting\b/i]],
  ['Financial Analysis', [/\bfinancial analysis\b/i]],
  ['Tally', [/\btally(?:\s+erp)?\b/i]],
  ['SAP', [/\bsap\b/i]],
  ['Supply Chain', [/\bsupply chain\b/i]],
  ['Procurement', [/\bprocurement\b/i]],
  ['Logistics', [/\blogistics\b/i]],
  ['Production Planning', [/\bproduction planning\b/i]],
  ['Quality Assurance', [/\bquality assurance\b/i, /\bquality control\b/i, /\bqa\s*\/\s*qc\b/i]],
  ['Six Sigma', [/\bsix sigma\b/i]],
  ['Lean Manufacturing', [/\blean manufacturing\b/i]],
  ['AutoCAD', [/\bautocad\b/i]],
  ['SolidWorks', [/\bsolidworks\b/i]],
  ['PLC', [/\bplc\b/i, /\bprogrammable logic controller\b/i]],
  ['Customer Service', [/\bcustomer service\b/i, /\bcustomer support\b/i]],
  ['Communication', [/\bcommunication skills?\b/i]],
  ['Leadership', [/\bleadership\b/i]],
  ['Problem Solving', [/\bproblem[ -]solving\b/i]],
  ['DSA (Data Structures and Algorithms)', [/\bdsa\b/i, /\bdata structures?\s*(?:and|&)?\s*algorithms?\b/i]],
  ['OOP (Object-Oriented Programming)', [/\boop\b/i, /\bobject[- ]oriented programming\b/i]],
  ['MERN Stack', [/\bmern\b/i, /\bmern stack\b/i]],
  ['MEAN Stack', [/\bmean stack\b/i]],
  ['System Design', [/\bsystem design\b/i]],
  ['Microservices', [/\bmicroservices\b/i]],
  ['Time Management', [/\btime management\b/i]],
];

const SKILL_ALIASES = new Map<string, string>();
SKILL_DEFINITIONS.forEach(([label]) => {
  SKILL_ALIASES.set(label.toLowerCase().replace(/[^a-z0-9+#]/g, ''), label);
});

const normalizeWhitespace = (value: string) => value.replace(/\u0000/g, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
const normalizeComparable = (value: string) => value.toLowerCase().replace(/\.js\b/g, 'js').replace(/[^a-z0-9+#]/g, '');
const normalizeSearchText = (value: string) => value.toLowerCase().replace(/\.js\b/g, 'js').replace(/[^a-z0-9+#]+/g, ' ').replace(/\s+/g, ' ').trim();
const uniqueStrings = (items: unknown[], limit = 30) => {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of items) {
    if (typeof item !== 'string') continue;
    const value = item.replace(/^[•·▪●\-*]+\s*/, '').replace(/\s+/g, ' ').trim();
    const key = normalizeComparable(value);
    if (!key || seen.has(key) || value.length > 120) continue;
    seen.add(key);
    result.push(value);
    if (result.length >= limit) break;
  }
  return result;
};

const canonicalizeSkill = (skill: string) => SKILL_ALIASES.get(normalizeComparable(skill)) || skill.trim();

const SENSELESS_SKILL_PATTERNS = [
  /hard\s*work/i,
  /team\s*player/i,
  /communication\s*skill/i,
  /good\s*(listener|speaker|behavior|talker)/i,
  /\bhonest\b/i,
  /\bpunctual\b/i,
  /\bsincere\b/i,
  /self\s*motivat/i,
  /quick\s*learner/i,
  /curriculum\s*vitae/i,
  /\bresume\b/i,
  /\bdeclaration\b/i,
  /\bhobbies\b/i,
  /\breferences\b/i,
  /personal\s*detail/i,
  /biodata/i,
  /fresh\s*graduat/i,
  /looking\s*for/i,
  /\bdedicated\b/i,
  /\benthusiastic\b/i,
  /page\s*\d+/i,
  /responsible\s*for/i,
  /ability\s*to/i,
  /seeking/i,
  /willingness/i,
  /detail\s*oriented/i,
  /fast\s*learner/i,
  /positive\s*attitude/i,
  /multi\s*tasking/i,
  /work\s*ethic/i
];

export function sanitizeDomainSkills(skills: string[]): string[] {
  if (!Array.isArray(skills)) return [];
  const cleanList: string[] = [];
  const seen = new Set<string>();

  for (const raw of skills) {
    if (typeof raw !== 'string') continue;
    let s = raw.trim().replace(/^[-*•·▪●]+\s*/, '');
    if (!s || s.length < 2 || s.length > 40) continue;

    // Check against senseless patterns
    if (SENSELESS_SKILL_PATTERNS.some(pattern => pattern.test(s))) {
      continue;
    }

    // Must not contain sentence punctuation
    if (/[.!?]/.test(s)) continue;

    const canonical = canonicalizeSkill(s);
    const normalizedKey = canonical.toLowerCase().replace(/[^a-z0-9+#]/g, '');
    if (!seen.has(normalizedKey)) {
      seen.add(normalizedKey);
      cleanList.push(canonical);
    }
  }

  return cleanList;
}

export const extractSkillSignals = (text: string) => {
  const found: string[] = [];
  for (const [label, patterns] of SKILL_DEFINITIONS) {
    if (patterns.some((pattern) => pattern.test(text))) found.push(label);
  }

  const lines = text.split(/\r?\n/);
  const skillHeadingIndex = lines.findIndex((line) => /^(?:technical\s+|key\s+|core\s+|professional\s+|primary\s+|domain\s+)?(skills?|competencies|technologies|tools(?:\s*&\s*technologies)?|expertise|proficiencies|stack)\s*:?\s*$/i.test(line.trim()));
  if (skillHeadingIndex >= 0) {
    for (let index = skillHeadingIndex + 1; index < Math.min(lines.length, skillHeadingIndex + 12); index++) {
      const line = lines[index].trim();
      if (!line || SECTION_HEADING_REGEX.test(line)) break;
      line.split(/[,;|/•·▪●]+/).forEach((token) => {
        const cleaned = token.replace(/^[\s:-]+|[\s.:-]+$/g, '').trim();
        if (cleaned.length >= 2 && cleaned.length <= 40 && !/[.!?].+\s/.test(cleaned)) found.push(canonicalizeSkill(cleaned));
      });
    }
  }

  return uniqueStrings(found.map(canonicalizeSkill), 40);
};

const extractSection = (text: string, headings: RegExp) => {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((line) => headings.test(line.trim()));
  if (start < 0) return '';
  const section: string[] = [];
  for (let index = start + 1; index < lines.length; index++) {
    const line = lines[index].trim();
    if (SECTION_HEADING_REGEX.test(line)) break;
    if (line) section.push(line);
    if (section.join(' ').length > 1800) break;
  }
  return section.join('\n');
};

const NON_NAME_LINE_REGEX = /\b(resume|curriculum\s*vitae|biodata|bio\s*data|cv|profile|summary|objective|experience|education|skills|projects|declaration|personal\s*details|references|address|contact|mobile|phone|email|linkedin|github|portfolio|india|maharashtra|pune|mumbai|nashik|nagpur|thane|delhi|bangalore|bengaluru|hyderabad|chennai|kolkata|road|street|nagar|colony|sector|engineer|developer|manager|analyst|consultant|specialist|designer|recruiter|accountant|executive|intern|application|details|information|candidate|applicant|form|sheet|data|particulars|career|work|qualification|qualifications|academic|employment|technical|languages|hobbies|interests|strengths|achievements|certifications|page|date|signature|place|fresher|experienced|dob|gender|marital|nationality|father|mother|salary|ctc|notice|period|company|designation|hr)\b/i;

const extractName = (text: string, fallbackFileName: string, extractedEmail = '') => {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).slice(0, 50);

  // 1. Explicit "Name: ..." label (check up to 50 lines)
  for (const line of lines) {
    const labelMatch = line.match(/^(?:candidate\s*name|full\s*name|applicant\s*name|name\s*of\s*(?:the\s*)?(?:candidate|applicant)|name)\s*[:\-–]+\s*(.+)$/i);
    if (labelMatch && labelMatch[1]) {
      const cleaned = labelMatch[1]
        .replace(EMAIL_REGEX, '')
        .replace(PHONE_REGEX, '')
        .replace(/^(?:mr|mrs|ms|miss|dr)\.?\s+/i, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (cleaned.length >= 3 && cleaned.length <= 55 && /^[a-zA-Z][a-zA-Z .'’-]+$/.test(cleaned) && !NON_NAME_LINE_REGEX.test(cleaned)) {
        return cleaned;
      }
    }
  }

  // 2. Top lines (cleaning inline emails, phones, URLs, and pipe/bullet separators)
  for (const rawLine of lines.slice(0, 15)) {
    const segments = rawLine.split(/[|•·]+/).map((s) => s.trim()).filter(Boolean);
    for (const seg of segments) {
      if (seg.includes(':')) continue;
      const candidate = seg
        .replace(URL_REGEX, '')
        .replace(EMAIL_REGEX, '')
        .replace(PHONE_REGEX, '')
        .replace(/^(?:mr|mrs|ms|miss|dr)\.?\s+/i, '')
        .replace(/^[-:,\s]+|[-:,\s]+$/g, '')
        .replace(/\s+/g, ' ')
        .trim();

      const words = candidate.split(/\s+/).filter(Boolean);
      if (
        candidate.length >= 3 &&
        candidate.length <= 50 &&
        words.length >= 1 &&
        words.length <= 4 &&
        /^[a-zA-Z][a-zA-Z .'’-]+$/.test(candidate) &&
        !NON_NAME_LINE_REGEX.test(candidate)
      ) {
        // Prefer multi-word names; accept single-word only if near top
        if (words.length >= 2 || lines.indexOf(rawLine) <= 2) {
          return candidate;
        }
      }
    }
  }

  // 3. Derive from email local-part if filename is generic (e.g. resume(1).pdf)
  const cleanFileBase = fallbackFileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').replace(/\(\d+\)/g, '').trim();
  const isGenericFile = !cleanFileBase || /^(resume|cv|document|profile|biodata|untitled|scan|file|candidate)$/i.test(cleanFileBase);
  if (isGenericFile && extractedEmail && extractedEmail.includes('@')) {
    const emailWords = extractedEmail
      .split('@')[0]
      .replace(/\d+/g, '')
      .split(/[._-]+/)
      .filter((w) => w.length >= 2);
    if (emailWords.length > 0) {
      return emailWords.map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');
    }
  }

  return cleanFileBase || 'Unknown Candidate';
};

const extractCurrentTitle = (text: string, name: string) => {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).slice(0, 30);

  // 1. Explicit label
  for (const line of lines) {
    const m = line.match(/^(?:current\s*(?:role|title|designation|position)|job\s*profile|designation|applied\s*for|role)\s*[:\-]\s*(.+)$/i);
    if (m && m[1] && m[1].trim().length >= 3 && m[1].trim().length <= 80) {
      return m[1].trim();
    }
  }

  const nameIndex = lines.findIndex((line) => normalizeComparable(line).includes(normalizeComparable(name)) && normalizeComparable(name).length > 3);
  const candidates = nameIndex >= 0 ? lines.slice(nameIndex + 1, nameIndex + 6) : lines.slice(1, 8);
  return candidates.find((line) => line.length >= 3 && line.length <= 80
    && !EMAIL_REGEX.test(line)
    && !PHONE_REGEX.test(line)
    && !/https?:\/\//i.test(line)
    && /(engineer|developer|manager|analyst|consultant|specialist|executive|lead|designer|recruiter|accountant|sales|marketing|operations|administrator|architect|intern|officer|supervisor|technician|coordinator|associate)/i.test(line)) || '';
};

const extractExperienceYears = (text: string) => {
  if (/\bfresher\b/i.test(text) && !/\d+\s*\+?\s*(?:years?|yrs?)\s+(?:of\s+)?experience/i.test(text)) {
    return 0;
  }

  const explicit = Array.from(text.matchAll(/(\d{1,2}(?:\.\d+)?)\+?\s*(?:years?|yrs?)\s+(?:of\s+)?(?:work\s+|total\s+|relevant\s+|industry\s+)?experience/gi))
    .map((match) => Number(match[1])).filter((value) => value >= 0 && value <= 60);
  if (explicit.length) return Math.max(...explicit);

  const labeledExp = Array.from(text.matchAll(/(?:work\s*experience|total\s*experience|experience|\bexp\b)\s*(?:\/\s*field)?\s*[:\-–]\s*(\d{1,2}(?:\.\d+)?)\+?\s*(?:years?|yrs?)?/gi))
    .map((match) => Number(match[1])).filter((value) => value >= 0 && value <= 60);
  if (labeledExp.length) return Math.max(...labeledExp);

  const monthsExplicit = Array.from(text.matchAll(/(\d{1,2})\s*months?\s+(?:of\s+)?(?:work\s+|internship\s+)?experience/gi))
    .map((match) => Number(match[1])).filter((value) => value > 0 && value <= 120);
  if (monthsExplicit.length) return Number((Math.max(...monthsExplicit) / 12).toFixed(1));

  // Only compute date ranges inside the Work Experience section (never DOB or Education years)
  const expSection = extractSection(text, /^(?:work\s+|professional\s+|employment\s+)?(experience|employment(?:\s+history)?|career\s+history)\s*:?$/i);
  if (!expSection) return 0;

  const currentYear = new Date().getFullYear();
  let totalMonths = 0;
  const rangeMatches = Array.from(expSection.matchAll(/((?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s/'-]*)?((?:19|20)\d{2})\s*(?:-|–|—|to)\s*(present|current|now|(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s/'-]*)?(?:19|20)\d{2})/gi));
  for (const m of rangeMatches) {
    const startYr = Number(m[2]);
    const endRaw = m[3];
    const endYrMatch = endRaw.match(/(19|20)\d{2}/);
    const endYr = /present|current|now/i.test(endRaw) ? currentYear : (endYrMatch ? Number(endYrMatch[0]) : startYr);
    if (startYr >= 1980 && endYr >= startYr && endYr <= currentYear) {
      totalMonths += Math.max(6, (endYr - startYr) * 12);
    }
  }
  return totalMonths > 0 ? Math.min(45, Number((totalMonths / 12).toFixed(1))) : 0;
};

const extractEducation = (text: string): ResumeEducationEntry[] => {
  const section = extractSection(text, /^(education(?:al)?(?:\s+details|\s+background|\s+qualifications?)?|academic\s+qualifications?|qualifications?)\s*:?$/i);
  const source = section || text;
  const degreeRegex = /(bachelor|master|b\.?\s*tech|m\.?\s*tech|b\.?\s*e\.?|m\.?\s*e\.?|b\.?\s*sc|m\.?\s*sc|b\.?\s*com|m\.?\s*com|bba|mba|bca|mca|ph\.?\s*d|diploma|iti|hsc|ssc|12th|10th|university|college|institute)/i;
  return uniqueStrings(source.split(/\r?\n/).filter((line) => degreeRegex.test(line)), 6)
    .map((line) => ({
      degree: line.match(/(bachelor[^,|]*|master[^,|]*|b\.?\s*tech[^,|]*|m\.?\s*tech[^,|]*|b\.?\s*e\.?(?:\s+[^,|]*)?|m\.?\s*e\.?(?:\s+[^,|]*)?|b\.?\s*sc[^,|]*|m\.?\s*sc[^,|]*|b\.?\s*com[^,|]*|m\.?\s*com[^,|]*|bba[^,|]*|mba[^,|]*|bca[^,|]*|mca[^,|]*|ph\.?\s*d[^,|]*|diploma[^,|]*|iti[^,|]*|hsc[^,|]*|ssc[^,|]*)/i)?.[0]?.trim() || line,
      institution: line.match(/(?:at|from|,|\|)\s*([^,|]*(?:university|college|institute|school|polytechnic)[^,|]*)/i)?.[1]?.trim() || '',
      year: line.match(/\b(?:19|20)\d{2}\b/)?.[0] || '',
    }));
};

const extractSimpleListSection = (text: string, headings: RegExp, limit = 8) => {
  const section = extractSection(text, headings);
  if (!section) return [];
  return uniqueStrings(section.split(/\r?\n|[,;|•·▪●]+/), limit);
};

const extractProjectsFromText = (text: string): ResumeProjectEntry[] => {
  const section = extractSection(text, /^(?:key\s+|academic\s+|personal\s+|major\s+)?projects?\s*:?$/i);
  if (!section) return [];
  return section
    .split(/\r?\n/)
    .map((line) => line.replace(/^[-•·▪●\d.)\s]+/, '').trim())
    .filter((line) => line.length >= 6)
    .slice(0, 5)
    .map((line) => ({
      name: line.slice(0, 120),
      description: line.length > 120 ? line.slice(0, 260) : '',
      technologies: extractSkillSignals(line).slice(0, 6),
    }));
};

const extractDobFromText = (text: string): string => {
  const match = text.match(
    /(?:date\s*of\s*birth|d\.?\s*o\.?\s*b\.?|birth\s*date)\s*[:\-–]?\s*([0-9]{1,4}[-/.][0-9]{1,2}[-/.][0-9]{2,4}|[0-9]{1,2}(?:st|nd|rd|th)?[\s,.-]+[a-zA-Z]+[\s,.-]+[0-9]{4}|[a-zA-Z]+[\s,.-]+[0-9]{1,2}(?:st|nd|rd|th)?[\s,.-]+[0-9]{4})/i
  );
  if (!match?.[1]) return '';
  return normalizeDobToIso(match[1]);
};

const extractMaritalStatusFromText = (text: string): string => {
  const labeled = text.match(/marital\s*status\s*[:\-–]?\s*(unmarried|married|single|bachelor|spinster)/i);
  if (labeled?.[1]) return normalizeMaritalStatusValue(labeled[1]);
  return '';
};

export const deterministicParse = (text: string, fallbackFileName: string): ParsedResumeProfile => {
  const cleanText = normalizeWhitespace(text.replace(/[•·▪●]/g, '\n• '));
  const structured = parsePastedCandidateDetails(cleanText);
  const email = extractEmailFromText(cleanText) || structured.email || '';
  const phone = formatExtractedPhone(extractPhoneFromText(cleanText)) || structured.phone || '';
  const name = (structured.name && !NON_NAME_LINE_REGEX.test(structured.name) ? structured.name : '') || extractName(cleanText, fallbackFileName, email);
  const urls = cleanText.match(URL_REGEX) || [];
  const allLines = cleanText.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const summarySection = extractSection(cleanText, /^(?:professional\s+|career\s+|executive\s+|profile\s+|personal\s+)?(summary|profile|objective|about(?:\s+me)?|overview|background)(?:\s+of\s+experience|\s+statement)?\s*:?$/i).replace(/\n/g, ' ').slice(0, 1000);
  const summary = summarySection || allLines
    .filter((l) => l.length >= 35 && l.length <= 280 && !EMAIL_REGEX.test(l) && !PHONE_REGEX.test(l) && !l.includes(':'))
    .slice(0, 2)
    .join(' ')
    .slice(0, 600);

  const labeledLocationLine = allLines.find((line) => /^(?:current\s*location|location|current\s*city|city|address|residential\s*address|permanent\s*location)\s*[:\-–]\s*(.+)$/i.test(line));
  const rawLocation =
    structured.location ||
    (labeledLocationLine ? labeledLocationLine.replace(/^(?:current\s*location|location|current\s*city|city|address|residential\s*address|permanent\s*location)\s*[:\-–]\s*/i, '').trim() : '') ||
    (allLines.find((line) => /\b(?:india|maharashtra|pune|mumbai|delhi|bengaluru|bangalore|hyderabad|chennai|kolkata|noida|gurugram|gurgaon|nashik|nagpur|thane|aurangabad|kolhapur|satara|solapur|jalgaon|remote)\b/i.test(line)
      && !EMAIL_REGEX.test(line) && !PHONE_REGEX.test(line) && line.length <= 120) || '');
  const location = normalizeStandardCityName(rawLocation) || rawLocation;

  const detectedG = detectCandidateGender({ name, email, summary, resumeText: cleanText });
  const gender = structured.gender || (detectedG === 'female' ? 'Female' : detectedG === 'male' ? 'Male' : 'Unspecified');
  const dob = structured.dob || extractDobFromText(cleanText);
  const maritalStatus = structured.maritalStatus || extractMaritalStatusFromText(cleanText);
  const parsedEdu = extractEducation(cleanText);
  const education = parsedEdu.length > 0
    ? parsedEdu
    : (structured.educationDegree ? [{ degree: structured.educationDegree, institution: '', year: '' }] : []);
  const extractedSkills = sanitizeDomainSkills(extractSkillSignals(cleanText));
  const structuredSkills = structured.skills ? structured.skills.split(/[,;]+/).map((s) => s.trim()).filter(Boolean) : [];
  const skills = Array.from(new Set([...extractedSkills, ...structuredSkills]));
  const expYears = extractExperienceYears(cleanText) || (structured.totalExperienceYears ? parseFloat(structured.totalExperienceYears) || 0 : 0);

  return {
    name,
    email,
    phone,
    gender,
    dob,
    dateOfBirth: dob,
    ...(maritalStatus ? { maritalStatus } : {}),
    ...(structured.whatsappNo ? { whatsappNo: structured.whatsappNo } : {}),
    ...(structured.residentialAddress ? { residentialAddress: structured.residentialAddress } : {}),
    ...(structured.currentCompanyName ? { currentCompanyName: structured.currentCompanyName } : {}),
    ...(structured.hrName ? { hrName: structured.hrName } : {}),
    ...(structured.hrContactNo ? { hrContactNo: structured.hrContactNo } : {}),
    ...(structured.currentSalary ? { currentSalary: structured.currentSalary } : {}),
    ...(structured.currentSalaryAmount ? { currentSalaryAmount: structured.currentSalaryAmount } : {}),
    ...(structured.currentSalaryType ? { currentSalaryType: structured.currentSalaryType } : {}),
    ...(structured.currentSalaryPeriod ? { currentSalaryPeriod: structured.currentSalaryPeriod } : {}),
    ...(structured.expectedSalary ? { expectedSalary: structured.expectedSalary } : {}),
    ...(structured.expectedSalaryAmount ? { expectedSalaryAmount: structured.expectedSalaryAmount } : {}),
    ...(structured.expectedSalaryType ? { expectedSalaryType: structured.expectedSalaryType } : {}),
    ...(structured.expectedSalaryPeriod ? { expectedSalaryPeriod: structured.expectedSalaryPeriod } : {}),
    ...(structured.noticePeriod ? { noticePeriod: structured.noticePeriod } : {}),
    ...(structured.reference1Name ? { reference1Name: structured.reference1Name } : {}),
    ...(structured.reference1Mobile ? { reference1Mobile: structured.reference1Mobile } : {}),
    ...(structured.reference2Name ? { reference2Name: structured.reference2Name } : {}),
    ...(structured.reference2Mobile ? { reference2Mobile: structured.reference2Mobile } : {}),
    location,
    domain: detectDomainFromText(cleanText),
    currentTitle: structured.currentTitle || extractCurrentTitle(cleanText, name),
    summary,
    totalExperienceYears: expYears,
    skills,
    experience: [],
    projects: extractProjectsFromText(cleanText),
    education,
    certifications: extractSimpleListSection(cleanText, /^(certifications?|courses?)\s*:?$/i),
    languages: extractSimpleListSection(cleanText, /^languages?\s*:?$/i, 6),
    keywords: [],
    linkedinUrl: urls.find((url) => /linkedin\.com/i.test(url)) || '',
    portfolioUrl: urls.find((url) => !/linkedin\.com|github\.com/i.test(url)) || '',
    parsingMethod: 'deterministic',
    parserVersion: PARSER_VERSION,
  };
};

interface AIResumeProfile {
  name?: unknown;
  email?: unknown;
  phone?: unknown;
  gender?: unknown;
  location?: unknown;
  currentTitle?: unknown;
  summary?: unknown;
  totalExperienceYears?: unknown;
  skills?: unknown;
  experience?: unknown;
  projects?: unknown;
  education?: unknown;
  certifications?: unknown;
  languages?: unknown;
  keywords?: unknown;
  linkedinUrl?: unknown;
  portfolioUrl?: unknown;
}

const safeString = (value: unknown, max = 500) => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';
const safeNumber = (value: unknown) => {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) && parsed >= 0 && parsed <= 60 ? parsed : 0;
};

const parseAIExperience = (value: unknown): ResumeExperienceEntry[] => {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 10).map((item) => {
    const record = item && typeof item === 'object' ? item as Record<string, unknown> : {};
    return {
      title: safeString(record.title, 120),
      company: safeString(record.company, 120),
      startDate: safeString(record.startDate, 30),
      endDate: safeString(record.endDate, 30),
      highlights: uniqueStrings(Array.isArray(record.highlights) ? record.highlights : [], 8),
      skills: uniqueStrings(Array.isArray(record.skills) ? record.skills.map((skill) => canonicalizeSkill(String(skill))) : [], 15),
    };
  }).filter((item) => item.title || item.company || item.highlights.length);
};

const parseAIEducation = (value: unknown): ResumeEducationEntry[] => {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 8).map((item) => {
    const record = item && typeof item === 'object' ? item as Record<string, unknown> : {};
    return {
      degree: safeString(record.degree, 160),
      institution: safeString(record.institution, 160),
      year: safeString(record.year, 30),
    };
  }).filter((item) => item.degree || item.institution);
};

const parseAIProjects = (value: unknown): ResumeProjectEntry[] => {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 6).map((item) => {
    if (typeof item === 'string') {
      return { name: safeString(item, 140), description: '', technologies: [] };
    }
    const record = item && typeof item === 'object' ? item as Record<string, unknown> : {};
    return {
      name: safeString(record.name || record.title, 140),
      description: safeString(record.description || record.summary, 300),
      technologies: uniqueStrings(Array.isArray(record.technologies) ? record.technologies.map((s) => canonicalizeSkill(String(s))) : [], 8),
    };
  }).filter((item) => item.name || item.description);
};

import { resolveStrictListedCity, isLocationMatching } from '../data/maharashtraCities';

export const normalizeStandardCityName = (rawLocation: string): string => {
  if (!rawLocation || typeof rawLocation !== 'string') return '';
  return resolveStrictListedCity(rawLocation);
};

export const fetchExistingResumeDumpByEmail = async (email: string): Promise<ResumeDumpRecord | null> => {
  const cleanEmail = normalizeResumeEmail(email);
  if (!cleanEmail || !cleanEmail.includes('@') || !cleanEmail.includes('.')) return null;

  try {
    let snap = await getDocs(query(collection(db, 'resumeDumpCandidates'), where('email', '==', cleanEmail), limit(1))).catch(() => null);
    if (!snap || snap.empty) {
      snap = await getDocs(query(collection(db, 'resumeDump'), where('email', '==', cleanEmail), limit(1))).catch(() => null);
    }
    if (snap && !snap.empty) {
      const data = snap.docs[0].data() as ResumeDumpRecord;
      return { ...data, id: snap.docs[0].id };
    }
  } catch (err) {
    console.warn('Error querying existing resume dump by email:', err);
  }
  return null;
};

export interface ExistingCandidateMatch {
  matchType: 'email' | 'phone' | 'both';
  matchedEmail?: string;
  matchedPhone?: string;
  candidate: ResumeDumpRecord;
}

export const findExistingCandidateByContact = async (
  email?: string,
  phone?: string
): Promise<ExistingCandidateMatch | null> => {
  const cleanEmail = normalizeResumeEmail(email || '');
  const rawPhone = (phone || '').trim();
  const digits = rawPhone.replace(/\D/g, '');
  const last10 = digits.length >= 10 ? digits.slice(-10) : digits;

  let matchedRecord: ResumeDumpRecord | null = null;
  let matchType: 'email' | 'phone' | 'both' = 'email';
  let matchedEmail: string | undefined = undefined;
  let matchedPhone: string | undefined = undefined;

  // 1. Check by email in resumeDumpCandidates and resumeDump
  if (cleanEmail && cleanEmail.includes('@') && cleanEmail.includes('.')) {
    try {
      let snap = await getDocs(query(collection(db, 'resumeDumpCandidates'), where('email', '==', cleanEmail), limit(1))).catch(() => null);
      if (!snap || snap.empty) {
        snap = await getDocs(query(collection(db, 'resumeDumpCandidates'), where('profile.email', '==', cleanEmail), limit(1))).catch(() => null);
      }
      if (!snap || snap.empty) {
        snap = await getDocs(query(collection(db, 'resumeDump'), where('email', '==', cleanEmail), limit(1))).catch(() => null);
      }
      if (snap && !snap.empty) {
        const rawData: any = snap.docs[0].data();
        matchedRecord = { ...rawData, id: snap.docs[0].id, ...(rawData.profile || {}) } as ResumeDumpRecord;
        matchedEmail = cleanEmail;
        matchType = 'email';
      }
    } catch (err) {
      console.warn('Error checking existing candidate by email:', err);
    }
  }

  // 2. Check by phone variants in resumeDumpCandidates and resumeDump
  if (last10 && last10.length >= 10) {
    const phoneVariants = Array.from(new Set([
      rawPhone,
      last10,
      `+91 ${last10}`,
      `+91${last10}`,
      `0${last10}`
    ])).filter(Boolean);

    for (const pVariant of phoneVariants) {
      try {
        let snap = await getDocs(query(collection(db, 'resumeDumpCandidates'), where('phone', '==', pVariant), limit(1))).catch(() => null);
        if (!snap || snap.empty) {
          snap = await getDocs(query(collection(db, 'resumeDumpCandidates'), where('profile.phone', '==', pVariant), limit(1))).catch(() => null);
        }
        if (!snap || snap.empty) {
          snap = await getDocs(query(collection(db, 'resumeDump'), where('phone', '==', pVariant), limit(1))).catch(() => null);
        }
        if (snap && !snap.empty) {
          const rawData: any = snap.docs[0].data();
          const pRecord = { ...rawData, id: snap.docs[0].id, ...(rawData.profile || {}) } as ResumeDumpRecord;
          matchedPhone = pVariant;
          if (matchedRecord) {
            matchType = 'both';
          } else {
            matchedRecord = pRecord;
            matchType = 'phone';
          }
          break;
        }
      } catch (err) {
        console.warn('Error checking existing candidate by phone:', err);
      }
    }
  }

  // 3. Also check bannedCandidates collection
  if (cleanEmail) {
    try {
      const banSnap = await getDocs(query(collection(db, 'bannedCandidates'), where('email', '==', cleanEmail), limit(1))).catch(() => null);
      if (banSnap && !banSnap.empty) {
        if (!matchedRecord) {
          matchedRecord = { ...banSnap.docs[0].data(), id: banSnap.docs[0].id } as ResumeDumpRecord;
          matchType = 'email';
          matchedEmail = cleanEmail;
        }
        matchedRecord.isBlocked = true;
        matchedRecord.isBanned = true;
      }
    } catch (err) {
      console.warn('Error checking bannedCandidates by email:', err);
    }
  }

  if (last10 && last10.length >= 7) {
    try {
      const banPhoneSnap = await getDocs(query(collection(db, 'bannedCandidates'), where('phoneDigits', '==', last10), limit(1))).catch(() => null);
      if (banPhoneSnap && !banPhoneSnap.empty) {
        if (!matchedRecord) {
          matchedRecord = { ...banPhoneSnap.docs[0].data(), id: banPhoneSnap.docs[0].id } as ResumeDumpRecord;
          matchType = matchedEmail ? 'both' : 'phone';
          matchedPhone = rawPhone;
        }
        matchedRecord.isBlocked = true;
        matchedRecord.isBanned = true;
      }
    } catch (err) {
      console.warn('Error checking bannedCandidates by phone:', err);
    }
  }

  if (!matchedRecord) return null;

  return {
    matchType,
    matchedEmail,
    matchedPhone,
    candidate: matchedRecord
  };
};

export const analyzeResumeText = async (
  text: string,
  fallbackFileName: string,
  overrides: Partial<Pick<ParsedResumeProfile, 'name' | 'email' | 'phone'>> = {}
): Promise<ParsedResumeProfile> => {
  const fallback = deterministicParse(text, fallbackFileName);

  // 1. FIRST, check email in resume dump database. If email exists, reuse all fields from existing dump & skip AI analysis!
  const candidateEmail = (overrides.email || fallback.email || '').trim().toLowerCase();

  if (candidateEmail && candidateEmail.includes('@') && candidateEmail.includes('.')) {
    const existingRecord = await fetchExistingResumeDumpByEmail(candidateEmail);
    if (existingRecord) {
      console.log(`[ResumeParser] Existing resume dump candidate found for email "${candidateEmail}". Bypassing AI analysis and reusing existing dump fields.`);

      const existingSkills = Array.isArray(existingRecord.skills) && existingRecord.skills.length > 0
        ? existingRecord.skills
        : fallback.skills;

      const profileFromDump: ParsedResumeProfile = {
        name: overrides.name || existingRecord.name || fallback.name,
        email: candidateEmail || existingRecord.email || fallback.email,
        phone: overrides.phone || formatExtractedPhone(existingRecord.phone) || fallback.phone,
        gender: existingRecord.gender || fallback.gender,
        dob: existingRecord.dob || existingRecord.dateOfBirth || '',
        dateOfBirth: existingRecord.dateOfBirth || existingRecord.dob || '',
        maritalStatus: existingRecord.maritalStatus || '',
        location: normalizeStandardCityName(existingRecord.location || existingRecord.currentCity || existingRecord.city || fallback.location),
        currentCity: existingRecord.currentCity || existingRecord.location || existingRecord.city || fallback.location,
        city: existingRecord.city || existingRecord.location || fallback.location,
        nativePlace: existingRecord.nativePlace || '',
        domain: existingRecord.domain || fallback.domain,
        preferredDomains: existingRecord.preferredDomains || [],
        qualificationBasic: existingRecord.qualificationBasic || (typeof existingRecord.education === 'string' ? existingRecord.education : ''),
        qualificationPG: existingRecord.qualificationPG || '',
        highestEducation: existingRecord.highestEducation || existingRecord.qualificationBasic || '',
        currentTitle: existingRecord.currentTitle || existingRecord.designation || existingRecord.role || fallback.currentTitle,
        designation: existingRecord.designation || existingRecord.currentTitle || fallback.currentTitle,
        role: existingRecord.role || existingRecord.currentTitle || fallback.currentTitle,
        currentCompanyName: existingRecord.currentCompanyName || existingRecord.company || '',
        company: existingRecord.company || existingRecord.currentCompanyName || '',
        summary: existingRecord.summary || (existingRecord as any).professionalSummary || fallback.summary,
        totalExperienceYears: Number(existingRecord.totalExperienceYears ?? existingRecord.experienceYears ?? fallback.totalExperienceYears) || 0,
        experienceYears: existingRecord.experienceYears ?? existingRecord.totalExperienceYears ?? fallback.totalExperienceYears,
        experienceMonths: existingRecord.experienceMonths ?? 0,
        isFresher: existingRecord.isFresher ?? (existingRecord.totalExperienceYears === 0),
        skills: existingSkills,
        experience: Array.isArray(existingRecord.experience) ? existingRecord.experience : fallback.experience,
        education: Array.isArray(existingRecord.education) && existingRecord.education.length > 0 ? existingRecord.education : fallback.education,
        certifications: Array.isArray(existingRecord.certifications) ? existingRecord.certifications : fallback.certifications,
        languages: Array.isArray(existingRecord.languages) ? existingRecord.languages : fallback.languages,
        keywords: Array.isArray(existingRecord.keywords) ? existingRecord.keywords : fallback.keywords,
        linkedinUrl: existingRecord.linkedinUrl || fallback.linkedinUrl,
        portfolioUrl: existingRecord.portfolioUrl || fallback.portfolioUrl,
        additionalText: existingRecord.additionalText || fallback.additionalText,
        currentSalary: existingRecord.currentSalary || '',
        expectedSalary: existingRecord.expectedSalary || '',
        employmentStatus: existingRecord.employmentStatus || '',
        isWorking: existingRecord.isWorking,
        noticePeriod: existingRecord.noticePeriod || '',
        noticePeriodDays: existingRecord.noticePeriodDays || '',
        noticePeriodVal: existingRecord.noticePeriodVal || '',
        noticePeriodUnit: existingRecord.noticePeriodUnit || '',
        reasonForJobChange: existingRecord.reasonForJobChange || '',
        employmentType: existingRecord.employmentType || '',
        employmentTypes: normalizeEmploymentTypes(existingRecord),
        parsingMethod: 'deterministic',
        parserVersion: PARSER_VERSION,
      };

      return {
        ...profileFromDump,
        ...Object.fromEntries(Object.entries(overrides).filter(([, value]) => Boolean(value)))
      };
    }
  }

  // Local deterministic parsing only (no external AI/LLM API calls)
  return { ...fallback, ...Object.fromEntries(Object.entries(overrides).filter(([, value]) => Boolean(value))) };
};

export const readResumeText = async (fileOrBlob: Blob, fileName = '') => {
  const mimeType = fileOrBlob.type;
  const lowerName = fileName.toLowerCase();
  if (mimeType === 'application/pdf' || lowerName.endsWith('.pdf')) {
    const buffer = await fileOrBlob.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(buffer) }).promise;
    const pages = await Promise.all(Array.from({ length: pdf.numPages }, async (_, pageIndex) => {
      const page = await pdf.getPage(pageIndex + 1);
      const content = await page.getTextContent();
      const items = (content.items as any[]).filter((it) => typeof it?.str === 'string' && it.str.length > 0);
      if (items.length === 0) return '';

      // Reconstruct visual lines using PDF Y/X coordinates so multi-column/Canva PDFs read cleanly
      const lineBuckets: Array<{ y: number; items: Array<{ x: number; w: number; str: string }> }> = [];
      for (const item of items) {
        const x = Array.isArray(item.transform) ? Number(item.transform[4]) || 0 : 0;
        const y = Array.isArray(item.transform) ? Number(item.transform[5]) || 0 : 0;
        const w = Number(item.width) || 0;
        let bucket = lineBuckets.find((b) => Math.abs(b.y - y) <= 3.5);
        if (!bucket) {
          bucket = { y, items: [] };
          lineBuckets.push(bucket);
        }
        bucket.items.push({ x, w, str: item.str });
      }

      lineBuckets.sort((a, b) => b.y - a.y);
      return lineBuckets
        .map((bucket) => {
          bucket.items.sort((a, b) => a.x - b.x);
          let lineStr = '';
          let prevEnd = -Infinity;
          for (const part of bucket.items) {
            if (lineStr && part.x - prevEnd > 2) {
              lineStr += ' ';
            }
            lineStr += part.str;
            prevEnd = part.x + part.w;
          }
          return lineStr.trim();
        })
        .filter(Boolean)
        .join('\n');
    }));
    return normalizeWhitespace(pages.join('\n'));
  }

  if (mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' || lowerName.endsWith('.docx')) {
    const result = await mammoth.extractRawText({ arrayBuffer: await fileOrBlob.arrayBuffer() });
    return normalizeWhitespace(result.value);
  }

  if (mimeType.startsWith('text/') || lowerName.endsWith('.txt')) return normalizeWhitespace(await fileOrBlob.text());
  throw new Error('Unsupported resume type. Upload PDF, DOCX, or TXT.');
};

export const parseResumeFileLocally = async (
  file: File,
  overrides: Partial<Pick<ParsedResumeProfile, 'name' | 'email' | 'phone'>> = {},
  additionalText = ''
): Promise<{ profile: ParsedResumeProfile; resumeText: string }> => {
  const resumeText = await readResumeText(file, file.name);
  if (!resumeText) throw new Error('No readable text was found in this resume.');

  const textToAnalyze = additionalText.trim()
    ? `${resumeText}\n\n[Additional Candidate Details & Recruiter Notes]:\n${additionalText.trim()}`
    : resumeText;

  const profile = await analyzeResumeText(textToAnalyze, file.name, overrides);
  if (additionalText.trim()) {
    profile.additionalText = additionalText.trim();
  }

  return { profile, resumeText: resumeText.slice(0, MAX_RESUME_TEXT_CHARS) };
};

export const fastParseResumeFileLocally = async (
  file: File,
  overrides: Partial<Pick<ParsedResumeProfile, 'name' | 'email' | 'phone'>> = {},
  additionalText = ''
): Promise<{ profile: ParsedResumeProfile; resumeText: string }> => {
  const resumeText = await readResumeText(file, file.name);
  if (!resumeText) throw new Error('No readable text was found in this resume.');

  const textToAnalyze = additionalText.trim()
    ? `${resumeText}\n\n[Additional Candidate Details & Recruiter Notes]:\n${additionalText.trim()}`
    : resumeText;

  // 1. Instant deterministic parsing (< 20ms)
  const profile = deterministicParse(textToAnalyze, file.name);
  if (additionalText.trim()) {
    profile.additionalText = additionalText.trim();
  }

  // Check email in resume dump database first
  const candidateEmail = (overrides.email || profile.email || '').trim().toLowerCase();
  if (candidateEmail && candidateEmail.includes('@') && candidateEmail.includes('.')) {
    const existingRecord = await fetchExistingResumeDumpByEmail(candidateEmail);
    if (existingRecord) {
      console.log(`[FastResumeParser] Existing resume dump candidate found for email "${candidateEmail}". Skipping AI.`);
      const dumpProfile: ParsedResumeProfile = {
        ...profile,
        name: overrides.name || existingRecord.name || profile.name,
        email: candidateEmail,
        phone: overrides.phone || formatExtractedPhone(existingRecord.phone) || profile.phone,
        gender: existingRecord.gender || profile.gender,
        location: normalizeStandardCityName(existingRecord.location || (existingRecord as any).currentCity || (existingRecord as any).city || profile.location),
        currentTitle: existingRecord.currentTitle || (existingRecord as any).designation || profile.currentTitle,
        summary: existingRecord.summary || (existingRecord as any).professionalSummary || profile.summary,
        totalExperienceYears: existingRecord.totalExperienceYears ?? (existingRecord as any).experienceYears ?? profile.totalExperienceYears,
        skills: Array.isArray(existingRecord.skills) && existingRecord.skills.length > 0 ? existingRecord.skills : profile.skills,
        experience: Array.isArray(existingRecord.experience) ? existingRecord.experience : profile.experience,
        education: Array.isArray(existingRecord.education) && existingRecord.education.length > 0 ? existingRecord.education : profile.education,
        ...Object.fromEntries(Object.entries(overrides).filter(([, value]) => Boolean(value)))
      };
      return { profile: dumpProfile, resumeText: resumeText.slice(0, MAX_RESUME_TEXT_CHARS) };
    }
  }

  // Local deterministic parsing only (no external AI/LLM API calls)
  return { profile: { ...profile, ...overrides }, resumeText: resumeText.slice(0, MAX_RESUME_TEXT_CHARS) };
};

export const ingestResumeFile = async (
  file: File,
  overrides: Partial<Pick<ParsedResumeProfile, 'name' | 'email' | 'phone'>> = {},
  existingResumeUrl = '',
  additionalText = ''
): Promise<ResumeIngestionResult> => {
  const resumeText = await readResumeText(file, file.name);
  if (!resumeText) throw new Error('No readable text was found in this resume.');

  const textToAnalyze = additionalText.trim()
    ? `${resumeText}\n\n[Additional Candidate Details & Recruiter Notes]:\n${additionalText.trim()}`
    : resumeText;

  const [profile, uploadedUrl] = await Promise.all([
    analyzeResumeText(textToAnalyze, file.name, overrides),
    existingResumeUrl ? Promise.resolve(existingResumeUrl) : uploadToCloudinary(file, 'auto'),
  ]);

  if (additionalText.trim()) {
    profile.additionalText = additionalText.trim();
  }

  return { profile, resumeText: resumeText.slice(0, MAX_RESUME_TEXT_CHARS), resumeUrl: uploadedUrl };
};

const safeDocumentKey = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 100);

export const normalizeResumeEmail = (value?: string | null) => (value || '').trim().toLowerCase();

export const normalizeResumePhoneDigits = (value?: string | null) => {
  const digits = (value || '').replace(/\D/g, '');
  if (digits.length < 7) return '';
  return digits.length > 10 ? digits.slice(-10) : digits;
};

const buildResumeDumpIdentityKey = (
  profile: Pick<ParsedResumeProfile, 'email' | 'phone' | 'name'>,
  fileName: string
) => {
  const email = normalizeResumeEmail(profile.email);
  if (email) return safeDocumentKey(email) || 'candidate';

  const phone = normalizeResumePhoneDigits(profile.phone);
  if (phone) return `phone_${phone}`;

  return safeDocumentKey(`${profile.name || 'candidate'}_${fileName || 'resume'}`) || 'candidate';
};

const toMillisSafe = (value: unknown) => {
  if (!value) return 0;
  if (typeof value === 'object' && value !== null && 'toMillis' in value && typeof (value as { toMillis?: unknown }).toMillis === 'function') {
    return (value as { toMillis: () => number }).toMillis();
  }
  if (typeof value === 'object' && value !== null && 'seconds' in value && typeof (value as { seconds?: unknown }).seconds === 'number') {
    return (value as { seconds: number }).seconds * 1000;
  }
  return 0;
};

const resolveResumeDumpCandidateId = async (
  recruiterUID: string,
  profile: Pick<ParsedResumeProfile, 'email' | 'phone' | 'name'>,
  fileName: string
) => {
  const identityKey = buildResumeDumpIdentityKey(profile, fileName);
  const stableId = `${safeDocumentKey(recruiterUID)}_${identityKey}`;
  const email = normalizeResumeEmail(profile.email);

  // Prefer querying existing docs. Do NOT getDoc(stableId) when it may be missing —
  // Firestore denies reads on non-existent docs when rules depend on resource.data.
  if (email) {
    try {
      const legacySnap = await getDocs(query(
        collection(db, 'resumeDumpCandidates'),
        where('recruiterUID', '==', recruiterUID),
        where('email', '==', email),
        limit(25)
      ));
      if (!legacySnap.empty) {
        const sorted = [...legacySnap.docs].sort(
          (left, right) => toMillisSafe(right.data().updatedAt || right.data().createdAt) - toMillisSafe(left.data().updatedAt || left.data().createdAt)
        );
        const primary = sorted.find((entry) => entry.id === stableId) || sorted[0];
        return {
          candidateId: primary.id,
          alreadyExists: true,
          duplicateIds: sorted.filter((entry) => entry.id !== primary.id).map((entry) => entry.id),
          createdAt: primary.data()?.createdAt,
        };
      }
    } catch (error) {
      console.warn('Could not look up existing resume dump entries by email:', error);
    }
  }

  return { candidateId: stableId, alreadyExists: false, duplicateIds: [] as string[], createdAt: undefined as unknown };
};

export const saveResumeDumpCandidate = async ({
  recruiterUID,
  teamId,
  createdBy,
  profile,
  resumeText,
  resumeUrl,
  fileName,
  mimeType,
  fileSize,
  additionalText,
  source,
  sourceInterviewId = '',
  sourceJobTitle = '',
  enrollmentNumber: providedEnrollmentNumber,
  signatureToken: providedSignatureToken,
  requireEnrollmentSignature = false,
  candidateType = 'enrolled',
}: {
  recruiterUID: string;
  teamId?: string;
  createdBy?: { uid: string; name?: string; email?: string; role?: string; designation?: string };
  profile: ParsedResumeProfile;
  resumeText: string;
  resumeUrl: string;
  fileName: string;
  mimeType: string;
  fileSize?: number;
  additionalText?: string;
  source: ResumeSource;
  sourceInterviewId?: string;
  sourceJobTitle?: string;
  enrollmentNumber?: string;
  signatureToken?: string;
  requireEnrollmentSignature?: boolean;
  candidateType?: 'enrolled' | 'non_enrolled';
}) => {
  if (!recruiterUID) throw new Error('Recruiter ownership is required to save a resume.');

  const rawLocation = (profile.location || (profile as any).city || '').trim();
  const isErroneousLocation = rawLocation.toLowerCase().endsWith('.pdf') || 
                              rawLocation.toLowerCase().endsWith('.docx') || 
                              rawLocation.toLowerCase().endsWith('.doc') || 
                              rawLocation.toLowerCase().includes('private limited') || 
                              rawLocation.toLowerCase().includes('pvt ltd') || 
                              rawLocation.toLowerCase().includes('limited');

  const cleanLocationStr = isErroneousLocation ? '' : rawLocation;

  const rawExpVal = profile.totalExperienceYears !== undefined 
    ? profile.totalExperienceYears 
    : ((profile as any).experienceYears !== undefined ? (profile as any).experienceYears : (typeof (profile as any).experience === 'number' ? (profile as any).experience : undefined));

  const normalizedProfile: ParsedResumeProfile = {
    ...profile,
    email: normalizeResumeEmail(profile.email),
    phone: formatExtractedPhone(profile.phone),
    location: cleanLocationStr || profile.location || '',
    ...(rawExpVal !== undefined ? {
      totalExperienceYears: Number(rawExpVal) || 0,
      experienceYears: Number(rawExpVal) || 0,
    } as any : {})
  };

  // Lookup existing candidate doc by email/phone so updates (e.g. city/location entered in interview) auto-overwrite existing record
  const resolved = await resolveResumeDumpCandidateId(recruiterUID, normalizedProfile, fileName).catch(() => ({
    candidateId: `${safeDocumentKey(recruiterUID)}_${buildResumeDumpIdentityKey(normalizedProfile, fileName)}`,
    alreadyExists: false,
    duplicateIds: [] as string[],
    createdAt: undefined,
  }));

  const candidateId = resolved.candidateId;
  const duplicateIds = resolved.duplicateIds;
  const existingCreatedAt = resolved.createdAt;

  const candidateRef = doc(db, 'resumeDumpCandidates', candidateId);
  const dumpRef = doc(db, 'resumeDump', candidateId);

  const existingSnap = await getDoc(candidateRef).catch(() => null);
  const existingData = existingSnap?.exists() ? existingSnap.data() : {};

  const isNonEnrolled = candidateType === 'non_enrolled';

  const resolvedEnrollmentNumber = isNonEnrolled
    ? ''
    : (providedEnrollmentNumber || existingData?.enrollmentNumber || '').trim();

  const resolvedSignatureToken = isNonEnrolled
    ? ''
    : providedSignatureToken || existingData?.signatureToken || generateSignatureToken();

  const alreadySigned = !isNonEnrolled && Boolean(existingData?.isEnrollmentSigned);
  const resolvedIsSigned = isNonEnrolled ? false : alreadySigned ? true : !requireEnrollmentSignature;
  const resolvedEnrollmentStatus: 'pending_signature' | 'active' | 'non_enrolled' = isNonEnrolled
    ? 'non_enrolled'
    : alreadySigned
    ? 'active'
    : requireEnrollmentSignature
    ? 'pending_signature'
    : (existingData?.enrollmentStatus || 'active');

  let summaryText = (normalizedProfile.summary || (normalizedProfile as any).professionalSummary || '').trim();
  let skillsArray = Array.isArray(normalizedProfile.skills) ? normalizedProfile.skills : [];

  if (!skillsArray || skillsArray.length === 0) {
    skillsArray = extractSkillSignals(resumeText || '');
  }

  if (!summaryText && (normalizedProfile.name || normalizedProfile.currentTitle)) {
    const nameStr = normalizedProfile.name || 'Candidate';
    const titleStr = normalizedProfile.currentTitle || 'Professional';
    const expStr = normalizedProfile.totalExperienceYears || 0;
    const locStr = normalizedProfile.location || '';
    const topSkills = skillsArray.slice(0, 6).join(', ');
    summaryText = `${nameStr} is a ${titleStr} with ${expStr} years of experience${locStr ? ` in ${locStr}` : ''}.${topSkills ? ` Key skills: ${topSkills}.` : ''}`;
  }

  const isPublic = source === 'public_job_seeker_upload' || recruiterUID === 'PUBLIC_JOB_SEEKER_POOL' || recruiterUID === 'DSOURCE_PUBLIC_JOB_SEEKER_POOL' || Boolean((normalizedProfile as any).isPublicUpload || (normalizedProfile as any).isGlobalPublicCandidate);

  const resolvedDomain = normalizedProfile.domain || detectDomainFromText(`${normalizedProfile.currentTitle || ''} ${skillsArray.join(' ')} ${resumeText}`);
  const { sectors: resolvedSectors, departments: resolvedDepartments } = resolveCandidateSectorsAndDepartments({
    ...normalizedProfile,
    resumeText: `${normalizedProfile.currentTitle || ''} ${summaryText} ${skillsArray.join(' ')} ${resumeText}`
  });

  const payload = {
    ...normalizedProfile,
    domain: resolvedDomain,
    sectors: resolvedSectors,
    sector: resolvedSectors[0] || '',
    departments: resolvedDepartments,
    department: resolvedDepartments[0] || '',
    summary: summaryText,
    professionalSummary: summaryText,
    skills: skillsArray,
    openToApply: (normalizedProfile as any).openToApply !== false,
    isPublicUpload: isPublic,
    isPublicCandidate: isPublic,
    isGlobalPublicCandidate: isPublic,
    recruiterUID,
    teamId: teamId || recruiterUID,
    ...(createdBy ? { createdBy } : {}),
    resumeUrl,
    resumeFileName: fileName || 'resume',
    resumeMimeType: mimeType || 'application/octet-stream',
    resumeSize: Math.max(0, fileSize || 0),
    resumeText: normalizeWhitespace(resumeText).slice(0, MAX_RESUME_TEXT_CHARS),
    ...(additionalText !== undefined ? { additionalText: normalizeWhitespace(additionalText).slice(0, 10000) } : {}),
    source,
    sourceInterviewId,
    sourceJobTitle,
    candidateType,
    isEnrolled: !isNonEnrolled,
    enrollmentNumber: resolvedEnrollmentNumber,
    signatureToken: resolvedSignatureToken,
    enrollmentStatus: resolvedEnrollmentStatus,
    isEnrollmentSigned: resolvedIsSigned,
    ...(existingCreatedAt ? { createdAt: existingCreatedAt } : { createdAt: serverTimestamp() }),
    updatedAt: serverTimestamp(),
  };

  await setDoc(candidateRef, payload, { merge: true });
  await setDoc(dumpRef, payload, { merge: true }).catch(() => null);
  if (!existingCreatedAt) {
    incrementAdminCounter('totalCandidates', 1);
  }

  if (duplicateIds.length > 0) {
    await Promise.all(duplicateIds.map(async (duplicateId) => {
      try {
        await deleteDoc(doc(db, 'resumeDumpCandidates', duplicateId));
      } catch (error) {
        console.warn(`Could not remove duplicate resume dump entry ${duplicateId}:`, error);
      }
    }));
  }

  return candidateId;
};

const tokenSet = (value: string) => new Set(normalizeSearchText(value).split(' ').filter((token) => token.length > 2));

const overlapRatio = (left: string, right: string) => {
  const leftTokens = tokenSet(left);
  const rightTokens = tokenSet(right);
  if (!leftTokens.size || !rightTokens.size) return 0;
  let overlap = 0;
  leftTokens.forEach((token) => { if (rightTokens.has(token)) overlap++; });
  return overlap / Math.max(1, leftTokens.size);
};

const skillMatches = (candidateSkill: string, requiredSkill: string) => {
  const candidate = normalizeComparable(canonicalizeSkill(candidateSkill));
  const required = normalizeComparable(canonicalizeSkill(requiredSkill));
  return Boolean(candidate && required && (candidate === required || (candidate.length >= 5 && required.length >= 5 && (candidate.includes(required) || required.includes(candidate)))));
};

const COMMON_MALE_NAME_PATTERNS = [
  'javed', 'pankaj', 'rahul', 'amit', 'sanjay', 'rajesh', 'vijay', 'anil', 'pradeep', 'mahesh',
  'deepak', 'sunil', 'vikas', 'manoj', 'ajay', 'suresh', 'ramesh', 'dinesh', 'ashok', 'rohit',
  'sachin', 'gaurav', 'vishal', 'abhishek', 'praveen', 'prashant', 'santosh', 'nitin', 'aditya',
  'varun', 'shivam', 'saurabh', 'akash', 'harsh', 'karan', 'ankit', 'mohit', 'yash', 'sumit',
  'roshan', 'suraj', 'dhiraj', 'brijesh', 'chetan', 'ganesh', 'shrikant', 'dnyaneshwar', 'nilesh',
  'mangesh', 'tushar', 'swapnil', 'amol', 'prasad', 'hemant', 'kiran', 'siddharth', 'siddhesh',
  'akshay', 'arun', 'alok', 'anand', 'arvind', 'bhaskar', 'chirag', 'devendra', 'dheeraj', 'gautam',
  'harish', 'jagdish', 'jitendra', 'kapil', 'lokesh', 'madhav', 'mayank', 'mohan', 'mukesh', 'naresh',
  'naveen', 'narendra', 'omkar', 'pawan', 'prakash', 'rajan', 'rakesh', 'ravi', 'rishabh', 'rohan',
  'samir', 'sandeep', 'satish', 'shubham', 'subhash', 'tarun', 'utkarsh', 'vaibhav', 'vinay', 'vinod',
  'yogesh', 'salman', 'shahrukh', 'aamir', 'tariq', 'imran', 'irfan', 'sameer', 'firoz', 'asif',
  'arman', 'wasim', 'danish', 'faizan', 'noman', 'zishan', 'tahir', 'rehan', 'shubam', 'tejas',
  'bhanu', 'gopichand', 'narasimha', 'venkat', 'srinivas', 'subba', 'raghav', 'govind', 'krishna',
  'balaji', 'keshav', 'shiva', 'shankar', 'gopal', 'narayan', 'parth', 'dhruv', 'ayush', 'dhananjay'
];

const COMMON_FEMALE_NAME_PATTERNS = [
  'priya', 'pooja', 'neha', 'anita', 'sunita', 'shweta', 'divya', 'aarti', 'jyoti', 'kavita',
  'meena', 'rekha', 'seema', 'swati', 'sneha', 'monika', 'sakshi', 'richa', 'sonam', 'neetu',
  'anjali', 'archana', 'bhavna', 'deepika', 'isha', 'kajal', 'kanchan', 'komal', 'mamta', 'nisha',
  'payal', 'prachi', 'radha', 'reshma', 'roshni', 'ruchi', 'sapna', 'shikha', 'shilpa', 'shruti',
  'smita', 'sonal', 'suman', 'tanvi', 'vaishali', 'varsha', 'vidya', 'ashwini', 'pranali', 'sayali',
  'aishwarya', 'akanksha', 'alka', 'ananya', 'apoorva', 'barkha', 'chanda', 'dimple', 'ekta', 'gayatri',
  'geeta', 'indira', 'jaya', 'karishma', 'kirti', 'lata', 'laxmi', 'madhuri', 'manju', 'mayuri',
  'megha', 'nandini', 'nidhi', 'pallavi', 'poonam', 'pratibha', 'preeti', 'punita', 'rachna', 'rashmi',
  'renu', 'rita', 'rupa', 'sangeeta', 'savita', 'shalini', 'sheetal', 'shobha', 'simran', 'snehal',
  'sridevi', 'suchitra', 'sushma', 'trupti', 'urmila', 'vandana', 'vinita', 'yamini', 'fatima',
  'aisha', 'zoya', 'sara', 'hina', 'sania', 'simra', 'sumaiya', 'bushra', 'aliza', 'humaira',
  'parveen', 'shabana', 'nargis', 'nasreen', 'yasmin', 'farida', 'tasneem', 'zainab', 'samreen'
];

export function detectCandidateGender(candidate: any): 'male' | 'female' | 'unknown' {
  if (!candidate) return 'unknown';

  const candGenderRaw = (candidate.gender || candidate.genderRequirement || '').toString().trim().toLowerCase();
  if (candGenderRaw.includes('female') || candGenderRaw === 'f' || candGenderRaw.includes('woman')) return 'female';
  if (candGenderRaw.includes('male') || candGenderRaw === 'm' || candGenderRaw.includes('man')) return 'male';

  const rawName = (candidate.name || '').toString().trim().toLowerCase();
  const rawEmail = (candidate.email || '').toString().trim().toLowerCase();
  const nameAndEmail = `${rawName} ${rawEmail}`;
  const fullText = `${nameAndEmail} ${candidate.summary || ''} ${candidate.resumeText || ''}`.toLowerCase();

  // Honorifics check
  if (/\b(mr\.|mr\b|male candidate|father|husband|he\/him)\b/i.test(fullText) && !/\b(ms\.|mrs\.|female candidate)\b/i.test(fullText)) {
    return 'male';
  }
  if (/\b(ms\.|mrs\.|miss\b|female candidate|mother|wife|she\/her)\b/i.test(fullText)) {
    return 'female';
  }

  // Tokenize candidate name
  const nameTokens = rawName.split(/[\s_.-]+/).filter((t: string) => t.length > 1);
  const emailTokens = rawEmail.split('@')[0].split(/[\s_.-]+/).filter((t: string) => t.length > 1);
  const allTokens = [...nameTokens, ...emailTokens];

  // 1. Direct First Name Match
  for (const token of allTokens) {
    if (COMMON_FEMALE_NAME_PATTERNS.includes(token)) return 'female';
    if (COMMON_MALE_NAME_PATTERNS.includes(token)) return 'male';
  }

  // 2. Substring Name Match
  for (const maleName of COMMON_MALE_NAME_PATTERNS) {
    if (new RegExp(`\\b${maleName}\\b`, 'i').test(nameAndEmail)) {
      return 'male';
    }
  }
  for (const femaleName of COMMON_FEMALE_NAME_PATTERNS) {
    if (new RegExp(`\\b${femaleName}\\b`, 'i').test(nameAndEmail)) {
      return 'female';
    }
  }

  // 3. Indian Suffix Rules
  const firstName = nameTokens[0] || '';
  if (firstName.length >= 3) {
    if (/\b\w+(esh|andra|endra|raj|pal|kumar|singh|ram|dev|nath|bhai|kant|vrat)\b/i.test(firstName)) {
      return 'male';
    }
    if (/\b\w+(ita|isha|ikha|alika|kumari|devi)\b/i.test(firstName)) {
      return 'female';
    }
  }

  // Explicit keyword check in resume text
  const mentionsFemale = /\b(female|woman|girl|lady)\b/i.test(fullText);
  const mentionsMale = /\b(male|man|boy)\b/i.test(fullText);

  if (mentionsFemale && !mentionsMale) return 'female';
  if (mentionsMale && !mentionsFemale) return 'male';

  return 'unknown';
}

export function checkMandatoryCriteriaMatch(
  job: {
    genderRequirement?: string;
    gender?: string;
    strictGenderMatch?: boolean;
    location?: string;
    city?: string;
    strictLocationMatch?: boolean;
    education?: string;
    qualification?: string;
    qualifications?: string;
    strictEducationMatch?: boolean;
    minExperience?: number | string;
    maxExperience?: number | string;
    experience?: number | string;
    strictExperienceMatch?: boolean;
  },
  candidate: any
): { isMatch: boolean; failReasons: string[] } {
  const failReasons: string[] = [];

  // 1. Gender Requirement Check
  const reqGenderRaw = (job.genderRequirement || job.gender || '').toString().trim().toLowerCase();
  const isStrictGender = Boolean(job.strictGenderMatch);

  // IF reqGender is 'any', 'no preference', 'nopreference', 'both', 'all', or empty -> SHOW ALL GENDERS (PASS!)
  const isAnyGender = !reqGenderRaw || ['any', 'no preference', 'nopreference', 'both', 'all', 'none'].includes(reqGenderRaw);

  if (!isAnyGender || isStrictGender) {
    const candidateGender = detectCandidateGender(candidate);

    if (reqGenderRaw.includes('female')) {
      if (candidateGender === 'male') {
        failReasons.push(`Gender Mismatch: Job requires Female candidates only (Candidate is Male).`);
      }
    } else if (reqGenderRaw.includes('male') && !reqGenderRaw.includes('female')) {
      if (candidateGender === 'female') {
        failReasons.push(`Gender Mismatch: Job requires Male candidates only (Candidate is Female).`);
      }
    }
  }

  // 2. Location Check
  const reqLocation = (job.location || job.city || '').toString().trim().toLowerCase();
  const isStrictLocation = Boolean(job.strictLocationMatch);

  if (isStrictLocation && reqLocation) {
    const candLoc = (candidate.location || candidate.city || '').toString().trim().toLowerCase();
    const candText = `${candidate.summary || ''} ${candidate.resumeText || ''} ${candLoc}`.toLowerCase();

    const targetCity = resolveStrictListedCity(reqLocation) || reqLocation;
    const cityTokens = targetCity.toLowerCase().split(/[\s,/-]+/).filter((t) => t.length > 2);

    const matchesCity = isLocationMatching(reqLocation, candLoc) ||
      isLocationMatching(reqLocation, candText) ||
      cityTokens.some((tok) => candLoc.includes(tok) || candText.includes(tok));

    if (!matchesCity) {
      failReasons.push(`Location Mismatch: Job requires ${job.location || job.city}.`);
    }
  }

  // 3. Education Check
  const reqEdu = (job.education || job.qualification || job.qualifications || '').toString().trim();
  const isStrictEdu = Boolean(job.strictEducationMatch);

  if (isStrictEdu && reqEdu) {
    const candEduList = Array.isArray(candidate.education)
      ? candidate.education.map((e: any) => (typeof e === 'string' ? e : `${e.degree || ''} ${e.institution || ''}`)).join(' ')
      : '';
    const candEduField = (candidate.educationLevel || candidate.highestEducation || candidate.education || candidate.qualification || '').toString();
    const combinedEduText = `${candEduField} ${candEduList} ${candidate.summary || ''} ${candidate.resumeText || ''}`.trim();

    if (!isEducationMatching(combinedEduText, reqEdu)) {
      failReasons.push(`Education Mismatch: Job requires ${job.education || job.qualification}.`);
    }
  }

  // 4. Experience Check (Candidates with experience >= minExp always match, no max cap disqualification)
  const isStrictExp = Boolean(job.strictExperienceMatch);
  if (isStrictExp) {
    let minExp = 0;
    if (job.minExperience !== undefined && job.minExperience !== null && !isNaN(Number(job.minExperience))) {
      minExp = Math.max(0, Number(job.minExperience));
    }
    const rawExpStr = String(job.experience || job.minExperience || '').trim();
    if (minExp === 0 && rawExpStr) {
      const rangeMatch = rawExpStr.match(/(\d+(?:\.\d+)?)\s*(?:-|to)\s*(\d+(?:\.\d+)?)/i);
      if (rangeMatch) {
        minExp = parseFloat(rangeMatch[1]) || 0;
      } else {
        const singleMatch = rawExpStr.match(/(\d+(?:\.\d+)?)/);
        if (singleMatch && !/fresher|0\s*yr/i.test(rawExpStr)) {
          minExp = parseFloat(singleMatch[1]) || 0;
        }
      }
    }

    const rawCandExp = candidate.totalExperienceYears ?? candidate.experience ?? 0;
    const candExp = Math.max(0, parseFloat(String(rawCandExp).replace(/[^0-9.]/g, '')) || 0);

    if (minExp > 0 && candExp < minExp) {
      failReasons.push(`Experience Mismatch: Min ${minExp} yrs required (candidate has ${candExp} yrs).`);
    }
  }

  return {
    isMatch: failReasons.length === 0,
    failReasons
  };
}

export const scoreCandidateForRole = (
  candidate: ResumeDumpRecord,
  role: { title: string; description: string; requiredSkills: string[]; minExperience?: number; maxExperience?: number; [key: string]: any }
): CandidateMatch | null => {
  const mandatory = checkMandatoryCriteriaMatch(role, candidate);
  if (!mandatory.isMatch) return null;

  const requiredSkills = uniqueStrings(role.requiredSkills.map(canonicalizeSkill), 30);
  const candidateSkills = uniqueStrings([...(candidate.skills || []), ...(candidate.experience || []).flatMap((entry) => entry.skills || [])].map(canonicalizeSkill), 50);
  const evidenceText = `${candidate.currentTitle || ''} ${candidate.summary || ''} ${(candidate.experience || []).map((entry) => `${entry.title} ${entry.company} ${(entry.highlights || []).join(' ')}`).join(' ')} ${candidate.resumeText || ''}`;
  const matchedSkills = requiredSkills.filter((required) => candidateSkills.some((skill) => skillMatches(skill, required)) || extractSkillSignals(evidenceText).some((skill) => skillMatches(skill, required)));
  const missingSkills = requiredSkills.filter((skill) => !matchedSkills.includes(skill));

  const skillCoverage = requiredSkills.length ? matchedSkills.length / requiredSkills.length : 0;
  const skillScore = Math.round(skillCoverage * 60);
  const roleEvidence = `${candidate.currentTitle || ''} ${(candidate.experience || []).map((entry) => entry.title).join(' ')} ${candidate.summary || ''}`;
  const roleRatio = Math.max(overlapRatio(role.title, roleEvidence), overlapRatio(`${role.title} ${role.description.slice(0, 500)}`, roleEvidence));
  const roleScore = Math.round(Math.min(1, roleRatio * 2.5) * 20);

  const minExperience = Math.max(0, Number(role.minExperience) || 0);
  const candidateExperience = Math.max(0, Number(candidate.totalExperienceYears) || 0);
  let experienceScore = 10;
  if (minExperience > 0) experienceScore = Math.round(Math.min(1, candidateExperience / minExperience) * 15);
  else if (candidateExperience > 0) experienceScore = 15;

  const evidenceHits = matchedSkills.filter((skill) => normalizeSearchText(evidenceText).includes(normalizeSearchText(skill))).length;
  const evidenceScore = matchedSkills.length ? Math.round((evidenceHits / matchedSkills.length) * 5) : 0;
  const matchScore = Math.min(100, skillScore + roleScore + experienceScore + evidenceScore);
  if (matchScore < 20 || (requiredSkills.length > 0 && matchedSkills.length === 0 && roleScore < 10)) return null;

  const matchReasons: string[] = [];
  if (matchedSkills.length) matchReasons.push(`${matchedSkills.length}/${requiredSkills.length} required skills matched`);
  if (roleScore >= 10) matchReasons.push('Relevant role or experience evidence');
  if (minExperience > 0) matchReasons.push(candidateExperience >= minExperience ? `Meets ${minExperience}+ years requirement` : `${Math.max(0, minExperience - candidateExperience).toFixed(1)} years below target`);
  if (candidate.parsingMethod === 'deterministic') matchReasons.push('Review recommended: limited structured resume data');

  return { ...candidate, matchScore, matchedSkills, missingSkills, matchReasons, skillScore, experienceScore, roleScore };
};
