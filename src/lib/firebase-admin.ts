import { initializeApp, getApps, getApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import firebaseConfig from '../../firebase-applet-config.json';

const adminApp = getApps().length
  ? getApp()
  : initializeApp({
      // Read projectId directly via static JSON import from firebase-applet-config.json.
      // verifyIdToken() validates signatures against Google's public certs over HTTPS with zero IAM needed.
      projectId: firebaseConfig.projectId,
    });

export const adminAuth = getAuth(adminApp);
