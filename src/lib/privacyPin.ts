const PIN_STORAGE_PREFIX = 'gocrieng_memories_pin_v1_';
const SESSION_UNLOCK_PREFIX = 'gocrieng_memories_unlocked_v1_';

interface StoredPinRecord {
  salt: string;
  hash: string;
}

function getStorageKey(uid: string): string {
  return `${PIN_STORAGE_PREFIX}${uid}`;
}

function getSessionKey(uid: string): string {
  return `${SESSION_UNLOCK_PREFIX}${uid}`;
}

function createRandomSalt(): string {
  try {
    const bytes = new Uint8Array(12);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return `${Date.now().toString(16)}_${Math.random().toString(16).slice(2)}`;
  }
}

async function hashPinWithSalt(salt: string, pin: string): Promise<string> {
  const input = `${salt}:${pin}`;
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const encoded = new TextEncoder().encode(input);
    const digest = await crypto.subtle.digest('SHA-256', encoded);
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  }
  // Fallback deterministic digest when SubtleCrypto is unavailable in non-secure contexts
  let h1 = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h1 ^= input.charCodeAt(i);
    h1 = Math.imul(h1, 16777619);
  }
  return (h1 >>> 0).toString(16).padStart(8, '0');
}

export function isValidMemoriesPinFormat(pin: string): boolean {
  return /^\d{4,6}$/.test(pin.trim());
}

export function hasMemoriesPin(uid: string | null | undefined): boolean {
  if (!uid) return false;
  try {
    const raw = localStorage.getItem(getStorageKey(uid));
    if (!raw) return false;
    const parsed = JSON.parse(raw) as Partial<StoredPinRecord>;
    return Boolean(parsed.salt && parsed.hash);
  } catch {
    return false;
  }
}

export function isMemoriesUnlocked(uid: string | null | undefined): boolean {
  if (!uid) return true;
  if (!hasMemoriesPin(uid)) return true;
  try {
    return sessionStorage.getItem(getSessionKey(uid)) === '1';
  } catch {
    return false;
  }
}

export function markMemoriesUnlocked(uid: string): void {
  try {
    sessionStorage.setItem(getSessionKey(uid), '1');
  } catch {
    // ignore storage errors
  }
}

export function lockMemoriesSession(uid: string | null | undefined): void {
  if (!uid) return;
  try {
    sessionStorage.removeItem(getSessionKey(uid));
  } catch {
    // ignore storage errors
  }
}

export async function setMemoriesPin(uid: string, pin: string): Promise<void> {
  const clean = pin.trim();
  if (!isValidMemoriesPinFormat(clean)) {
    throw new Error('Mã PIN phải gồm 4 đến 6 chữ số.');
  }
  const salt = createRandomSalt();
  const hash = await hashPinWithSalt(salt, clean);
  const record: StoredPinRecord = { salt, hash };
  localStorage.setItem(getStorageKey(uid), JSON.stringify(record));
  markMemoriesUnlocked(uid);
}

export async function verifyMemoriesPin(uid: string, pin: string): Promise<boolean> {
  const clean = pin.trim();
  if (!isValidMemoriesPinFormat(clean)) return false;
  try {
    const raw = localStorage.getItem(getStorageKey(uid));
    if (!raw) return true;
    const parsed = JSON.parse(raw) as Partial<StoredPinRecord>;
    if (!parsed.salt || !parsed.hash) return false;
    const candidateHash = await hashPinWithSalt(parsed.salt, clean);
    if (candidateHash === parsed.hash) {
      markMemoriesUnlocked(uid);
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function removeMemoriesPin(uid: string | null | undefined): void {
  if (!uid) return;
  try {
    localStorage.removeItem(getStorageKey(uid));
    sessionStorage.removeItem(getSessionKey(uid));
  } catch {
    // ignore storage errors
  }
}
