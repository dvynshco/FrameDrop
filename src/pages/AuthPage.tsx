import { useState, type FormEvent } from 'react';
import { useAuth } from '../contexts/AuthContext';

export function AuthPage() {
  const { login, register, hasExistingUsers } = useAuth();
  const [mode, setMode] = useState<'login' | 'register'>(hasExistingUsers === false ? 'register' : 'login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      if (mode === 'register') {
        await register(email, password, displayName || email.split('@')[0]);
      } else {
        await login(email, password);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#0B0B0F] px-6 py-12">
      <div className="w-full max-w-[420px] rounded-xl border border-[#252532] bg-[#121218] p-8">
        <div className="mb-8">
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#F4F4F7]">FrameDrop</h1>
          <p className="mt-2 text-sm text-[#A1A1B2] leading-relaxed">
            Open-source video clipping studio with FFmpeg rendering, dynamic captions, audio mixing, and bring-your-own AI providers.
          </p>
        </div>

        <div className="mb-6 flex rounded-lg bg-[#0B0B0F] p-1 border border-[#252532]">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError('');
            }}
            className={`flex-1 rounded-md py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              mode === 'login' ? 'bg-[#191922] text-[#F4F4F7]' : 'text-[#A1A1B2] hover:text-[#F4F4F7]'
            }`}
          >
            Sign in
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setError('');
            }}
            className={`flex-1 rounded-md py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              mode === 'register' ? 'bg-[#191922] text-[#F4F4F7]' : 'text-[#A1A1B2] hover:text-[#F4F4F7]'
            }`}
          >
            Create account
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          {mode === 'register' && (
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#A1A1B2]">Creator name</label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Alex Morgan"
                className="w-full rounded-md border border-[#252532] bg-[#0B0B0F] px-3 py-2.5 text-sm text-[#F4F4F7] placeholder-[#717182] focus:border-[#8B5CF6] focus:outline-none"
              />
            </div>
          )}

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#A1A1B2]">Email address</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full rounded-md border border-[#252532] bg-[#0B0B0F] px-3 py-2.5 text-sm text-[#F4F4F7] placeholder-[#717182] focus:border-[#8B5CF6] focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#A1A1B2]">Password</label>
            <input
              type="password"
              required
              minLength={mode === 'register' ? 8 : 1}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={mode === 'register' ? 'At least 8 characters' : 'Enter password'}
              className="w-full rounded-md border border-[#252532] bg-[#0B0B0F] px-3 py-2.5 text-sm text-[#F4F4F7] placeholder-[#717182] focus:border-[#8B5CF6] focus:outline-none"
            />
          </div>

          {error && (
            <div className="rounded-md border border-[#F43F5E]/40 bg-[#F43F5E]/10 px-3 py-2 text-xs text-[#FDA4AF]">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-md bg-[#8B5CF6] py-2.5 text-sm font-semibold text-white hover:bg-[#7C3AED] disabled:opacity-60 transition-colors cursor-pointer"
          >
            {submitting ? 'Please wait...' : mode === 'register' ? 'Create account' : 'Sign in'}
          </button>
        </form>

        <p className="mt-6 text-xs text-[#717182] leading-relaxed">
          All projects, clips, API keys, and audio preferences are isolated per account on your server. Passwords are hashed with scrypt and session tokens remain in memory.
        </p>
      </div>
    </div>
  );
}
