import React, { useMemo, useRef, useState } from 'react';
import { Check, CornerDownLeft, Sparkles, Wand2 } from 'lucide-react';
import { parsePastedCandidateDetails, ParsedPastedCandidate } from '../utils/candidatePasteParser';

export interface QuickFieldDef {
  key: string;
  label: string;
  aliases: string[];
  placeholder?: string;
  inputType?: 'text' | 'tel' | 'email' | 'date';
}

export const CANDIDATE_QUICK_FIELDS: QuickFieldDef[] = [
  { key: 'whatsappNo', label: 'WhatsApp No.', aliases: ['whatsapp', 'wa', 'wapp', 'whats'], placeholder: '+91 9876543210', inputType: 'tel' },
  { key: 'phone', label: 'Mobile No.', aliases: ['candidate mob', 'mobile', 'phone', 'contact', 'call', 'mob'], placeholder: '+91 9876543210', inputType: 'tel' },
  { key: 'email', label: 'E-mail Id', aliases: ['candidate email', 'email', 'mail', 'e-mail', 'gmail'], placeholder: 'candidate@example.com', inputType: 'email' },
  { key: 'name', label: 'Candidate Name', aliases: ['candidate name', 'name', 'full name', 'candidate'], placeholder: 'Full Name' },
  { key: 'residentialAddress', label: 'Permanent Location / Address', aliases: ['permanent location', 'permanent address', 'address', 'residential', 'home', 'addr'], placeholder: 'Full residential / permanent address' },
  { key: 'location', label: 'City / Location', aliases: ['current location', 'city', 'location', 'place', 'loc'], placeholder: 'E.g. Nashik, Pune' },
  { key: 'state', label: 'State', aliases: ['state'], placeholder: 'Maharashtra' },
  { key: 'dob', label: 'Date of Birth', aliases: ['dob', 'birth', 'birthday', 'date of birth'], placeholder: 'YYYY-MM-DD', inputType: 'date' },
  { key: 'gender', label: 'Gender', aliases: ['gender', 'sex', 'male', 'female'], placeholder: 'Male / Female / Other' },
  { key: 'maritalStatus', label: 'Marital Status', aliases: ['marital', 'married', 'unmarried', 'status'], placeholder: 'Married / Unmarried' },
  { key: 'currentCompanyName', label: 'Current Company', aliases: ['current company', 'company', 'employer', 'org'], placeholder: 'Company name' },
  { key: 'currentTitle', label: 'Current Designation / Profile', aliases: ['current designation', 'designation', 'job profile', 'profile', 'role', 'title'], placeholder: 'E.g. Quality Engineer' },
  { key: 'totalExperienceYears', label: 'Work Experience (Years)', aliases: ['work experience', 'experience', 'exp', 'years', 'fresher'], placeholder: 'E.g. 2.5' },
  { key: 'highestEducation', label: 'Education Qualification', aliases: ['education qualification', 'education', 'educational', 'degree', 'qualification', 'edu'], placeholder: 'E.g. B.E. Mechanical' },
  { key: 'otherCourses', label: 'Other Courses', aliases: ['course', 'courses', 'other courses', 'cert', 'tally', 'mscit'], placeholder: 'E.g. Tally, MS-CIT, AutoCAD' },
  { key: 'skills', label: 'Key Skills', aliases: ['skills', 'skill', 'tech', 'tools'], placeholder: 'Comma-separated skills' },
  { key: 'currentSalary', label: 'Current CTC / Salary', aliases: ['current ctc', 'current salary', 'ctc', 'salary', 'sal'], placeholder: 'E.g. 3.5 LPA' },
  { key: 'expectedSalary', label: 'Expected Salary / CTC', aliases: ['expected salary', 'expected ctc', 'ectc', 'expected'], placeholder: 'E.g. 4.5 LPA' },
  { key: 'noticePeriod', label: 'Notice Period', aliases: ['notice period', 'notice', 'joining', 'immediate'], placeholder: 'E.g. Immediate / 30 Days' },
  { key: 'hrName', label: 'HR Name', aliases: ['hr name', 'hr'], placeholder: 'HR full name' },
  { key: 'hrContactNo', label: 'HR Contact No.', aliases: ['hr contact', 'hr mobile', 'hr no', 'hr phone'], placeholder: 'HR contact number', inputType: 'tel' },
  { key: 'reference1Name', label: 'Emergency Contact 1 Name', aliases: ['emergency contact 1 name', 'emergency 1 name', 'ref1', 'reference 1', 'reference name', 'ref name'], placeholder: 'Emergency contact 1 full name' },
  { key: 'reference1Mobile', label: 'Emergency Contact 1 Mobile No.', aliases: ['emergency contact 1 mobile', 'emergency contact 1 phone', 'emergency 1 mobile', 'ref1 mobile', 'reference 1 mobile', 'ref mobile'], placeholder: 'Emergency contact 1 phone', inputType: 'tel' },
  { key: 'reference2Name', label: 'Emergency Contact 2 Name', aliases: ['emergency contact 2 name', 'emergency 2 name', 'ref2', 'reference 2'], placeholder: 'Emergency contact 2 full name' },
  { key: 'reference2Mobile', label: 'Emergency Contact 2 Mobile No.', aliases: ['emergency contact 2 mobile', 'emergency contact 2 phone', 'emergency 2 mobile', 'ref2 mobile', 'reference 2 mobile'], placeholder: 'Emergency contact 2 phone', inputType: 'tel' },
  { key: 'referenceGivenBy', label: 'Reference Given By', aliases: ['reference given', 'referred by', 'given by', 'source', 'ref by'], placeholder: 'Who referred the candidate' },
  { key: 'registrationAmount', label: 'Enrollment Amount', aliases: ['enrollment amount', 'registration amount', 'reg amount', 'amount', 'fee', 'fees', 'paid', 'registration'], placeholder: 'E.g. 500' },
  { key: 'paymentMode', label: 'Mode of Payment', aliases: ['payment mode', 'mode of payment', 'payment', 'mode', 'upi', 'cash', 'gpay', 'phonepe'], placeholder: 'Cash / UPI / Card / Bank Transfer' },
  { key: 'department', label: 'Department', aliases: ['department', 'dept'], placeholder: 'Department' },
  { key: 'sector', label: 'Sector / Industry', aliases: ['sector', 'industry', 'domain'], placeholder: 'Sector' },
  { key: 'employmentType', label: 'Employment Type', aliases: ['employment', 'full-time', 'part-time'], placeholder: 'Full-time / Part-time' },
  { key: 'summary', label: 'Summary / Highlights', aliases: ['summary', 'highlights', 'bio'], placeholder: 'Short candidate summary' },
];

