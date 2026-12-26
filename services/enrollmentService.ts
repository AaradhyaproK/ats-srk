import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { jsPDF } from 'jspdf';
import { db } from './firebase';

const ENROLLMENT_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const randomCode = (length: number, charset = ENROLLMENT_CHARS): string => {
  const bytes = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  let out = '';
  for (let i = 0; i < length; i++) {
    out += charset[bytes[i] % charset.length];
  }
  return out;
};

/**
 * Generates a unique Enrollment Number (e.g. SRK26-A7K9M2) verified against Firestore.
 */
export const generateUniqueEnrollmentNumber = async (): Promise<string> => {
  const yearPrefix = String(new Date().getFullYear()).slice(-2);
  for (let attempt = 0; attempt < 6; attempt++) {
    const candidateCode = `SRK${yearPrefix}-${randomCode(6)}`;
    try {
      const snap = await getDocs(
        query(collection(db, 'resumeDumpCandidates'), where('enrollmentNumber', '==', candidateCode), limit(1))
      );
      if (snap.empty) {
        return candidateCode;
      }
    } catch {
      return candidateCode;
    }
  }
  return `SRK${yearPrefix}-${randomCode(6)}${Date.now().toString().slice(-2)}`;
};

export const generateSignatureToken = (): string => {
  const tokenChars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  return randomCode(24, tokenChars);
};

export const getEnrollmentSignatureLink = (token: string): string => {
  if (typeof window === 'undefined') return `/enrollment-sign/${token}`;
  return `${window.location.origin}/enrollment-sign/${token}`;
};

/**
 * Downscales and compresses a signature canvas to a lightweight JPEG data URL
 * so the generated consent PDF stays minimal in size.
 */
export const compressSignatureCanvas = (sourceCanvas: HTMLCanvasElement): string => {
  const maxW = 420;
  const maxH = 140;
  const ratio = Math.min(maxW / sourceCanvas.width, maxH / sourceCanvas.height, 1);
  const targetW = Math.max(1, Math.round(sourceCanvas.width * ratio));
  const targetH = Math.max(1, Math.round(sourceCanvas.height * ratio));

  const tempCanvas = document.createElement('canvas');
  tempCanvas.width = targetW;
  tempCanvas.height = targetH;
  const ctx = tempCanvas.getContext('2d');
  if (!ctx) return sourceCanvas.toDataURL('image/jpeg', 0.72);

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.drawImage(sourceCanvas, 0, 0, targetW, targetH);
  return tempCanvas.toDataURL('image/jpeg', 0.75);
};

/**
 * Compresses an uploaded photo File/Image to a lightweight JPEG data URL for PDF embedding.
 */
export const compressPhotoFileToJpeg = (file: File): Promise<string> => {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const maxDim = 260;
      const ratio = Math.min(maxDim / img.width, maxDim / img.height, 1);
      const w = Math.max(1, Math.round(img.width * ratio));
      const h = Math.max(1, Math.round(img.height * ratio));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return reject(new Error('Canvas unavailable'));
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      resolve(canvas.toDataURL('image/jpeg', 0.72));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Failed to load photo'));
    };
    img.src = url;
  });
};

/**
 * Builds a compressed, minimal-size A4 PDF matching the
 * "SRK Training Centre & Job Placement — Candidate Details" paper form,
 * including all candidate data, optional photo, and drawn signature.
 */
