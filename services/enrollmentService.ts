import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { jsPDF } from 'jspdf';
import { SRK_LOGO_PNG_DATA_URL, SRK_LOGO_ASPECT_RATIO } from './srkLogoData';
import { db } from './firebase';
import { uploadToCloudinary } from './api';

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
 * Generates a unique Enrollment Number in DDMMYY-NN format (e.g. 271226-01)
 * verified against Firestore.
 */
export const generateUniqueEnrollmentNumber = async (): Promise<string> => {
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yy = String(now.getFullYear()).slice(-2);
  const datePrefix = `${dd}${mm}${yy}`;

  let nextSeq = 1;
  try {
    const snap = await getDocs(
      query(
        collection(db, 'resumeDumpCandidates'),
        where('enrollmentNumber', '>=', `${datePrefix}-00`),
        where('enrollmentNumber', '<=', `${datePrefix}-9999`),
        limit(200)
      )
    );
    snap.docs.forEach((d) => {
      const val = String(d.data()?.enrollmentNumber || '').trim();
      const match = val.match(new RegExp(`^${datePrefix}-(\\d+)$`));
      if (match && match[1]) {
        const num = parseInt(match[1], 10);
        if (Number.isFinite(num) && num >= nextSeq) {
          nextSeq = num + 1;
        }
      }
    });
  } catch {
    // Fallback to sequence 01 if query fails
  }

  for (let attempt = 0; attempt < 10; attempt++) {
    const candidateCode = `${datePrefix}-${String(nextSeq + attempt).padStart(2, '0')}`;
    try {
      const check = await getDocs(
        query(collection(db, 'resumeDumpCandidates'), where('enrollmentNumber', '==', candidateCode), limit(1))
      );
      if (check.empty) {
        return candidateCode;
      }
    } catch {
      return candidateCode;
    }
  }
  return `${datePrefix}-${String(nextSeq).padStart(2, '0')}`;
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
const signatureBgCache = new Map<string, string>();

/**
 * Removes white / light-gray backgrounds from a signature canvas and crops tight to ink strokes.
 */
export const cleanAndCropSignatureCanvas = (sourceCanvas: HTMLCanvasElement): string => {
  const w = sourceCanvas.width;
  const h = sourceCanvas.height;
  if (!w || !h) return sourceCanvas.toDataURL('image/png');

  const work = document.createElement('canvas');
  work.width = w;
  work.height = h;
  const ctx = work.getContext('2d');
  if (!ctx) return sourceCanvas.toDataURL('image/png');
  ctx.drawImage(sourceCanvas, 0, 0);

  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;

  // Check if the image already has a transparent background (e.g. transparent PNG or drawn canvas)
  let transparentCount = 0;
  const totalPixels = w * h;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] < 10) transparentCount++;
  }
  const alreadyTransparent = totalPixels > 0 && transparentCount / totalPixels > 0.05;

  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const a = data[i + 3];

      if (alreadyTransparent) {
        if (a > 5) {
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
        continue;
      }

      if (a < 15) {
        data[i + 3] = 0;
        continue;
      }

      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const sat = maxC - minC;

      // Paper background has low saturation and medium/high brightness (handles gray paper shadows too)
      if (sat < 28 && minC > 115) {
        data[i + 3] = 0;
        continue;
      }
      if (sat < 40 && minC > 135) {
        const alphaScale = Math.max(0, Math.min(1, (165 - minC) / 30));
        data[i + 3] = Math.round(a * alphaScale);
      }

      if (data[i + 3] > 20) {
        data[i] = Math.max(0, Math.round(r * 0.85));
        data[i + 1] = Math.max(0, Math.round(g * 0.85));
        data[i + 2] = Math.min(255, Math.round(b * 1.05));
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (!alreadyTransparent) {
    ctx.putImageData(imgData, 0, 0);
  }

  if (maxX < minX || maxY < minY) {
    return work.toDataURL('image/png');
  }

  const pad = 6;
  const sx = Math.max(0, minX - pad);
  const sy = Math.max(0, minY - pad);
  const sw = Math.min(w - sx, maxX - minX + 1 + pad * 2);
  const sh = Math.min(h - sy, maxY - minY + 1 + pad * 2);

  const out = document.createElement('canvas');
  const maxOutW = 1200;
  const scale = Math.min(1, maxOutW / Math.max(1, sw));
  out.width = Math.max(1, Math.round(sw * scale));
  out.height = Math.max(1, Math.round(sh * scale));
  const outCtx = out.getContext('2d');
  if (!outCtx) return work.toDataURL('image/png');
  outCtx.imageSmoothingEnabled = true;
  outCtx.imageSmoothingQuality = 'high';
  outCtx.clearRect(0, 0, out.width, out.height);
  outCtx.drawImage(work, sx, sy, sw, sh, 0, 0, out.width, out.height);
  return out.toDataURL('image/png');
};

/**
 * Uploads a cleaned signature dataUrl to Cloudinary and returns the hosted HTTPS URL.
 * Falls back to the original value if already an HTTPS URL or if upload fails.
 */
export const uploadSignatureDataUrlToCloudinary = async (sigValue?: string): Promise<string> => {
  const raw = String(sigValue || '').trim();
  if (!raw || raw.startsWith('http://') || raw.startsWith('https://')) return raw;
  if (!raw.startsWith('data:image/')) return raw;

  try {
    const res = await fetch(raw);
    const blob = await res.blob();
    const url = await uploadToCloudinary(blob, 'image');
    return url || raw;
  } catch (err) {
    console.warn('Cloudinary signature upload fallback:', err);
    return raw;
  }
};

/**
 * Strips white/light background and tight-crops an existing data:image or HTTPS signature URL.
 */
export const removeSignatureBackgroundFromDataUrl = async (dataUrl?: string): Promise<string> => {
  const raw = String(dataUrl || '').trim();
  if (!raw || (!raw.startsWith('data:image/') && !raw.startsWith('http://') && !raw.startsWith('https://'))) {
    return raw;
  }
  const cached = signatureBgCache.get(raw);
  if (cached) return cached;

  return new Promise<string>((resolve) => {
    const img = new Image();
    if (raw.startsWith('http://') || raw.startsWith('https://')) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => {
      try {
        const maxW = 1200;
        const maxH = 500;
        const ratio = Math.min(maxW / Math.max(1, img.width), maxH / Math.max(1, img.height), 1);
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * ratio));
        canvas.height = Math.max(1, Math.round(img.height * ratio));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(raw);
          return;
        }
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const cleaned = cleanAndCropSignatureCanvas(canvas);
        signatureBgCache.set(raw, cleaned);
        resolve(cleaned);
      } catch {
        resolve(raw);
      }
    };
    img.onerror = () => resolve(raw);
    img.src = raw;
  });
};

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

  // Sub-header row: SRK Crown Logo + Multiservices | Candidate Details | PHOTO box
  try {
    const logoH = 11.5;
    const logoW = logoH * SRK_LOGO_ASPECT_RATIO;
    doc.addImage(SRK_LOGO_PNG_DATA_URL, 'PNG', margin + 2, y + 1, logoW, logoH, undefined, 'FAST');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(87, 90, 81);
    doc.text('Multiservices', margin + 2, y + 15.5);
  } catch {
    doc.setFontSize(14);
    doc.text('SRK', margin + 2, y + 7);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.text('Multiservices', margin + 2, y + 12);
  }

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

  // 4. Emergency Contact 1
  drawFieldLine('Emergency Contact :-', candidate.reference1Name || '', margin + 2, halfW + 10, 36);
  drawFieldLine('Mobile No. :-', candidate.reference1Mobile || '', margin + 2 + halfW + 16, halfW - 10, 24);
  y += 9;

  // 5. Emergency Contact 2
  drawFieldLine('Emergency Contact :-', candidate.reference2Name || '', margin + 2, halfW + 10, 36);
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

  // =========================================================================
  // PAGE 2: Terms and Conditions: (Read Carefully) — Reuses same signature
  // =========================================================================
  doc.addPage();
  const tMargin = 15;
  const tBoxW = pageWidth - tMargin * 2;
  doc.setDrawColor(35, 35, 35);
  doc.setLineWidth(0.5);
  doc.roundedRect(tMargin - 2, 12, tBoxW + 4, 272, 4, 4, 'S');

  let ty = 25;
  doc.setTextColor(17, 18, 21);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text('Terms and Conditions: (Read Carefully)', pageWidth / 2, ty, { align: 'center' });
  ty += 12;

  const validityPlan = String(
    candidate.enrollmentPlan || candidate.profile?.enrollmentPlan || '1 Year Enrollment'
  ).trim();

  // Clause 1 with Validity Period Box
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text('1.  Enrollment Validity period is', tMargin + 2, ty);
  const boxX = tMargin + 56;
  const boxY = ty - 5.2;
  doc.setDrawColor(50, 50, 50);
  doc.setLineWidth(0.35);
  doc.rect(boxX, boxY, 56, 7.2);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(validityPlan, boxX + 28, ty - 0.3, { align: 'center' });
  ty += 10;

  const clauses: string[] = [
    '2.  In Enrollment period will give Unlimited interview calls to the candidate, If candidate collect the call letter & not attend given interview will charge Rs.200/- as penalty for 1 interview.',
    '3.  SRK Placement will not be responsible for candidate failure in interview because candidate Selection depend on his/her own abilities as well as education, experience, personality, efforts, knowledge, etc.',
    '4.  Job appointment would be as per company rules.',
    '5.  After selection of candidate SRK charges 50% of monthly CTC so the candidate have to pay this amount after selection before joining.',
    '6.  If Company / Employer pay Consultancy/Placement charges then Candidate must work at least 6 months after joining the company, and Candidate have to pay decided service charge to SRK Multiservices before joining if Applicable.',
    '7.  After joining the Company if the Company Terminate the candidate after joining because of his/her inappropriate behaviour/Insubordination/Lack of technical knowledge/experience, And if the company pay salary to candidate then he/she have to pay decided consultancy or placement charges to the SRK Multiservices.',
    '8.  If Candidate left the job after Joining / refused to join after accept the offer then, candidate have to pay decided amount to SRK Multiservices.',
    '9.  Enrollment, Consultancy & Service charges are not refundable in any case.',
  ];

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.8);
  const textMaxW = tBoxW - 6;
  clauses.forEach((clause) => {
    const wrapped = doc.splitTextToSize(clause, textMaxW);
    doc.text(wrapped, tMargin + 2, ty);
    ty += wrapped.length * 5.2 + 4.2;
  });

  // Middle Signature ("Candidate signature")
  ty += 8;
  const midSigX = pageWidth - tMargin - 64;
  try {
    doc.addImage(signatureJpegDataUrl, 'JPEG', midSigX + 4, ty - 6, 54, 15, undefined, 'FAST');
  } catch {}
  doc.setDrawColor(40, 40, 40);
  doc.line(midSigX, ty + 10, midSigX + 60, ty + 10);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text('Candidate signature', midSigX + 30, ty + 15.5, { align: 'center' });

  ty += 26;
  // Undertaking paragraph
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  const undertaking =
    'If there is any false payment commitment from my side, I am agree to deduct Consultancy charges and paid to SRK Multiservices from my current/ pending salary receivable from\nM/s ...................................................................................................................................................\nwhich will be appointed by SRK Multiservices on dated ............................................................';
  const underLines = doc.splitTextToSize(undertaking, textMaxW);
  doc.text(underLines, tMargin + 2, ty);
  ty += underLines.length * 5.5 + 14;

  // Bottom row: Candidate Name & Candidate Signature (reuses same signature)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(`Candidate Name:-  ${String(candidate.name || '')}`, tMargin + 2, ty + 8);
  doc.setDrawColor(100, 100, 100);
  doc.line(tMargin + 32, ty + 9.5, tMargin + 92, ty + 9.5);

  doc.text('Candidate Signature:', pageWidth - tMargin - 88, ty + 8);
  try {
    doc.addImage(signatureJpegDataUrl, 'JPEG', pageWidth - tMargin - 52, ty - 3, 48, 13, undefined, 'FAST');
  } catch {}
  doc.line(pageWidth - tMargin - 54, ty + 9.5, pageWidth - tMargin - 2, ty + 9.5);

  return doc.output('blob');
};

