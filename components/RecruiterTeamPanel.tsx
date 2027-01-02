import React, { useEffect, useState } from 'react';
import { collection, query, where, onSnapshot, doc, setDoc, serverTimestamp } from 'firebase/firestore';
import { initializeApp, deleteApp } from 'firebase/app';
import { getAuth, createUserWithEmailAndPassword, signOut as secondarySignOut } from 'firebase/auth';
import { db, firebaseConfig } from '../services/firebase';
import { useAuth } from '../context/AuthContext';
import { useMessageBox } from './MessageBox';
import { subscribeTeamAuditLogs, logTeamActivity } from '../services/auditService';
import { AuditLog, UserProfile } from '../types';
import {
  RECRUITER_FEATURE_PERMISSIONS,
  DEFAULT_SUB_RECRUITER_PERMISSIONS,
  RecruiterPermissionKey,
  isPrimaryRecruiter,
} from '../utils/recruiterPermissions';
import { Users, UserPlus, Shield, Activity, Clock, CheckCircle2, AlertCircle, X, Sparkles, Briefcase, Mail, Phone, Key, PenTool, Upload, Trash2, Edit, BadgeCheck } from 'lucide-react';
import { cleanAndCropSignatureCanvas, uploadSignatureDataUrlToCloudinary } from '../services/enrollmentService';