export const generateCompressedEnrollmentPdf = (
  candidate: Record<string, any>,
  signatureJpegDataUrl: string,
  signedAtIso: string,
  photoJpegDataUrl?: string
): Blob => {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 15;
  const contentWidth = pageWidth - margin * 2;
  let y = 16;

  // Outer form border
  doc.setDrawColor(40, 40, 40);
  doc.setLineWidth(0.4);
  doc.rect(margin - 3, 10, contentWidth + 6, 275);

  // Top Title: SRK Training Centre & Job Placement
  doc.setTextColor(17, 18, 21);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text('SRK Training Centre & Job Placement', pageWidth / 2, y, { align: 'center' });
  y += 6;

  // Sub-header row: SRK Multiservices | Candidate Details | PHOTO box
  doc.setFontSize(14);
  doc.text('SRK', margin + 2, y + 7);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text('Multiservices', margin + 2, y + 12);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13.5);
  doc.text('Candidate Details', pageWidth / 2 - 4, y + 10, { align: 'center' });

  // PHOTO box (top right)
  const photoBoxX = pageWidth - margin - 26;
  const photoBoxY = y - 1;
  doc.setDrawColor(40, 40, 40);
  doc.roundedRect(photoBoxX, photoBoxY, 26, 30, 2, 2);
  if (photoJpegDataUrl) {
    try {
      doc.addImage(photoJpegDataUrl, 'JPEG', photoBoxX + 1, photoBoxY + 1, 24, 28, undefined, 'FAST');
    } catch {
      doc.setFontSize(8);
      doc.text('PHOTO', photoBoxX + 13, photoBoxY + 16, { align: 'center' });
    }
  } else {
    doc.setFontSize(8.5);
    doc.text('PHOTO', photoBoxX + 13, photoBoxY + 16, { align: 'center' });
  }

  y += 19;

  // Enrollment No. rounded box
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('Enrollment No.', margin + 2, y + 5.5);
  doc.roundedRect(margin + 32, y, 56, 8, 2.5, 2.5);
  doc.setFont('courier', 'bold');
  doc.setFontSize(10);
  doc.text(String(candidate.enrollmentNumber || ''), margin + 35, y + 5.5);
  y += 15;

  // Helper to draw a paper-form line with label & value
  const drawFieldLine = (
    label: string,
    value: string,
    xStart: number,
    lineWidth: number,
    labelWidth: number
  ) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(30, 30, 30);
    doc.text(label, xStart, y);
    const valX = xStart + labelWidth;
    const valStr = String(value || '').trim();
    if (valStr) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.text(valStr.slice(0, 75), valX + 1, y - 0.5);
    }
    doc.setDrawColor(110, 110, 110);
    doc.setLineWidth(0.25);
    doc.line(valX, y + 1.2, xStart + lineWidth, y + 1.2);
  };

  const fullW = contentWidth - 4;
  const halfW = (fullW - 6) / 2;

  // 1. Candidate Name
  drawFieldLine('Candidate Name :-', candidate.name || '', margin + 2, fullW, 33);
  y += 9;

  // 2. Mobile No. & WhatsApp No.
  drawFieldLine('Mobile No. :-', candidate.phone || '', margin + 2, halfW, 24);
  drawFieldLine('WhatsApp No. :-', candidate.whatsappNo || candidate.phone || '', margin + 2 + halfW + 6, halfW, 30);
  y += 9;

  // 3. Residential Address (2 lines if needed)
  const addr = String(candidate.residentialAddress || candidate.location || '');
  const addrLines = doc.splitTextToSize(addr, fullW - 38);
  drawFieldLine('Residential Address -', addrLines[0] || '', margin + 2, fullW, 36);
  y += 8;
  drawFieldLine('', addrLines[1] || '', margin + 2, fullW, 0);
  y += 9;

  // 4. Reference 1
  drawFieldLine('Reference Name :-', candidate.reference1Name || '', margin + 2, halfW + 10, 32);
  drawFieldLine('Mobile No. :-', candidate.reference1Mobile || '', margin + 2 + halfW + 16, halfW - 10, 24);
  y += 9;

  // 5. Reference 2
  drawFieldLine('Reference Name :-', candidate.reference2Name || '', margin + 2, halfW + 10, 32);
  drawFieldLine('Mobile No. :-', candidate.reference2Mobile || '', margin + 2 + halfW + 16, halfW - 10, 24);
  y += 9;

  // 6. Date of Birth
  drawFieldLine('Date of Birth -', candidate.dob || candidate.dateOfBirth || '', margin + 2, halfW + 15, 26);
  y += 9;

  // 7. Experience / Fresher
  const expYears = Number(candidate.totalExperienceYears || 0);
  const expMonths = Number(candidate.experienceMonths || 0);
  const expText = expYears === 0 && expMonths === 0 ? 'Fresher (0 Years / 0 Months)' : `${expYears} Years / ${expMonths} Months`;
  drawFieldLine('Experience / Fresher', expText, margin + 2, fullW, 38);
  y += 9;

  // 8. Gender & Marital Status
  drawFieldLine('Gender :-', candidate.gender || 'Male/Female', margin + 2, halfW, 20);
  drawFieldLine('Marital Status :-', candidate.maritalStatus || 'Married/Unmarried', margin + 2 + halfW + 6, halfW, 30);
  y += 9;

  // 9. E-mail Id
  drawFieldLine('E-mail Id :-', candidate.email || '', margin + 2, fullW, 22);
  y += 9;

  // 10. Educational Details (2 lines)
  const eduText =
    candidate.highestEducation ||
    (Array.isArray(candidate.education)
      ? candidate.education
          .map((e: any) => [e?.degree, e?.institution, e?.year].filter(Boolean).join(' - '))
          .filter(Boolean)
          .join(', ')
      : '');
  const eduLines = doc.splitTextToSize(eduText, fullW - 38);
  drawFieldLine('Educational Details :-', eduLines[0] || '', margin + 2, fullW, 38);
  y += 8;
  drawFieldLine('', eduLines[1] || '', margin + 2, fullW, 0);
  y += 9;

  // 11. Other Courses
  const coursesText = candidate.otherCourses || (Array.isArray(candidate.skills) ? candidate.skills.slice(0, 10).join(', ') : '');
  const courseLines = doc.splitTextToSize(coursesText, fullW - 30);
  drawFieldLine('Other Courses :-', courseLines[0] || '', margin + 2, fullW, 30);
  y += 8;
  drawFieldLine('', courseLines[1] || '', margin + 2, fullW, 0);
  y += 9;

  // 12. Current Company
  drawFieldLine('Current Company -', candidate.currentCompanyName || candidate.company || '', margin + 2, fullW, 34);
  y += 9;

  // 13. Job Profile
  drawFieldLine('Job Profile -', candidate.currentTitle || candidate.designation || '', margin + 2, fullW, 24);
  y += 9;

  // 14. Current Salary/CTC
  drawFieldLine('Current Salary/CTC -', candidate.currentSalary || '', margin + 2, fullW, 36);
  y += 9;

  // 15. Expected Salary/CTC
  drawFieldLine('Expected Salary/CTC -', candidate.expectedSalary || '', margin + 2, fullW, 38);
  y += 9;

  // 16. Notice Period
  drawFieldLine('Notice Period -', candidate.noticePeriod || '', margin + 2, fullW, 28);
  y += 9;

  // 17. Additional Resume note
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(8.5);
  doc.setTextColor(70, 70, 70);
  const resumeLabel = candidate.resumeFileName
    ? `(Attached Resume: ${String(candidate.resumeFileName).slice(0, 55)})`
    : '(Attach Additional Resume)';
  doc.text(resumeLabel, margin + 2, y);
  y += 8;

  // 18. Reference Given By
  drawFieldLine('Reference Given By -', candidate.referenceGivenBy || '', margin + 2, fullW, 36);
  y += 14;

  // 19. Bottom row: Dated & Candidate Signature
  const signedDate = new Date(signedAtIso);
  const formattedDate = `${String(signedDate.getDate()).padStart(2, '0')} / ${String(
    signedDate.getMonth() + 1
  ).padStart(2, '0')} / ${signedDate.getFullYear()}`;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(30, 30, 30);
  doc.text(`Dated :  ${formattedDate}`, margin + 2, y + 12);

  // Signature image above "Candidate Signature" line
  const sigX = pageWidth - margin - 68;
  try {
    doc.addImage(signatureJpegDataUrl, 'JPEG', sigX + 4, y - 4, 58, 16, undefined, 'FAST');
  } catch {
    // ignore
  }
  doc.setDrawColor(40, 40, 40);
  doc.line(sigX, y + 13, sigX + 64, y + 13);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('Candidate Signature', sigX + 32, y + 18, { align: 'center' });

  return doc.output('blob');
};

