"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import {
  FiArrowLeft,
  FiArrowRight,
  FiEye,
  FiEyeOff,
  FiCheckCircle,
  FiLayers,
  FiLock,
  FiMail,
  FiPhone,
  FiShield,
  FiUser,
} from "react-icons/fi";
import { FaApple } from "react-icons/fa";
import { FcGoogle } from "react-icons/fc";
import styles from "./page.module.css";
import { apiFetch } from "../lib/api-fetch";

type AuthView = "login" | "register" | "forgot" | "reset" | "verify";

type FieldProps = {
  id: string;
  label: string;
  type?: string;
  placeholder?: string;
  autoComplete?: string;
  icon?: ReactNode;
  trailing?: ReactNode;
  hint?: string;
};

type ApiResponse<T> = {
  success?: boolean;
  data?: T;
  error?: {
    message?: string;
  };
  message?: string;
};

type BusinessAccess = {
  membershipRole: "owner" | "admin" | "staff" | "viewer";
};

type GroupMembership = {
  groupId: string;
  role: "member" | "organizer";
};

const PENDING_INVITATION_PATH_KEY = "ajoflow_pending_invitation_path";

function hasPendingInvitationPath(): boolean {
  try {
    return Boolean(window.sessionStorage.getItem(PENDING_INVITATION_PATH_KEY));
  } catch {
    return false;
  }
}

function consumePendingInvitationPath(): string | null {
  try {
    const path = window.sessionStorage.getItem(PENDING_INVITATION_PATH_KEY);
    window.sessionStorage.removeItem(PENDING_INVITATION_PATH_KEY);
    return path && (path === "/join" || path.startsWith("/join?") || path.startsWith("/join/"))
      ? path
      : null;
  } catch {
    return null;
  }
}