export const RecruiterTeamPanel: React.FC = () => {
  const { user, userProfile } = useAuth();
  const messageBox = useMessageBox();

  const [teamMembers, setTeamMembers] = useState<UserProfile[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(true);
  const [showAddModal, setShowAddModal] = useState(false);
  const [creating, setCreating] = useState(false);
  const [activeTab, setActiveTab] = useState<'members' | 'audit'>('members');

  // Form State
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [designation, setDesignation] = useState('Sub-Recruiter');
  const [subPermissions, setSubPermissions] = useState<Record<RecruiterPermissionKey, boolean>>({
    ...DEFAULT_SUB_RECRUITER_PERMISSIONS,
  });
  const [subSignature, setSubSignature] = useState('');
  const [editingMember, setEditingMember] = useState<UserProfile | null>(null);
  const [savingMemberEdit, setSavingMemberEdit] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const primaryUid = userProfile?.parentRecruiterId || userProfile?.teamId || user?.uid || '';
  const isPrimary = isPrimaryRecruiter(userProfile);

  // Team & Audit Logs should ONLY be visible to the main recruiter (Primary Owner), NOT sub-recruiters
  if (!isPrimary) {
    return null;
  }

  // Load team members
  useEffect(() => {
    if (!primaryUid) return;

    setLoadingMembers(true);
    const membersQuery = query(
      collection(db, 'users'),
      where('teamId', '==', primaryUid)
    );

    const unsubscribe = onSnapshot(membersQuery, (snapshot) => {
      const members: UserProfile[] = snapshot.docs.map(doc => ({
        uid: doc.id,
        ...doc.data()
      } as UserProfile));

      // Also ensure primary recruiter is in the list if missing
      if (userProfile && !members.some(m => m.uid === primaryUid)) {
        members.unshift({
          ...userProfile,
          uid: primaryUid,
          designation: userProfile.designation || 'Primary Recruiter / Account Owner'
        });
      }

      setTeamMembers(members);
      setLoadingMembers(false);
    }, (err) => {
      console.warn('[Team Panel] Error loading team members:', err);
      setLoadingMembers(false);
    });

    return unsubscribe;
  }, [primaryUid, userProfile]);

  const [loadingAuditLogs, setLoadingAuditLogs] = useState(false);

  // Lazy load Audit Logs ONLY when activeTab === 'audit'
  useEffect(() => {
    if (!primaryUid || activeTab !== 'audit') return;

    setLoadingAuditLogs(true);
    const unsub = subscribeTeamAuditLogs(primaryUid, (logs) => {
      setAuditLogs(logs);
      setLoadingAuditLogs(false);
    });
    return unsub;
  }, [primaryUid, activeTab]);

  const handleAddSubRecruiter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim() || !email.trim() || !password.trim()) {
      setError('Please fill in all fields.');
      return;
    }

    if (password.length < 6) {
      setError('Password must be at least 6 characters long.');
      return;
    }

    setCreating(true);
    setError(null);

    let secondaryApp;
    try {
      // 1. Initialize temporary secondary Firebase App to create user account
      const appName = `SecondaryApp_${Date.now()}`;
      secondaryApp = initializeApp(firebaseConfig, appName);
      const secondaryAuth = getAuth(secondaryApp);

      const userCred = await createUserWithEmailAndPassword(secondaryAuth, email.trim().toLowerCase(), password.trim());
      const subUid = userCred.user.uid;

      // 2. Write Secondary Recruiter doc to main Firestore database
      const uploadedSubSig = subSignature ? await uploadSignatureDataUrlToCloudinary(subSignature) : '';
      const subData = {
        uid: subUid,
        email: email.trim(),
        name: fullName.trim(),
        displayName: fullName.trim(),
        role: 'recruiter',
        isSecondary: true,
        parentRecruiterId: primaryUid,
        teamId: primaryUid,
        designation: 'Sub-Recruiter',
        recruiterSignature: uploadedSubSig,
        permissions: subPermissions,
        adminVerified: true,
        createdAt: serverTimestamp()
      };

      await Promise.all([
        setDoc(doc(db, 'users', subUid), subData, { merge: true }),
        setDoc(doc(db, 'profiles', subUid), subData, { merge: true })
      ]);

      // 3. Log Audit Event
      await logTeamActivity(
        primaryUid,
        'secondary_recruiter_added',
        `Added secondary recruiter "${fullName.trim()}" (${designation.trim()})`,
        {
          uid: user?.uid || '',
          name: userProfile?.name || user?.email || 'Primary Recruiter',
          email: user?.email || '',
          role: 'recruiter',
          designation: 'Primary Recruiter'
        }
      );

      // Clean up secondary auth app instance
      await secondarySignOut(secondaryAuth);
      await deleteApp(secondaryApp);

      messageBox.showSuccess(`Secondary Recruiter "${fullName.trim()}" created successfully! They can now log in using ${email.trim()}.`);
      setShowAddModal(false);
      setFullName('');
      setEmail('');
      setPassword('');
      setDesignation('Sub-Recruiter');
      setSubPermissions({ ...DEFAULT_SUB_RECRUITER_PERMISSIONS });
      setSubSignature('');
    } catch (err: any) {
      console.error('[Add Sub-Recruiter Error]', err);
      setError(err.message || 'Failed to create secondary recruiter account.');
      if (secondaryApp) {
        try { await deleteApp(secondaryApp); } catch (_) {}
      }
    } finally {
      setCreating(false);
    }
  };

  const [searchQuery, setSearchQuery] = useState('');

  const handleSignatureImageSelect = (
    e: React.ChangeEvent<HTMLInputElement>,
    onLoaded: (dataUrl: string) => void
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      messageBox.showError('Please upload a PNG, JPG, or WebP signature image.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxW = 1200;
        const maxH = 480;
        const ratio = Math.min(maxW / img.width, maxH / img.height, 1);
        const w = Math.max(1, Math.round(img.width * ratio));
        const h = Math.max(1, Math.round(img.height * ratio));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        onLoaded(cleanAndCropSignatureCanvas(canvas));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const openEditMemberModal = (member: UserProfile) => {
    const existingPerms = member.permissions || {};
    const resolvedPerms: Record<RecruiterPermissionKey, boolean> = { ...DEFAULT_SUB_RECRUITER_PERMISSIONS };
    if (member.permissions && typeof member.permissions === 'object') {
      RECRUITER_FEATURE_PERMISSIONS.forEach((f) => {
        resolvedPerms[f.key] = Boolean(existingPerms[f.key]);
      });
    }
    setSubPermissions(resolvedPerms);
    setSubSignature(member.recruiterSignature || '');
    setEditingMember(member);
  };

  const handleSaveMemberEdit = async () => {
    if (!editingMember) return;
    setSavingMemberEdit(true);
    try {
      const uploadedSubSig = subSignature ? await uploadSignatureDataUrlToCloudinary(subSignature) : '';
      if (uploadedSubSig !== subSignature) {
        setSubSignature(uploadedSubSig);
      }
      const updatePayload = {
        permissions: subPermissions,
        recruiterSignature: uploadedSubSig,
        updatedAt: serverTimestamp(),
      };
      await Promise.all([
        setDoc(doc(db, 'users', editingMember.uid), updatePayload, { merge: true }),
        setDoc(doc(db, 'profiles', editingMember.uid), updatePayload, { merge: true }),
      ]);
      await logTeamActivity(
        primaryUid,
        'secondary_recruiter_updated',
        `Updated feature permissions & signature for "${editingMember.name || editingMember.email}"`,
        {
          uid: user?.uid || '',
          name: userProfile?.name || user?.email || 'Primary Recruiter',
          email: user?.email || '',
          role: 'recruiter',
          designation: 'Primary Recruiter',
        }
      );
      messageBox.showSuccess(`Updated access permissions and signature for ${editingMember.name || editingMember.email}.`);
      setEditingMember(null);
    } catch (err: any) {
      messageBox.showError(err?.message || 'Failed to update sub-recruiter.');
    } finally {
      setSavingMemberEdit(false);
    }
  };

  // Filtered lists
  const filteredMembers = teamMembers.filter((m) => {
    const queryStr = searchQuery.toLowerCase().trim();
    if (!queryStr) return true;
    return (
      (m.name || '').toLowerCase().includes(queryStr) ||
      (m.email || '').toLowerCase().includes(queryStr) ||
      (m.designation || '').toLowerCase().includes(queryStr) ||
      (m.role || '').toLowerCase().includes(queryStr)
    );
  });

  const filteredLogs = auditLogs.filter((log) => {
    const queryStr = searchQuery.toLowerCase().trim();
    if (!queryStr) return true;
    return (
      (log.details || '').toLowerCase().includes(queryStr) ||
      (log.action || '').toLowerCase().includes(queryStr) ||
      (log.performedBy?.name || '').toLowerCase().includes(queryStr) ||
      (log.performedBy?.email || '').toLowerCase().includes(queryStr) ||
      (log.performedBy?.designation || '').toLowerCase().includes(queryStr) ||
      (log.createdAt ? new Date(log.createdAt).toLocaleString().toLowerCase().includes(queryStr) : false)
    );
  });

  const getLogIcon = (action: string) => {
    if (action.includes('whatsapp') || action.includes('invited') || action.includes('reminder')) {
      return <Mail size={16} className="text-[#9ca3af]" />;
    }
    if (action.includes('job') || action.includes('interview')) {
      return <Briefcase size={16} className="text-[#9ca3af]" />;
    }
    if (action.includes('resume')) {
      return <Sparkles size={16} className="text-[#9ca3af]" />;
    }
    return <Clock size={16} className="text-[#9ca3af]" />;
  };

  return (
    <div className="bg-white p-5 sm:p-6 space-y-5">
      {/* Header & Controls */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between border-b border-[#E4E7DC] pb-5">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#111215] text-[#D4F82C]">
              <Users size={16} />
            </div>
            <h2 className="text-base font-bold tracking-tight text-[#111215]">
              Team & Audit Logs
            </h2>
            <span className="inline-flex items-center rounded-full bg-[#D4F82C] px-2.5 py-0.5 text-[11px] font-bold text-[#111215]">
              {teamMembers.length} {teamMembers.length === 1 ? 'Member' : 'Members'}
            </span>
          </div>
          <p className="mt-1 text-xs text-[#575A51]">
            Manage secondary recruiters, coordinate candidate responses, and inspect real-time audit trails of all team activities.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {/* SEARCH BAR */}
          <div className="relative">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={activeTab === 'audit' ? 'Search audit logs...' : 'Search members...'}
              className="h-9 w-[190px] rounded-full border border-[#E4E7DC] bg-[#F8F9F5] pl-8 pr-7 text-xs text-[#111215] placeholder-[#73766C] outline-none transition-colors focus:border-[#111215] focus:bg-white"
            />
            <Activity className="absolute left-3 top-2.5 h-3.5 w-3.5 text-[#73766C]" />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-2.5 text-[#73766C] hover:text-[#111215] transition-colors"
              >
                <X size={13} />
              </button>
            )}
          </div>

          {/* SEGMENTED CONTROL */}
          <div className="flex h-9 rounded-full border border-[#E4E7DC] bg-[#F8F9F5] p-1">
            <button
              onClick={() => setActiveTab('members')}
              className={`flex items-center gap-1.5 px-3 h-full rounded-full text-xs font-semibold whitespace-nowrap transition-all ${
                activeTab === 'members' ? 'bg-[#111215] text-white shadow-xs' : 'text-[#575A51] hover:text-[#111215]'
              }`}
            >
              <Users size={13} className="shrink-0" /> Team ({filteredMembers.length})
            </button>
            <button
              onClick={() => setActiveTab('audit')}
              className={`flex items-center gap-1.5 px-3 h-full rounded-full text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
                activeTab === 'audit' ? 'bg-[#111215] text-white shadow-xs' : 'text-[#575A51] hover:text-[#111215]'
              }`}
            >
              <Activity size={13} className="shrink-0" /> Activity Logs
            </button>
          </div>

          {/* ADD BUTTON */}
          {isPrimary && (
            <button
              onClick={() => setShowAddModal(true)}
              className="flex items-center gap-1.5 h-9 whitespace-nowrap rounded-full bg-[#111215] text-white hover:bg-[#202227] px-4 text-xs font-semibold shadow-xs transition-all cursor-pointer"
            >
              <UserPlus size={13} className="shrink-0 text-[#D4F82C]" />
              <span>Add Sub-Recruiter</span>
            </button>
          )}
        </div>
      </div>

      {/* TAB 1: TEAM MEMBERS LIST */}
      {activeTab === 'members' && (
        <div className="overflow-x-auto rounded-2xl border border-[#E4E7DC]">
          <table className="w-full divide-y divide-[#E4E7DC]">
            <thead className="bg-[#F8F9F5]">
              <tr>
                <th className="px-5 py-3 text-left text-[11px] font-bold uppercase tracking-wider text-[#73766C]">Member Name</th>
                <th className="px-5 py-3 text-left text-[11px] font-bold uppercase tracking-wider text-[#73766C]">Email Address</th>
                <th className="px-5 py-3 text-left text-[11px] font-bold uppercase tracking-wider text-[#73766C]">Designation / Role</th>
                <th className="px-5 py-3 text-left text-[11px] font-bold uppercase tracking-wider text-[#73766C]">Account Access</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4E7DC] bg-white">
              {filteredMembers.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-5 py-10 text-center text-xs text-[#73766C]">
                    No team members found matching "{searchQuery}".
                  </td>
                </tr>
              ) : (
                filteredMembers.map((member) => {
                  const isOwner = !member.parentRecruiterId;
                  return (
                    <tr key={member.uid} className="group hover:bg-[#F8F9F5]/70 transition-colors">
                      <td className="px-5 py-3.5 whitespace-nowrap">
                        <div className="flex items-center gap-3">
                          <div className={`h-8 w-8 rounded-full flex items-center justify-center text-xs font-bold ${
                            isOwner ? 'bg-[#111215] text-[#D4F82C]' : 'bg-[#F8F9F5] border border-[#E4E7DC] text-[#111215]'
                          }`}>
                            {member.name ? member.name.charAt(0).toUpperCase() : 'R'}
                          </div>
                          <div>
                            <div className="font-semibold text-xs text-[#111215] flex items-center gap-1.5">
                              {member.name || 'Recruiter'}
                              {isOwner && <Shield size={12} className="text-[#8FB305]" />}
                            </div>
                            <div className="text-[10px] text-[#73766C]">UID: {member.uid.slice(0, 10)}...</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-3.5 whitespace-nowrap text-xs text-[#575A51]">
                        {member.email}
                      </td>
                      <td className="px-5 py-3.5 whitespace-nowrap">
                        <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                          isOwner 
                            ? 'bg-[#111215] text-white'
                            : 'bg-[#F8F9F5] border border-[#E4E7DC] text-[#575A51]'
                        }`}>
                          <Briefcase size={11} className={isOwner ? 'text-[#D4F82C]' : 'text-[#73766C]'} />
                          {member.designation || (isOwner ? 'Primary Owner' : 'Sub-Recruiter')}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 whitespace-nowrap">
                        {isOwner ? (
                          <span className="inline-flex items-center gap-1.5 text-xs text-[#575A51]">
                            <CheckCircle2 size={13} className="text-[#8FB305]" /> Full Main Recruiter Access
                          </span>
                        ) : (
                          <div className="flex flex-wrap items-center gap-2">
                            {(() => {
                              const perms = member.permissions;
                              const enabledCount = perms
                                ? RECRUITER_FEATURE_PERMISSIONS.filter((p) => Boolean(perms[p.key])).length
                                : RECRUITER_FEATURE_PERMISSIONS.length;
                              return (
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#F8F9F5] border border-[#E4E7DC] text-[11px] font-semibold text-[#111215]">
                                  <CheckCircle2 size={12} className="text-[#8FB305]" />
                                  {enabledCount}/{RECRUITER_FEATURE_PERMISSIONS.length} Features
                                </span>
                              );
                            })()}
                            {member.recruiterSignature ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-[10px] font-bold text-emerald-700">
                                <BadgeCheck size={11} /> Sign Ready
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-[10px] font-semibold text-amber-700">
                                No Sign
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => openEditMemberModal(member)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-[#E4E7DC] bg-white hover:bg-[#F8F9F5] text-[11px] font-semibold text-[#111215] cursor-pointer transition-colors"
                            >
                              <Edit size={11} />
                              <span>Edit Access &amp; Sign</span>
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 2: REAL-TIME AUDIT LOGS */}
      {activeTab === 'audit' && (
        <div className="space-y-3">
          {loadingAuditLogs ? (
            <div className="text-center py-10 flex items-center justify-center gap-3">
              <Activity className="animate-spin h-5 w-5 text-[#8FB305]" />
              <span className="text-xs text-[#575A51]">Loading real-time audit logs...</span>
            </div>
          ) : filteredLogs.length === 0 ? (
            <div className="text-center py-10 rounded-2xl border border-dashed border-[#E4E7DC] bg-[#F8F9F5]">
              <Activity className="mx-auto h-8 w-8 text-[#73766C] mb-2" />
              <p className="text-xs text-[#73766C]">
                {searchQuery ? `No audit events found matching "${searchQuery}".` : 'No audit events recorded yet. Activity like inviting candidates or creating jobs will appear here live.'}
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredLogs.map((log) => (
                <div key={log.id} className="rounded-2xl border border-[#E4E7DC] bg-[#F8F9F5]/50 p-4 transition-all hover:bg-white hover:border-[#111215]/30 hover:shadow-xs">
                  {/* Account Header */}
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <div className="flex items-center gap-2.5">
                      <div className="h-7 w-7 rounded-full bg-[#111215] text-[#D4F82C] flex items-center justify-center text-xs font-bold shrink-0">
                        {(log.performedBy?.name || log.performedBy?.email || 'R').charAt(0).toUpperCase()}
                      </div>
                      <div>
                        <div className="font-semibold text-xs text-[#111215] flex items-center gap-1.5">
                          <span>{log.performedBy?.name || 'Recruiter Account'}</span>
                          {log.performedBy?.email && (
                            <span className="text-[11px] text-[#73766C]">({log.performedBy.email})</span>
                          )}
                        </div>
                        <div className="text-[10px] text-[#73766C]">
                          {log.performedBy?.designation || 'Recruiter'}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider text-[#111215] bg-[#D4F82C]">
                        {log.action.replace(/_/g, ' ')}
                      </span>
                      <span className="text-[11px] text-[#73766C]">
                        {log.createdAt ? new Date(log.createdAt).toLocaleString() : 'Just now'}
                      </span>
                    </div>
                  </div>

                  {/* Activity Details */}
                  <div className="flex items-start gap-2.5 mt-2">
                    <div className="p-1.5 rounded-lg bg-white border border-[#E4E7DC] text-[#111215] shrink-0 mt-0.5">
                      {getLogIcon(log.action || '')}
                    </div>
                    <div className="flex-1 min-w-0 space-y-1.5">
                      <p className="text-xs text-[#575A51] leading-relaxed">
                        {log.details}
                      </p>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white border border-[#E4E7DC] text-[11px] font-medium text-[#575A51]">
                          <Mail size={11} className="text-[#73766C]" />
                          <span>By: <strong className="text-[#111215]">{log.performedBy?.name || 'Recruiter'} ({log.performedBy?.email || 'N/A'})</strong></span>
                        </span>

                        {(() => {
                          const text = log.details || '';
                          const emailMatches = text.match(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/g) || [];
                          const phoneMatches = text.match(/(\b[6-9]\d{9}\b|\(\d{10}\))/g) || [];
                          
                          const candEmails = Array.from(new Set(emailMatches.filter(
                            (e) => e.toLowerCase() !== log.performedBy?.email?.toLowerCase() && e.toLowerCase() !== 'invites@snab.co.in'
                          )));
                          const candPhones = Array.from(new Set(phoneMatches));

                          return (
                            <>
                              {candEmails.map((candEmail, idx) => (
                                <span key={`email-${idx}`} className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white border border-[#E4E7DC] text-[11px] font-medium text-[#575A51]">
                                  <Mail size={11} className="text-[#73766C]" />
                                  <span>To: <strong className="text-[#111215]">{candEmail}</strong></span>
                                </span>
                              ))}
                              {candPhones.map((phone, idx) => (
                                <span key={`phone-${idx}`} className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white border border-[#E4E7DC] text-[11px] font-medium text-[#575A51]">
                                  <Phone size={11} className="text-[#73766C]" />
                                  <span>Mobile: <strong className="text-[#111215]">{phone}</strong></span>
                                </span>
                              ))}
                            </>
                          );
                        })()}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* MODAL: ADD SECONDARY RECRUITER */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="max-w-2xl w-full rounded-3xl border border-[#E4E7DC] bg-white p-6 shadow-2xl space-y-4 my-auto max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-[#E4E7DC] pb-4">
              <h3 className="text-base font-bold text-[#111215] flex items-center gap-2">
                <UserPlus className="text-[#8FB305]" size={18} /> Create Sub-Recruiter Account
              </h3>
              <button 
                onClick={() => setShowAddModal(false)}
                className="text-[#73766C] hover:text-[#111215] transition-colors p-1 rounded-full hover:bg-[#F8F9F5]"
              >
                <X size={18} />
              </button>
            </div>

            {error && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
                <AlertCircle size={15} />
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={handleAddSubRecruiter} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-[#111215] mb-1">Full Name *</label>
                  <input
                    type="text"
                    placeholder="e.g. Sarah Jenkins"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full rounded-xl border border-[#E4E7DC] bg-[#F8F9F5] px-3.5 py-2.5 text-xs text-[#111215] placeholder-[#73766C] focus:border-[#111215] focus:bg-white focus:outline-none transition-colors"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#111215] mb-1">Designation / Role Title</label>
                  <input
                    type="text"
                    value="Sub-Recruiter"
                    readOnly
                    disabled
                    className="w-full rounded-xl border border-[#E4E7DC] bg-[#F8F9F5] px-3.5 py-2.5 text-xs font-semibold text-[#575A51] cursor-not-allowed"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#111215] mb-1">Login Email *</label>
                  <div className="relative">
                    <Mail className="absolute left-3.5 top-3 h-4 w-4 text-[#73766C]" />
                    <input
                      type="email"
                      placeholder="sarah@company.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full rounded-xl border border-[#E4E7DC] bg-[#F8F9F5] pl-10 pr-3.5 py-2.5 text-xs text-[#111215] placeholder-[#73766C] focus:border-[#111215] focus:bg-white focus:outline-none transition-colors"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#111215] mb-1">Password *</label>
                  <div className="relative">
                    <Key className="absolute left-3.5 top-3 h-4 w-4 text-[#73766C]" />
                    <input
                      type="password"
                      placeholder="At least 6 characters"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full rounded-xl border border-[#E4E7DC] bg-[#F8F9F5] pl-10 pr-3.5 py-2.5 text-xs text-[#111215] placeholder-[#73766C] focus:border-[#111215] focus:bg-white focus:outline-none transition-colors"
                      required
                    />
                  </div>
                </div>
              </div>

              {/* Feature & Page Access Checkboxes */}
              <div className="border-t border-[#E4E7DC] pt-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-bold text-[#111215] flex items-center gap-1.5">
                    <Shield size={14} className="text-[#8FB305]" />
                    <span>Allowed Pages &amp; Features</span>
                  </div>
                  <div className="flex items-center gap-2 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setSubPermissions({ ...DEFAULT_SUB_RECRUITER_PERMISSIONS })}
                      className="font-semibold text-emerald-700 hover:underline cursor-pointer"
                    >
                      Select All
                    </button>
                    <span className="text-[#D5D9CC]">•</span>
                    <button
                      type="button"
                      onClick={() => {
                        const cleared = {} as Record<RecruiterPermissionKey, boolean>;
                        RECRUITER_FEATURE_PERMISSIONS.forEach((f) => { cleared[f.key] = false; });
                        setSubPermissions(cleared);
                      }}
                      className="font-semibold text-[#73766C] hover:text-[#111215] hover:underline cursor-pointer"
                    >
                      Clear All
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {RECRUITER_FEATURE_PERMISSIONS.map((feat) => {
                    const checked = Boolean(subPermissions[feat.key]);
                    return (
                      <label
                        key={feat.key}
                        className={`flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer transition-colors ${
                          checked
                            ? 'border-[#111215] bg-[#FCFBF7]'
                            : 'border-[#E4E7DC] bg-[#F8F9F5]/50 opacity-75'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setSubPermissions((prev) => ({ ...prev, [feat.key]: e.target.checked }))
                          }
                          className="mt-0.5 h-4 w-4 rounded accent-[#111215] cursor-pointer"
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-[#111215]">{feat.label}</div>
                          <div className="text-[10px] text-[#73766C] leading-snug">{feat.description}</div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Sub-Recruiter Signature Upload for Payment Receipts */}
              <div className="border-t border-[#E4E7DC] pt-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-bold text-[#111215] flex items-center gap-1.5">
                    <PenTool size={14} className="text-[#8FB305]" />
                    <span>Recruiter Signature (For Payment Receipts)</span>
                  </div>
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#111215] text-white text-[11px] font-semibold cursor-pointer hover:bg-[#202227]">
                    <Upload size={12} className="text-[#D4F82C]" />
                    <span>Upload Sign</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={(e) => handleSignatureImageSelect(e, setSubSignature)}
                      className="hidden"
                    />
                  </label>
                </div>

                {subSignature ? (
                  <div className="flex items-center justify-between gap-3 p-3 rounded-xl border border-[#E4E7DC] bg-[#FCFBF7]">
                    <div className="flex items-center gap-3">
                      <img src={subSignature} alt="Sub-Recruiter Signature" className="h-10 max-w-[160px] object-contain bg-white rounded border border-[#E4E7DC] px-2" />
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700">
                        <BadgeCheck size={13} /> Will appear on receipts with SRK Verified badge
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSubSignature('')}
                      className="text-xs font-semibold text-red-600 hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 size={12} /> Remove
                    </button>
                  </div>
                ) : (
                  <p className="text-[11px] text-[#73766C]">
                    Optional: Upload a PNG/JPG signature image so payment receipts issued by this sub-recruiter carry their signature &amp; SRK Verified stamp.
                  </p>
                )}
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="h-9 rounded-full border border-[#E4E7DC] px-4 text-xs font-semibold text-[#575A51] hover:bg-[#F8F9F5] hover:text-[#111215] transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="h-9 rounded-full bg-[#111215] text-white hover:bg-[#202227] px-5 text-xs font-semibold shadow-xs transition-all flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  {creating ? 'Creating Account...' : 'Create Sub-Recruiter'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: EDIT SUB-RECRUITER ACCESS & SIGNATURE */}
      {editingMember && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="max-w-2xl w-full rounded-3xl border border-[#E4E7DC] bg-white p-6 shadow-2xl space-y-4 my-auto max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-[#E4E7DC] pb-4">
              <div>
                <h3 className="text-base font-bold text-[#111215] flex items-center gap-2">
                  <Shield className="text-[#8FB305]" size={18} /> Edit Access &amp; Signature
                </h3>
                <p className="text-xs text-[#73766C] mt-0.5">
                  {editingMember.name || 'Sub-Recruiter'} ({editingMember.email})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingMember(null)}
                className="text-[#73766C] hover:text-[#111215] transition-colors p-1 rounded-full hover:bg-[#F8F9F5]"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="text-xs font-bold text-[#111215]">Allowed Pages &amp; Features</div>
                <div className="flex items-center gap-2 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setSubPermissions({ ...DEFAULT_SUB_RECRUITER_PERMISSIONS })}
                    className="font-semibold text-emerald-700 hover:underline cursor-pointer"
                  >
                    Select All
                  </button>
                  <span className="text-[#D5D9CC]">•</span>
                  <button
                    type="button"
                    onClick={() => {
                      const cleared = {} as Record<RecruiterPermissionKey, boolean>;
                      RECRUITER_FEATURE_PERMISSIONS.forEach((f) => { cleared[f.key] = false; });
                      setSubPermissions(cleared);
                    }}
                    className="font-semibold text-[#73766C] hover:text-[#111215] hover:underline cursor-pointer"
                  >
                    Clear All
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {RECRUITER_FEATURE_PERMISSIONS.map((feat) => {
                  const checked = Boolean(subPermissions[feat.key]);
                  return (
                    <label
                      key={feat.key}
                      className={`flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer transition-colors ${
                        checked
                          ? 'border-[#111215] bg-[#FCFBF7]'
                          : 'border-[#E4E7DC] bg-[#F8F9F5]/50 opacity-75'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setSubPermissions((prev) => ({ ...prev, [feat.key]: e.target.checked }))
                        }
                        className="mt-0.5 h-4 w-4 rounded accent-[#111215] cursor-pointer"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[#111215]">{feat.label}</div>
                        <div className="text-[10px] text-[#73766C] leading-snug">{feat.description}</div>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="border-t border-[#E4E7DC] pt-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="text-xs font-bold text-[#111215] flex items-center gap-1.5">
                  <PenTool size={14} className="text-[#8FB305]" />
                  <span>Recruiter Signature (For Payment Receipts)</span>
                </div>
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#111215] text-white text-[11px] font-semibold cursor-pointer hover:bg-[#202227]">
                  <Upload size={12} className="text-[#D4F82C]" />
                  <span>Upload Sign</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(e) => handleSignatureImageSelect(e, setSubSignature)}
                    className="hidden"
                  />
                </label>
              </div>

              {subSignature ? (
                <div className="flex items-center justify-between gap-3 p-3 rounded-xl border border-[#E4E7DC] bg-[#FCFBF7]">
                  <img src={subSignature} alt="Sub-Recruiter Signature" className="h-10 max-w-[160px] object-contain bg-white rounded border border-[#E4E7DC] px-2" />
                  <button
                    type="button"
                    onClick={() => setSubSignature('')}
                    className="text-xs font-semibold text-red-600 hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 size={12} /> Remove
                  </button>
                </div>
              ) : (
                <p className="text-[11px] text-[#73766C]">No signature uploaded yet.</p>
              )}
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setEditingMember(null)}
                className="h-9 rounded-full border border-[#E4E7DC] px-4 text-xs font-semibold text-[#575A51] hover:bg-[#F8F9F5] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveMemberEdit}
                disabled={savingMemberEdit}
                className="h-9 rounded-full bg-[#111215] text-white hover:bg-[#202227] px-5 text-xs font-semibold shadow-xs flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                {savingMemberEdit ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