/**
 * Generates a Registration Payment Receipt PDF dynamically from Firestore candidate data
 * (generated on-demand in browser; NOT stored in Cloudinary).
 */
export const generateRegistrationReceiptPdf = (candidate: Record<string, any>): Blob => {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a5',
    compress: true,
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 12;
  const contentWidth = pageWidth - margin * 2;
  let y = 14;

  // Header
  doc.setFillColor(17, 18, 21);
  doc.rect(margin, y - 5, contentWidth, 20, 'F');
  doc.setTextColor(212, 248, 44);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('SRK Training Centre & Job Placement', pageWidth / 2, y + 2, { align: 'center' });
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text('SRK Multiservices • REGISTRATION RECEIPT', pageWidth / 2, y + 9, { align: 'center' });
  y += 22;

  const receiptNo = candidate.enrollmentNumber
    ? `REC-${String(candidate.enrollmentNumber).replace(/[^A-Z0-9-]/gi, '')}`
    : `REC-${String(candidate.id || '0001').slice(-6).toUpperCase()}`;

  const dateVal = candidate.enrollmentSignedAtIso || candidate.createdAt?.toDate?.()?.toISOString?.() || new Date().toISOString();
  const formattedDate = new Date(dateVal).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  doc.setTextColor(17, 18, 21);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text(`Receipt No: ${receiptNo}`, margin + 2, y);
  doc.text(`Date: ${formattedDate}`, pageWidth - margin - 2, y, { align: 'right' });
  y += 7;

  doc.setDrawColor(200, 204, 196);
  doc.line(margin, y, pageWidth - margin, y);
  y += 8;

  const addRow = (label: string, value: string) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(90, 95, 88);
    doc.text(label, margin + 2, y);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(17, 18, 21);
    doc.text(value || '—', margin + 46, y);
    y += 7.5;
  };

  addRow('Enrollment No.:', String(candidate.enrollmentNumber || 'N/A'));
  addRow('Candidate Name:', String(candidate.name || 'Candidate'));
  addRow('Mobile No.:', String(candidate.phone || '—'));
  addRow('Email Address:', String(candidate.email || '—'));
  addRow('Applied / Job Profile:', String(candidate.currentTitle || candidate.designation || '—'));

  y += 2;
  doc.setFillColor(244, 245, 240);
  doc.roundedRect(margin, y, contentWidth, 22, 2, 2, 'F');
  y += 7;
  addRow(
    'Registration Amount:',
    candidate.registrationAmount ? `Rs. ${candidate.registrationAmount}` : 'Rs. 0 (Free / Waived)'
  );
  addRow('Mode of Payment:', String(candidate.paymentMode || 'Cash'));
  y += 6;

  doc.setFont('helvetica', 'italic');
  doc.setFontSize(8);
  doc.setTextColor(90, 95, 88);
  doc.text('This is a computer-generated receipt created from SRK Placement database.', pageWidth / 2, y + 6, {
    align: 'center',
  });

  return doc.output('blob');
};

