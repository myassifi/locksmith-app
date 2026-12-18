import { useState, useEffect } from 'react';
import { format, isValid } from 'date-fns';
import { useAuth } from '@/hooks/useAuth';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PageShell } from '@/components/mobile/PageShell';
import { api } from '@/integrations/api/client';
import { toast } from '@/hooks/use-toast';

export default function Settings() {
  const { user } = useAuth();
  const [businessName, setBusinessName] = useState('');
  const [businessPhone, setBusinessPhone] = useState('');
  const [businessAddress, setBusinessAddress] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [changingPassword, setChangingPassword] = useState(false);

  useEffect(() => {
    setBusinessName(user?.businessName || '');
    setBusinessPhone(user?.phone || '');
    setBusinessAddress(user?.address || '');
  }, [user]);

  const profileChanged =
    businessName !== (user?.businessName || '') || businessPhone !== (user?.phone || '') || businessAddress !== (user?.address || '');

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      await api.updateProfile({ businessName, phone: businessPhone, address: businessAddress });
      toast({ title: 'Business details saved', description: 'Receipts now show these details.' });
    } catch (error) {
      toast({ title: "Couldn't save your details", description: error instanceof Error ? error.message : 'Try again.', variant: 'destructive' });
    } finally {
      setSavingProfile(false);
    }
  };

  const changePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 12) return setPasswordError('Use at least 12 characters.');
    if (new TextEncoder().encode(newPassword).length > 72) return setPasswordError('That password is too long. Use at most 72 bytes.');
    if (newPassword !== confirmPassword) return setPasswordError("The two passwords don't match.");
    setPasswordError(null);
    setChangingPassword(true);
    try {
      await api.updateProfile({ password: newPassword });
      toast({ title: 'Password changed', description: 'Other devices are signed out and need the new password.' });
      setNewPassword('');
      setConfirmPassword('');
    } catch (error) {
      setPasswordError(error instanceof Error ? error.message : "Couldn't change the password. Try again.");
    } finally {
      setChangingPassword(false);
    }
  };

  const memberSince = user?.createdAt ? new Date(user.createdAt) : null;

  return (
    <PageShell title="Settings" subtitle={user?.email}>
      <div className="grid gap-4 lg:grid-cols-2">
        <form onSubmit={saveProfile} className="plate space-y-4 p-4 sm:p-5">
          <div>
            <h2 className="font-narrow text-lg font-bold">Business details</h2>
            <p className="text-sm text-muted-foreground">Printed at the top of every receipt.</p>
          </div>
          <div className="space-y-1">
            <Label htmlFor="biz-name">Business name</Label>
            <Input id="biz-name" autoComplete="organization" value={businessName} onChange={(e) => setBusinessName(e.target.value)} placeholder="Heat Wave Locksmith" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="biz-phone">Phone</Label>
            <Input id="biz-phone" type="tel" inputMode="tel" autoComplete="tel" value={businessPhone} onChange={(e) => setBusinessPhone(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="biz-address">Address or service area</Label>
            <Input id="biz-address" autoComplete="street-address" value={businessAddress} onChange={(e) => setBusinessAddress(e.target.value)} />
          </div>
          <Button type="submit" disabled={savingProfile || !profileChanged}>
            {savingProfile ? 'Saving…' : 'Save business details'}
          </Button>
        </form>

        <div className="space-y-4">
          {!user?.loginDisabled && (
          <form onSubmit={changePassword} className="plate space-y-4 p-4 sm:p-5">
            <div>
              <h2 className="font-narrow text-lg font-bold">Password</h2>
              <p className="text-sm text-muted-foreground">At least 12 characters. Changing it signs out your other devices.</p>
            </div>
            <div className="space-y-1">
              <Label htmlFor="new-password">New password</Label>
              <Input
                id="new-password"
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                aria-invalid={!!passwordError}
                aria-describedby={passwordError ? 'password-error' : undefined}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="confirm-password">Type it again</Label>
              <Input
                id="confirm-password"
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                aria-invalid={!!passwordError}
                aria-describedby={passwordError ? 'password-error' : undefined}
              />
            </div>
            {passwordError && <p id="password-error" role="alert" className="text-sm text-destructive">{passwordError}</p>}
            <Button type="submit" variant="outline" disabled={changingPassword || !newPassword}>
              {changingPassword ? 'Changing…' : 'Change password'}
            </Button>
          </form>
          )}

          <section className="plate space-y-1 p-4 text-sm sm:p-5">
            <h2 className="font-narrow text-lg font-bold">Account</h2>
            <p><span className="text-muted-foreground">Signed in as </span>{user?.email}</p>
            {memberSince && isValid(memberSince) && <p><span className="text-muted-foreground">Account created </span>{format(memberSince, 'd MMMM yyyy')}</p>}
          </section>
        </div>
      </div>
    </PageShell>
  );
}