/**
 * Generates a Registration Payment Receipt PDF dynamically from Firestore candidate data
 * (generated on-demand in browser; NOT stored in Cloudinary).
 */
export const generateRegistrationReceiptPdf = (candidate: Record<string, any>): Blob => {
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a5',
    compress: true,
  });

  const pageWidth = doc.internal.pageSize.getWidth(); // 210mm
  const pageHeight = doc.internal.pageSize.getHeight(); // 148mm
  const margin = 10;
  const boxWidth = pageWidth - margin * 2;
  const boxHeight = pageHeight - margin * 2;

  // Outer Receipt Frame
  doc.setDrawColor(17, 18, 21);
  doc.setLineWidth(0.5);
  doc.rect(margin, margin, boxWidth, boxHeight);

  // Top "RECEIPT" Pill Badge
  const badgeW = 30;
  const badgeH = 6.5;
  const badgeX = (pageWidth - badgeW) / 2;
  doc.setFillColor(17, 18, 21);
  doc.roundedRect(badgeX, margin + 2, badgeW, badgeH, 1.5, 1.5, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('RECEIPT', pageWidth / 2, margin + 6.4, { align: 'center' });

  // Brand Mark ("SRK" Crown Logo) on Left
  try {
    const receiptLogoW = 27;
    const receiptLogoH = receiptLogoW / SRK_LOGO_ASPECT_RATIO;
    doc.addImage(SRK_LOGO_PNG_DATA_URL, 'PNG', margin + 4, margin + 10.5, receiptLogoW, receiptLogoH, undefined, 'FAST');
  } catch {
    doc.setTextColor(17, 18, 21);
    doc.setFont('times', 'bold');
    doc.setFontSize(25);
    doc.text('SRK', margin + 17, margin + 20, { align: 'center' });
  }

  // Company Title & Address Block (properly centered to the right of SRK mark)
  const headerCenterX = margin + 32 + (boxWidth - 34) / 2;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.text('SRK Placement & Multiservices', headerCenterX, margin + 15.5, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(40, 42, 46);
  doc.text(
    'Add.: 609, 6th floor, Vraj Capital, above Bank of India, Near GP sweets, Pathardi Phata, Nashik - 422 010',
    headerCenterX,
    margin + 20.5,
    { align: 'center' }
  );
  doc.text(
    'Mob.: 9767796660, 9604967666, 9604301646',
    headerCenterX,
    margin + 24.5,
    { align: 'center' }
  );
  doc.text(
    'Email : resume@srkmultiservices.com, srkmultiservices2021@gmail.com',
    headerCenterX,
    margin + 28.5,
    { align: 'center' }
  );

  // Header Divider
  let y = margin + 32;
  doc.setDrawColor(17, 18, 21);
  doc.setLineWidth(0.45);
  doc.line(margin, y, pageWidth - margin, y);

  // Helper to draw underlined field with single-line auto-fitted value
  const drawFieldLine = (
    label: string,
    value: string,
    xStart: number,
    xEnd: number,
    lineY: number,
    labelOffset?: number
  ) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(17, 18, 21);
    doc.text(label, xStart, lineY);
    const lblW = labelOffset ?? doc.getTextWidth(label) + 2;
    const valStart = xStart + lblW;
    doc.setDrawColor(60, 62, 66);
    doc.setLineWidth(0.3);
    doc.line(valStart, lineY + 1.2, xEnd, lineY + 1.2);
    if (value) {
      const maxW = Math.max(10, xEnd - valStart - 3);
      let fontSize = 9.5;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(fontSize);
      while (fontSize > 7.2 && doc.getTextWidth(value) > maxW) {
        fontSize -= 0.4;
        doc.setFontSize(fontSize);
      }
      let displayVal = value;
      if (doc.getTextWidth(displayVal) > maxW) {
        while (displayVal.length > 3 && doc.getTextWidth(`${displayVal}...`) > maxW) {
          displayVal = displayVal.slice(0, -1);
        }
        displayVal = `${displayVal.trimEnd()}...`;
      }
      doc.text(displayVal, valStart + 1.5, lineY - 0.3);
    }
  };

  const receiptNo = candidate.enrollmentNumber
    ? String(candidate.enrollmentNumber)
    : `SRK-${String(candidate.id || '0001').slice(-6).toUpperCase()}`;

  const dateVal =
    candidate.enrollmentSignedAtIso ||
    candidate.createdAt?.toDate?.()?.toISOString?.() ||
    new Date().toISOString();
  const formattedDate = new Date(dateVal).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });

  // Row 1: No. & Date
  y += 8.5;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(17, 18, 21);
  doc.text(`No.: ${receiptNo}`, margin + 6, y);
  doc.text(`Date : ${formattedDate}`, pageWidth - margin - 6, y, { align: 'right' });

  // Row 2: Candidate Name
  y += 9.5;
  drawFieldLine('Candidate Name:', String(candidate.name || ''), margin + 6, pageWidth - margin - 6, y);

  // Row 3: Mobile & Job Role
  y += 9.5;
  const midX = pageWidth / 2 + 4;
  drawFieldLine('Mobile.', String(candidate.phone || ''), margin + 6, midX - 4, y);
  drawFieldLine(
    'Job Role.',
    String(candidate.currentTitle || candidate.designation || candidate.jobRole || ''),
    midX,
    pageWidth - margin - 6,
    y
  );

  // Row 4: Qualification & Exp.
  y += 9.5;
  const expText =
    candidate.totalExperienceYears !== undefined && candidate.totalExperienceYears !== null && candidate.totalExperienceYears !== ''
      ? `${candidate.totalExperienceYears} Yrs`
      : String(candidate.experience || '');
  drawFieldLine(
    'Qualification',
    String(candidate.highestEducation || candidate.qualification || ''),
    margin + 6,
    midX - 4,
    y
  );
  drawFieldLine('Exp.', expText, midX, pageWidth - margin - 6, y);

  // Row 5: Transaction By
  y += 10;
  const paymentModeRaw = String(candidate.paymentMode || 'Cash').trim();
  const modes = ['Cash', 'Online', 'NEFT', 'Cheque', 'Other'];
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(17, 18, 21);
  let txX = margin + 6;
  doc.text('Transaction By:', txX, y);
  txX += doc.getTextWidth('Transaction By: ') + 1;

  modes.forEach((mode, idx) => {
    const isMatched =
      paymentModeRaw.toLowerCase() === mode.toLowerCase() ||
      (mode === 'Online' && /upi|gpay|phonepe|paytm|online/i.test(paymentModeRaw)) ||
      (mode === 'Other' && !modes.slice(0, 4).some((m) => m.toLowerCase() === paymentModeRaw.toLowerCase()) && !/upi|gpay|phonepe|paytm|online/i.test(paymentModeRaw));

    doc.setFont('helvetica', isMatched ? 'bold' : 'normal');
    const modeW = doc.getTextWidth(mode);
    if (isMatched) {
      doc.setFillColor(212, 248, 44);
      doc.roundedRect(txX - 1.2, y - 3.6, modeW + 2.4, 4.8, 0.8, 0.8, 'F');
    }
    doc.setTextColor(17, 18, 21);
    doc.text(mode, txX, y);
    txX += modeW;
    if (idx < modes.length - 1) {
      doc.setFont('helvetica', 'normal');
      doc.text(' / ', txX, y);
      txX += doc.getTextWidth(' / ');
    }
  });

  // Row 6: Payment Type & Enrollment Plan
  y += 8.5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(17, 18, 21);
  const enrollPlan = String(candidate.enrollmentPlan || candidate.profile?.enrollmentPlan || '').trim();
  const paymentTypeText = enrollPlan
    ? `Payment Type :- Enrollment Fees   |   Plan: ${enrollPlan}`
    : 'Payment Type :- Enrollment Fees';
  doc.text(paymentTypeText, margin + 6, y);

  // Bottom Left: Amount Pill Box
  y += 5;
  const pillX = margin + 6;
  const pillY = y;
  const pillW = 54;
  const pillH = 11.5;
  const capW = 13;

  doc.setDrawColor(17, 18, 21);
  doc.setLineWidth(0.55);
  doc.roundedRect(pillX, pillY, pillW, pillH, 2.5, 2.5, 'S');
  doc.setFillColor(17, 18, 21);
  doc.roundedRect(pillX, pillY, capW, pillH, 2.5, 2.5, 'F');
  doc.rect(pillX + capW - 2.5, pillY, 2.5, pillH, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('Rs.', pillX + capW / 2, pillY + 7.6, { align: 'center' });

  const amountText = candidate.registrationAmount
    ? `${candidate.registrationAmount}/-`
    : '0/-';
  doc.setTextColor(17, 18, 21);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text(amountText, pillX + capW + (pillW - capW) / 2, pillY + 7.8, { align: 'center' });

  // Bottom Left Note
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(17, 18, 21);
  doc.text('Note : our any charges is not refundable.', margin + 6, pillY + pillH + 7.5);

  // Bottom Right Signatory / SRK Verified E-Receipt Block
  const sigCenterX = pageWidth - margin - 40;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(17, 18, 21);
  doc.text('SRK Placement & Multiservices', sigCenterX, pillY - 5, { align: 'center' });

  const recruiterSigUrl = String(candidate.recruiterSignature || '').trim();
  if (recruiterSigUrl.startsWith('data:image/')) {
    try {
      const imgType = recruiterSigUrl.includes('image/jpeg') || recruiterSigUrl.includes('image/jpg') ? 'JPEG' : 'PNG';
      const maxBoxW = 50;
      const maxBoxH = 18;
      let drawW = maxBoxW;
      let drawH = maxBoxH;
      try {
        const props = doc.getImageProperties(recruiterSigUrl);
        if (props?.width && props?.height) {
          const fit = Math.min(maxBoxW / props.width, maxBoxH / props.height);
          drawW = props.width * fit;
          drawH = props.height * fit;
        }
      } catch {}
      const drawX = sigCenterX - drawW / 2;
      const drawY = pillY + 15.5 - drawH;
      doc.addImage(recruiterSigUrl, imgType, drawX, drawY, drawW, drawH, undefined, 'NONE');
    } catch {
      doc.setTextColor(87, 90, 81);
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(6.8);
      doc.text('Computer generated e-receipt', sigCenterX, pillY + 9, { align: 'center' });
    }
  } else {
    doc.setTextColor(87, 90, 81);
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(6.8);
    doc.text('Computer generated e-receipt • Signature not required', sigCenterX, pillY + 9, { align: 'center' });
  }

  // Signature line & Authorised signatory label
  doc.setDrawColor(60, 62, 66);
  doc.setLineWidth(0.3);
  doc.line(sigCenterX - 24, pillY + 16.5, sigCenterX + 24, pillY + 16.5);

  doc.setTextColor(17, 18, 21);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.text('Authorised signatory', sigCenterX, pillY + 20.3, { align: 'center' });

  // SRK Verified Badge
  const stampW = 34;
  const stampH = 5.4;
  const stampY = pillY + 22.2;
  doc.setDrawColor(5, 150, 105);
  doc.setFillColor(236, 253, 245);
  doc.setLineWidth(0.35);
  doc.roundedRect(sigCenterX - stampW / 2, stampY, stampW, stampH, 1.4, 1.4, 'FD');
  doc.setTextColor(5, 150, 105);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.text('SRK VERIFIED', sigCenterX, stampY + 3.7, { align: 'center' });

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

  const pageWidth = doc.internal.pageSize.getWidth(); // 210mm
  const pageHeight = doc.internal.pageSize.getHeight(); // 297mm
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;

  // Outer Executive Page Frame
  doc.setDrawColor(214, 218, 206);
  doc.setLineWidth(0.5);
  doc.rect(8, 8, pageWidth - 16, pageHeight - 16);

  // Top Accent Bars
  doc.setFillColor(17, 18, 21);
  doc.rect(8, 8, pageWidth - 16, 3.2, 'F');
  doc.setFillColor(212, 248, 44);
  doc.rect(8, 11.2, pageWidth - 16, 1.1, 'F');

  let y = 18;

  // Letterhead: SRK Crown Logo (Left) + Company Info (Right)
  try {
    const logoW = 30;
    const logoH = logoW / SRK_LOGO_ASPECT_RATIO;
    doc.addImage(SRK_LOGO_PNG_DATA_URL, 'PNG', margin, y, logoW, logoH, undefined, 'FAST');
  } catch {
    doc.setTextColor(17, 18, 21);
    doc.setFont('times', 'bold');
    doc.setFontSize(22);
    doc.text('SRK', margin + 12, y + 10, { align: 'center' });
  }

  const headerTextX = margin + 35;
  doc.setTextColor(17, 18, 21);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16.5);
  doc.text('SRK Placement & Multiservices', headerTextX, y + 4.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(87, 90, 81);
  doc.text(
    '609, 6th Floor, Vraj Capital, above Bank of India, Near GP Sweets, Pathardi Phata, Nashik - 422 010',
    headerTextX,
    y + 9.5
  );
  doc.text(
    'Mob.: 9767796660, 9604967666, 9604301646  |  Email: srkmultiservices2021@gmail.com',
    headerTextX,
    y + 13.8
  );

  y += 20;

  // Official Call Letter Banner
  doc.setFillColor(17, 18, 21);
  doc.roundedRect(margin, y, contentWidth, 10.5, 2, 2, 'F');
  doc.setFillColor(212, 248, 44);
  doc.circle(margin + 6, y + 5.25, 1.4, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text('OFFICIAL INTERVIEW CALL LETTER', margin + 10, y + 6.7);

  const sched = application?.scheduledInterview || {};
  const issueDate = new Date().toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const refNo = candidate.enrollmentNumber
    ? `CALL-${String(candidate.enrollmentNumber).replace(/[^A-Z0-9-]/gi, '')}`
    : `CALL-${String(application?.id || candidate?.id || '0001').slice(-6).toUpperCase()}`;

  doc.setTextColor(212, 248, 44);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text(`Ref: ${refNo}`, pageWidth - margin - 4, y + 6.6, { align: 'right' });

  y += 15;

  // Metadata Strip
  doc.setFillColor(248, 249, 245);
  doc.setDrawColor(228, 231, 220);
  doc.setLineWidth(0.35);
  doc.roundedRect(margin, y, contentWidth, 9, 1.5, 1.5, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(17, 18, 21);
  doc.text(`Enrollment / ID: ${String(candidate?.enrollmentNumber || 'N/A')}`, margin + 4, y + 5.8);
  doc.text(`Issued On: ${issueDate}`, pageWidth - margin - 4, y + 5.8, { align: 'right' });

  y += 15;

  // Greeting & Intro
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(17, 18, 21);
  doc.text(`Dear ${String(candidate?.name || 'Candidate')},`, margin, y);
  y += 6;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.8);
  doc.setTextColor(55, 58, 52);
  const introText = `Congratulations! You have been shortlisted and invited for an interview for the position of ${String(
    application?.jobTitle || 'Role'
  )}${application?.companyName ? ` at ${application.companyName}` : ''}. Please review your official interview schedule and reporting details below:`;
  const introLines = doc.splitTextToSize(introText, contentWidth);
  doc.text(introLines, margin, y);
  y += introLines.length * 4.8 + 6;

  // Helper to render a styled Section Card with auto-calculated height
  const renderSectionCard = (
    title: string,
    rows: Array<{ label: string; value: string; accent?: boolean }>
  ) => {
    const labelColW = 46;
    const valColW = contentWidth - labelColW - 10;
    const prepared = rows.map((r) => {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      const valLines = doc.splitTextToSize(r.value || '—', valColW);
      const rowH = Math.max(7.2, valLines.length * 4.6 + 2.6);
      return { ...r, valLines, rowH };
    });

    const cardHeaderH = 8.5;
    const bodyPadTop = 4;
    const bodyPadBottom = 3;
    const totalBodyH = prepared.reduce((sum, r) => sum + r.rowH, 0);
    const cardH = cardHeaderH + bodyPadTop + totalBodyH + bodyPadBottom;

    // Card Container
    doc.setFillColor(252, 251, 247);
    doc.setDrawColor(228, 231, 220);
    doc.setLineWidth(0.4);
    doc.roundedRect(margin, y, contentWidth, cardH, 2.5, 2.5, 'FD');

    // Card Header Strip
    doc.setFillColor(242, 244, 236);
    doc.roundedRect(margin, y, contentWidth, cardHeaderH, 2.5, 2.5, 'F');
    doc.rect(margin, y + cardHeaderH - 2.5, contentWidth, 2.5, 'F');
    doc.setDrawColor(228, 231, 220);
    doc.line(margin, y + cardHeaderH, margin + contentWidth, y + cardHeaderH);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(17, 18, 21);
    doc.text(title.toUpperCase(), margin + 4.5, y + 5.7);

    let rowY = y + cardHeaderH + bodyPadTop + 2.5;
    prepared.forEach((row, idx) => {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.setTextColor(100, 104, 96);
      doc.text(row.label, margin + 4.5, rowY);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      if (row.accent) {
        doc.setTextColor(5, 120, 85);
      } else {
        doc.setTextColor(17, 18, 21);
      }
      doc.text(row.valLines, margin + 4.5 + labelColW, rowY);

      if (idx < prepared.length - 1) {
        doc.setDrawColor(238, 240, 233);
        doc.setLineWidth(0.25);
        doc.line(margin + 4, rowY + row.rowH - 4.4, margin + contentWidth - 4, rowY + row.rowH - 4.4);
      }
      rowY += row.rowH;
    });

    y += cardH + 6;
  };

  // Section 1: Candidate & Position Details
  renderSectionCard('Candidate & Position Details', [
    { label: 'Candidate Name', value: String(candidate?.name || 'Candidate') },
    { label: 'Job Role', value: String(application?.jobTitle || '—') },
    { label: 'Company / Client', value: String(application?.companyName || 'Hiring Partner') },
  ]);

  // Section 2: Interview Schedule & Venue
  const scheduleRows: Array<{ label: string; value: string; accent?: boolean }> = [
    { label: 'Interview Date', value: String(sched.date || 'To be confirmed'), accent: true },
    { label: 'Interview Time', value: String(sched.time || 'To be confirmed'), accent: true },
    { label: 'Interview Mode', value: String(sched.mode || (sched.link ? 'Online / Video Call' : 'In-Person')) },
    {
      label: 'Location / Venue',
      value: String(sched.location || (sched.link ? 'Online (Video Call)' : 'To be confirmed')),
    },
  ];
  if (sched.googleMapsUrl) {
    scheduleRows.push({ label: 'Google Maps Link', value: String(sched.googleMapsUrl) });
  }
  if (sched.link) {
    scheduleRows.push({ label: 'Meeting Link', value: String(sched.link) });
  }
  scheduleRows.push(
    { label: 'Contact Person', value: String(sched.contactPerson || sched.interviewer || 'HR / Placement Desk') },
    { label: 'Contact Number', value: String(sched.contactNumber || '—') }
  );

  renderSectionCard('Interview Schedule & Reporting Details', scheduleRows);

  // Instructions & Notes Box
  const checklistItems = [
    'Carry a printed or digital copy of this Official Call Letter.',
    'Bring 2 copies of your updated resume and a valid Government Photo ID proof.',
    'Report at the venue / join the link at least 15 minutes prior to the scheduled time.',
  ];
  if (sched.notes) {
    checklistItems.unshift(`Recruiter Note: ${String(sched.notes)}`);
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  const wrappedNotes = checklistItems.flatMap((item, i) =>
    doc.splitTextToSize(`${i + 1}. ${item}`, contentWidth - 9)
  );
  const notesBoxH = 11 + wrappedNotes.length * 4.4 + 3;

  doc.setFillColor(248, 249, 245);
  doc.setDrawColor(228, 231, 220);
  doc.setLineWidth(0.35);
  doc.roundedRect(margin, y, contentWidth, notesBoxH, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(17, 18, 21);
  doc.text('IMPORTANT INSTRUCTIONS', margin + 4.5, y + 6);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(70, 74, 68);
  doc.text(wrappedNotes, margin + 4.5, y + 11.5);

  // Footer Signatory Block (pinned nicely near bottom)
  const footerY = Math.max(y + notesBoxH + 10, pageHeight - 44);
  doc.setDrawColor(220, 224, 216);
  doc.setLineWidth(0.35);
  doc.line(margin, footerY, pageWidth - margin, footerY);

  // Left footer note
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 104, 96);
  doc.text('Wishing you the very best for your interview!', margin, footerY + 8);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(17, 18, 21);
  doc.text('SRK Placement & Multiservices • Nashik', margin, footerY + 13);

  // Right signatory + SRK Verified stamp
  const sigCenterX = pageWidth - margin - 28;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(17, 18, 21);
  doc.text('SRK Placement & Multiservices', sigCenterX, footerY + 6, { align: 'center' });

  const sigUrl = String(candidate?.recruiterSignature || application?.recruiterSignature || '').trim();
  if (sigUrl.startsWith('data:image/')) {
    try {
      const imgType = sigUrl.includes('image/jpeg') || sigUrl.includes('image/jpg') ? 'JPEG' : 'PNG';
      doc.addImage(sigUrl, imgType, sigCenterX - 21, footerY + 6.5, 42, 13.5, undefined, 'NONE');
    } catch {
      // ignore invalid image
    }
  }

  doc.setDrawColor(80, 84, 78);
  doc.setLineWidth(0.3);
  doc.line(sigCenterX - 18, footerY + 18.5, sigCenterX + 18, footerY + 18.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(17, 18, 21);
  doc.text('Authorised signatory', sigCenterX, footerY + 22.5, { align: 'center' });

  // SRK Verified Badge
  doc.setDrawColor(5, 150, 105);
  doc.setFillColor(236, 253, 245);
  doc.setLineWidth(0.35);
  doc.roundedRect(sigCenterX - 16, footerY + 24.5, 32, 5.2, 1.3, 1.3, 'FD');
  doc.setTextColor(5, 150, 105);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7);
  doc.text('SRK VERIFIED', sigCenterX, footerY + 28.1, { align: 'center' });

  return doc.output('blob');
};

export interface CandidateOnboardMessageParams {
  name?: string;
  email?: string;
  phone?: string;
  enrollmentNumber?: string;
  signatureLink?: string;
  loginUrl?: string;
  contactEmail?: string;
}

/**
 * Builds the standard SRK Candidate Onboarding message including
 * signature link (when pending) and Candidate Portal login credentials.
 */
export const buildCandidateOnboardMessage = ({
  name,
  email,
  phone,
  enrollmentNumber,
  signatureLink,
  loginUrl,
  contactEmail,
}: CandidateOnboardMessageParams): string => {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://interviewxpert.aaradhya17pathak.workers.dev';
  const resolvedLoginUrl = loginUrl || `${origin}/candidate`;
  const cleanPhone = String(phone || '').replace(/\D/g, '');
  const displayPhone = cleanPhone.length > 10 ? cleanPhone.slice(-10) : cleanPhone;

  const lines: string[] = [
    `Hello ${name || 'Candidate'},`,
    '',
    'Welcome to *SRK Placement & Multiservices*!',
    `Register / Enrollment No: *${enrollmentNumber || 'Pending'}*`,
  ];

  if (signatureLink) {
    lines.push(
      '',
      'Step 1 — Complete your Enrollment Consent Signature (required before login):',
      signatureLink
    );
  }

  lines.push(
    '',
    signatureLink ? 'Step 2 — Candidate Portal Login Details:' : 'Your Candidate Portal Login Details:',
    `Login Link: ${resolvedLoginUrl}`,
    `Login ID (Email or Register No): ${email ? `${email} OR ${enrollmentNumber || ''}` : enrollmentNumber || 'N/A'}`,
    `Password (Mobile No): ${displayPhone || 'Your registered 10-digit mobile number'}`,
    ...(contactEmail ? ['', `For any help, contact: ${contactEmail}`] : []),
    '',
    'Thank you!'
  );

  return lines.join('\n');
};
