"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FiArrowRight, FiCheckCircle, FiKey, FiLayers, FiLock, FiUsers } from "react-icons/fi";
import styles from "./join-flow.module.css";

export default function JoinGroup({ initialCode }: { initialCode: string }) {
  const router = useRouter();
  const [code, setCode] = useState(initialCode.toUpperCase());
  const [error, setError] = useState("");

  useEffect(() => {
    const normalized = initialCode.trim().toUpperCase();
    if (normalized) router.replace(`/join/preview?code=${encodeURIComponent(normalized)}`);
  }, [initialCode, router]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalized = code.trim().toUpperCase();
    if (!normalized) {
      setError("Enter the invitation code shared by your group organizer.");
      return;
    }
    setError("");
    router.push(`/join/preview?code=${encodeURIComponent(normalized)}`);
  }

  return (
    <main className={styles.screen}>
      <section className={styles.brandPanel}>
        <Link className={styles.brand} href="/welcome"><span className={styles.brandMark}><FiLayers aria-hidden="true" /></span><span><strong>AjoFlow</strong><small>Your contributions. Organized.</small></span></Link>
        <div className={styles.brandMessage}>
          <span className={styles.overline}>Better together</span>
          <h1>Every circle starts with trust.</h1>
          <p>Preview the group’s contribution plan and ground rules before you join.</p>
          <div className={styles.trustList}><span><FiCheckCircle aria-hidden="true" />Know the schedule upfront</span><span><FiUsers aria-hidden="true" />See who is organizing</span><span><FiLock aria-hidden="true" />Review before you commit</span></div>
        </div>
        <span className={styles.brandFoot}>AjoFlow · Simple, transparent group savings</span>
      </section>

      <section className={styles.formPanel} aria-labelledby="join-title">
        <div className={styles.joinCard}>
          <span className={styles.formIcon}><FiKey aria-hidden="true" /></span>
          <p className={styles.overline}>Member access</p>
          <h2 id="join-title">Join a savings group</h2>
          <p className={styles.formIntro}>Enter the invitation code from your organizer. You’ll review the group details before joining.</p>
          <form className={styles.codeForm} onSubmit={submit}>
            <label htmlFor="invite-code">Invitation code</label>
            <input autoCapitalize="characters" autoComplete="off" id="invite-code" maxLength={32} onChange={(event) => { setCode(event.currentTarget.value.toUpperCase()); setError(""); }} placeholder="e.g. AJF-1A2B3C4D" spellCheck={false} value={code} />
            {error && <p className={styles.error} role="alert">{error}</p>}
            <button className={styles.primaryButton} type="submit">Preview group<FiArrowRight aria-hidden="true" /></button>
          </form>
          <p className={styles.codeHelp}>The code is usually shared by text or in your group chat.</p>
          <Link className={styles.backLink} href="/groups">Back to My Groups</Link>
        </div>
      </section>
    </main>
  );
}
