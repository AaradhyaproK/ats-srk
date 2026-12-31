import {
  collection,
  addDoc,
  serverTimestamp,
  query,
  where,
  orderBy,
  onSnapshot,
  getDocs,
  limit,
  Timestamp,
  writeBatch,
} from 'firebase/firestore';
import { db } from './firebase';
import { AuditLog } from '../types';

const LOG_RETENTION_DAYS = 10;
const LOG_FETCH_LIMIT = 100;

const getTenDaysAgoDate = () => new Date(Date.now() - LOG_RETENTION_DAYS * 24 * 60 * 60 * 1000);

/**
 * Background cleanup: deletes audit logs older than 10 days for a team (throttled once per session).
 */
async function purgeOldTeamAuditLogs(teamId: string): Promise<void> {
  if (!teamId) return;
  const throttleKey = `srk_audit_purge_${teamId}`;
  try {
    if (sessionStorage.getItem(throttleKey)) return;
    sessionStorage.setItem(throttleKey, '1');
  } catch {
    // ignore storage errors
  }

  try {
    const cutoff = Timestamp.fromDate(getTenDaysAgoDate());
    const oldLogsQuery = query(
      collection(db, 'auditLogs'),
      where('teamId', '==', teamId),
      where('createdAt', '<', cutoff),
      limit(100)
    );
    const snap = await getDocs(oldLogsQuery);
    if (!snap.empty) {
      const batch = writeBatch(db);
      snap.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
  } catch (err) {
    console.warn('[Audit Log Purge Warning]', err);
  }
}

/**
 * Log a team activity event to Cloud Firestore (retains last 10 days)
 */
export async function logTeamActivity(
  teamId: string,
  action: 'job_created' | 'interview_created' | 'candidate_added' | 'candidate_invited' | 'candidate_whatsapp_invited' | 'candidate_reminder_sent' | 'test_created' | 'secondary_recruiter_added' | 'status_updated' | 'resume_uploaded' | string,
  details: string,
  performedBy: {
    uid: string;
    name?: string;
    email?: string;
    role?: string;
    designation?: string;
  }
): Promise<void> {
  if (!teamId) return;

  try {
    const now = new Date();
    const expiresAt = Timestamp.fromDate(
      new Date(now.getTime() + LOG_RETENTION_DAYS * 24 * 60 * 60 * 1000)
    );
    await addDoc(collection(db, 'auditLogs'), {
      teamId,
      action,
      details,
      performedBy: {
        uid: performedBy.uid || '',
        name: performedBy.name || performedBy.email || 'Team Member',
        email: performedBy.email || '',
        role: performedBy.role || 'recruiter',
        designation: performedBy.designation || 'Recruiter'
      },
      createdAt: serverTimestamp(),
      isoTimestamp: now.toISOString(),
      expiresAt,
    });
    void purgeOldTeamAuditLogs(teamId);
  } catch (err) {
    console.error('[Audit Log Error]', err);
  }
}

/**
 * Subscribe to real-time audit logs for a specific team (last 10 days only, capped at 100)
 */
export function subscribeTeamAuditLogs(
  teamId: string,
  callback: (logs: AuditLog[]) => void
): () => void {
  if (!teamId) {
    callback([]);
    return () => {};
  }

  void purgeOldTeamAuditLogs(teamId);
  const cutoffDate = getTenDaysAgoDate();
  const cutoffMs = cutoffDate.getTime();
  const cutoffTs = Timestamp.fromDate(cutoffDate);

  const q = query(
    collection(db, 'auditLogs'),
    where('teamId', '==', teamId),
    where('createdAt', '>=', cutoffTs),
    orderBy('createdAt', 'desc'),
    limit(LOG_FETCH_LIMIT)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const logs: AuditLog[] = snapshot.docs.map(doc => {
        const data = doc.data();
        return {
          id: doc.id,
          teamId: data.teamId,
          action: data.action,
          details: data.details,
          performedBy: data.performedBy || {},
          createdAt: data.createdAt?.toDate ? data.createdAt.toDate().toISOString() : data.isoTimestamp || new Date().toISOString()
        };
      });
      callback(logs);
    },
    (err) => {
      console.warn('[Audit Logs Subscription Warning]', err);
      // Fallback query without composite index, still capped & filtered to 10 days
      const fallbackQuery = query(
        collection(db, 'auditLogs'),
        where('teamId', '==', teamId),
        limit(LOG_FETCH_LIMIT)
      );
      getDocs(fallbackQuery).then(snapshot => {
        const logs: AuditLog[] = snapshot.docs.map(doc => {
          const data = doc.data();
          return {
            id: doc.id,
            teamId: data.teamId,
            action: data.action,
            details: data.details,
            performedBy: data.performedBy || {},
            createdAt: data.createdAt?.toDate ? data.createdAt.toDate().toISOString() : data.isoTimestamp || new Date().toISOString()
          };
        })
          .filter((log) => new Date(log.createdAt).getTime() >= cutoffMs)
          .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        callback(logs);
      }).catch(() => callback([]));
    }
  );
}
