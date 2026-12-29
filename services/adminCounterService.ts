import {
  collection,
  collectionGroup,
  doc,
  getCountFromServer,
  getDoc,
  increment,
  query,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { db } from './firebase';

export interface AdminCounters {
  totalJobs: number;
  totalUsers: number;
  pendingRequests: number;
  totalResponses: number;
  totalCandidates: number;
  totalTransactions: number;
  updatedAt?: any;
}

const COUNTERS_DOC = doc(db, 'settings', 'adminCounters');

export async function incrementAdminCounter(
  field: keyof Omit<AdminCounters, 'updatedAt'>,
  delta = 1
): Promise<void> {
  try {
    await setDoc(
      COUNTERS_DOC,
      {
        [field]: increment(delta),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (err) {
    console.warn(`Failed to increment admin counter "${field}":`, err);
  }
}

export async function syncAdminCountersFromServer(): Promise<AdminCounters> {
  const [jobsCnt, usersCnt, reqCnt, respCnt, attCnt, candCnt, txCnt] = await Promise.all([
    getCountFromServer(collection(db, 'interviews')).catch(() => null),
    getCountFromServer(collection(db, 'users')).catch(() => null),
    getCountFromServer(collection(db, 'recruiterRequests')).catch(() => null),
    getCountFromServer(collection(db, 'candidateResponses')).catch(() => null),
    getCountFromServer(query(collectionGroup(db, 'attempts'))).catch(() => null),
    getCountFromServer(collection(db, 'resumeDumpCandidates')).catch(() => null),
    getCountFromServer(collection(db, 'transactions')).catch(() => null),
  ]);

  const counters: AdminCounters = {
    totalJobs: jobsCnt?.data().count ?? 0,
    totalUsers: usersCnt?.data().count ?? 0,
    pendingRequests: reqCnt?.data().count ?? 0,
    totalResponses: (respCnt?.data().count ?? 0) + (attCnt?.data().count ?? 0),
    totalCandidates: candCnt?.data().count ?? 0,
    totalTransactions: txCnt?.data().count ?? 0,
  };

  await setDoc(
    COUNTERS_DOC,
    {
      ...counters,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  ).catch(() => null);

  return counters;
}

export async function getAdminCounters(forceSync = false): Promise<AdminCounters> {
  if (!forceSync) {
    try {
      const snap = await getDoc(COUNTERS_DOC);
      if (snap.exists()) {
        const d = snap.data() || {};
        return {
          totalJobs: Number(d.totalJobs || 0),
          totalUsers: Number(d.totalUsers || 0),
          pendingRequests: Number(d.pendingRequests || 0),
          totalResponses: Number(d.totalResponses || 0),
          totalCandidates: Number(d.totalCandidates || 0),
          totalTransactions: Number(d.totalTransactions || 0),
          updatedAt: d.updatedAt,
        };
      }
    } catch {
      // fall through to sync
    }
  }
  return syncAdminCountersFromServer();
}
