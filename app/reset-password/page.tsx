"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Coffee, Eye, EyeOff, LockKeyhole, ShieldCheck } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

export default function ResetPasswordPage() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    if (password.length < 12) {
      setError("Your new password must be at least 12 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Your passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      const supabase = createClient();
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) throw updateError;
      setMessage("Your password has been updated. Taking you back to BrewBudget...");
      window.setTimeout(() => {
        router.replace("/dashboard");
        router.refresh();
      }, 900);
    } catch {
      setError("We couldn’t update your password. Please request a new reset link and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-shell">
      <div className="auth-orb auth-orb-one" />
      <div className="auth-orb auth-orb-two" />
      <section className="auth-card">
        <div className="auth-brand">
          <div className="auth-brand-mark"><Coffee size={26} /></div>
          <div><div className="auth-brand-name">brew<span>budget</span></div><p>A better daily grind.</p></div>
        </div>
        <div className="auth-eyebrow"><span /> ACCOUNT RECOVERY</div>
        <h1>Choose a new password.</h1>
        <p className="auth-intro">Create a new password to secure your BrewBudget account. Use at least 12 characters.</p>
        {error && <div className="auth-error" role="alert">{error}</div>}
        {message && <div className="auth-success" role="status">{message}</div>}
        <form className="auth-form" onSubmit={submit}>
          <label><span>New password</span><div className="auth-input-wrap"><LockKeyhole size={17}/><input type={showPassword ? "text" : "password"} value={password} onChange={event => setPassword(event.target.value)} autoComplete="new-password" minLength={12} required/><button type="button" className="auth-show-password" onClick={() => setShowPassword(value => !value)} aria-label={showPassword ? "Hide password" : "Show password"}>{showPassword ? <EyeOff size={17}/> : <Eye size={17}/>}</button></div></label>
          <label><span>Confirm new password</span><div className="auth-input-wrap"><LockKeyhole size={17}/><input type="password" value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} autoComplete="new-password" minLength={12} required/></div></label>
          <button className="auth-submit" disabled={busy}>{busy ? "Updating..." : "Update password"} <span>→</span></button>
        </form>
        <div className="auth-security"><ShieldCheck size={16}/><span>Password updates require a valid, active recovery session from your email link.</span></div>
      </section>
      <p className="auth-footer"><Coffee size={13}/> A calmer way to handle the daily grind.</p>
    </main>
  );
}
