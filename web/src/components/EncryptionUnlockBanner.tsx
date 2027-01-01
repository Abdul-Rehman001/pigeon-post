'use client';

import React, { useState } from 'react';
import { useApp } from '@/context/AppContext';
import { isWebCryptoAvailable } from '@/lib/crypto';

export function EncryptionUnlockBanner() {
  const { user, privateKeyJwk, unlockWithPassword } = useApp();
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (!user || privateKeyJwk || !isWebCryptoAvailable()) return null;

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password) return;
    setError('');
    setBusy(true);
    try {
      await unlockWithPassword(password);
      setPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not unlock encryption keys.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={handleUnlock} className="panel" style={{ marginBottom: 14, borderColor: 'var(--red)' }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <strong className="label-heading" style={{ margin: 0 }}>
          {user.hasKeys ? 'Unlock encrypted mail' : 'Turn on end-to-end encryption'}
        </strong>
        <p className="person-sub" style={{ margin: 0 }}>
          {user.hasKeys
            ? 'Enter your password once on this device to read and send encrypted letters.'
            : 'Enter your password once to generate your private encryption key so new mail is encrypted in your browser.'}
        </p>
        <div className="inline-form" style={{ margin: '6px 0 0' }}>
          <input
            type="password"
            className="pixel-input"
            placeholder="Your password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            required
          />
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Unlocking...' : user.hasKeys ? 'Unlock' : 'Enable E2EE'}
          </button>
        </div>
        {error && <div className="alert-box alert-error" style={{ marginBottom: 0 }}>{error}</div>}
      </div>
    </form>
  );
}
