import { useState } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { Navigate, useNavigate, useLocation } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Flame } from 'lucide-react';

export default function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { signIn, user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const { error: failure } = await signIn(email, password);
    setLoading(false);
    if (failure) {
      const message = failure instanceof Error ? failure.message : '';
      setError(
        /invalid credentials/i.test(message)
          ? "That email and password don't match. Check both and try again."
          : message || "Couldn't reach the server. Check your connection and try again."
      );
      return;
    }
    const from = location.state?.from;
    navigate(typeof from === 'string' && from.startsWith('/') && !from.startsWith('//') && from !== '/login' ? from : '/', { replace: true });
  };

  if (user?.loginDisabled) return <Navigate to="/" replace />;

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="flex h-14 items-center gap-2 border-b border-border bg-shell px-4 text-shell-foreground">
        <Flame className="h-5 w-5 text-[#F26B2A] fill-[#F26B2A]" aria-hidden />
        <span className="font-narrow text-xl font-bold">Heat Wave Locksmith</span>
      </header>
      <main className="flex flex-1 items-start justify-center px-4 pt-12 sm:items-center sm:pt-0">
        <div className="plate w-full max-w-sm p-6">
          <h1 className="font-narrow text-2xl font-bold">Sign in</h1>
          <p className="mt-1 text-sm text-muted-foreground">Your jobs, stock and customers.</p>

          <form onSubmit={handleSignIn} className="mt-5 space-y-4" noValidate={false}>
            <div className="space-y-1">
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                type="email"
                autoComplete="email"
                inputMode="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                aria-invalid={!!error}
                aria-describedby={error ? 'signin-error' : undefined}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="password">Password</Label>
              <Input
                id="password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                aria-invalid={!!error}
                aria-describedby={error ? 'signin-error' : undefined}
              />
            </div>
            {error && (
              <p id="signin-error" role="alert" className="border border-destructive/50 bg-destructive/5 px-3 py-2 text-sm text-destructive">
                {error}
              </p>
            )}
            <Button type="submit" className="h-12 w-full text-base" disabled={loading}>
              {loading ? 'Signing in…' : 'Sign in'}
            </Button>
          </form>

          <p className="mt-5 border-t border-border pt-4 text-sm text-muted-foreground">
            Accounts are set up by the administrator. Forgot your password? Ask them to reset it.
          </p>
        </div>
      </main>
    </div>
  );
}
