import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  browserPopupRedirectResolver,
  browserSessionPersistence,
  getAuth,
  GoogleAuthProvider,
  initializeAuth,
  inMemoryPersistence,
  type Auth,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

export const BOOTSTRAP_ADMIN_EMAIL = 'dtc245160052@ictu.edu.vn';

export const app = initializeApp(firebaseConfig);

function createFirestoreClient(): Firestore {
  try {
    return initializeFirestore(
      app,
      {
        experimentalAutoDetectLongPolling: true,
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}

function createAuthClient(): Auth {
  try {
    return initializeAuth(app, {
      persistence: [
        browserLocalPersistence,
        browserSessionPersistence,
        inMemoryPersistence,
      ],
      popupRedirectResolver: browserPopupRedirectResolver,
    });
  } catch {
    return getAuth(app);
  }
}

export const db = createFirestoreClient();
export const auth = createAuthClient();

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({
  prompt: 'select_account',
});

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid ?? null,
      email: auth.currentUser?.email ?? null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null,
      tenantId: auth.currentUser?.tenantId ?? null,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function getFriendlyFirebaseErrorMessage(err: unknown, fallback: string): string {
  if (!(err instanceof Error)) return fallback;
  const raw = err.message;
  try {
    const parsed = JSON.parse(raw) as Partial<FirestoreErrorInfo>;
    if (parsed && typeof parsed.error === 'string') {
      const lower = parsed.error.toLowerCase();
      if (lower.includes('permission-denied') || lower.includes('insufficient permissions')) {
        return 'Bạn không có quyền thực hiện thao tác này hoặc tài khoản chưa được cấp quyền.';
      }
      if (lower.includes('quota')) {
        return 'Hệ thống tạm đạt giới hạn lượt đọc/ghi miễn phí trong ngày. Vui lòng thử lại sau.';
      }
      if (lower.includes('offline') || lower.includes('network')) {
        return 'Kết nối mạng đang gián đoạn. Vui lòng kiểm tra Internet và thử lại.';
      }
      return parsed.error;
    }
  } catch {
    // Not a serialized FirestoreErrorInfo JSON
  }

  const lower = raw.toLowerCase();
  if (lower.includes('auth/popup-closed-by-user')) {
    return 'Cửa sổ đăng nhập Google đã được đóng trước khi hoàn tất.';
  }
  if (lower.includes('auth/cancelled-popup-request')) {
    return 'Đã hủy yêu cầu đăng nhập cũ. Vui lòng nhấn lại "Tiếp tục với Google".';
  }
  if (lower.includes('auth/popup-blocked')) {
    return 'Trình duyệt đang chặn cửa sổ đăng nhập Google. Hãy cho phép popup và thử lại.';
  }
  if (lower.includes('auth/unauthorized-domain')) {
    return 'Tên miền hiện tại chưa được cấp phép trong Firebase Auth (Authorized domains).';
  }
  if (lower.includes('auth/network-request-failed')) {
    return 'Không thể kết nối đến máy chủ xác thực Google. Vui lòng kiểm tra mạng.';
  }
  if (lower.includes('auth/requires-recent-login')) {
    return 'Vì lý do bảo mật, hãy đăng nhập lại bằng Google trước khi thực hiện thao tác này.';
  }
  return raw || fallback;
}

let connectionTested = false;
export async function testFirestoreConnection(): Promise<void> {
  if (connectionTested) return;
  connectionTested = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testFirestoreConnection();
