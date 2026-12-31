import React from 'react';
import { Link } from 'react-router-dom';
import { ShieldAlert, ArrowLeft, Users } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { RecruiterTeamPanel } from '../components/RecruiterTeamPanel';
import { getFirstAllowedRecruiterRoute, isPrimaryRecruiter } from '../utils/recruiterPermissions';

const SubRecruitersPage: React.FC = () => {
  const { userProfile } = useAuth();
  const isPrimary = isPrimaryRecruiter(userProfile);

  if (!isPrimary) {
    const fallbackRoute = getFirstAllowedRecruiterRoute(userProfile);
    return (
      <div className="min-h-[75vh] bg-[#FCFBF7] flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-3xl border border-[#E4E7DC] bg-white p-8 text-center shadow-sm space-y-4">
          <div className="mx-auto w-12 h-12 rounded-2xl bg-red-50 border border-red-200 flex items-center justify-center text-red-600">
            <ShieldAlert size={24} />
          </div>
          <h1 className="text-lg font-bold text-[#111215]">Main Recruiter Access Only</h1>
          <p className="text-xs text-[#575A51] leading-relaxed">
            Sub-recruiter management, permissions, and activity logs are only accessible to the main recruiter account.
          </p>
          <Link
            to={fallbackRoute}
            className="inline-flex items-center gap-2 rounded-full bg-[#111215] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#202227] transition-colors"
          >
            <ArrowLeft size={14} />
            <span>Go Back</span>
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full min-h-screen bg-[#F8F9F5] text-[#111215] p-4 sm:p-6 lg:p-8 space-y-6 font-sans">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full border border-[#E4E7DC] bg-white px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-[#575A51]">
            <span className="h-2 w-2 rounded-full bg-[#D4F82C]" />
            <span>06 • Main Recruiter Control</span>
          </div>
          <h1 className="mt-2 text-2xl sm:text-3xl font-bold tracking-tight text-[#111215]">
            Sub-Recruiters &amp; Access Logs
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-[#575A51]">
            Create sub-recruiters, assign page &amp; feature permissions, upload their receipt signatures, and inspect activity logs on demand.
          </p>
        </div>
      </div>

      <div className="rounded-3xl border border-[#E4E7DC] bg-white overflow-hidden shadow-xs">
        <RecruiterTeamPanel />
      </div>
    </div>
  );
};

export default SubRecruitersPage;