async function postApi<T>(path: string, payload: unknown): Promise<T> {
  const response = await apiFetch(`/api/v1/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    body: JSON.stringify(payload),
  });
  const result = (await response.json()) as ApiResponse<T>;
  if (!response.ok || result.success === false) {
    throw new Error(
      result.error?.message ??
        result.message ??
        `Request failed with HTTP ${response.status}`,
    );
  }
  if (result.data === undefined) {
    throw new Error("The server returned an invalid response.");
  }
  return result.data;
}

function Field({
  id,
  label,
  type = "text",
  placeholder,
  autoComplete,
  icon,
  trailing,
  hint,
}: FieldProps) {
  return (
    <label className={styles.field} htmlFor={id}>
      <span className={styles.fieldLabel}>{label}</span>
      <span className={styles.inputWrap}>
        {icon && <span className={styles.leadingIcon}>{icon}</span>}
        <input
          className={`${styles.input} ${icon ? styles.inputWithIcon : ""} ${trailing ? styles.inputWithTrailing : ""}`}
          id={id}
          name={id}
          type={type}
          placeholder={placeholder}
          autoComplete={autoComplete}
          required
          aria-describedby={hint ? `${id}-hint` : undefined}
        />
        {trailing}
      </span>
      {hint && (
        <span className={styles.fieldHint} id={`${id}-hint`}>
          {hint}
        </span>
      )}
    </label>
  );
}

async function getApi<T>(path: string): Promise<T> {
  const response = await apiFetch(`/api/v1/${path}`, {
    cache: "no-store",
    credentials: "same-origin",
  });
  const result = (await response.json()) as ApiResponse<T>;
  if (!response.ok || result.success !== true || result.data === undefined) {
    throw new Error(
      result.error?.message ??
        result.message ??
        `Request failed with HTTP ${response.status}`,
    );
  }
  return result.data;
}

type ResetOptions = { emailEnabled: boolean; supportEmail: string | null; supportWhatsapp: string | null };

export default function Home() {
  const router = useRouter();
  const [view, setView] = useState<AuthView>("login");
  const [resetToken, setResetToken] = useState("");
  const [resetOptions, setResetOptions] = useState<ResetOptions | null>(null);
  const [resetRequested, setResetRequested] = useState("");

  // A reset link from email opens the "Set a new password" view. The token is
  // taken out of the address bar so it isn't left in history or shared.
  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get("reset");
    if (!token) return;
    window.history.replaceState(null, "", window.location.pathname);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setResetToken(token);
    setView("reset");
  }, []);
  const [isInviteRegistration, setIsInviteRegistration] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showRegistrationPassword, setShowRegistrationPassword] = useState(false);
  const [notice, setNotice] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  function changeView(nextView: AuthView) {
    setView(nextView);
    if (nextView === "forgot") {
      setResetRequested("");
      if (!resetOptions) {
        getApi<ResetOptions>("auth/password/reset-options")
          .then(setResetOptions)
          .catch(() => setResetOptions({ emailEnabled: false, supportEmail: null, supportWhatsapp: null }));
      }
    }
    setIsInviteRegistration(nextView === "register" && hasPendingInvitationPath());
    setNotice("");
    setShowPassword(false);
    setShowRegistrationPassword(false);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) return;
    setNotice("");

    if (view === "verify") {
      setNotice("Account verification isn’t connected yet.");
      return;
    }

    setIsSubmitting(true);
    try {
      const formData = new FormData(event.currentTarget);
      if (view === "forgot") {
        const identifier = String(formData.get("recovery-email") ?? "").trim();
        await postApi("auth/password/forgot", { identifier });
        setResetRequested(identifier);
        return;
      }
      if (view === "reset") {
        const newPassword = String(formData.get("new-password") ?? "");
        if (newPassword.length < 8) {
          setNotice("Your new password needs at least 8 characters.");
          return;
        }
        if (newPassword !== String(formData.get("confirm-password") ?? "")) {
          setNotice("The two passwords don’t match.");
          return;
        }
        await postApi("auth/password/reset", { token: resetToken, newPassword });
        setResetToken("");
        changeView("login");
        setNotice("Your password has been changed, and you’ve been signed out everywhere. Sign in with your new password.");
        return;
      }
      if (view === "login") {
        await postApi("auth/login", {
          identifier: String(formData.get("identifier") ?? "").trim(),
          password: String(formData.get("password") ?? ""),
        });
        const [groups, memberships, businesses] = await Promise.all([
          getApi<Array<{ id: string }>>("groups"),
          getApi<GroupMembership[]>("groups/memberships"),
          getApi<BusinessAccess[]>("businesses"),
        ]);
        const isOrganizer =
          memberships.some((membership) => membership.role === "organizer") ||
          businesses.some((business) =>
            ["owner", "admin", "staff"].includes(business.membershipRole),
          );
        // An account with no business and no groups hasn't been set up yet
        // (registration no longer creates a business), so it starts at Welcome,
        // where organizers set up their business.
        const isNewAccount =
          businesses.length === 0 && memberships.length === 0 && groups.length === 0;
        const destination = consumePendingInvitationPath() ?? (
          isNewAccount
            ? "/welcome"
            : isOrganizer
              ? "/dashboard"
              // Someone who only belongs to groups as a member starts at the
              // groups they joined.
              : "/groups?tab=joined"
        );
        router.replace(destination);
        router.refresh();
        return;
      }

      await postApi("auth/register", {
        fullName: String(formData.get("full-name") ?? "").trim(),
        email: String(formData.get("register-email") ?? "").trim(),
        phone: String(formData.get("phone") ?? "").replace(/\s+/g, ""),
        password: String(formData.get("register-password") ?? ""),
      });

      const invitationPath = consumePendingInvitationPath();
      router.replace(invitationPath ?? "/welcome");
      router.refresh();
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : "Unable to complete the request.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  function handleSocialSignIn(provider: string) {
    setNotice(`${provider} sign-in is not available yet.`);
  }

  return (
    <main className={styles.authLayout}>
      <aside className={styles.brandPanel}>
        <div className={styles.brand}>
          <span className={styles.brandMark}>
            <FiLayers aria-hidden="true" />
          </span>
          <span className={styles.brandText}>
            <span className={styles.brandName}>AjoFlow</span>
            <span className={styles.brandTagline}>Your contributions. Organized.</span>
          </span>
        </div>

        <div className={styles.brandCopy}>
          <h1>Bring clarity to every contribution.</h1>
          <p>
            Manage Ajo, Esusu, and cooperative thrift groups with transparent
            payment tracking, rotating payout schedules, and instant member
            receipts.
          </p>

          <div className={styles.brandStats}>
            <div className={styles.stat}>
              <strong>Clear records</strong>
              <span>See contributions and balances in one place.</span>
            </div>
            <div className={styles.stat}>
              <strong>Fair schedules</strong>
              <span>Keep every rotating payout date visible.</span>
            </div>
          </div>
        </div>

        <p className={styles.brandFootnote}>
          <FiShield aria-hidden="true" />
          <span>
            Keep contributions visible and payout schedules clear for every
            member.
          </span>
        </p>
      </aside>

      <section className={styles.formPanel} aria-label="Account access">
        <div className={styles.authCard}>
          {notice && (
            <p className={styles.notice} role="status" aria-live="polite">
              {notice}
            </p>
          )}

          {view === "login" && (
            <section className={styles.authView} aria-labelledby="login-title">
              <header className={styles.viewHeader}>
                <h2 id="login-title">Welcome back</h2>
                <p>Sign in to your AjoFlow organizer workspace.</p>
              </header>

              <div className={styles.socialButtons}>
                <button
                  className={styles.socialButton}
                  type="button"
                  onClick={() => handleSocialSignIn("Google")}
                >
                  <FcGoogle aria-hidden="true" />
                  <span>Continue with Google</span>
                </button>
                <button
                  className={styles.socialButton}
                  type="button"
                  onClick={() => handleSocialSignIn("Apple")}
                >
                  <FaApple aria-hidden="true" />
                  <span>Continue with Apple</span>
                </button>
              </div>

              <div className={styles.divider}>
                <span>or continue with email</span>
              </div>

              <form className={styles.form} onSubmit={handleSubmit} encType="application/x-www-form-urlencoded" >
                <Field
                  id="identifier"
                  label="Email address or phone number"
                  placeholder="you@business.ng or +234..."
                  autoComplete="username"
                  icon={<FiMail aria-hidden="true" />}
                />

                <div className={styles.passwordField}>
                  <div className={styles.passwordLabelRow}>
                    <label className={styles.fieldLabel} htmlFor="password">
                      Password
                    </label>
                    <button
                      className={styles.textButton}
                      type="button"
                      onClick={() => changeView("forgot")}
                    >
                      Forgot password?
                    </button>
                  </div>
                  <span className={styles.inputWrap}>
                    <span className={styles.leadingIcon}>
                      <FiLock aria-hidden="true" />
                    </span>
                    <input
                      className={`${styles.input} ${styles.inputWithIcon} ${styles.inputWithTrailing}`}
                      id="password"
                      name="password"
                      type={showPassword ? "text" : "password"}
                      placeholder="Enter your password"
                      autoComplete="current-password"
                      required
                    />
                    <button
                      className={styles.trailingButton}
                      type="button"
                      onClick={() => setShowPassword((current) => !current)}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                    >
                      {showPassword ? (
                        <FiEyeOff aria-hidden="true" />
                      ) : (
                        <FiEye aria-hidden="true" />
                      )}
                    </button>
                  </span>
                </div>

                <label className={styles.checkboxRow}>
                  <input type="checkbox" name="remember" />
                  <span>Keep me signed in for 30 days</span>
                </label>

                <button className={styles.primaryButton} type="submit" disabled={isSubmitting}>
                  <span>{isSubmitting ? "Signing in..." : "Sign in to workspace"}</span>
                  <FiArrowRight aria-hidden="true" />
                </button>
              </form>

              <p className={styles.switchPrompt}>
                New organizer?{" "}
                <button
                  className={styles.inlineButton}
                  type="button"
                  onClick={() => changeView("register")}
                >
                  Create an AjoFlow account
                </button>
              </p>
            </section>
          )}

          {view === "register" && (
            <section className={styles.authView} aria-labelledby="register-title">
              <button
                className={styles.backButton}
                type="button"
                onClick={() => changeView("login")}
              >
                <FiArrowLeft aria-hidden="true" />
                Back to sign in
              </button>
              <header className={styles.viewHeader}>
                <h2 id="register-title">{isInviteRegistration ? "Create your member account" : "Create organizer account"}</h2>
                <p>{isInviteRegistration ? "Create an account to review and join your invited group." : "Start organizing your savings groups in minutes."}</p>
              </header>

              <form className={styles.form} onSubmit={handleSubmit}>
                <Field
                  id="full-name"
                  label="Full name"
                  placeholder="e.g. George Okonkwo"
                  autoComplete="name"
                  icon={<FiUser aria-hidden="true" />}
                />
                <Field
                  id="phone"
                  label="Phone number (Nigeria)"
                  type="tel"
                  placeholder="+234 803 456 7890"
                  autoComplete="tel"
                  icon={<FiPhone aria-hidden="true" />}
                />
                <Field
                  id="register-email"
                  label="Email address"
                  type="email"
                  placeholder="you@business.ng"
                  autoComplete="email"
                  icon={<FiMail aria-hidden="true" />}
                />
                <Field
                  id="register-password"
                  label="Create password"
                  type={showRegistrationPassword ? "text" : "password"}
                  placeholder="Minimum 8 characters"
                  autoComplete="new-password"
                  hint="Use at least 8 characters."
                  trailing={
                    <button
                      className={styles.trailingButton}
                      type="button"
                      onClick={() => setShowRegistrationPassword((current) => !current)}
                      aria-label={showRegistrationPassword ? "Hide password" : "Show password"}
                      aria-pressed={showRegistrationPassword}
                    >
                      {showRegistrationPassword ? <FiEyeOff aria-hidden="true" /> : <FiEye aria-hidden="true" />}
                    </button>
                  }
                />
                <button className={styles.primaryButton} type="submit" disabled={isSubmitting}>
                  <span>{isSubmitting ? "Creating account..." : "Create account"}</span>
                  <FiArrowRight aria-hidden="true" />
                </button>
              </form>
            </section>
          )}

          {view === "forgot" && (
            <section className={styles.authView} aria-labelledby="forgot-title">
              <button
                className={styles.backButton}
                type="button"
                onClick={() => changeView("login")}
              >
                <FiArrowLeft aria-hidden="true" />
                Back to sign in
              </button>
              <header className={styles.viewHeader}>
                <h2 id="forgot-title">Reset your password</h2>
                <p>
                  {resetOptions?.emailEnabled === false
                    ? "Password reset by email isn’t available yet."
                    : "Enter the email you sign in with, and we’ll send you a link to choose a new password."}
                </p>
              </header>
              {!resetOptions ? (
                <p className={styles.resetNote} role="status">Loading…</p>
              ) : resetRequested ? (
                <div className={styles.resetSent} role="status">
                  <FiCheckCircle aria-hidden="true" />
                  <p>
                    If an AjoFlow account uses <strong>{resetRequested}</strong>, we’ve sent it a reset link. It works once and expires in an hour. Check your spam folder if it doesn’t arrive in a few minutes.
                  </p>
                </div>
              ) : resetOptions.emailEnabled ? (
                <form className={styles.form} onSubmit={handleSubmit}>
                  <Field
                    id="recovery-email"
                    label="Email address"
                    type="email"
                    placeholder="you@business.ng"
                    autoComplete="email"
                    icon={<FiMail aria-hidden="true" />}
                  />
                  <button className={styles.primaryButton} disabled={isSubmitting} type="submit">
                    <span>{isSubmitting ? "Sending…" : "Send reset link"}</span>
                    <FiArrowRight aria-hidden="true" />
                  </button>
                </form>
              ) : null}
              {resetOptions && (
                <p className={styles.resetNote}>
                  {resetOptions.emailEnabled ? "Signed up with a phone number only? " : ""}
                  {resetOptions.supportEmail || resetOptions.supportWhatsapp ? (
                    <>
                      Contact AjoFlow support
                      {resetOptions.supportEmail && <> at <a href={`mailto:${resetOptions.supportEmail}`}>{resetOptions.supportEmail}</a></>}
                      {resetOptions.supportEmail && resetOptions.supportWhatsapp ? " or " : resetOptions.supportWhatsapp ? " on " : ""}
                      {resetOptions.supportWhatsapp && <a href={`https://wa.me/${resetOptions.supportWhatsapp.replace(/[^0-9]/g, "")}`} rel="noreferrer" target="_blank">WhatsApp {resetOptions.supportWhatsapp}</a>}
                      {" "}and we’ll help you get back in.
                    </>
                  ) : (
                    <>Ask the organizer of your circle to contact AjoFlow for you.</>
                  )}
                </p>
              )}
            </section>
          )}

          {view === "reset" && (
            <section className={styles.authView} aria-labelledby="reset-title">
              <button
                className={styles.backButton}
                type="button"
                onClick={() => changeView("login")}
              >
                <FiArrowLeft aria-hidden="true" />
                Back to sign in
              </button>
              <header className={styles.viewHeader}>
                <h2 id="reset-title">Set a new password</h2>
                <p>{resetToken ? "Choose a new password. You’ll be signed out on every device." : "Open the reset link from your email to choose a new password."}</p>
              </header>
              {resetToken && <form className={styles.form} onSubmit={handleSubmit}>
                <Field
                  id="new-password"
                  label="New password"
                  type="password"
                  placeholder="Minimum 8 characters"
                  autoComplete="new-password"
                />
                <Field
                  id="confirm-password"
                  label="Confirm new password"
                  type="password"
                  placeholder="Re-enter your password"
                  autoComplete="new-password"
                />
                <button className={styles.primaryButton} disabled={isSubmitting} type="submit">
                  <span>{isSubmitting ? "Updating…" : "Update password"}</span>
                  <FiArrowRight aria-hidden="true" />
                </button>
              </form>}
            </section>
          )}

          {view === "verify" && (
            <section className={styles.authView} aria-labelledby="verify-title">
              <button
                className={styles.backButton}
                type="button"
                onClick={() => changeView("register")}
              >
                <FiArrowLeft aria-hidden="true" />
                Back to account details
              </button>
              <header className={styles.viewHeader}>
                <h2 id="verify-title">Verify your phone and email</h2>
                <p>Enter the 6-digit verification code to continue.</p>
              </header>
              <form className={styles.form} onSubmit={handleSubmit}>
                <div
                  className={styles.codeFields}
                  role="group"
                  aria-label="Verification code"
                >
                  {Array.from({ length: 6 }, (_, index) => (
                    <input
                      key={index}
                      aria-label={`Digit ${index + 1}`}
                      autoComplete={index === 0 ? "one-time-code" : "off"}
                      inputMode="numeric"
                      maxLength={1}
                      pattern="[0-9]*"
                      type="text"
                    />
                  ))}
                </div>
                <button className={styles.primaryButton} type="submit">
                  <span>Verify and continue</span>
                  <FiArrowRight aria-hidden="true" />
                </button>
                <button
                  className={styles.textButton}
                  type="button"
                  onClick={() => setNotice("No verification code was sent.")}
                >
                  Resend code
                </button>
              </form>
            </section>
          )}

          <footer className={styles.cardFooter}>
            <FiShield aria-hidden="true" />
            <span>Your account details are protected.</span>
          </footer>
        </div>
        <p className={styles.legalNote}>
          By continuing, you agree to AjoFlow’s terms and privacy policy.
        </p>
      </section>
    </main>
  );
}
