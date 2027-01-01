'use client';

/**
 * End-to-End Encryption (ECDH P-256 + AES-256-GCM) with password-wrapped private key backup.
 * All crypto runs locally in the browser using native Web Crypto API.
 * The server only ever stores the public key, the password-encrypted private key backup, and message ciphertext.
 */

const PRIV_CACHE_PREFIX = 'pp_e2ee_priv_';
const PBKDF2_ITERATIONS = 210_000;

// In-memory caches to keep chat & keepsake rendering instantaneous (0ms on revisits).
const derivedKeyCache = new Map<string, Promise<CryptoKey>>();
const plaintextCache = new Map<string, string>();

export function clearCryptoMemoryCache(): void {
  derivedKeyCache.clear();
  plaintextCache.clear();
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export interface KeyBundle {
  publicKey: string; // JSON stringified JWK
  encryptedPrivateKey: string; // base64 AES-GCM ciphertext of PKCS8 private key
  keySalt: string; // base64 16-byte PBKDF2 salt
  keyIv: string; // base64 12-byte AES-GCM IV
  privateKeyJwk: JsonWebKey;
}

async function deriveWrappingKey(password: string, salt: Uint8Array): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function generateAndWrapKeyBundle(password: string): Promise<KeyBundle> {
  const pair = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveKey']
  );

  const pubJwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
  const privJwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
  const privPkcs8 = new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey));

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const wrapKey = await deriveWrappingKey(password, salt);

  const cipherBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    wrapKey,
    toArrayBuffer(privPkcs8)
  );

  return {
    publicKey: JSON.stringify(pubJwk),
    encryptedPrivateKey: bytesToBase64(new Uint8Array(cipherBuf)),
    keySalt: bytesToBase64(salt),
    keyIv: bytesToBase64(iv),
    privateKeyJwk: privJwk,
  };
}

export async function unwrapPrivateKey(
  password: string,
  encryptedPrivateKey: string,
  keySalt: string,
  keyIv: string
): Promise<JsonWebKey> {
  const salt = base64ToBytes(keySalt);
  const iv = base64ToBytes(keyIv);
  const cipher = base64ToBytes(encryptedPrivateKey);
  const wrapKey = await deriveWrappingKey(password, salt);

  const plainBuf = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    wrapKey,
    toArrayBuffer(cipher)
  );

  const privKey = await crypto.subtle.importKey(
    'pkcs8',
    plainBuf,
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveKey']
  );

  return crypto.subtle.exportKey('jwk', privKey);
}

export function cachePrivateKey(userId: string, privJwk: JsonWebKey): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${PRIV_CACHE_PREFIX}${userId}`, JSON.stringify(privJwk));
  } catch {
    // ignore storage errors
  }
}

export function loadCachedPrivateKey(userId: string): JsonWebKey | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`${PRIV_CACHE_PREFIX}${userId}`);
    if (!raw) return null;
    return JSON.parse(raw) as JsonWebKey;
  } catch {
    return null;
  }
}

export function clearCachedPrivateKey(userId?: string): void {
  if (typeof window === 'undefined') return;
  try {
    if (userId) {
      window.localStorage.removeItem(`${PRIV_CACHE_PREFIX}${userId}`);
    } else {
      Object.keys(window.localStorage)
        .filter((k) => k.startsWith(PRIV_CACHE_PREFIX))
        .forEach((k) => window.localStorage.removeItem(k));
    }
  } catch {
    // ignore
  }
}

async function deriveSharedAesKey(myPrivJwk: JsonWebKey, peerPubKeyJson: string): Promise<CryptoKey> {
  const cacheId = `${myPrivJwk.d || myPrivJwk.x || ''}:${peerPubKeyJson}`;
  const cached = derivedKeyCache.get(cacheId);
  if (cached) return cached;

  const promise = (async () => {
    const peerJwk = JSON.parse(peerPubKeyJson) as JsonWebKey;
    const myPriv = await crypto.subtle.importKey(
      'jwk',
      myPrivJwk,
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      ['deriveKey']
    );
    const peerPub = await crypto.subtle.importKey(
      'jwk',
      peerJwk,
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      []
    );
    return crypto.subtle.deriveKey(
      { name: 'ECDH', public: peerPub },
      myPriv,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  })().catch((err) => {
    derivedKeyCache.delete(cacheId);
    throw err;
  });

  derivedKeyCache.set(cacheId, promise);
  return promise;
}

export async function encryptForPeer(
  plaintext: string,
  myPrivJwk: JsonWebKey,
  peerPubKeyJson: string
): Promise<{ body: string; iv: string; encrypted: true }> {
  const sharedKey = await deriveSharedAesKey(myPrivJwk, peerPubKeyJson);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(plaintext);
  const cipherBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    sharedKey,
    toArrayBuffer(encoded)
  );
  return {
    body: bytesToBase64(new Uint8Array(cipherBuf)),
    iv: bytesToBase64(iv),
    encrypted: true,
  };
}

export async function decryptFromPeer(
  ciphertextB64: string,
  ivB64: string,
  myPrivJwk: JsonWebKey | null,
  peerPubKeyJson: string | null | undefined
): Promise<string> {
  if (!myPrivJwk) return '[Locked — enter your password to unlock encrypted mail]';
  if (!peerPubKeyJson) return '[Unable to decrypt — sender key missing]';

  const msgCacheKey = `${ivB64}:${ciphertextB64.slice(0, 32)}:${ciphertextB64.length}`;
  const hit = plaintextCache.get(msgCacheKey);
  if (hit !== undefined) return hit;

  try {
    const sharedKey = await deriveSharedAesKey(myPrivJwk, peerPubKeyJson);
    const cipher = base64ToBytes(ciphertextB64);
    const iv = base64ToBytes(ivB64);
    const plainBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(iv) },
      sharedKey,
      toArrayBuffer(cipher)
    );
    const text = new TextDecoder().decode(plainBuf);
    plaintextCache.set(msgCacheKey, text);
    return text;
  } catch {
    return '[Could not decrypt this message]';
  }
}

export function isWebCryptoAvailable(): boolean {
  return typeof window !== 'undefined' && Boolean(window.crypto?.subtle);
}
