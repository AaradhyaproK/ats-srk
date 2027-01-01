import React, { useState, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  UserPlus,
  UploadCloud,
  FileText,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  Plus,
  Trash2,
  Loader2,
  Briefcase,
  GraduationCap,
  MapPin,
  Mail,
  Phone,
  ExternalLink,
  DollarSign,
  Clock,
  ArrowLeft,
  ArrowRight,
  Layers,
  FolderPlus,
  RefreshCw,
  X,
  Copy,
  Check,
  Building,
  Award,
  Ban,
  MessageSquare,
  Wand2
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { getRecruiterDisplayEmail } from '../utils/recruiterPermissions';
import { useMessageBox } from '../components/MessageBox';
import {
  parseResumeFileLocally,
  fastParseResumeFileLocally,
  deterministicParse,
  readResumeText,
  ingestResumeFile,
  saveResumeDumpCandidate,
  findExistingCandidateByContact,
  ExistingCandidateMatch,
  ParsedResumeProfile
} from '../services/resumeService';
import { uploadToCloudinary } from '../services/api';
import {
  generateUniqueEnrollmentNumber,
  generateSignatureToken,
  getEnrollmentSignatureLink,
  buildCandidateOnboardMessage
} from '../services/enrollmentService';
import { LocationCityInput } from '../components/LocationCityInput';
import { EducationInput } from '../components/EducationInput';
import { QuickFieldNotesHelper } from '../components/QuickFieldNotesHelper';
import { parsePastedCandidateDetails, ParsedPastedCandidate, normalizeDobToIso, normalizeGenderValue, normalizeMaritalStatusValue } from '../utils/candidatePasteParser';

const mergeParsedIntoManualForm = <T extends Record<string, any>>(prev: T, parsed: ParsedPastedCandidate): T => ({
  ...prev,
  ...(parsed.enrollmentNumber ? { enrollmentNumber: parsed.enrollmentNumber } : {}),
  ...(parsed.name ? { name: parsed.name } : {}),
  ...(parsed.email ? { email: parsed.email } : {}),
  ...(parsed.phone ? { phone: parsed.phone } : {}),
  ...(parsed.whatsappNo ? { whatsappNo: parsed.whatsappNo } : {}),
  ...(parsed.location ? { location: parsed.location } : {}),
  ...(parsed.state ? { state: parsed.state } : {}),
  ...(parsed.residentialAddress ? { residentialAddress: parsed.residentialAddress } : {}),
  ...(parsed.educationDegree ? { educationDegree: parsed.educationDegree } : {}),
  ...(parsed.totalExperienceYears ? { totalExperienceYears: parsed.totalExperienceYears } : {}),
  ...(parsed.experienceMonths ? { experienceMonths: parsed.experienceMonths } : {}),
  ...(parsed.currentTitle ? { currentTitle: parsed.currentTitle } : {}),
  ...(parsed.currentCompanyName ? { currentCompanyName: parsed.currentCompanyName } : {}),
  ...(parsed.reference1Name ? { reference1Name: parsed.reference1Name } : {}),
  ...(parsed.reference1Mobile ? { reference1Mobile: parsed.reference1Mobile } : {}),
  ...(parsed.reference2Name ? { reference2Name: parsed.reference2Name } : {}),
  ...(parsed.reference2Mobile ? { reference2Mobile: parsed.reference2Mobile } : {}),
  ...(parsed.hrName ? { hrName: parsed.hrName } : {}),
  ...(parsed.hrContactNo ? { hrContactNo: parsed.hrContactNo } : {}),
  ...(parsed.referenceGivenBy ? { referenceGivenBy: parsed.referenceGivenBy } : {}),
  ...(parsed.currentSalary ? { currentSalary: parsed.currentSalary } : {}),
  ...(parsed.currentSalaryAmount ? { currentSalaryAmount: parsed.currentSalaryAmount } : {}),
  ...(parsed.currentSalaryType ? { currentSalaryType: parsed.currentSalaryType } : {}),
  ...(parsed.currentSalaryPeriod ? { currentSalaryPeriod: parsed.currentSalaryPeriod } : {}),
  ...(parsed.expectedSalary ? { expectedSalary: parsed.expectedSalary } : {}),
  ...(parsed.expectedSalaryAmount ? { expectedSalaryAmount: parsed.expectedSalaryAmount } : {}),
  ...(parsed.expectedSalaryType ? { expectedSalaryType: parsed.expectedSalaryType } : {}),
  ...(parsed.expectedSalaryPeriod ? { expectedSalaryPeriod: parsed.expectedSalaryPeriod } : {}),
  ...(parsed.noticePeriod ? { noticePeriod: parsed.noticePeriod } : {}),
  ...(parsed.skills ? { skills: parsed.skills } : {}),
  ...(parsed.dob ? { dob: parsed.dob } : {}),
  ...(parsed.gender ? { gender: parsed.gender } : {}),
  ...(parsed.maritalStatus ? { maritalStatus: parsed.maritalStatus } : {}),
  ...(parsed.registrationAmount ? { registrationAmount: parsed.registrationAmount } : {}),
  ...(parsed.paymentMode ? { paymentMode: parsed.paymentMode } : {}),
});

const QUICK_REMARK_TAGS = [
  'Urgent Hire',
  'Pending Fees',
  'Immediate Joiner',
  'Documents Pending',
  'Follow-up Required',
  'Callback Requested',
  'Salary Negotiable',
  'Relocation Ready',
  'Verified Profile',
];

const toggleQuickRemarkTag = (current: string, tag: string): string => {
  const parts = current
    .split(/[\n,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const exists = parts.some((p) => p.toLowerCase() === tag.toLowerCase());
  if (exists) {
    return parts.filter((p) => p.toLowerCase() !== tag.toLowerCase()).join(', ');
  }
  return parts.length > 0 ? `${current.trimEnd()}, ${tag}` : tag;
};

const QuickRemarkTagChips: React.FC<{ value: string; onToggle: (tag: string) => void }> = ({ value, onToggle }) => (
  <div className="flex flex-wrap items-center gap-1.5 mt-2">
    <span className="text-[10px] font-bold uppercase tracking-wider text-[#73766C] mr-0.5">Quick add:</span>
    {QUICK_REMARK_TAGS.map((tag) => {
      const isActive = value.toLowerCase().includes(tag.toLowerCase());
      return (
        <button
          key={tag}
          type="button"
          onClick={() => onToggle(tag)}
          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold border transition-colors cursor-pointer ${
            isActive
              ? 'bg-[#111215] text-[#D4F82C] border-[#111215]'
              : 'bg-white text-[#111215] border-[#D5D9CC] hover:bg-[#D4F82C]/35'
          }`}
        >
          <span>{isActive ? '✓' : '+'}</span>
          <span>{tag}</span>
        </button>
      );
    })}
  </div>
);

type TabMode = 'upload' | 'manual' | 'bulk';

const GENDER_OPTIONS = ['Male', 'Female', 'Other', 'Any'];
const EMPLOYMENT_TYPE_OPTIONS = ['Full-time', 'Part-time', 'Contract', 'Internship'];
const NOTICE_PERIOD_OPTIONS = [
  'Immediate',
  '15 Days',
  '30 Days',
  '45 Days',
  '60 Days',
  '90 Days',
  'Serving Notice',
  'More than 90 Days'
];

interface BulkFileItem {
  file: File;
  id: string;
  status: 'pending' | 'uploading' | 'parsing' | 'saving' | 'done' | 'error';
  progressMsg?: string;
  candidateName?: string;
  error?: string;
}

const normalizeTenDigitMobile = (raw?: string): string => {
  if (!raw) return '';
  let digits = String(raw).replace(/\D/g, '');
  if (digits.startsWith('0091') && digits.length >= 14) digits = digits.slice(4);
  else if (digits.startsWith('91') && digits.length >= 12) digits = digits.slice(2);
  else if (digits.startsWith('0') && digits.length >= 11) digits = digits.replace(/^0+/, '');
  if (digits.length > 10) digits = digits.slice(-10);
  return digits;
};

const toMonthlySalary = (amountStr: string, period: 'Per Month' | 'Per Year'): number => {
  const num = parseFloat(String(amountStr || '').replace(/[^0-9.]/g, ''));
  if (!Number.isFinite(num) || num <= 0) return 0;
  return period === 'Per Year' ? Math.round(num / 12) : Math.round(num);
};

const formatStructuredSalary = (
  amountStr: string,
  type: 'CTC' | 'In-Hand',
  period: 'Per Month' | 'Per Year'
): string => {
  const num = parseFloat(String(amountStr || '').replace(/[^0-9.]/g, ''));
  if (!Number.isFinite(num) || num <= 0) return '';
  const formatted = num.toLocaleString('en-IN');
  const unit = period === 'Per Year' ? 'Year' : 'Month';
  return `₹${formatted} / ${unit} (${type})`;
};

export const AddCandidate: React.FC = () => {
  const { user, userProfile } = useAuth();
  const messageBox = useMessageBox();
  const navigate = useNavigate();

  const [activeTab, setActiveTab] = useState<TabMode>('upload');
  const [candidateCategory, setCandidateCategory] = useState<'enrolled' | 'non_enrolled'>('enrolled');
  const [offlineSigned, setOfflineSigned] = useState(false);
  const [pasteBoxText, setPasteBoxText] = useState('');

  // Single File Upload State
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [processStep, setProcessStep] = useState<string>('');
  const [parsedCandidate, setParsedCandidate] = useState<ParsedResumeProfile | null>(null);
  const [uploadedResumeUrl, setUploadedResumeUrl] = useState<string>('');
  const [rawResumeText, setRawResumeText] = useState<string>('');
  const [additionalNotes, setAdditionalNotes] = useState<string>('');
  const [uploadQuickFillText, setUploadQuickFillText] = useState<string>('');
  const [existingCandidateAlert, setExistingCandidateAlert] = useState<ExistingCandidateMatch | null>(null);

  // Manual Candidate Form State (SRK Training Centre & Job Placement Candidate Details)
  const [manualForm, setManualForm] = useState({
    enrollmentNumber: '',
    name: '',
    email: '',
    phone: '',
    whatsappNo: '',
    residentialAddress: '',
    reference1Name: '',
    reference1Mobile: '',
    reference2Name: '',
    reference2Mobile: '',
    hrName: '',
    hrContactNo: '',
    dob: '',
    gender: 'Male',
    maritalStatus: 'Unmarried',
    currentCompanyName: '',
    currentTitle: '',
    totalExperienceYears: '',
    experienceMonths: '0',
    location: '',
    state: 'Maharashtra',
    department: 'Production / Manufacturing',
    sector: 'Manufacturing / Engineering',
    employmentType: 'Full-time',
    skills: '',
    educationDegree: '',
    educationInstitution: '',
    educationYear: '',
    otherCourses: '',
    noticePeriod: 'Immediate',
    currentSalary: '',
    currentSalaryAmount: '',
    currentSalaryType: 'In-Hand' as 'CTC' | 'In-Hand',
    currentSalaryPeriod: 'Per Month' as 'Per Month' | 'Per Year',
    expectedSalary: '',
    expectedSalaryAmount: '',
    expectedSalaryType: 'In-Hand' as 'CTC' | 'In-Hand',
    expectedSalaryPeriod: 'Per Month' as 'Per Month' | 'Per Year',
    referenceGivenBy: '',
    registrationAmount: '',
    paymentMode: 'Cash',
    enrollmentPlan: '1 Year Enrollment',
    summary: '',
    notes: '',
    preferredScreeningLanguage: 'English' as 'English' | 'Hindi' | 'Marathi',
  });
  const [manualPhotoFile, setManualPhotoFile] = useState<File | null>(null);
  const [manualPhotoPreview, setManualPhotoPreview] = useState<string>('');
  const manualPhotoInputRef = useRef<HTMLInputElement>(null);
  const [manualFile, setManualFile] = useState<File | null>(null);
  const [isManualSaving, setIsManualSaving] = useState(false);

  // Bulk Upload State
  const [bulkQueue, setBulkQueue] = useState<BulkFileItem[]>([]);
  const [isBulkProcessing, setIsBulkProcessing] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const bulkInputRef = useRef<HTMLInputElement>(null);
  const manualFileInputRef = useRef<HTMLInputElement>(null);

  // Success summary banner
  const [lastSavedCandidate, setLastSavedCandidate] = useState<{
    name: string;
    email: string;
    phone?: string;
    id?: string;
    enrollmentNumber?: string;
    signatureLink?: string;
  } | null>(null);
  const [copiedSignatureLink, setCopiedSignatureLink] = useState(false);

  // Copied link state
  const [copiedUploadPortalLink, setCopiedUploadPortalLink] = useState(false);

  const recruiterUid = user?.uid || 'admin_user';

  // ─────────────────────────────────────────────────────────────────────────────
  // 1. Single File Upload & Ingestion
  // ─────────────────────────────────────────────────────────────────────────────
  const handleSingleFileSelect = async (file: File) => {
    setSelectedFile(file);
    setIsProcessing(true);
    setProcessStep('Reading & extracting resume instantly...');
    setParsedCandidate(null);
    setUploadedResumeUrl('');
    setExistingCandidateAlert(null);

    try {
      // 1. FAST LOCAL EXTRACTION (< 150ms): Read text and parse deterministically
      const resumeText = await readResumeText(file, file.name);
      if (!resumeText) {
        throw new Error('No readable text was found in this resume.');
      }

      const textToAnalyze = additionalNotes.trim()
        ? `${resumeText}\n\n[Additional Candidate Details & Recruiter Notes]:\n${additionalNotes.trim()}`
        : resumeText;

      const profile = deterministicParse(textToAnalyze, file.name);
      if (additionalNotes.trim()) {
        profile.additionalText = additionalNotes.trim();
      }

      const normalizedPhone = normalizeTenDigitMobile(profile.phone);

      // Immediately populate form state so the recruiter sees extracted details in ~150ms!
      setParsedCandidate({
        ...profile,
        phone: normalizedPhone,
        enrollmentNumber: '', // Entered manually by recruiter for Enrolled candidates
        currentSalaryType: 'In-Hand',
        currentSalaryPeriod: 'Per Month',
        expectedSalaryType: 'In-Hand',
        expectedSalaryPeriod: 'Per Month',
        gender: 'Any', // Set manually by recruiter
        totalExperienceYears: '' as any, // Entered manually by recruiter
        location: '', // Selected manually by recruiter
        city: '', // Selected manually by recruiter
        highestEducation: '' // Selected manually by recruiter
      });
      setRawResumeText(resumeText);
      setIsProcessing(false);
      setProcessStep('⚡ Extracted instantly! Review details and click Save to upload document.');

      // 2. Run Duplicate Check non-blockingly (asynchronously)
      const candEmail = (profile.email || '').trim().toLowerCase();
      const candPhone = (profile.phone || '').trim();

      if (candEmail || candPhone) {
        findExistingCandidateByContact(candEmail, candPhone)
          .then((duplicateMatch) => {
            if (duplicateMatch) {
              setExistingCandidateAlert(duplicateMatch);
            }
          })
          .catch((e) => console.warn('Duplicate check error:', e));
      }

      // 3. In the background, run fast enricher (existing dump lookup or smart skill enrichment)
      fastParseResumeFileLocally(file, {}, additionalNotes)
        .then((fastResult) => {
          if (!fastResult?.profile) return;
          const enriched = fastResult.profile;
          setParsedCandidate((prev) => {
            if (!prev) return prev;
            const currentSkills = new Set((prev.skills || []).map((s) => s.toLowerCase()));
            const addedSkills = (enriched.skills || []).filter((s) => !currentSkills.has(s.toLowerCase()));

            return {
              ...prev,
              name: prev.name || enriched.name,
              email: prev.email || enriched.email,
              phone: prev.phone || enriched.phone,
              currentTitle: prev.currentTitle || enriched.currentTitle,
              highestEducation: prev.highestEducation || '',
              summary: prev.summary || enriched.summary,
              skills: addedSkills.length > 0 ? [...(prev.skills || []), ...addedSkills] : prev.skills,
              experience: (prev.experience && prev.experience.length > 0) ? prev.experience : enriched.experience,
              education: (prev.education && prev.education.length > 0) ? prev.education : enriched.education
            };
          });
        })
        .catch((e) => {
          console.warn('Background enrichment skipped:', e);
        });

    } catch (err: any) {
      console.error('Resume parsing failed:', err);
      messageBox.showError(`Parsing failed: ${err.message || 'Could not parse document'}`);
      setIsProcessing(false);
    }
  };

  const handleSaveParsedCandidate = async () => {
    if (!parsedCandidate) return;
    if (!parsedCandidate.name?.trim()) {
      messageBox.showError('Please enter candidate name before saving.');
      return;
    }

    const cleanPhone = normalizeTenDigitMobile(parsedCandidate.phone);
    if (cleanPhone && cleanPhone.length !== 10) {
      messageBox.showError('Phone Number must be exact 10 digits (e.g. 9511779317).');
      return;
    }
    const cleanWhatsapp = normalizeTenDigitMobile(parsedCandidate.whatsappNo);
    if (cleanWhatsapp && cleanWhatsapp.length !== 10) {
      messageBox.showError('WhatsApp Number must be exact 10 digits.');
      return;
    }

    const isEnrolled = candidateCategory === 'enrolled';
    const manualEnrollNo = (parsedCandidate.enrollmentNumber || '').trim();
    if (isEnrolled && !manualEnrollNo) {
      messageBox.showError('Please enter Enrollment Number manually for an Enrolled Candidate.');
      return;
    }

    setIsProcessing(true);

    try {
      let finalResumeUrl = uploadedResumeUrl;

      // Upload to Cloudinary ONLY when clicking Save
      if (!finalResumeUrl && selectedFile) {
        setProcessStep('Uploading resume document to secure Cloudinary storage...');
        finalResumeUrl = await uploadToCloudinary(selectedFile, 'auto');
        setUploadedResumeUrl(finalResumeUrl);
      }

      const needsOnlineSign = isEnrolled && !offlineSigned;
      setProcessStep(
        needsOnlineSign
          ? 'Saving enrolled candidate & generating consent link...'
          : isEnrolled
          ? 'Saving enrolled candidate (Offline Signed)...'
          : 'Saving candidate to General Pool...'
      );
      const enrollmentNumber = isEnrolled ? manualEnrollNo : '';
      const signatureToken = needsOnlineSign ? generateSignatureToken() : '';
      const curType = (parsedCandidate.currentSalaryType as 'CTC' | 'In-Hand') || 'In-Hand';
      const curPeriod = (parsedCandidate.currentSalaryPeriod as 'Per Month' | 'Per Year') || 'Per Month';
      const expType = (parsedCandidate.expectedSalaryType as 'CTC' | 'In-Hand') || 'In-Hand';
      const expPeriod = (parsedCandidate.expectedSalaryPeriod as 'Per Month' | 'Per Year') || 'Per Month';
      const formattedCurrentSalary = formatStructuredSalary(parsedCandidate.currentSalaryAmount || '', curType, curPeriod) || parsedCandidate.currentSalary || '';
      const formattedExpectedSalary = formatStructuredSalary(parsedCandidate.expectedSalaryAmount || '', expType, expPeriod) || parsedCandidate.expectedSalary || '';

      const savedCandidateId = await saveResumeDumpCandidate({
        recruiterUID: recruiterUid,
        teamId: (userProfile as any)?.teamId || undefined,
        createdBy: user ? {
          uid: user.uid,
          name: userProfile?.fullname || user.displayName || 'Recruiter',
          email: user.email || '',
          role: userProfile?.role || 'recruiter'
        } : undefined,
        profile: {
          ...parsedCandidate,
          phone: cleanPhone,
          whatsappNo: cleanWhatsapp,
          currentSalary: formattedCurrentSalary,
          expectedSalary: formattedExpectedSalary,
          currentSalaryMonthly: toMonthlySalary(parsedCandidate.currentSalaryAmount || '', curPeriod),
          expectedSalaryMonthly: toMonthlySalary(parsedCandidate.expectedSalaryAmount || '', expPeriod),
          gender: parsedCandidate.gender || 'Any',
          totalExperienceYears:
            typeof parsedCandidate.totalExperienceYears === 'number'
              ? parsedCandidate.totalExperienceYears
              : parseFloat(parsedCandidate.totalExperienceYears as any) || 0,
          location: parsedCandidate.location || parsedCandidate.city || '',
          city: parsedCandidate.location || parsedCandidate.city || '',
          departments: parsedCandidate.department ? [parsedCandidate.department] : [],
          sectors: parsedCandidate.sector ? [parsedCandidate.sector] : [],
          preferredScreeningLanguage: parsedCandidate.preferredScreeningLanguage || 'English',
          aiCallConsentStatus: parsedCandidate.aiCallConsentStatus || 'pending',
          recruiterSignature: userProfile?.recruiterSignature || '',
          ...(isEnrolled && offlineSigned ? { signedOffline: true } : {}),
        },
        resumeText: rawResumeText,
        resumeUrl: finalResumeUrl,
        fileName: selectedFile?.name || 'resume.pdf',
        mimeType: selectedFile?.type,
        fileSize: selectedFile?.size,
        additionalText: additionalNotes,
        source: 'resume_dump',
        enrollmentNumber,
        signatureToken,
        requireEnrollmentSignature: needsOnlineSign,
        candidateType: candidateCategory
      });

      try { sessionStorage.removeItem('srk_candidates_pool_cache_v1'); } catch {}
      setLastSavedCandidate({
        name: parsedCandidate.name || 'Candidate',
        email: parsedCandidate.email || '',
        phone: parsedCandidate.whatsappNo || parsedCandidate.phone || '',
        id: typeof savedCandidateId === 'string' ? savedCandidateId : undefined,
        enrollmentNumber: isEnrolled ? enrollmentNumber : undefined,
        signatureLink: needsOnlineSign && signatureToken ? getEnrollmentSignatureLink(signatureToken) : undefined
      });

      messageBox.showSuccess(
        needsOnlineSign
          ? `Enrolled candidate "${parsedCandidate.name}" saved! Share the onboarding & consent link.`
          : isEnrolled
          ? `Enrolled candidate "${parsedCandidate.name}" activated (Offline Signed)!`
          : `Candidate "${parsedCandidate.name}" saved to General Pool (Non-Enrolled)!`
      );
      // Reset upload pane
      setSelectedFile(null);
      setParsedCandidate(null);
      setUploadedResumeUrl('');
      setRawResumeText('');
      setAdditionalNotes('');
    } catch (err: any) {
      console.error('Error saving candidate:', err);
      messageBox.showError(`Failed to save candidate: ${err.message}`);
    } finally {
      setIsProcessing(false);
      setProcessStep('');
    }
  };

  // ─────────────────────────────────────────────────────────────────────────────
  // 2. Manual Candidate Form Submission
  // ─────────────────────────────────────────────────────────────────────────────
  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualForm.name.trim()) {
      messageBox.showError('Candidate Full Name is required.');
      return;
    }

    const cleanManualPhone = normalizeTenDigitMobile(manualForm.phone);
    if (cleanManualPhone && cleanManualPhone.length !== 10) {
      messageBox.showError('Phone Number must be exact 10 digits (e.g. 9511779317).');
      return;
    }
    const cleanManualWhatsapp = normalizeTenDigitMobile(manualForm.whatsappNo);
    if (cleanManualWhatsapp && cleanManualWhatsapp.length !== 10) {
      messageBox.showError('WhatsApp Number must be exact 10 digits.');
      return;
    }
    const isEnrolled = candidateCategory === 'enrolled';
    const manualEnrollNo = manualForm.enrollmentNumber.trim();
    if (isEnrolled && !manualEnrollNo) {
      messageBox.showError('Please enter Enrollment Number manually for an Enrolled Candidate.');
      return;
    }

    setIsManualSaving(true);
    try {
      let resumeUrl = '';
      let resumeText = manualForm.summary || manualForm.notes || '';
      let fileName = '';
      let fileSize = 0;
      let mimeType = '';

      if (manualFile) {
        const uploadResult = await ingestResumeFile(manualFile, {}, '', manualForm.notes);
        resumeUrl = uploadResult.resumeUrl;
        resumeText = uploadResult.resumeText || resumeText;
        fileName = manualFile.name;
        fileSize = manualFile.size;
        mimeType = manualFile.type;
      }

      let photoUrl = '';
      if (manualPhotoFile) {
        photoUrl = await uploadToCloudinary(manualPhotoFile, 'image').catch(() => '');
      }

      const skillsArray = manualForm.skills
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      const expYearsNum = parseFloat(manualForm.totalExperienceYears) || 0;
      const expMonthsNum = parseInt(manualForm.experienceMonths, 10) || 0;
      const combinedExp = expYearsNum + (expMonthsNum / 12);

      const profilePayload: ParsedResumeProfile = {
        name: manualForm.name.trim(),
        email: manualForm.email.trim(),
        phone: cleanManualPhone,
        whatsappNo: cleanManualWhatsapp,
        residentialAddress: manualForm.residentialAddress.trim(),
        reference1Name: manualForm.reference1Name.trim(),
        reference1Mobile: manualForm.reference1Mobile.trim(),
        reference2Name: manualForm.reference2Name.trim(),
        reference2Mobile: manualForm.reference2Mobile.trim(),
        hrName: manualForm.hrName.trim(),
        hrContactNo: normalizeTenDigitMobile(manualForm.hrContactNo),
        dob: manualForm.dob.trim(),
        dateOfBirth: manualForm.dob.trim(),
        gender: manualForm.gender,
        maritalStatus: manualForm.maritalStatus,
        currentCompanyName: manualForm.currentCompanyName.trim(),
        currentTitle: manualForm.currentTitle.trim(),
        totalExperienceYears: Number(combinedExp.toFixed(1)),
        experienceYears: expYearsNum,
        experienceMonths: expMonthsNum,
        location: manualForm.location.trim(),
        city: manualForm.location.trim(),
        state: manualForm.state.trim(),
        department: manualForm.department,
        departments: [manualForm.department],
        sector: manualForm.sector,
        sectors: [manualForm.sector],
        employmentType: manualForm.employmentType,
        skills: skillsArray,
        summary: manualForm.summary.trim(),
        highestEducation: manualForm.educationDegree.trim(),
        education: manualForm.educationDegree.trim()
          ? [
              {
                degree: manualForm.educationDegree.trim(),
                institution: manualForm.educationInstitution.trim(),
                year: manualForm.educationYear.trim()
              }
            ]
          : [],
        experience: [],
        certifications: [],
        languages: [],
        keywords: skillsArray,
        linkedinUrl: '',
        portfolioUrl: '',
        currentSalary: formatStructuredSalary(manualForm.currentSalaryAmount, manualForm.currentSalaryType, manualForm.currentSalaryPeriod) || manualForm.currentSalary.trim(),
        currentSalaryAmount: manualForm.currentSalaryAmount.trim(),
        currentSalaryType: manualForm.currentSalaryType,
        currentSalaryPeriod: manualForm.currentSalaryPeriod,
        currentSalaryMonthly: toMonthlySalary(manualForm.currentSalaryAmount, manualForm.currentSalaryPeriod),
        expectedSalary: formatStructuredSalary(manualForm.expectedSalaryAmount, manualForm.expectedSalaryType, manualForm.expectedSalaryPeriod) || manualForm.expectedSalary.trim(),
        expectedSalaryAmount: manualForm.expectedSalaryAmount.trim(),
        expectedSalaryType: manualForm.expectedSalaryType,
        expectedSalaryPeriod: manualForm.expectedSalaryPeriod,
        expectedSalaryMonthly: toMonthlySalary(manualForm.expectedSalaryAmount, manualForm.expectedSalaryPeriod),
        noticePeriod: manualForm.noticePeriod.trim(),
        otherCourses: manualForm.otherCourses.trim(),
        referenceGivenBy: manualForm.referenceGivenBy.trim(),
        registrationAmount: manualForm.registrationAmount.trim(),
        paymentMode: manualForm.paymentMode,
        enrollmentPlan: manualForm.enrollmentPlan,
        photoUrl,
        parsingMethod: 'deterministic',
        parserVersion: 1
      };

      const needsOnlineSign = isEnrolled && !offlineSigned;
      const enrollmentNumber = isEnrolled ? manualEnrollNo : '';
      const signatureToken = needsOnlineSign ? generateSignatureToken() : '';
      const savedCandidateId = await saveResumeDumpCandidate({
        recruiterUID: recruiterUid,
        teamId: (userProfile as any)?.teamId || undefined,
        createdBy: user ? {
          uid: user.uid,
          name: userProfile?.fullname || user.displayName || 'Recruiter',
          email: user.email || '',
          role: userProfile?.role || 'recruiter'
        } : undefined,
        profile: {
          ...profilePayload,
          recruiterSignature: userProfile?.recruiterSignature || '',
          ...(isEnrolled && offlineSigned ? { signedOffline: true } : {}),
        },
        resumeText,
        resumeUrl,
        fileName: fileName || 'manual_profile.txt',
        mimeType: mimeType || 'text/plain',
        fileSize: fileSize || 0,
        additionalText: manualForm.notes.trim(),
        source: 'resume_dump',
        enrollmentNumber,
        signatureToken,
        requireEnrollmentSignature: needsOnlineSign,
        candidateType: candidateCategory
      });

      try { sessionStorage.removeItem('srk_candidates_pool_cache_v1'); } catch {}
      setLastSavedCandidate({
        name: manualForm.name,
        email: manualForm.email,
        phone: manualForm.whatsappNo || manualForm.phone || '',
        id: typeof savedCandidateId === 'string' ? savedCandidateId : undefined,
        enrollmentNumber: isEnrolled ? enrollmentNumber : undefined,
        signatureLink: needsOnlineSign && signatureToken ? getEnrollmentSignatureLink(signatureToken) : undefined
      });

      messageBox.showSuccess(
        needsOnlineSign
          ? `Enrolled candidate "${manualForm.name}" registered successfully!`
          : isEnrolled
          ? `Enrolled candidate "${manualForm.name}" activated (Offline Signed)!`
          : `Candidate "${manualForm.name}" saved to General Pool (Non-Enrolled)!`
      );

      // Reset form
      setManualForm({
        enrollmentNumber: '',
        name: '',
        email: '',
        phone: '',
        whatsappNo: '',
        residentialAddress: '',
        reference1Name: '',
        reference1Mobile: '',
        reference2Name: '',
        reference2Mobile: '',
        hrName: '',
        hrContactNo: '',
        dob: '',
        gender: 'Male',
        maritalStatus: 'Unmarried',
        currentCompanyName: '',
        currentTitle: '',
        totalExperienceYears: '',
        experienceMonths: '0',
        location: '',
        state: 'Maharashtra',
        department: 'Production / Manufacturing',
        sector: 'Manufacturing / Engineering',
        employmentType: 'Full-time',
        skills: '',
        educationDegree: '',
        educationInstitution: '',
        educationYear: '',
        otherCourses: '',
        noticePeriod: 'Immediate',
        currentSalary: '',
        currentSalaryAmount: '',
        currentSalaryType: 'In-Hand',
        currentSalaryPeriod: 'Per Month',
        expectedSalary: '',
        expectedSalaryAmount: '',
        expectedSalaryType: 'In-Hand',
        expectedSalaryPeriod: 'Per Month',
        referenceGivenBy: '',
        registrationAmount: '',
        paymentMode: 'Cash',
        enrollmentPlan: '1 Year Enrollment',
        summary: '',
        notes: '',
        preferredScreeningLanguage: 'English'
      });
      setManualPhotoFile(null);
      setManualPhotoPreview('');
      setManualFile(null);
    } catch (err: any) {
      console.error('Manual candidate registration error:', err);
      messageBox.showError(`Registration failed: ${err.message || 'Unknown error'}`);
    } finally {
      setIsManualSaving(false);
    }
  };

  // ─────────────────────────────────────────────────────────────────────────────
  // 3. Bulk Upload Queue Handler
  // ─────────────────────────────────────────────────────────────────────────────
  const handleBulkFilesAdded = (files: FileList) => {
    const newItems: BulkFileItem[] = Array.from(files).map((f) => ({
      file: f,
      id: `${f.name}_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      status: 'pending'
    }));
    setBulkQueue((prev) => [...prev, ...newItems]);
  };

  const processBulkQueue = async () => {
    if (bulkQueue.length === 0 || isBulkProcessing) return;
    setIsBulkProcessing(true);

    let successCount = 0;
    const items = [...bulkQueue];

    for (let i = 0; i < items.length; i++) {
      if (items[i].status === 'done') continue;

      items[i].status = 'uploading';
      items[i].progressMsg = 'Uploading & parsing...';
      setBulkQueue([...items]);

      try {
        const result = await ingestResumeFile(items[i].file, {}, '', '');
        items[i].candidateName = result.profile.name || 'Candidate';
        items[i].status = 'saving';
        items[i].progressMsg = 'Saving to database...';
        setBulkQueue([...items]);

        await saveResumeDumpCandidate({
          recruiterUID: recruiterUid,
          teamId: (userProfile as any)?.teamId || undefined,
          createdBy: user ? {
            uid: user.uid,
            name: userProfile?.fullname || user.displayName || 'Recruiter',
            email: user.email || '',
            role: userProfile?.role || 'recruiter'
          } : undefined,
          profile: {
            ...result.profile,
            recruiterSignature: userProfile?.recruiterSignature || '',
          },
          resumeText: result.resumeText,
          resumeUrl: result.resumeUrl,
          fileName: items[i].file.name,
          mimeType: items[i].file.type,
          fileSize: items[i].file.size,
          source: 'resume_dump'
        });

        items[i].status = 'done';
        items[i].progressMsg = 'Successfully added!';
        successCount++;
        setBulkQueue([...items]);
      } catch (err: any) {
        items[i].status = 'error';
        items[i].error = err.message || 'Failed';
        setBulkQueue([...items]);
      }
    }

    setIsBulkProcessing(false);
    messageBox.showSuccess(`Batch processing completed! ${successCount} candidates ingested.`);
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#F8F9F5] text-[#111215] font-sans">
      {/* ── 1. Top Header Section ── */}
      <section className="shrink-0 bg-[#F8F9F5]">
        <div className="flex flex-col gap-4 px-4 pt-6 pb-2 sm:px-6 lg:px-8 xl:flex-row xl:items-end xl:justify-between">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-[#E4E7DC] bg-white px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-[#575A51]">
              <span className="h-2 w-2 rounded-full bg-[#D4F82C]" />
              <span>04 • Candidate Onboarding</span>
            </div>
            <h1 className="mt-2 text-2xl sm:text-3xl font-bold tracking-tight text-[#111215]">Add Candidate &amp; Resume</h1>
            <p className="mt-1 text-xs sm:text-sm text-[#575A51]">
              Register candidate profiles with standardized city, education, department, and experience selectors for automated job matching.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/recruiter/resume-dump"
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-full border border-[#E4E7DC] bg-white px-3.5 text-xs font-semibold text-[#111215] transition-colors hover:bg-[#F8F9F5] shadow-xs"
            >
              <FileText className="w-3.5 h-3.5 text-[#575A51]" />
              <span>All Candidates</span>
            </Link>

            <Link
              to="/recruiter/all-jobs"
              className="inline-flex h-9 items-center justify-center gap-2 rounded-full bg-[#111215] px-4 text-xs font-bold text-white transition-colors hover:bg-[#202227] shadow-xs"
            >
              <Briefcase className="w-3.5 h-3.5 text-[#D4F82C]" />
              <span>All Jobs</span>
            </Link>
          </div>
        </div>
      </section>

      {/* ── 2. Mode Selector Toolbar Strip ── */}
      <section className="shrink-0 px-4 pt-4 sm:px-6 lg:px-8">
        <div className="rounded-2xl border border-[#E4E7DC] bg-white p-2.5 sm:p-3 shadow-xs">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex rounded-full border border-[#E4E7DC] bg-[#F8F9F5] p-1">
                <button
                  type="button"
                  onClick={() => setActiveTab('upload')}
                  className={`inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-colors cursor-pointer ${
                    activeTab === 'upload'
                      ? 'bg-[#111215] text-white shadow-xs'
                      : 'text-[#575A51] hover:text-[#111215]'
                  }`}
                >
                  <UploadCloud className="w-3.5 h-3.5" />
                  <span>Upload Resume (Local Parse)</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('manual')}
                  className={`inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-colors cursor-pointer ${
                    activeTab === 'manual'
                      ? 'bg-[#111215] text-white shadow-xs'
                      : 'text-[#575A51] hover:text-[#111215]'
                  }`}
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Manual Candidate Entry</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('bulk')}
                  className={`inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-colors cursor-pointer ${
                    activeTab === 'bulk'
                      ? 'bg-[#111215] text-white shadow-xs'
                      : 'text-[#575A51] hover:text-[#111215]'
                  }`}
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>Bulk Upload ({bulkQueue.length})</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs text-[#575A51]">
              <div className="inline-flex items-center rounded-full bg-[#F8F9F5] p-1 border border-[#E4E7DC]">
                <button
                  type="button"
                  onClick={() => setCandidateCategory('enrolled')}
                  className={`inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-colors cursor-pointer ${
                    candidateCategory === 'enrolled'
                      ? 'bg-[#111215] text-white shadow-xs'
                      : 'text-[#575A51] hover:text-[#111215]'
                  }`}
                >
                  <span>Enrolled Candidate</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCandidateCategory('non_enrolled')}
                  className={`inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-colors cursor-pointer ${
                    candidateCategory === 'non_enrolled'
                      ? 'bg-[#111215] text-white shadow-xs'
                      : 'text-[#575A51] hover:text-[#111215]'
                  }`}
                >
                  <span>General Pool (Non-Enrolled)</span>
                </button>
              </div>
              {candidateCategory === 'enrolled' && (
                <button
                  type="button"
                  onClick={() => setOfflineSigned((prev) => !prev)}
                  className={`inline-flex h-9 items-center gap-2 rounded-full border px-3.5 text-xs font-semibold transition-colors cursor-pointer ${
                    offlineSigned
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                      : 'border-[#E4E7DC] bg-white text-[#575A51] hover:text-[#111215]'
                  }`}
                  title="Skip online consent signature & PDF storage when candidate already signed offline on paper"
                >
                  <CheckCircle2 className={`w-3.5 h-3.5 ${offlineSigned ? 'text-emerald-600' : 'text-[#73766C]'}`} />
                  <span>{offlineSigned ? 'Offline Signed (No Doc)' : 'Offline Sign'}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* ── 3. Main Body Workspace ── */}
      <main className="flex-1 p-4 sm:p-6 lg:p-8 space-y-6">
        {/* Success Banner */}
        {lastSavedCandidate && (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 text-emerald-800 space-y-3 animate-in fade-in shadow-xs">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                <div className="text-xs sm:text-sm">
                  <strong className="text-[#111215] font-bold">{lastSavedCandidate.name}</strong>{' '}
                  {lastSavedCandidate.signatureLink
                    ? 'saved — pending candidate consent signature.'
                    : lastSavedCandidate.enrollmentNumber
                    ? 'saved & activated (Offline Signed — no online document needed).'
                    : 'saved to General Pool (Non-Enrolled).'}
                  {lastSavedCandidate.email && (
                    <span className="text-[#575A51] ml-1.5 text-xs">({lastSavedCandidate.email})</span>
                  )}
                  {lastSavedCandidate.enrollmentNumber && (
                    <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-[#111215] text-[#D4F82C] px-2.5 py-0.5 text-[11px] font-mono font-bold">
                      ID: {lastSavedCandidate.enrollmentNumber}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-3 shrink-0">
                <Link
                  to="/recruiter/resume-dump"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:text-emerald-900 underline underline-offset-4"
                >
                  <span>Open in Resume Dump</span>
                  <ArrowRight className="w-3 h-3" />
                </Link>
                <button
                  type="button"
                  onClick={() => setLastSavedCandidate(null)}
                  className="text-emerald-600 hover:text-emerald-800 p-1 rounded-full hover:bg-emerald-100 transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {lastSavedCandidate.signatureLink && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-white p-3">
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#73766C]">
                    Unique Candidate Signature Link (Required before Login)
                  </p>
                  <p className="text-xs font-mono text-[#111215] truncate mt-0.5">
                    {lastSavedCandidate.signatureLink}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      const rawPhone = String(lastSavedCandidate.phone || '').replace(/\D/g, '');
                      const waPhone = rawPhone.length === 10 ? `91${rawPhone}` : rawPhone;
                      const msg = buildCandidateOnboardMessage({
                        name: lastSavedCandidate.name,
                        email: lastSavedCandidate.email,
                        phone: lastSavedCandidate.phone,
                        enrollmentNumber: lastSavedCandidate.enrollmentNumber,
                        signatureLink: lastSavedCandidate.signatureLink,
                        contactEmail: getRecruiterDisplayEmail(userProfile, user?.email),
                      });
                      const url = waPhone
                        ? `https://web.whatsapp.com/send?phone=${waPhone}&text=${encodeURIComponent(msg)}`
                        : `https://wa.me/?text=${encodeURIComponent(msg)}`;
                      window.open(url, '_blank');
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>Send Onboard (WhatsApp)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const msg = buildCandidateOnboardMessage({
                        name: lastSavedCandidate.name,
                        email: lastSavedCandidate.email,
                        phone: lastSavedCandidate.phone,
                        enrollmentNumber: lastSavedCandidate.enrollmentNumber,
                        signatureLink: lastSavedCandidate.signatureLink,
                        contactEmail: getRecruiterDisplayEmail(userProfile, user?.email),
                      });
                      navigator.clipboard.writeText(msg);
                      setCopiedSignatureLink(true);
                      setTimeout(() => setCopiedSignatureLink(false), 2000);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#111215] text-white px-3 py-1.5 text-xs font-bold hover:bg-[#202227] transition-colors cursor-pointer"
                  >
                    {copiedSignatureLink ? <Check className="w-3.5 h-3.5 text-[#D4F82C]" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedSignatureLink ? 'Copied!' : 'Copy Onboard Msg'}</span>
                  </button>
                  <a
                    href={lastSavedCandidate.signatureLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg border border-[#E4E7DC] bg-[#F8F9F5] text-[#111215] px-3 py-1.5 text-xs font-bold hover:bg-[#E4E7DC]/60 transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Open</span>
                  </a>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ─────────────────────────────────────────────────────────────────── */}
        {/* TAB 1: Smart Resume Upload & Parsing                                */}
        {/* ─────────────────────────────────────────────────────────────────── */}
        {activeTab === 'upload' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Upload Zone */}
            <div className="lg:col-span-5 min-w-0 space-y-4">
              <div className="rounded-3xl border border-[#E4E7DC] bg-white p-5 sm:p-6 shadow-xs overflow-hidden">
                <div className="flex items-center justify-between mb-3">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F8F9F5] border border-[#E4E7DC] px-2.5 py-0.5 text-[11px] font-semibold text-[#575A51]">
                    Single Document
                  </span>
                  <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-mono text-xs border border-emerald-200 bg-emerald-50 text-emerald-700">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                    Local Parser
                  </span>
                </div>

                <h2 className="text-base font-bold text-[#111215] mt-1">
                  Upload Resume Document
                </h2>
                <p className="text-xs text-[#575A51] mt-1 mb-4 leading-relaxed">
                  Supports PDF, DOCX, DOC, or TXT. Details are extracted locally (no AI API) and uploaded to secure Cloudinary storage.
                </p>

                {/* Drop Area */}
                <div
                  onClick={() => fileInputRef.current?.click()}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
                      handleSingleFileSelect(e.dataTransfer.files[0]);
                    }
                  }}
                  className={`border-2 border-dashed rounded-2xl p-8 text-center cursor-pointer transition-all ${
                    isProcessing
                      ? 'border-blue-400 bg-blue-50/50 cursor-wait'
                      : 'border-[#E4E7DC] hover:border-[#111215] bg-[#F8F9F5]/60 hover:bg-[#F8F9F5]'
                  }`}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,.docx,.doc,.txt"
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files && e.target.files[0]) {
                        handleSingleFileSelect(e.target.files[0]);
                      }
                    }}
                  />

                  {isProcessing ? (
                    <div className="flex flex-col items-center justify-center py-5 space-y-3">
                      <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
                      <p className="text-xs font-semibold text-blue-600">{processStep}</p>
                    </div>
                  ) : selectedFile ? (
                    <div className="flex flex-col items-center justify-center py-2 space-y-2">
                      <FileText className="w-10 h-10 text-blue-600" />
                      <p className="text-sm font-bold text-[#111215] truncate max-w-[260px]">
                        {selectedFile.name}
                      </p>
                      <p className="text-xs text-[#73766C]">
                        {(selectedFile.size / 1024).toFixed(1)} KB &bull; Click to replace file
                      </p>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center justify-center py-4 space-y-2">
                      <div className="w-12 h-12 rounded-2xl bg-white border border-[#E4E7DC] shadow-2xs flex items-center justify-center text-[#111215] mb-1">
                        <UploadCloud className="w-6 h-6 text-[#575A51]" />
                      </div>
                      <p className="text-sm font-semibold text-[#111215]">Click or drag resume here</p>
                      <p className="text-xs text-[#73766C]">PDF, DOCX, DOC, or TXT (Max 15MB)</p>
                    </div>
                  )}
                </div>

                {/* Quick Fill / Smart Paste Box (auto-fills fields, does NOT save as Recruiter Remarks) */}
                <div className="mt-4">
                  <QuickFieldNotesHelper
                    label="Quick Fill / Paste Candidate Details"
                    notesValue={uploadQuickFillText}
                    onNotesChange={setUploadQuickFillText}
                    onApplyParsed={(parsed) => {
                      setParsedCandidate((prev) => {
                        const base: ParsedResumeProfile = prev || {
                          name: '',
                          email: '',
                          phone: '',
                          location: '',
                          currentTitle: '',
                          summary: '',
                          totalExperienceYears: 0,
                          skills: [],
                          experience: [],
                          education: [],
                          certifications: [],
                          languages: [],
                          keywords: [],
                          linkedinUrl: '',
                          portfolioUrl: '',
                          parsingMethod: 'deterministic',
                          parserVersion: 1,
                        };
                        const nextSkills = parsed.skills
                          ? Array.from(new Set([...(base.skills || []), ...parsed.skills.split(',').map((s) => s.trim()).filter(Boolean)]))
                          : base.skills;
                        const yrs = parsed.totalExperienceYears ? parseFloat(parsed.totalExperienceYears) || 0 : base.totalExperienceYears;
                        const mos = parsed.experienceMonths ? (parseFloat(parsed.experienceMonths) || 0) / 12 : 0;
                        return {
                          ...base,
                          ...(parsed.name ? { name: parsed.name } : {}),
                          ...(parsed.email ? { email: parsed.email } : {}),
                          ...(parsed.phone ? { phone: parsed.phone } : {}),
                          ...(parsed.whatsappNo ? { whatsappNo: parsed.whatsappNo } : {}),
                          ...(parsed.location ? { location: parsed.location } : {}),
                          ...(parsed.state ? { state: parsed.state } : {}),
                          ...(parsed.residentialAddress ? { residentialAddress: parsed.residentialAddress } : {}),
                          ...(parsed.currentTitle ? { currentTitle: parsed.currentTitle } : {}),
                          ...(parsed.currentCompanyName ? { currentCompanyName: parsed.currentCompanyName } : {}),
                          ...(parsed.totalExperienceYears ? { totalExperienceYears: Number((yrs + mos).toFixed(1)) } : {}),
                          ...(parsed.educationDegree
                            ? {
                                highestEducation: parsed.educationDegree,
                                education: [{ degree: parsed.educationDegree, institution: base.education?.[0]?.institution || '', year: base.education?.[0]?.year || '' }],
                              }
                            : {}),
                          ...(parsed.reference1Name ? { reference1Name: parsed.reference1Name } : {}),
                          ...(parsed.reference1Mobile ? { reference1Mobile: parsed.reference1Mobile } : {}),
                          ...(parsed.reference2Name ? { reference2Name: parsed.reference2Name } : {}),
                          ...(parsed.reference2Mobile ? { reference2Mobile: parsed.reference2Mobile } : {}),
                          ...(parsed.hrName ? { hrName: parsed.hrName } : {}),
                          ...(parsed.hrContactNo ? { hrContactNo: parsed.hrContactNo } : {}),
                          ...(parsed.referenceGivenBy ? { referenceGivenBy: parsed.referenceGivenBy } : {}),
                          ...(parsed.currentSalary ? { currentSalary: parsed.currentSalary } : {}),
                          ...(parsed.currentSalaryAmount ? { currentSalaryAmount: parsed.currentSalaryAmount } : {}),
                          ...(parsed.currentSalaryType ? { currentSalaryType: parsed.currentSalaryType } : {}),
                          ...(parsed.currentSalaryPeriod ? { currentSalaryPeriod: parsed.currentSalaryPeriod } : {}),
                          ...(parsed.expectedSalary ? { expectedSalary: parsed.expectedSalary } : {}),
                          ...(parsed.expectedSalaryAmount ? { expectedSalaryAmount: parsed.expectedSalaryAmount } : {}),
                          ...(parsed.expectedSalaryType ? { expectedSalaryType: parsed.expectedSalaryType } : {}),
                          ...(parsed.expectedSalaryPeriod ? { expectedSalaryPeriod: parsed.expectedSalaryPeriod } : {}),
                          ...(parsed.noticePeriod ? { noticePeriod: parsed.noticePeriod } : {}),
                          ...(parsed.dob ? { dob: parsed.dob, dateOfBirth: parsed.dob } : {}),
                          ...(parsed.gender ? { gender: parsed.gender } : {}),
                          ...(parsed.maritalStatus ? { maritalStatus: parsed.maritalStatus } : {}),
                          ...(parsed.registrationAmount ? { registrationAmount: parsed.registrationAmount } : {}),
                          ...(parsed.paymentMode ? { paymentMode: parsed.paymentMode } : {}),
                          ...(parsed.enrollmentNumber ? { enrollmentNumber: parsed.enrollmentNumber } : {}),
                          skills: nextSkills,
                        };
                      });
                    }}
                    onApplyField={(key, val) => {
                      setParsedCandidate((prev) => {
                        const base: ParsedResumeProfile = prev || {
                          name: '',
                          email: '',
                          phone: '',
                          location: '',
                          currentTitle: '',
                          summary: '',
                          totalExperienceYears: 0,
                          skills: [],
                          experience: [],
                          education: [],
                          certifications: [],
                          languages: [],
                          keywords: [],
                          linkedinUrl: '',
                          portfolioUrl: '',
                          parsingMethod: 'deterministic',
                          parserVersion: 1,
                        };
                        if (key === 'skills') {
                          const newSkills = val.split(',').map((s) => s.trim()).filter(Boolean);
                          return { ...base, skills: Array.from(new Set([...(base.skills || []), ...newSkills])) };
                        }
                        if (key === 'totalExperienceYears') {
                          return { ...base, totalExperienceYears: parseFloat(val) || 0 };
                        }
                        if (key === 'highestEducation') {
                          return {
                            ...base,
                            highestEducation: val,
                            education: [{ degree: val, institution: base.education?.[0]?.institution || '', year: base.education?.[0]?.year || '' }],
                          };
                        }
                        if (key === 'dob') {
                          const isoDob = normalizeDobToIso(val);
                          return { ...base, dob: isoDob, dateOfBirth: isoDob };
                        }
                        if (key === 'gender') {
                          const g = normalizeGenderValue(val);
                          return g ? { ...base, gender: g } : base;
                        }
                        if (key === 'maritalStatus') {
                          const m = normalizeMaritalStatusValue(val);
                          return m ? { ...base, maritalStatus: m } : base;
                        }
                        return { ...base, [key]: val };
                      });
                    }}
                    placeholder="E.g., Referred by John, immediate joiner, or use Quick Fill above..."
                  />
                </div>
              </div>
            </div>

            {/* Extracted Profile Review Panel */}
            <div className="lg:col-span-7 min-w-0">
              <div className="rounded-3xl border border-[#E4E7DC] bg-white p-5 sm:p-6 shadow-xs h-full flex flex-col justify-between overflow-hidden">
                <div>
                  <div className="flex items-center justify-between pb-3.5 mb-4 border-b border-[#E4E7DC]">
                    <div className="flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-amber-500" />
                      <h2 className="text-base font-bold text-[#111215]">
                        Extracted Candidate Profile
                      </h2>
                    </div>
                    {parsedCandidate && (
                      <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-mono text-xs border border-emerald-200 bg-emerald-50 text-emerald-700">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                        Ready to Save
                      </span>
                    )}
                  </div>

                  {!parsedCandidate ? (
                    <div className="py-20 text-center text-[#73766C]">
                      <div className="w-14 h-14 mx-auto mb-3 rounded-2xl bg-[#F8F9F5] border border-[#E4E7DC] flex items-center justify-center text-[#575A51]">
                        <FileText className="w-7 h-7" />
                      </div>
                      <p className="text-sm font-semibold text-[#111215]">
                        Upload a resume to automatically extract candidate details
                      </p>
                      <p className="text-xs mt-1 text-[#73766C] max-w-sm mx-auto">
                        AI will automatically extract candidate name, contact info, location, education, and technical skills from the uploaded resume.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {/* Enrollment Number & Name */}
                      <div className={`grid grid-cols-1 ${candidateCategory === 'enrolled' ? 'sm:grid-cols-3' : ''} gap-3.5`}>
                        {candidateCategory === 'enrolled' && (
                          <div>
                            <label className="text-[10px] uppercase font-bold tracking-wider text-[#73766C] block mb-1">
                              Enrollment No. * (Manual)
                            </label>
                            <input
                              type="text"
                              value={parsedCandidate.enrollmentNumber || ''}
                              onChange={(e) => setParsedCandidate({ ...parsedCandidate, enrollmentNumber: e.target.value })}
                              placeholder="Enter Enrollment No."
                              className="h-9 w-full rounded-xl border border-[#E4E7DC] bg-[#F8F9F5] px-3 text-xs font-mono font-bold text-[#111215] placeholder-[#73766C] focus:border-[#111215] focus:bg-white outline-none"
                            />
                          </div>
                        )}
                        <div className={candidateCategory === 'enrolled' ? 'sm:col-span-2' : ''}>
                          <label className="text-[10px] uppercase font-bold tracking-wider text-[#73766C] block mb-1">
                            Full Name *
                          </label>
                          <input
                            type="text"
                            value={parsedCandidate.name || ''}
                            onChange={(e) => setParsedCandidate({ ...parsedCandidate, name: e.target.value })}
                            className="h-9 w-full rounded-xl border border-[#E4E7DC] bg-[#F8F9F5] px-3 text-xs text-[#111215] placeholder-[#73766C] focus:border-[#111215] focus:bg-white outline-none"
                          />
                        </div>
                      </div>

                      {/* Email & Phone */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        <div>
                          <label className="text-[10px] uppercase font-bold tracking-wider text-[#73766C] block mb-1">
                            Email Address
                          </label>
                          <input
                            type="email"
                            value={parsedCandidate.email || ''}
                            onChange={(e) => setParsedCandidate({ ...parsedCandidate, email: e.target.value })}
                            className="h-9 w-full rounded-xl border border-[#E4E7DC] bg-[#F8F9F5] px-3 text-xs text-[#111215] placeholder-[#73766C] focus:border-[#111215] focus:bg-white outline-none"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] uppercase font-bold tracking-wider text-[#73766C] block mb-1">
                            Mobile Number (10 Digits)
                          </label>
                          <div className="flex items-center h-9 rounded-xl border border-[#E4E7DC] bg-[#F8F9F5] focus-within:border-[#111215] focus-within:bg-white overflow-hidden">
                            <span className="px-2.5 text-xs font-mono font-bold text-[#575A51] border-r border-[#E4E7DC] bg-white/60 h-full flex items-center">+91</span>
                            <input
                              type="tel"
                              maxLength={10}
                              placeholder="10-digit mobile"
                              value={parsedCandidate.phone || ''}
                              onChange={(e) => setParsedCandidate({ ...parsedCandidate, phone: normalizeTenDigitMobile(e.target.value) })}
                              className="h-full w-full bg-transparent px-3 text-xs font-mono text-[#111215] placeholder-[#73766C] outline-none"
                            />
                          </div>
                        </div>
                      </div>

                      {/* Gender & Total Experience (Manual Input) */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        <div>
                          <label className="text-[10px] uppercase font-bold tracking-wider text-[#73766C] block mb-1 flex items-center justify-between">
                            <span>Gender (for Requirement Matching)</span>
                            <span className="text-[10px] text-amber-600 font-semibold lowercase tracking-normal">manual input</span>
                          </label>
                          <select
                            value={parsedCandidate.gender || 'Any'}
                            onChange={(e) => setParsedCandidate({ ...parsedCandidate, gender: e.target.value })}
                            className="h-9 w-full rounded-xl border border-[#E4E7DC] bg-[#F8F9F5] px-3 text-xs text-[#111215] outline-none focus:border-[#111215] focus:bg-white cursor-pointer font-medium"
                          >
                            {GENDER_OPTIONS.map((g) => (
                              <option key={g} value={g}>
                                {g}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="text-[10px] uppercase font-bold tracking-wider text-[#73766C] block mb-1 flex items-center justify-between">
                            <span>Total Experience (Years)</span>
                            <span className="text-[10px] text-amber-600 font-semibold lowercase tracking-normal">manual input</span>
                          </label>
                          <input
                            type="number"
                            step="0.5"
                            min="0"
                            value={
                              parsedCandidate.totalExperienceYears !== undefined &&
                              parsedCandidate.totalExperienceYears !== null &&
                              parsedCandidate.totalExperienceYears !== ('' as any)
                                ? parsedCandidate.totalExperienceYears
                                : ''
                            }
                            onChange={(e) =>
                              setParsedCandidate({
                                ...parsedCandidate,
                                totalExperienceYears: e.target.value === '' ? ('' as any) : parseFloat(e.target.value) || 0
                              })
                            }
                            placeholder="Enter total experience (e.g. 2.5)"
                            className="h-9 w-full rounded-xl border border-[#E4E7DC] bg-[#F8F9F5] px-3 text-xs text-[#111215] placeholder-[#73766C] focus:border-[#111215] focus:bg-white outline-none"
                          />
                        </div>
                      </div>

                      {/* Location (LocationCityInput - Manual Selection) */}
                      <div>
                        <label className="text-[10px] uppercase font-bold tracking-wider text-[#73766C] block mb-1 flex items-center justify-between">
                          <span>City / Location (Matches Strict Location)</span>
                          <span className="text-[10px] text-amber-600 font-semibold lowercase tracking-normal">manual input</span>
                        </label>
                        <LocationCityInput
                          value={parsedCandidate.location || parsedCandidate.city || ''}
                          onChange={(val) =>
                            setParsedCandidate({
                              ...parsedCandidate,
                              location: val,
                              city: val
                            })
                          }
                          placeholder="Search and select candidate city (e.g. Nashik, Pune, Mumbai...)"
                          className="h-9 w-full rounded-xl border border-[#E4E7DC] bg-[#F8F9F5] px-3 text-xs text-[#111215] placeholder-[#73766C] focus:border-[#111215] focus:bg-white outline-none"
                        />
                      </div>

                      {/* Highest Education Degree (EducationInput - manual input) */}
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-[10px] uppercase font-bold tracking-wider text-[#73766C]">
                            Highest Education (Matches Job Degree)
                          </label>
                          <span className="text-[10px] text-[#C85A00] font-semibold">manual input</span>
                        </div>
                        <EducationInput
                          value={parsedCandidate.highestEducation || ''}
                          onChange={(val) =>
                            setParsedCandidate({
                              ...parsedCandidate,
                              highestEducation: val,
                              education: val
                                ? [
                                    {
                                      degree: val,
                                      institution: parsedCandidate.education?.[0]?.institution || '',
                                      year: parsedCandidate.education?.[0]?.year || ''
                                    }
                                  ]
                                : []
                            })
                          }
                          className="w-full"
                          selectClassName="h-9 w-full rounded-xl border border-[#E4E7DC] bg-[#F8F9F5] px-3 text-xs text-[#111215] outline-none focus:border-[#111215] focus:bg-white cursor-pointer font-medium"
                        />
                      </div>

                      {/* Skills */}
                      <div>
                        <label className="text-[10px] uppercase font-bold tracking-wider text-[#73766C] block mb-1">
                          Key Skills (Comma separated)
                        </label>
                        <input
                          type="text"
                          value={(parsedCandidate.skills || []).join(', ')}
                          onChange={(e) =>
                            setParsedCandidate({
                              ...parsedCandidate,
                              skills: e.target.value
                                .split(',')
                                .map((s) => s.trim())
                                .filter(Boolean)
                            })
                          }
                          className="h-9 w-full rounded-xl border border-[#E4E7DC] bg-[#F8F9F5] px-3 text-xs text-[#111215] placeholder-[#73766C] focus:border-[#111215] focus:bg-white outline-none"
                        />
                      </div>

                      {/* Summary */}
                      <div>
                        <label className="text-[10px] uppercase font-bold tracking-wider text-[#73766C] block mb-1">
                          Summary / Highlights
                        </label>
                        <textarea
                          rows={3}
                          value={parsedCandidate.summary || ''}
                          onChange={(e) => setParsedCandidate({ ...parsedCandidate, summary: e.target.value })}
                          className="w-full rounded-xl border border-[#E4E7DC] bg-[#F8F9F5] p-3 text-xs text-[#111215] placeholder-[#73766C] focus:border-[#111215] focus:bg-white outline-none"
                        />
                      </div>

                      {/* SRK Enrollment Form Extra Fields (Resume Upload - flattened inline) */}
                      <div className="pt-3 border-t border-[#E4E7DC] space-y-3 overflow-hidden">
                        <p className="text-[10px] uppercase font-bold tracking-wider text-[#575A51]">
                          SRK Enrollment Form Details
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 [&>div]:min-w-0">
                          <div>
                            <label className="text-[10px] uppercase font-bold text-[#73766C] block mb-1">WhatsApp No. (10 Digits)</label>
                            <div className="flex items-center h-8.5 rounded-xl border border-[#E4E7DC] bg-white focus-within:border-[#111215] overflow-hidden">
                              <span className="px-2 text-[11px] font-mono font-bold text-[#575A51] border-r border-[#E4E7DC] bg-[#F8F9F5] h-full flex items-center">+91</span>
                              <input
                                type="tel"
                                maxLength={10}
                                placeholder="10-digit WhatsApp"
                                value={parsedCandidate.whatsappNo || ''}
                                onChange={(e) => setParsedCandidate({ ...parsedCandidate, whatsappNo: normalizeTenDigitMobile(e.target.value) })}
                                className="h-full w-full bg-transparent px-2.5 text-xs font-mono text-[#111215] outline-none"
                              />
                            </div>
                          </div>
                          <div>
                            <label className="text-[10px] uppercase font-bold text-[#73766C] block mb-1">Date of Birth</label>
                            <input
                              type="date"
                              value={parsedCandidate.dob || ''}
                              onChange={(e) => setParsedCandidate({ ...parsedCandidate, dob: e.target.value, dateOfBirth: e.target.value })}
                              className="h-8.5 w-full rounded-xl border border-[#E4E7DC] bg-white px-2.5 text-xs text-[#111215] outline-none focus:border-[#111215]"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] uppercase font-bold text-[#73766C] block mb-1">Marital Status</label>
                            <select
                              value={parsedCandidate.maritalStatus || 'Unmarried'}
                              onChange={(e) => setParsedCandidate({ ...parsedCandidate, maritalStatus: e.target.value })}
                              className="h-8.5 w-full rounded-xl border border-[#E4E7DC] bg-white px-2.5 text-xs text-[#111215] outline-none focus:border-[#111215]"
                            >
                              <option value="Unmarried">Unmarried</option>
                              <option value="Married">Married</option>
                            </select>
                          </div>
                          <div className="sm:col-span-2 lg:col-span-3">
                            <label className="text-[10px] uppercase font-bold text-[#73766C] block mb-1">Residential Address</label>
                            <input
                              type="text"
                              placeholder="Full residential address"
                              value={parsedCandidate.residentialAddress || ''}
                              onChange={(e) => setParsedCandidate({ ...parsedCandidate, residentialAddress: e.target.value })}
                              className="h-8.5 w-full rounded-xl border border-[#E4E7DC] bg-white px-2.5 text-xs text-[#111215] outline-none focus:border-[#111215]"
                            />
                          </div>
                          <div className="sm:col-span-2 lg:col-span-3 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            <div className="p-2.5 rounded-xl border border-[#E4E7DC] bg-white space-y-1.5">
                              <label className="text-[10px] uppercase font-bold text-[#73766C] block">Current Salary</label>
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="number"
                                  min="0"
                                  placeholder="Amount (₹)"
                                  value={parsedCandidate.currentSalaryAmount || ''}
                                  onChange={(e) => setParsedCandidate({ ...parsedCandidate, currentSalaryAmount: e.target.value })}
                                  className="h-8 w-full rounded-lg border border-[#E4E7DC] bg-[#F8F9F5] px-2 text-xs text-[#111215] outline-none focus:border-[#111215]"
                                />
                                <select
                                  value={parsedCandidate.currentSalaryType || 'In-Hand'}
                                  onChange={(e) => setParsedCandidate({ ...parsedCandidate, currentSalaryType: e.target.value as any })}
                                  className="h-8 rounded-lg border border-[#E4E7DC] bg-[#F8F9F5] px-2 text-[11px] font-semibold text-[#111215] outline-none"
                                >
                                  <option value="In-Hand">In-Hand</option>
                                  <option value="CTC">CTC</option>
                                </select>
                                <select
                                  value={parsedCandidate.currentSalaryPeriod || 'Per Month'}
                                  onChange={(e) => setParsedCandidate({ ...parsedCandidate, currentSalaryPeriod: e.target.value as any })}
                                  className="h-8 rounded-lg border border-[#E4E7DC] bg-[#F8F9F5] px-2 text-[11px] font-semibold text-[#111215] outline-none"
                                >
                                  <option value="Per Month">/ Month</option>
                                  <option value="Per Year">/ Year</option>
                                </select>
                              </div>
                            </div>
                            <div className="p-2.5 rounded-xl border border-[#E4E7DC] bg-white space-y-1.5">
                              <label className="text-[10px] uppercase font-bold text-[#73766C] block">Expected Salary</label>
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="number"
                                  min="0"
                                  placeholder="Amount (₹)"
                                  value={parsedCandidate.expectedSalaryAmount || ''}
                                  onChange={(e) => setParsedCandidate({ ...parsedCandidate, expectedSalaryAmount: e.target.value })}
                                  className="h-8 w-full rounded-lg border border-[#E4E7DC] bg-[#F8F9F5] px-2 text-xs text-[#111215] outline-none focus:border-[#111215]"
                                />
                                <select
                                  value={parsedCandidate.expectedSalaryType || 'In-Hand'}
                                  onChange={(e) => setParsedCandidate({ ...parsedCandidate, expectedSalaryType: e.target.value as any })}
                                  className="h-8 rounded-lg border border-[#E4E7DC] bg-[#F8F9F5] px-2 text-[11px] font-semibold text-[#111215] outline-none"
                                >
                                  <option value="In-Hand">In-Hand</option>
                                  <option value="CTC">CTC</option>
                                </select>
                                <select
                                  value={parsedCandidate.expectedSalaryPeriod || 'Per Month'}
                                  onChange={(e) => setParsedCandidate({ ...parsedCandidate, expectedSalaryPeriod: e.target.value as any })}
                                  className="h-8 rounded-lg border border-[#E4E7DC] bg-[#F8F9F5] px-2 text-[11px] font-semibold text-[#111215] outline-none"
                                >
                                  <option value="Per Month">/ Month</option>
                                  <option value="Per Year">/ Year</option>
                                </select>
                              </div>
                            </div>
                          </div>
                          <div>
                            <label className="text-[10px] uppercase font-bold text-[#73766C] block mb-1">Current Company</label>
                            <input
                              type="text"
                              placeholder="Current employer"
                              value={parsedCandidate.currentCompanyName || ''}
                              onChange={(e) => setParsedCandidate({ ...parsedCandidate, currentCompanyName: e.target.value })}
                              className="h-8.5 w-full rounded-xl border border-[#E4E7DC] bg-white px-2.5 text-xs text-[#111215] outline-none focus:border-[#111215]"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] uppercase font-bold text-[#73766C] block mb-1">Other Courses</label>
                            <input
                              type="text"
                              placeholder="Additional courses / certifications"
                              value={parsedCandidate.otherCourses || ''}
                              onChange={(e) => setParsedCandidate({ ...parsedCandidate, otherCourses: e.target.value })}
                              className="h-8.5 w-full rounded-xl border border-[#E4E7DC] bg-white px-2.5 text-xs text-[#111215] outline-none focus:border-[#111215]"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] uppercase font-bold text-[#73766C] block mb-1">Reference Given By</label>
                            <input
                              type="text"
                              placeholder="Referred by"
                              value={parsedCandidate.referenceGivenBy || ''}
                              onChange={(e) => setParsedCandidate({ ...parsedCandidate, referenceGivenBy: e.target.value })}
                              className="h-8.5 w-full rounded-xl border border-[#E4E7DC] bg-white px-2.5 text-xs text-[#111215] outline-none focus:border-[#111215]"
                            />
                          </div>
                          {candidateCategory === 'enrolled' && (
                            <>
                              <div>
                                <label className="text-[10px] uppercase font-bold text-[#73766C] block mb-1">Enrollment Plan</label>
                                <select
                                  value={(parsedCandidate as any).enrollmentPlan || '1 Year Enrollment'}
                                  onChange={(e) => setParsedCandidate({ ...parsedCandidate, enrollmentPlan: e.target.value } as any)}
                                  className="h-8.5 w-full rounded-xl border border-[#E4E7DC] bg-white px-2.5 text-xs font-semibold text-[#111215] outline-none focus:border-[#111215]"
                                >
                                  <option value="1 Year Enrollment">1 Year Enrollment</option>
                                  <option value="Lifetime Enrollment">Lifetime Enrollment</option>
                                </select>
                              </div>
                              <div>
                                <label className="text-[10px] uppercase font-bold text-[#73766C] block mb-1">Enrollment Amount (₹)</label>
                                <input
                                  type="text"
                                  placeholder="E.g. 500"
                                  value={parsedCandidate.registrationAmount || ''}
                                  onChange={(e) => setParsedCandidate({ ...parsedCandidate, registrationAmount: e.target.value })}
                                  className="h-8.5 w-full rounded-xl border border-[#E4E7DC] bg-white px-2.5 text-xs text-[#111215] outline-none focus:border-[#111215]"
                                />
                              </div>
                              <div>
                                <label className="text-[10px] uppercase font-bold text-[#73766C] block mb-1">Mode of Payment</label>
                                <select
                                  value={parsedCandidate.paymentMode || 'Cash'}
                                  onChange={(e) => setParsedCandidate({ ...parsedCandidate, paymentMode: e.target.value })}
                                  className="h-8.5 w-full rounded-xl border border-[#E4E7DC] bg-white px-2.5 text-xs text-[#111215] outline-none focus:border-[#111215]"
                                >
                                  <option value="Cash">Cash</option>
                                  <option value="UPI / GPay / PhonePe">UPI / GPay / PhonePe</option>
                                  <option value="Bank Transfer / NEFT">Bank Transfer / NEFT</option>
                                  <option value="Card">Card</option>
                                  <option value="Free / Waived">Free / Waived</option>
                                </select>
                              </div>
                            </>
                          )}
                          <div>
                            <label className="text-[10px] uppercase font-bold text-[#73766C] block mb-1">Emergency Contact 1 Name</label>
                            <input
                              type="text"
                              placeholder="Emergency contact 1 name"
                              value={parsedCandidate.reference1Name || ''}
                              onChange={(e) => setParsedCandidate({ ...parsedCandidate, reference1Name: e.target.value })}
                              className="h-8.5 w-full rounded-xl border border-[#E4E7DC] bg-white px-2.5 text-xs text-[#111215] outline-none focus:border-[#111215]"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] uppercase font-bold text-[#73766C] block mb-1">Emergency Contact 1 Mobile</label>
                            <input
                              type="tel"
                              placeholder="Emergency contact 1 phone"
                              value={parsedCandidate.reference1Mobile || ''}
                              onChange={(e) => setParsedCandidate({ ...parsedCandidate, reference1Mobile: e.target.value })}
                              className="h-8.5 w-full rounded-xl border border-[#E4E7DC] bg-white px-2.5 text-xs text-[#111215] outline-none focus:border-[#111215]"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] uppercase font-bold text-[#73766C] block mb-1">Emergency Contact 2 Name</label>
                            <input
                              type="text"
                              placeholder="Emergency contact 2 name"
                              value={parsedCandidate.reference2Name || ''}
                              onChange={(e) => setParsedCandidate({ ...parsedCandidate, reference2Name: e.target.value })}
                              className="h-8.5 w-full rounded-xl border border-[#E4E7DC] bg-white px-2.5 text-xs text-[#111215] outline-none focus:border-[#111215]"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] uppercase font-bold text-[#73766C] block mb-1">Emergency Contact 2 Mobile</label>
                            <input
                              type="tel"
                              placeholder="Emergency contact 2 phone"
                              value={parsedCandidate.reference2Mobile || ''}
                              onChange={(e) => setParsedCandidate({ ...parsedCandidate, reference2Mobile: e.target.value })}
                              className="h-8.5 w-full rounded-xl border border-[#E4E7DC] bg-white px-2.5 text-xs text-[#111215] outline-none focus:border-[#111215]"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] uppercase font-bold text-[#73766C] block mb-1">HR Name</label>
                            <input
                              type="text"
                              placeholder="HR name"
                              value={parsedCandidate.hrName || ''}
                              onChange={(e) => setParsedCandidate({ ...parsedCandidate, hrName: e.target.value })}
                              className="h-8.5 w-full rounded-xl border border-[#E4E7DC] bg-white px-2.5 text-xs text-[#111215] outline-none focus:border-[#111215]"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] uppercase font-bold text-[#73766C] block mb-1">HR Contact No.</label>
                            <input
                              type="tel"
                              placeholder="HR contact number"
                              value={parsedCandidate.hrContactNo || ''}
                              onChange={(e) => setParsedCandidate({ ...parsedCandidate, hrContactNo: normalizeTenDigitMobile(e.target.value) })}
                              className="h-8.5 w-full rounded-xl border border-[#E4E7DC] bg-white px-2.5 text-xs text-[#111215] outline-none focus:border-[#111215]"
                            />
                          </div>
                          <div className="sm:col-span-2 lg:col-span-3">
                            <label className="text-[10px] uppercase font-bold text-[#73766C] block mb-1">Recruiter Notes / Remarks</label>
                            <textarea
                              rows={2}
                              placeholder="Add recruiter remarks or interview feedback (saved to candidate profile)..."
                              value={additionalNotes}
                              onChange={(e) => setAdditionalNotes(e.target.value)}
                              className="w-full rounded-xl border border-[#E4E7DC] bg-white p-2.5 text-xs text-[#111215] placeholder-[#73766C] outline-none focus:border-[#111215]"
                            />
                            <QuickRemarkTagChips
                              value={additionalNotes}
                              onToggle={(tag) => setAdditionalNotes((prev) => toggleQuickRemarkTag(prev, tag))}
                            />
                          </div>
                        </div>
                      </div>

                      {selectedFile && (
                        <div className="p-3 rounded-2xl border border-[#E4E7DC] bg-[#F8F9F5] flex items-center justify-between">
                          <span className="text-xs text-[#575A51] flex items-center gap-1.5">
                            {uploadedResumeUrl ? (
                              <>
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                                <span>Uploaded to Cloudinary</span>
                              </>
                            ) : (
                              <>
                                <FileText className="w-3.5 h-3.5 text-blue-600" />
                                <span>
                                  Document attached: <strong className="text-[#111215]">{selectedFile.name}</strong> ({(selectedFile.size / 1024).toFixed(0)} KB) — <span className="text-amber-700 font-medium">uploads on Save</span>
                                </span>
                              </>
                            )}
                          </span>
                          {uploadedResumeUrl && (
                            <a
                              href={uploadedResumeUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-xs font-semibold text-blue-600 hover:text-blue-800 flex items-center gap-1"
                            >
                              <span>View Cloud Document</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {parsedCandidate && (
                  <div className="pt-4 border-t border-[#E4E7DC] mt-4 flex items-center justify-end gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setParsedCandidate(null);
                        setSelectedFile(null);
                      }}
                      className="inline-flex h-9 items-center justify-center rounded-full border border-[#E4E7DC] bg-white px-4 font-semibold text-[#111215] text-xs transition-colors hover:bg-[#F8F9F5] cursor-pointer shadow-2xs"
                    >
                      Discard
                    </button>
                    <button
                      type="button"
                      disabled={isProcessing}
                      onClick={handleSaveParsedCandidate}
                      className="inline-flex h-9 items-center justify-center gap-2 rounded-full bg-[#111215] px-5 font-semibold text-white text-xs transition-colors hover:bg-[#202227] shadow-xs disabled:opacity-50 cursor-pointer"
                    >
                      {isProcessing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5 text-[#D4F82C]" />}
                      <span>Save Candidate to Database</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ─────────────────────────────────────────────────────────────────── */}
        {/* TAB 2: Manual Candidate Entry Form                                  */}
        {/* ─────────────────────────────────────────────────────────────────── */}
        {activeTab === 'manual' && (
          <form
            onSubmit={handleManualSubmit}
            className="rounded-3xl border border-[#E4E7DC] bg-white p-6 sm:p-8 shadow-xs space-y-6 max-w-5xl"
          >
            <div>
              <div className="flex items-center gap-2">
                <UserPlus className="w-5 h-5 text-[#111215]" />
                <h2 className="text-base sm:text-lg font-bold text-[#111215]">
                  Register Candidate Profile Manually
                </h2>
              </div>
              <p className="text-xs text-[#575A51] mt-0.5">
                Fill in candidate details with matching selectors (City, Education, Department, Gender, Experience, Employment Type) so they automatically match job openings.
              </p>
            </div>

            {/* Quick Paste Candidate Details Box (100% Local, No API) */}
            <div className="rounded-2xl border border-[#E4E7DC] bg-[#F8F9F5] p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#5B7A00]" />
                  <span className="text-xs font-bold text-[#111215]">
                    Quick Paste Candidate Details (Local Auto-Fill — No API)
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {pasteBoxText && (
                    <button
                      type="button"
                      onClick={() => setPasteBoxText('')}
                      className="text-[11px] font-semibold text-[#575A51] hover:text-[#111215] cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      const parsed = parsePastedCandidateDetails(pasteBoxText);
                      setManualForm((prev) => mergeParsedIntoManualForm(prev, parsed));
                      messageBox.showSuccess('Candidate details auto-filled locally!');
                    }}
                    disabled={!pasteBoxText.trim()}
                    className="inline-flex h-7 items-center gap-1.5 rounded-full bg-[#111215] px-3 text-[11px] font-semibold text-white hover:bg-[#202227] disabled:opacity-40 cursor-pointer"
                  >
                    <Wand2 className="w-3 h-3 text-[#D4F82C]" />
                    <span>Auto-Fill Fields</span>
                  </button>
                </div>
              </div>
              <textarea
                rows={4}
                value={pasteBoxText}
                onChange={(e) => {
                  const nextText = e.target.value;
                  setPasteBoxText(nextText);
                  if (nextText.includes(':') && nextText.split('\n').length >= 3) {
                    const parsed = parsePastedCandidateDetails(nextText);
                    setManualForm((prev) => mergeParsedIntoManualForm(prev, parsed));
                  }
                }}
                placeholder={'Paste candidate details here (e.g. Candidate Name : Rohan Deshmukh, Candidate Mob. No: +91 98765 43210, Current Location : Pune, Maharashtra, Current CTC : 6.5 LPA...)'}
                className="w-full rounded-xl border border-[#E4E7DC] bg-white p-3 text-xs text-[#111215] placeholder-[#73766C] focus:border-[#111215] outline-none"
              />
            </div>

            {/* Section 1: Basic Identity */}
            <div className="space-y-3 pt-1 border-t border-[#E4E7DC]">
              <p className="text-[11px] uppercase text-[#73766C] font-bold tracking-wider pt-2">
                1. Personal Details & Identity
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                {candidateCategory === 'enrolled' && (
                  <div>
                    <label className="text-[10px] uppercase font-bold tracking-wider text-[#73766C] block mb-1">
                      Enrollment No. * (Manual)
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="Enter Enrollment No."
                      value={manualForm.enrollmentNumber}
                      onChange={(e) => setManualForm({ ...manualForm, enrollmentNumber: e.target.value })}
                      className="h-9 w-full rounded-xl border border-[#E4E7DC] bg-[#F8F9F5] px-3 text-xs font-mono font-bold text-[#111215] placeholder-[#73766C] focus:border-[#111215] focus:bg-white outline-none"
                    />
                  </div>
                )}
                <div>
                  <label className="text-[10px] uppercase font-bold tracking-wider text-[#73766C] block mb-1">
                    Full Name *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="E.g., Priya Sharma"
                    value={manualForm.name}
                    onChange={(e) => setManualForm({ ...manualForm, name: e.target.value })}
                    className="h-9 w-full rounded-xl border border-[#E4E7DC] bg-[#F8F9F5] px-3 text-xs text-[#111215] placeholder-[#73766C] focus:border-[#111215] focus:bg-white outline-none"
                  />
                </div>
                <div>
                  <label className="text-[10px] uppercase font-bold tracking-wider text-[#73766C] block mb-1">
                    Email Address
                  </label>
                  <input
                    type="email"
                    placeholder="candidate@example.com"
                    value={manualForm.email}
                    onChange={(e) => setManualForm({ ...manualForm, email: e.target.value })}
                    className="h-9 w-full rounded-xl border border-[#E4E7DC] bg-[#F8F9F5] px-3 text-xs text-[#111215] placeholder-[#73766C] focus:border-[#111215] focus:bg-white outline-none"
                  />
                </div>
                <div>
                  <label className="text-[10px] uppercase font-bold tracking-wider text-[#73766C] block mb-1">
                    Phone Number
                  </label>
                  <input
                    type="tel"
                    placeholder="10-digit mobile"
                    maxLength={10}
                    value={manualForm.phone}
                    onChange={(e) => setManualForm({ ...manualForm, phone: normalizeTenDigitMobile(e.target.value) })}
                    className="h-9 w-full rounded-xl border border-[#E4E7DC] bg-[#F8F9F5] px-3 text-xs text-[#111215] placeholder-[#73766C] focus:border-[#111215] focus:bg-white outline-none"
                  />
                </div>
                <div>
                  <label className="text-[10px] uppercase font-bold tracking-wider text-[#73766C] block mb-1">
                    Gender (Matching Requirement)
                  </label>
                  <select
                    value={manualForm.gender}
                    onChange={(e) => setManualForm({ ...manualForm, gender: e.target.value })}
                    className="h-9 w-full rounded-xl border border-[#E4E7DC] bg-[#F8F9F5] px-3 text-xs text-[#111215] outline-none focus:border-[#111215] focus:bg-white cursor-pointer font-medium"
                  >
                    {GENDER_OPTIONS.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-[10px] uppercase font-bold tracking-wider text-[#73766C] block mb-1">
                    WhatsApp No.
                  </label>
                  <input
                    type="tel"
                    placeholder="+91 9876543210"
                    value={manualForm.whatsappNo}
                    onChange={(e) => setManualForm({ ...manualForm, whatsappNo: e.target.value })}
                    className="h-9 w-full rounded-xl border border-[#E4E7DC] bg-[#F8F9F5] px-3 text-xs text-[#111215] placeholder-[#73766C] focus:border-[#111215] focus:bg-white outline-none"
                  />
                </div>
                <div>
                  <label className="text-[10px] uppercase font-bold tracking-wider text-[#73766C] block mb-1">
                    Date of Birth
                  </label>
                  <input
                    type="date"
                    value={manualForm.dob}
                    onChange={(e) => setManualForm({ ...manualForm, dob: e.target.value })}
                    className="h-9 w-full rounded-xl border border-[#E4E7DC] bg-[#F8F9F5] px-3 text-xs text-[#111215] outline-none focus:border-[#111215] focus:bg-white"
                  />
                </div>
                <div>
                  <label className="text-[10px] uppercase font-bold tracking-wider text-[#73766C] block mb-1">
                    Marital Status
                  </label>
                  <select
                    value={manualForm.maritalStatus}
                    onChange={(e) => setManualForm({ ...manualForm, maritalStatus: e.target.value })}
                    className="h-9 w-full rounded-xl border border-[#E4E7DC] bg-[#F8F9F5] px-3 text-xs text-[#111215] outline-none focus:border-[#111215] focus:bg-white cursor-pointer font-medium"
                  >
                    <option value="Unmarried">Unmarried</option>
                    <option value="Married">Married</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] uppercase font-bold tracking-wider text-[#73766C] block mb-1">
                    Candidate Photo (Optional)
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      ref={manualPhotoInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) {
                          setManualPhotoFile(f);
                          setManualPhotoPreview(URL.createObjectURL(f));
                        }
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => manualPhotoInputRef.current?.click()}
                      className="h-9 px-3 rounded-xl border border-[#E4E7DC] bg-[#F8F9F5] hover:bg-white text-xs font-semibold text-[#111215] cursor-pointer"
                    >
                      {manualPhotoFile ? 'Change Photo' : 'Upload Photo'}
                    </button>
                    {manualPhotoPreview && (
                      <img src={manualPhotoPreview} alt="Preview" className="h-9 w-9 rounded-lg object-cover border border-[#E4E7DC]" />
                    )}
                  </div>
                </div>
                <div className="sm:col-span-2 lg:col-span-4">
                  <label className="text-[10px] uppercase font-bold tracking-wider text-[#73766C] block mb-1">
                    Residential Address
                  </label>
                  <input
                    type="text"
                    placeholder="Full residential address"
                    value={manualForm.residentialAddress}
                    onChange={(e) => setManualForm({ ...manualForm, residentialAddress: e.target.value })}
                    className="h-9 w-full rounded-xl border border-[#E4E7DC] bg-[#F8F9F5] px-3 text-xs text-[#111215] placeholder-[#73766C] focus:border-[#111215] focus:bg-white outline-none"
                  />
                </div>
                <div>
                  <label className="text-[10px] uppercase font-bold tracking-wider text-[#73766C] block mb-1">
                    Emergency Contact 1 Name
                  </label>
                  <input
                    type="text"
                    placeholder="Emergency contact 1 name"
                    value={manualForm.reference1Name}
                    onChange={(e) => setManualForm({ ...manualForm, reference1Name: e.target.value })}
                    className="h-9 w-full rounded-xl border border-[#E4E7DC] bg-[#F8F9F5] px-3 text-xs text-[#111215] placeholder-[#73766C] focus:border-[#111215] focus:bg-white outline-none"
                  />
                </div>
                <div>
                  <label className="text-[10px] uppercase font-bold tracking-wider text-[#73766C] block mb-1">
                    Emergency Contact 1 Mobile No.
                  </label>
                  <input
                    type="tel"
                    placeholder="Emergency contact 1 phone"
                    value={manualForm.reference1Mobile}
                    onChange={(e) => setManualForm({ ...manualForm, reference1Mobile: e.target.value })}
                    className="h-9 w-full rounded-xl border border-[#E4E7DC] bg-[#F8F9F5] px-3 text-xs text-[#111215] placeholder-[#73766C] focus:border-[#111215] focus:bg-white outline-none"
                  />
                </div>
                <div>
                  <label className="text-[10px] uppercase font-bold tracking-wider text-[#73766C] block mb-1">
                    Emergency Contact 2 Name
                  </label>
                  <input
                    type="text"
                    placeholder="Emergency contact 2 name"
                    value={manualForm.reference2Name}
                    onChange={(e) => setManualForm({ ...manualForm, reference2Name: e.target.value })}
                    className="h-9 w-full rounded-xl border border-[#E4E7DC] bg-[#F8F9F5] px-3 text-xs text-[#111215] placeholder-[#73766C] focus:border-[#111215] focus:bg-white outline-none"
                  />
                </div>
                <div>
                  <label className="text-[10px] uppercase font-bold tracking-wider text-[#73766C] block mb-1">
                    Emergency Contact 2 Mobile No.
                  </label>
                  <input
                    type="tel"
                    placeholder="Emergency contact 2 phone"
                    value={manualForm.reference2Mobile}
                    onChange={(e) => setManualForm({ ...manualForm, reference2Mobile: e.target.value })}
                    className="h-9 w-full rounded-xl border border-[#E4E7DC] bg-[#F8F9F5] px-3 text-xs text-[#111215] placeholder-[#73766C] focus:border-[#111215] focus:bg-white outline-none"
                  />
                </div>
                <div>
                  <label className="text-[10px] uppercase font-bold tracking-wider text-[#73766C] block mb-1">
                    HR Name
                  </label>
                  <input
                    type="text"
                    placeholder="HR name"
                    value={manualForm.hrName}
                    onChange={(e) => setManualForm({ ...manualForm, hrName: e.target.value })}
                    className="h-9 w-full rounded-xl border border-[#E4E7DC] bg-[#F8F9F5] px-3 text-xs text-[#111215] placeholder-[#73766C] focus:border-[#111215] focus:bg-white outline-none"
                  />
                </div>
                <div>
                  <label className="text-[10px] uppercase font-bold tracking-wider text-[#73766C] block mb-1">
                    HR Contact No.
                  </label>
                  <input
                    type="tel"
                    placeholder="HR contact number"
                    value={manualForm.hrContactNo}
                    onChange={(e) => setManualForm({ ...manualForm, hrContactNo: normalizeTenDigitMobile(e.target.value) })}
                    className="h-9 w-full rounded-xl border border-[#E4E7DC] bg-[#F8F9F5] px-3 text-xs text-[#111215] placeholder-[#73766C] focus:border-[#111215] focus:bg-white outline-none"
                  />
                </div>
              </div>
            </div>

            {/* Section 2: Professional Profile & Selectors */}
            <div className="space-y-3 pt-2 border-t border-[#E4E7DC]">
              <p className="text-[11px] uppercase text-[#73766C] font-bold tracking-wider">
                2. Professional Role, Department & Location (Key Matching Criteria)
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                <div>
                  <label className="text-[10px] uppercase font-bold tracking-wider text-[#73766C] block mb-1">
                    Current Company
                  </label>
                  <input
                    type="text"
                    placeholder="E.g., Tata Motors / ABC Pvt Ltd"
                    value={manualForm.currentCompanyName}
                    onChange={(e) => setManualForm({ ...manualForm, currentCompanyName: e.target.value })}
                    className="h-9 w-full rounded-xl border border-[#E4E7DC] bg-[#F8F9F5] px-3 text-xs text-[#111215] placeholder-[#73766C] focus:border-[#111215] focus:bg-white outline-none"
                  />
                </div>
                <div>
                  <label className="text-[10px] uppercase font-bold tracking-wider text-[#73766C] block mb-1">
                    Job Profile / Current Designation
                  </label>
                  <input
                    type="text"
                    placeholder="E.g., Senior Frontend Engineer"
                    value={manualForm.currentTitle}
                    onChange={(e) => setManualForm({ ...manualForm, currentTitle: e.target.value })}
                    className="h-9 w-full rounded-xl border border-[#E4E7DC] bg-[#F8F9F5] px-3 text-xs text-[#111215] placeholder-[#73766C] focus:border-[#111215] focus:bg-white outline-none"
                  />
                </div>
                <div>
                  <label className="text-[10px] uppercase font-bold tracking-wider text-[#73766C] block mb-1">
                    Other Courses
                  </label>
                  <input
                    type="text"
                    placeholder="E.g., MS-CIT, Tally, AutoCAD"
                    value={manualForm.otherCourses}
                    onChange={(e) => setManualForm({ ...manualForm, otherCourses: e.target.value })}
                    className="h-9 w-full rounded-xl border border-[#E4E7DC] bg-[#F8F9F5] px-3 text-xs text-[#111215] placeholder-[#73766C] focus:border-[#111215] focus:bg-white outline-none"
                  />
                </div>
              </div>

              {/* LocationCityInput & Employment Type & Experience */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div className="lg:col-span-2">
                  <label className="text-[10px] uppercase font-bold tracking-wider text-[#73766C] block mb-1">
                    City / Location (Typo-Tolerant Auto-Match)
                  </label>
                  <LocationCityInput
                    value={manualForm.location}
                    onChange={(val) => setManualForm({ ...manualForm, location: val })}
                    selectedState={manualForm.state}
                    onStateChange={(st) => setManualForm((prev) => ({ ...prev, state: st }))}
                    placeholder="Search city (e.g. Nashik, Ambad, Pune, Mumbai, Bangalore...)"
                    className="h-9 w-full rounded-xl border border-[#E4E7DC] bg-[#F8F9F5] px-3 text-xs text-[#111215] placeholder-[#73766C] focus:border-[#111215] focus:bg-white outline-none"
                  />
                </div>

                <div>
                  <label className="text-[10px] uppercase font-bold tracking-wider text-[#73766C] block mb-1">
                    Employment Type
                  </label>
                  <select
                    value={manualForm.employmentType}
                    onChange={(e) => setManualForm({ ...manualForm, employmentType: e.target.value })}
                    className="h-9 w-full rounded-xl border border-[#E4E7DC] bg-[#F8F9F5] px-3 text-xs text-[#111215] outline-none focus:border-[#111215] focus:bg-white cursor-pointer font-medium"
                  >
                    {EMPLOYMENT_TYPE_OPTIONS.map((et) => (
                      <option key={et} value={et}>
                        {et}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-[10px] uppercase font-bold tracking-wider text-[#73766C] block mb-1">
                    Total Experience
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      placeholder="Years"
                      value={manualForm.totalExperienceYears}
                      onChange={(e) => setManualForm({ ...manualForm, totalExperienceYears: e.target.value })}
                      className="h-9 w-full rounded-xl border border-[#E4E7DC] bg-[#F8F9F5] px-2 text-xs text-[#111215] placeholder-[#73766C] focus:border-[#111215] focus:bg-white outline-none"
                    />
                    <select
                      value={manualForm.experienceMonths}
                      onChange={(e) => setManualForm({ ...manualForm, experienceMonths: e.target.value })}
                      className="h-9 w-full rounded-xl border border-[#E4E7DC] bg-[#F8F9F5] px-1 text-xs text-[#111215] outline-none focus:border-[#111215] focus:bg-white cursor-pointer font-medium"
                    >
                      {[...Array(12).keys()].map((m) => (
                        <option key={m} value={m}>
                          {m} Mos
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* Notice Period & CTC */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label className="text-[10px] uppercase font-bold tracking-wider text-[#73766C] block mb-1">
                    Notice Period
                  </label>
                  <select
                    value={manualForm.noticePeriod}
                    onChange={(e) => setManualForm({ ...manualForm, noticePeriod: e.target.value })}
                    className="h-9 w-full rounded-xl border border-[#E4E7DC] bg-[#F8F9F5] px-3 text-xs text-[#111215] outline-none focus:border-[#111215] focus:bg-white cursor-pointer font-medium"
                  >
                    {NOTICE_PERIOD_OPTIONS.map((np) => (
                      <option key={np} value={np}>
                        {np}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="text-[10px] uppercase font-bold tracking-wider text-[#73766C] block mb-1">
                      Current Salary (CTC / In-Hand)
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        min="0"
                        placeholder="Amount (₹)"
                        value={manualForm.currentSalaryAmount}
                        onChange={(e) => setManualForm({ ...manualForm, currentSalaryAmount: e.target.value })}
                        className="h-9 w-full rounded-xl border border-[#E4E7DC] bg-[#F8F9F5] px-3 text-xs text-[#111215] placeholder-[#73766C] focus:border-[#111215] focus:bg-white outline-none"
                      />
                      <select
                        value={manualForm.currentSalaryType}
                        onChange={(e) => setManualForm({ ...manualForm, currentSalaryType: e.target.value as any })}
                        className="h-9 rounded-xl border border-[#E4E7DC] bg-[#F8F9F5] px-2.5 text-xs font-semibold text-[#111215] outline-none"
                      >
                        <option value="In-Hand">In-Hand</option>
                        <option value="CTC">CTC</option>
                      </select>
                      <select
                        value={manualForm.currentSalaryPeriod}
                        onChange={(e) => setManualForm({ ...manualForm, currentSalaryPeriod: e.target.value as any })}
                        className="h-9 rounded-xl border border-[#E4E7DC] bg-[#F8F9F5] px-2.5 text-xs font-semibold text-[#111215] outline-none"
                      >
                        <option value="Per Month">/ Month</option>
                        <option value="Per Year">/ Year</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="text-[10px] uppercase font-bold tracking-wider text-[#73766C] block mb-1">
                      Expected Salary (CTC / In-Hand)
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        min="0"
                        placeholder="Amount (₹)"
                        value={manualForm.expectedSalaryAmount}
                        onChange={(e) => setManualForm({ ...manualForm, expectedSalaryAmount: e.target.value })}
                        className="h-9 w-full rounded-xl border border-[#E4E7DC] bg-[#F8F9F5] px-3 text-xs text-[#111215] placeholder-[#73766C] focus:border-[#111215] focus:bg-white outline-none"
                      />
                      <select
                        value={manualForm.expectedSalaryType}
                        onChange={(e) => setManualForm({ ...manualForm, expectedSalaryType: e.target.value as any })}
                        className="h-9 rounded-xl border border-[#E4E7DC] bg-[#F8F9F5] px-2.5 text-xs font-semibold text-[#111215] outline-none"
                      >
                        <option value="In-Hand">In-Hand</option>
                        <option value="CTC">CTC</option>
                      </select>
                      <select
                        value={manualForm.expectedSalaryPeriod}
                        onChange={(e) => setManualForm({ ...manualForm, expectedSalaryPeriod: e.target.value as any })}
                        className="h-9 rounded-xl border border-[#E4E7DC] bg-[#F8F9F5] px-2.5 text-xs font-semibold text-[#111215] outline-none"
                      >
                        <option value="Per Month">/ Month</option>
                        <option value="Per Year">/ Year</option>
                      </select>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Section 3: Skills, Education & Resume File */}
            <div className="space-y-3 pt-2 border-t border-[#E4E7DC]">
              <p className="text-[11px] uppercase text-[#73766C] font-bold tracking-wider">
                3. Education, Skills & Document Attachment
              </p>

              {/* EducationInput Component */}
              <div>
                <label className="text-[10px] uppercase font-bold tracking-wider text-[#73766C] block mb-1">
                  Highest Education Qualification & Specialization (Matches Job Education)
                </label>
                <EducationInput
                  value={manualForm.educationDegree}
                  onChange={(val) => setManualForm({ ...manualForm, educationDegree: val })}
                  className="w-full"
                  selectClassName="h-9 w-full rounded-xl border border-[#E4E7DC] bg-[#F8F9F5] px-3 text-xs text-[#111215] outline-none focus:border-[#111215] focus:bg-white cursor-pointer font-medium"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="text-[10px] uppercase font-bold tracking-wider text-[#73766C] block mb-1">
                    University / College / Institute
                  </label>
                  <input
                    type="text"
                    placeholder="E.g., Savitribai Phule Pune University"
                    value={manualForm.educationInstitution}
                    onChange={(e) => setManualForm({ ...manualForm, educationInstitution: e.target.value })}
                    className="h-9 w-full rounded-xl border border-[#E4E7DC] bg-[#F8F9F5] px-3 text-xs text-[#111215] placeholder-[#73766C] focus:border-[#111215] focus:bg-white outline-none"
                  />
                </div>
                <div>
                  <label className="text-[10px] uppercase font-bold tracking-wider text-[#73766C] block mb-1">
                    Year of Completion
                  </label>
                  <input
                    type="text"
                    placeholder="E.g., 2023"
                    value={manualForm.educationYear}
                    onChange={(e) => setManualForm({ ...manualForm, educationYear: e.target.value })}
                    className="h-9 w-full rounded-xl border border-[#E4E7DC] bg-[#F8F9F5] px-3 text-xs text-[#111215] placeholder-[#73766C] focus:border-[#111215] focus:bg-white outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="text-[10px] uppercase font-bold tracking-wider text-[#73766C] block mb-1">
                  Key Technical & Professional Skills * (Matches Job Skills)
                </label>
                <input
                  type="text"
                  placeholder="React, TypeScript, Node.js, AWS, Tailwind CSS (comma separated)"
                  value={manualForm.skills}
                  onChange={(e) => setManualForm({ ...manualForm, skills: e.target.value })}
                  className="h-9 w-full rounded-xl border border-[#E4E7DC] bg-[#F8F9F5] px-3 text-xs text-[#111215] placeholder-[#73766C] focus:border-[#111215] focus:bg-white outline-none"
                />
              </div>

              {/* Resume File Upload */}
              <div>
                <label className="text-[10px] uppercase font-bold tracking-wider text-[#73766C] block mb-1.5">
                  Attach Resume Document (Optional)
                </label>
                <div className="flex flex-wrap items-center gap-3">
                  <input
                    ref={manualFileInputRef}
                    type="file"
                    accept=".pdf,.docx,.doc,.txt"
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files && e.target.files[0]) {
                        setManualFile(e.target.files[0]);
                      }
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => manualFileInputRef.current?.click()}
                    className="inline-flex h-8 items-center gap-2 rounded-full border border-[#E4E7DC] bg-white px-3.5 text-xs font-semibold text-[#111215] transition-colors hover:bg-[#F8F9F5] cursor-pointer shadow-2xs"
                  >
                    <UploadCloud className="w-3.5 h-3.5 text-[#575A51]" />
                    <span>{manualFile ? 'Change File' : 'Choose Document'}</span>
                  </button>
                  {manualFile && (
                    <span className="text-xs text-[#111215] flex items-center gap-1.5 font-medium">
                      <FileText className="w-3.5 h-3.5 text-blue-600" />
                      <span>
                        {manualFile.name} ({(manualFile.size / 1024).toFixed(1)} KB)
                      </span>
                    </span>
                  )}
                </div>
              </div>

              {/* Reference Given By & Registration Payment */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label className="text-[10px] uppercase font-bold tracking-wider text-[#73766C] block mb-1.5">
                    Reference Given By
                  </label>
                  <input
                    type="text"
                    placeholder="Name of person / source who referred"
                    value={manualForm.referenceGivenBy}
                    onChange={(e) => setManualForm({ ...manualForm, referenceGivenBy: e.target.value })}
                    className="h-9 w-full rounded-xl border border-[#E4E7DC] bg-[#F8F9F5] px-3 text-xs text-[#111215] placeholder-[#73766C] focus:border-[#111215] focus:bg-white outline-none"
                  />
                </div>
                {candidateCategory === 'enrolled' && (
                  <>
                    <div>
                      <label className="text-[10px] uppercase font-bold tracking-wider text-[#73766C] block mb-1.5">
                        Enrollment Plan
                      </label>
                      <select
                        value={manualForm.enrollmentPlan}
                        onChange={(e) => setManualForm({ ...manualForm, enrollmentPlan: e.target.value })}
                        className="h-9 w-full rounded-xl border border-[#E4E7DC] bg-[#F8F9F5] px-3 text-xs text-[#111215] outline-none focus:border-[#111215] focus:bg-white cursor-pointer font-medium"
                      >
                        <option value="1 Year Enrollment">1 Year Enrollment</option>
                        <option value="Lifetime Enrollment">Lifetime Enrollment</option>
                      </select>
                    </div>
                    <div>
                      <label className="text-[10px] uppercase font-bold tracking-wider text-[#73766C] block mb-1.5">
                        Enrollment Amount (₹)
                      </label>
                      <input
                        type="text"
                        placeholder="E.g. 500"
                        value={manualForm.registrationAmount}
                        onChange={(e) => setManualForm({ ...manualForm, registrationAmount: e.target.value })}
                        className="h-9 w-full rounded-xl border border-[#E4E7DC] bg-[#F8F9F5] px-3 text-xs text-[#111215] placeholder-[#73766C] focus:border-[#111215] focus:bg-white outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] uppercase font-bold tracking-wider text-[#73766C] block mb-1.5">
                        Mode of Payment
                      </label>
                      <select
                        value={manualForm.paymentMode}
                        onChange={(e) => setManualForm({ ...manualForm, paymentMode: e.target.value })}
                        className="h-9 w-full rounded-xl border border-[#E4E7DC] bg-[#F8F9F5] px-3 text-xs text-[#111215] outline-none focus:border-[#111215] focus:bg-white cursor-pointer font-medium"
                      >
                        <option value="Cash">Cash</option>
                        <option value="UPI / GPay / PhonePe">UPI / GPay / PhonePe</option>
                        <option value="Bank Transfer / NEFT">Bank Transfer / NEFT</option>
                        <option value="Card">Card</option>
                        <option value="Free / Waived">Free / Waived</option>
                      </select>
                    </div>
                  </>
                )}
              </div>

              <div>
                <QuickFieldNotesHelper
                  label="Recruiter Remarks / Candidate Summary"
                  notesValue={manualForm.notes}
                  onNotesChange={(val) => setManualForm((prev) => ({ ...prev, notes: val }))}
                  onApplyParsed={(parsed) => setManualForm((prev) => mergeParsedIntoManualForm(prev, parsed))}
                  onApplyField={(key, val) => {
                    setManualForm((prev) => {
                      if (key === 'highestEducation') return { ...prev, educationDegree: val };
                      if (key === 'skills') {
                        return { ...prev, skills: prev.skills ? `${prev.skills}, ${val}` : val };
                      }
                      if (key === 'phone' || key === 'whatsappNo' || key === 'reference1Mobile' || key === 'reference2Mobile' || key === 'hrContactNo') {
                        return { ...prev, [key]: normalizeTenDigitMobile(val) };
                      }
                      if (key === 'dob') {
                        return { ...prev, dob: normalizeDobToIso(val) };
                      }
                      if (key === 'gender') {
                        const g = normalizeGenderValue(val);
                        return g ? { ...prev, gender: g } : prev;
                      }
                      if (key === 'maritalStatus') {
                        const m = normalizeMaritalStatusValue(val);
                        return m ? { ...prev, maritalStatus: m } : prev;
                      }
                      if (key in prev) {
                        return { ...prev, [key]: val };
                      }
                      return prev;
                    });
                  }}
                  placeholder="Summary of background, interview feedback, or use Quick Fill above..."
                />
                <QuickRemarkTagChips
                  value={manualForm.notes}
                  onToggle={(tag) => setManualForm((prev) => ({ ...prev, notes: toggleQuickRemarkTag(prev.notes, tag) }))}
                />
              </div>
            </div>

            {/* Actions */}
            <div className="pt-4 border-t border-[#E4E7DC] flex items-center justify-end gap-3">
              <button
                type="submit"
                disabled={isManualSaving}
                className="inline-flex h-9 items-center justify-center gap-2 rounded-full bg-[#111215] px-6 font-semibold text-white text-xs transition-colors hover:bg-[#202227] shadow-xs disabled:opacity-50 cursor-pointer"
              >
                {isManualSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5 text-[#D4F82C]" />}
                <span>Create Candidate Profile</span>
              </button>
            </div>
          </form>
        )}

        {/* ─────────────────────────────────────────────────────────────────── */}
        {/* TAB 3: Bulk Resumes Batch Ingestion                                 */}
        {/* ─────────────────────────────────────────────────────────────────── */}
        {activeTab === 'bulk' && (
          <div className="space-y-6">
            <div className="rounded-3xl border border-[#E4E7DC] bg-white p-5 sm:p-7 shadow-xs space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <Layers className="w-5 h-5 text-[#111215]" />
                    <h2 className="text-base sm:text-lg font-bold text-[#111215]">
                      Bulk Resumes Batch Ingestion
                    </h2>
                  </div>
                  <p className="text-xs text-[#575A51] mt-0.5">
                    Drop multiple resumes. Each file will be parsed via AI and saved to your candidate pool sequentially.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={bulkInputRef}
                    type="file"
                    multiple
                    accept=".pdf,.docx,.doc,.txt"
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files) handleBulkFilesAdded(e.target.files);
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => bulkInputRef.current?.click()}
                    className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[#E4E7DC] bg-white px-3.5 text-xs font-semibold text-[#111215] transition-colors hover:bg-[#F8F9F5] cursor-pointer shadow-2xs"
                  >
                    <Plus className="w-3.5 h-3.5 text-[#575A51]" />
                    <span>Add Resumes</span>
                  </button>

                  {bulkQueue.length > 0 && (
                    <button
                      type="button"
                      disabled={isBulkProcessing}
                      onClick={processBulkQueue}
                      className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[#111215] px-4 font-semibold text-white text-xs transition-colors hover:bg-[#202227] shadow-xs disabled:opacity-50 cursor-pointer"
                    >
                      {isBulkProcessing ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <FolderPlus className="w-3.5 h-3.5 text-[#D4F82C]" />
                      )}
                      <span>
                        Start Batch Ingestion ({bulkQueue.filter((b) => b.status === 'pending').length})
                      </span>
                    </button>
                  )}
                </div>
              </div>

              {/* Bulk Queue Table / Drop area */}
              {bulkQueue.length === 0 ? (
                <div
                  onClick={() => bulkInputRef.current?.click()}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (e.dataTransfer.files) handleBulkFilesAdded(e.dataTransfer.files);
                  }}
                  className="border-2 border-dashed border-[#E4E7DC] hover:border-[#111215] bg-[#F8F9F5]/60 hover:bg-[#F8F9F5] rounded-2xl p-12 text-center cursor-pointer transition-all"
                >
                  <div className="w-12 h-12 rounded-2xl bg-white border border-[#E4E7DC] shadow-2xs flex items-center justify-center text-[#111215] mx-auto mb-2">
                    <Layers className="w-6 h-6 text-[#575A51]" />
                  </div>
                  <p className="text-sm font-semibold text-[#111215]">Click or drag multiple resumes here</p>
                  <p className="text-xs text-[#73766C] mt-1">Select 5, 10, or 50 resumes at once</p>
                </div>
              ) : (
                <div className="rounded-2xl border border-[#E4E7DC] overflow-hidden shadow-2xs">
                  <div className="max-h-96 overflow-y-auto divide-y divide-[#E4E7DC]">
                    {bulkQueue.map((item, idx) => (
                      <div
                        key={item.id}
                        className="p-3.5 sm:px-4 flex items-center justify-between text-xs gap-3 bg-white hover:bg-[#F8F9F5] transition-colors"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="text-[#73766C] font-mono w-5">{idx + 1}.</span>
                          <FileText className="w-4 h-4 text-blue-600 shrink-0" />
                          <div className="min-w-0">
                            <p className="font-semibold text-[#111215] truncate max-w-xs">
                              {item.file.name}
                            </p>
                            <p className="text-[10px] text-[#73766C]">
                              {(item.file.size / 1024).toFixed(1)} KB
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-3">
                          {item.candidateName && (
                            <span className="hidden sm:inline-block font-semibold text-[#111215]">
                              {item.candidateName}
                            </span>
                          )}

                          <span
                            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-mono text-[11px] ${
                              item.status === 'done'
                                ? 'border border-emerald-200 bg-emerald-50 text-emerald-700'
                                : item.status === 'error'
                                ? 'border border-red-200 bg-red-50 text-red-700'
                                : item.status === 'uploading' || item.status === 'saving'
                                ? 'border border-blue-200 bg-blue-50 text-blue-700'
                                : 'border border-[#E4E7DC] bg-[#F8F9F5] text-[#575A51]'
                            }`}
                          >
                            {item.status === 'done' && <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />}
                            {item.status === 'uploading' && <Loader2 className="w-2.5 h-2.5 animate-spin" />}
                            <span>{item.progressMsg || item.status}</span>
                          </span>

                          {item.status === 'pending' && !isBulkProcessing && (
                            <button
                              type="button"
                              onClick={() => setBulkQueue((prev) => prev.filter((b) => b.id !== item.id))}
                              className="text-[#73766C] hover:text-red-600 p-1 cursor-pointer transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </main>

      {/* ── Existing Candidate Duplicate Alert Popup Modal ── */}
      {existingCandidateAlert && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="relative w-full max-w-lg rounded-3xl border border-[#E4E7DC] bg-white p-6 sm:p-7 shadow-2xl">
            {/* Close icon button */}
            <button
              type="button"
              onClick={() => setExistingCandidateAlert(null)}
              className="absolute top-4 right-4 text-[#73766C] hover:text-[#111215] transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            {/* Icon + Title */}
            <div className="flex items-start gap-3.5 mb-4">
              <div className="w-11 h-11 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-600 shrink-0">
                <AlertCircle className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-base sm:text-lg font-bold text-[#111215]">
                  Candidate Already Exists in Database!
                </h3>
                <p className="text-xs text-[#575A51] mt-0.5">
                  A candidate record with matching contact details was found in your resume pool.
                </p>
              </div>
            </div>

            {/* Match Type Badge */}
            <div className="mb-4">
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold">
                <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
                <span>
                  {existingCandidateAlert.matchType === 'both'
                    ? 'Duplicate found: Matching both Email Address & Contact Phone'
                    : existingCandidateAlert.matchType === 'email'
                    ? `Duplicate found: Matching Email (${existingCandidateAlert.matchedEmail})`
                    : `Duplicate found: Matching Contact Phone (${existingCandidateAlert.matchedPhone})`}
                </span>
              </div>
            </div>

            {/* Ban Status Alert if Candidate is Banned */}
            {(existingCandidateAlert.candidate.isBlocked || existingCandidateAlert.candidate.isBanned) && (
              <div className="mb-4 p-3 rounded-2xl border border-red-200 bg-red-50 text-red-800 text-xs flex items-center gap-2">
                <Ban className="w-4 h-4 text-red-600 shrink-0" />
                <span>
                  <strong>Candidate is BANNED:</strong> This candidate's email and phone number are permanently banned on this software. They will NOT receive any job recommendations or interview invites until unbanned.
                </span>
              </div>
            )}

            {/* Existing Candidate Details Card */}
            <div className="rounded-2xl border border-[#E4E7DC] bg-[#F8F9F5] p-4 space-y-2.5 mb-5 text-xs">
              <div className="flex items-center justify-between pb-2 border-b border-[#E4E7DC]">
                <span className="text-[#73766C] font-medium">Full Name</span>
                <span className="text-[#111215] font-bold text-sm">{existingCandidateAlert.candidate.name || 'Candidate'}</span>
              </div>

              {existingCandidateAlert.candidate.email && (
                <div className="flex items-center justify-between">
                  <span className="text-[#73766C]">Registered Email</span>
                  <span className="text-[#111215] font-mono">{existingCandidateAlert.candidate.email}</span>
                </div>
              )}

              {existingCandidateAlert.candidate.phone && (
                <div className="flex items-center justify-between">
                  <span className="text-[#73766C]">Contact Phone</span>
                  <span className="text-[#111215] font-mono">{existingCandidateAlert.candidate.phone}</span>
                </div>
              )}

              {existingCandidateAlert.candidate.location && (
                <div className="flex items-center justify-between">
                  <span className="text-[#73766C]">City / Location</span>
                  <span className="text-[#111215]">{existingCandidateAlert.candidate.location}</span>
                </div>
              )}

              {existingCandidateAlert.candidate.currentTitle && (
                <div className="flex items-center justify-between">
                  <span className="text-[#73766C]">Current Role / Title</span>
                  <span className="text-[#111215]">{existingCandidateAlert.candidate.currentTitle}</span>
                </div>
              )}

              {existingCandidateAlert.candidate.resumeUrl && (
                <div className="flex items-center justify-between pt-1">
                  <span className="text-[#73766C]">Attached Resume</span>
                  <a
                    href={existingCandidateAlert.candidate.resumeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-blue-600 hover:text-blue-800 font-semibold inline-flex items-center gap-1"
                  >
                    <span>View Existing Document</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              )}
            </div>

            {/* Action Buttons */}
            <div className="flex flex-col sm:flex-row items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  setExistingCandidateAlert(null);
                  setSelectedFile(null);
                  setParsedCandidate(null);
                }}
                className="w-full sm:w-auto h-9 px-4 rounded-full border border-[#E4E7DC] bg-white text-xs font-semibold text-[#111215] hover:bg-[#F8F9F5] transition-colors cursor-pointer shadow-2xs"
              >
                Discard Upload
              </button>

              <a
                href={`/recruiter/resume-dump?search=${encodeURIComponent(existingCandidateAlert.candidate.email || existingCandidateAlert.candidate.phone || '')}`}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full sm:w-auto h-9 px-4 rounded-full border border-[#E4E7DC] bg-white text-xs font-semibold text-[#111215] hover:bg-[#F8F9F5] inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer shadow-2xs"
              >
                <span>View in Resume Dump</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>

              <button
                type="button"
                onClick={() => setExistingCandidateAlert(null)}
                className="w-full sm:w-auto h-9 px-5 rounded-full bg-[#111215] hover:bg-[#202227] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer shadow-xs"
              >
                <span>Continue & Review</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AddCandidate;