interface QuickFieldNotesHelperProps {
  label: string;
  notesValue: string;
  onNotesChange: (nextNotes: string) => void;
  onApplyField: (key: string, value: string) => void;
  onApplyParsed?: (parsed: ParsedPastedCandidate) => void;
  placeholder?: string;
}

export const QuickFieldNotesHelper: React.FC<QuickFieldNotesHelperProps> = ({
  label,
  notesValue,
  onNotesChange,
  onApplyField,
  onApplyParsed,
  placeholder,
}) => {
  const [fieldQuery, setFieldQuery] = useState('');
  const [selectedField, setSelectedField] = useState<QuickFieldDef | null>(null);
  const [fieldValue, setFieldValue] = useState('');
  const [justApplied, setJustApplied] = useState<string | null>(null);
  const valueInputRef = useRef<HTMLInputElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const quickPresetFields = useMemo(
    () =>
      ['phone', 'reference1Mobile', 'reference2Mobile', 'registrationAmount', 'paymentMode', 'whatsappNo']
        .map((k) => CANDIDATE_QUICK_FIELDS.find((f) => f.key === k))
        .filter((f): f is QuickFieldDef => Boolean(f)),
    []
  );

  const matchingFields = useMemo(() => {
    const q = fieldQuery.trim().toLowerCase();
    if (!q) return [];
    return CANDIDATE_QUICK_FIELDS.filter(
      (f) =>
        f.label.toLowerCase().includes(q) ||
        f.key.toLowerCase().includes(q) ||
        f.aliases.some((a) => a.includes(q) || q.includes(a))
    ).slice(0, 6);
  }, [fieldQuery]);

  // Also detect what the user is typing on the last line of the notes textarea (before ':')
  const textareaSuggestions = useMemo(() => {
    const lines = notesValue.split('\n');
    const lastLine = (lines[lines.length - 1] || '').trim().toLowerCase();
    if (!lastLine || lastLine.includes(':') || lastLine.length < 2) return [];
    return CANDIDATE_QUICK_FIELDS.filter(
      (f) =>
        f.label.toLowerCase().includes(lastLine) ||
        f.aliases.some((a) => a.includes(lastLine))
    ).slice(0, 5);
  }, [notesValue]);

  const selectQuickField = (field: QuickFieldDef) => {
    setSelectedField(field);
    setFieldQuery(field.label);
    setFieldValue('');
    setTimeout(() => valueInputRef.current?.focus(), 20);
  };

  const commitQuickFieldValue = () => {
    if (!selectedField) return;
    const val = fieldValue.trim();
    if (!val) return;

    onApplyField(selectedField.key, val);

    const line = `${selectedField.label}: ${val}`;
    const nextNotes = notesValue.trim() ? `${notesValue.trimEnd()}\n${line}` : line;
    onNotesChange(nextNotes);

    setJustApplied(`${selectedField.label} updated`);
    setTimeout(() => setJustApplied(null), 2000);

    setSelectedField(null);
    setFieldQuery('');
    setFieldValue('');
    setTimeout(() => searchInputRef.current?.focus(), 20);
  };

  const insertFieldIntoNotesLine = (field: QuickFieldDef) => {
    const lines = notesValue.split('\n');
    lines[lines.length - 1] = `${field.label}: `;
    onNotesChange(lines.join('\n'));
  };

  const applyParsedText = (text: string) => {
    const parsed = parsePastedCandidateDetails(text);
    const parsedEntries = Object.entries(parsed).filter(([, v]) => v !== undefined && String(v).trim() !== '');

    if (onApplyParsed && parsedEntries.length > 0) {
      onApplyParsed(parsed);
    } else if (parsedEntries.length > 0) {
      if (parsed.name) onApplyField('name', parsed.name);
      if (parsed.phone) onApplyField('phone', parsed.phone);
      if (parsed.email) onApplyField('email', parsed.email);
      if (parsed.whatsappNo) onApplyField('whatsappNo', parsed.whatsappNo);
      if (parsed.location) onApplyField('location', parsed.location);
      if (parsed.state) onApplyField('state', parsed.state);
      if (parsed.residentialAddress) onApplyField('residentialAddress', parsed.residentialAddress);
      if (parsed.educationDegree) onApplyField('highestEducation', parsed.educationDegree);
      if (parsed.totalExperienceYears) onApplyField('totalExperienceYears', parsed.totalExperienceYears);
      if (parsed.currentTitle) onApplyField('currentTitle', parsed.currentTitle);
      if (parsed.currentCompanyName) onApplyField('currentCompanyName', parsed.currentCompanyName);
      if (parsed.hrName) onApplyField('hrName', parsed.hrName);
      if (parsed.hrContactNo) onApplyField('hrContactNo', parsed.hrContactNo);
      if (parsed.reference1Name) onApplyField('reference1Name', parsed.reference1Name);
      if (parsed.reference1Mobile) onApplyField('reference1Mobile', parsed.reference1Mobile);
      if (parsed.reference2Name) onApplyField('reference2Name', parsed.reference2Name);
      if (parsed.reference2Mobile) onApplyField('reference2Mobile', parsed.reference2Mobile);
      if (parsed.referenceGivenBy) onApplyField('referenceGivenBy', parsed.referenceGivenBy);
      if (parsed.currentSalary) onApplyField('currentSalary', parsed.currentSalary);
      if (parsed.expectedSalary) onApplyField('expectedSalary', parsed.expectedSalary);
      if (parsed.noticePeriod) onApplyField('noticePeriod', parsed.noticePeriod);
      if (parsed.skills) onApplyField('skills', parsed.skills);
      if (parsed.dob) onApplyField('dob', parsed.dob);
      if (parsed.gender) onApplyField('gender', parsed.gender);
      if (parsed.maritalStatus) onApplyField('maritalStatus', parsed.maritalStatus);
      if (parsed.registrationAmount) onApplyField('registrationAmount', parsed.registrationAmount);
      if (parsed.paymentMode) onApplyField('paymentMode', parsed.paymentMode);
    }

    let extraSynced = 0;
    for (const rawLine of text.split(/\r?\n/)) {
      const colonIdx = rawLine.indexOf(':');
      if (colonIdx <= 0) continue;
      const rawKey = rawLine.slice(0, colonIdx).trim().toLowerCase();
      const rawVal = rawLine.slice(colonIdx + 1).trim();
      if (!rawVal) continue;
      const matched = CANDIDATE_QUICK_FIELDS.find(
        (f) =>
          f.label.toLowerCase() === rawKey ||
          f.key.toLowerCase() === rawKey ||
          f.aliases.some((a) => a === rawKey || rawKey.includes(a))
      );
      if (matched && !(matched.key in parsed) && matched.key !== 'highestEducation') {
        onApplyField(matched.key, rawVal);
        extraSynced++;
      }
    }

    const totalSynced = parsedEntries.length + extraSynced;
    if (totalSynced > 0) {
      setJustApplied(`Fetched ${totalSynced} field(s)`);
      setTimeout(() => setJustApplied(null), 2500);
    }
  };

  const syncAllLinesToFields = () => {
    applyParsedText(notesValue);
  };

  return (
    <div className="space-y-2.5 w-full max-w-full min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="text-[10px] uppercase font-bold tracking-wider text-[#73766C] block">
          {label}
        </label>
        {justApplied && (
          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
            <Check className="w-3 h-3" />
            {justApplied}
          </span>
        )}
      </div>

      {/* Fast Quick-Field Autocomplete Bar */}
      <div className="rounded-xl border border-[#D5D9CC] bg-[#F8F9F5] p-2.5 space-y-2 w-full max-w-full min-w-0 box-border">
        <div className="flex flex-col gap-2 w-full min-w-0">
          <div className="relative w-full min-w-0">
            <Sparkles className="w-3.5 h-3.5 text-[#8FB305] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={searchInputRef}
              type="text"
              value={fieldQuery}
              onChange={(e) => {
                setFieldQuery(e.target.value);
                setSelectedField(null);
              }}
              onKeyDown={(e) => {
                if ((e.key === 'Enter' || e.key === 'Tab') && matchingFields.length > 0 && !selectedField) {
                  e.preventDefault();
                  selectQuickField(matchingFields[0]);
                }
              }}
              placeholder="Quick fill: type field (e.g. whatsapp, dob, address, ref...)"
              className="h-9 w-full min-w-0 box-border rounded-lg border border-[#D5D9CC] bg-white pl-8 pr-2.5 text-xs text-[#111215] placeholder-[#73766C] focus:border-[#111215] outline-none"
            />
          </div>

          {selectedField && (
            <div className="flex items-center gap-1.5 w-full min-w-0">
              <input
                ref={valueInputRef}
                type={selectedField.inputType || 'text'}
                value={fieldValue}
                onChange={(e) => setFieldValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    commitQuickFieldValue();
                  }
                }}
                placeholder={`Enter ${selectedField.label}...`}
                className="h-9 flex-1 min-w-0 box-border rounded-lg border border-[#111215] bg-white px-2.5 text-xs font-semibold text-[#111215] placeholder-[#73766C] outline-none"
              />
              <button
                type="button"
                onClick={commitQuickFieldValue}
                style={{ backgroundColor: '#D4F82C', color: '#111215', border: '1px solid #8FB305' }}
                className="inline-flex h-9 items-center gap-1 rounded-lg px-3 text-xs font-bold cursor-pointer shrink-0 shadow-2xs"
              >
                <CornerDownLeft className="w-3 h-3" style={{ color: '#111215' }} />
                <span style={{ color: '#111215' }}>Apply</span>
              </button>
            </div>
          )}
        </div>

        {/* Autocomplete Field Recommendations (always high-contrast dark text) */}
        {!selectedField && (matchingFields.length > 0 || !fieldQuery.trim()) && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <span className="text-[11px] font-bold" style={{ color: '#575A51' }}>
              {matchingFields.length > 0 ? 'Select field:' : 'Quick fields:'}
            </span>
            {(matchingFields.length > 0 ? matchingFields : quickPresetFields).map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => selectQuickField(f)}
                style={{ backgroundColor: '#FFFFFF', color: '#111215', border: '1px solid #D5D9CC' }}
                className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors hover:bg-[#D4F82C]/40 cursor-pointer shadow-2xs"
              >
                <span style={{ color: '#111215' }}>{f.label}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Main Recruiter Notes Textarea */}
      <textarea
        rows={4}
        value={notesValue}
        onChange={(e) => {
          const nextText = e.target.value;
          onNotesChange(nextText);
          if (nextText.includes(':') && nextText.split(/\r?\n/).filter((l) => l.includes(':')).length >= 2) {
            applyParsedText(nextText);
          }
        }}
        placeholder={placeholder || 'Paste all candidate details (e.g. Candidate Name :, Candidate Mob. No:, Candidate Email Id:, Current Location :, Education Qualification:, Work Experience/ Field :, Current Designation:, Current Company :, HR Name:, HR Contact No:, Current CTC (Overall) :, Notice Period :, Expected Salary :, Permanent Location :)...'}
        style={{ color: '#111215' }}
        className="w-full min-w-0 box-border rounded-xl border border-[#E4E7DC] bg-[#F8F9F5] p-3 text-xs text-[#111215] placeholder-[#73766C] focus:border-[#111215] focus:bg-white outline-none transition-colors"
      />

      {/* Inline suggestions while typing directly in textarea */}
      {textareaSuggestions.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-bold" style={{ color: '#575A51' }}>Insert field:</span>
          {textareaSuggestions.map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => insertFieldIntoNotesLine(f)}
              style={{ backgroundColor: '#FFFFFF', color: '#111215', border: '1px solid #D5D9CC' }}
              className="inline-flex items-center rounded-full px-2.5 py-1 text-[10px] font-semibold transition-colors hover:bg-[#D4F82C]/40 cursor-pointer"
            >
              <span style={{ color: '#111215' }}>{f.label}:</span>
            </button>
          ))}
        </div>
      )}

      {/* Bottom Sync Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
        <div>
          {justApplied && (
            <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-full">
              <Check className="w-3 h-3" />
              {justApplied}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={syncAllLinesToFields}
          disabled={!notesValue.includes(':')}
          style={{ backgroundColor: '#D4F82C', color: '#111215' }}
          className="inline-flex items-center gap-1.5 text-xs font-bold px-3.5 py-1.5 rounded-full transition-opacity cursor-pointer shadow-2xs disabled:opacity-40 disabled:cursor-not-allowed"
          title="Apply all 'Field: Value' lines from notes into candidate fields"
        >
          <Wand2 className="w-3.5 h-3.5" />
          <span>Sync Notes to Fields</span>
        </button>
      </div>
    </div>
  );
};