/**
 * Generates an Interview Call Letter PDF dynamically from Firestore candidate & scheduled interview data.
 */
export const generateInterviewCallLetterPdf = (
  candidate: Record<string, any>,
  application: Record<string, any>
): Blob => {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 16;
  const contentWidth = pageWidth - margin * 2;
  let y = 18;

  // Header Banner
  doc.setFillColor(17, 18, 21);
  doc.rect(margin, y - 6, contentWidth, 24, 'F');
  doc.setTextColor(212, 248, 44);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text('SRK Training Centre & Job Placement', pageWidth / 2, y + 3, { align: 'center' });
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text('OFFICIAL INTERVIEW CALL LETTER', pageWidth / 2, y + 11, { align: 'center' });
  y += 26;

  const sched = application?.scheduledInterview || {};
  const issueDate = new Date().toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const refNo = candidate.enrollmentNumber
    ? `CALL-${String(candidate.enrollmentNumber).replace(/[^A-Z0-9-]/gi, '')}`
    : `CALL-${String(application?.id || candidate?.id || '0001').slice(-6).toUpperCase()}`;

  doc.setTextColor(17, 18, 21);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(`Ref No: ${refNo}`, margin, y);
  doc.text(`Issued On: ${issueDate}`, pageWidth - margin, y, { align: 'right' });
  y += 7;

  doc.setDrawColor(200, 204, 196);
  doc.line(margin, y, pageWidth - margin, y);
  y += 9;

  // Greeting
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);
  doc.text(`Dear ${String(candidate?.name || 'Candidate')},`, margin, y);
  y += 6;
  const introText = `Congratulations! You have been shortlisted and invited for an interview for the position of ${String(
    application?.jobTitle || 'Role'
  )}${application?.companyName ? ` at ${application.companyName}` : ''}. Please find your interview schedule and contact details below:`;
  const introLines = doc.splitTextToSize(introText, contentWidth);
  doc.text(introLines, margin, y);
  y += introLines.length * 5.2 + 5;

  // Details Box
  const addRow = (label: string, value: string) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(90, 95, 88);
    doc.text(label, margin + 4, y);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(17, 18, 21);
    const valLines = doc.splitTextToSize(value || '—', contentWidth - 56);
    doc.text(valLines, margin + 52, y);
    y += Math.max(7.5, valLines.length * 5 + 2.5);
  };

  doc.setFillColor(248, 249, 245);
  doc.roundedRect(margin, y - 4, contentWidth, sched.googleMapsUrl ? 104 : 92, 3, 3, 'F');
  y += 3;

  addRow('Enrollment ID:', String(candidate?.enrollmentNumber || 'N/A'));
  addRow('Candidate Name:', String(candidate?.name || 'Candidate'));
  addRow('Job Role:', String(application?.jobTitle || '—'));
  addRow('Company:', String(application?.companyName || 'Hiring Partner'));
  addRow('Interview Date:', String(sched.date || 'To be confirmed'));
  addRow('Interview Time:', String(sched.time || 'To be confirmed'));
  addRow('Location / Venue:', String(sched.location || (sched.link ? 'Online (Video Call)' : 'To be confirmed')));
  if (sched.googleMapsUrl) {
    addRow('Google Maps:', String(sched.googleMapsUrl));
  }
  if (sched.link) {
    addRow('Meeting Link:', String(sched.link));
  }
  addRow('Contact Person:', String(sched.contactPerson || sched.interviewer || 'HR / Placement Desk'));
  addRow('Contact Number:', String(sched.contactNumber || '—'));

  y += 6;
  if (sched.notes) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(17, 18, 21);
    doc.text('Instructions & Notes:', margin, y);
    y += 5;
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(70, 75, 70);
    const noteLines = doc.splitTextToSize(String(sched.notes), contentWidth);
    doc.text(noteLines, margin, y);
    y += noteLines.length * 5 + 6;
  }

  doc.setDrawColor(220, 224, 216);
  doc.line(margin, y, pageWidth - margin, y);
  y += 7;

  doc.setFont('helvetica', 'italic');
  doc.setFontSize(8.5);
  doc.setTextColor(90, 95, 88);
  doc.text(
    'Please carry a printed or digital copy of this Call Letter, your updated resume, and a valid government ID proof.',
    margin,
    y
  );

  return doc.output('blob');
};
