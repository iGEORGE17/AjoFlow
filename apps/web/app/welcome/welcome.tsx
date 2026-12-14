"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { FiArrowRight, FiBriefcase, FiCheck, FiCheckCircle, FiLayers, FiRepeat, FiUserPlus } from "react-icons/fi";
import { getUserInitials, useAuth } from "../auth-provider";
import styles from "./welcome.module.css";

function Welcome() {
  const { user } = useAuth();
  const [inviteCode, setInviteCode] = useState("");
  const [inviteNotice, setInviteNotice] = useState(false);
  const displayName = user?.fullName || "George Okonkwo";

  function submitInvite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!inviteCode.trim()) return;
    setInviteNotice(true);
  }

  return (
    <main className={styles.welcome}>
      <aside className={styles.editorialPanel}>
        <header className={styles.brandRow}>
          <Link className={styles.brand} href="/welcome" aria-label="AjoFlow welcome">
            <span className={styles.brandMark}><FiLayers aria-hidden="true" /></span>
            <span><strong>AjoFlow</strong><small>Your contributions. Organized.</small></span>
          </Link>
          <span className={styles.userAvatar} aria-label={`${displayName} account`}>{getUserInitials(displayName)}</span>
        </header>

        <div className={styles.editorialCopy}>
          <span className={styles.verifiedPill}><FiCheckCircle aria-hidden="true" />{displayName} <span>·</span> Verified</span>
          <h1>Your circle starts here.</h1>
          <p>Whether you collect contributions for twenty market traders or track your own monthly slot in an office Ajo, every naira stays transparent.</p>

          <div className={styles.stats}>
            <div><strong>2,400+</strong><span>Active Nigerian thrift circles</span></div>
            <div><strong>100%</strong><span>Direct bank-to-bank clarity</span></div>
          </div>
        </div>

        <div className={styles.roleNote}><FiRepeat aria-hidden="true" /><p>One account covers both roles — switch between organizing and joining anytime.</p></div>
      </aside>

      <section className={styles.pathPanel} aria-labelledby="path-title">
        <div className={styles.pathContent}>
          <header className={styles.pageHeading}>
            <span>Step 1 of 1 <i>·</i> Choose your starting point</span>
            <h2 id="path-title">Where should we take you first?</h2>
          </header>

          <article className={styles.choiceCard}>
            <div className={styles.choiceIntro}>
              <span className={`${styles.choiceIcon} ${styles.organizerIcon}`}><FiBriefcase aria-hidden="true" /></span>
              <div><span className={styles.choiceEyebrow}>Organizer</span><h3>Run a Savings Group</h3><p>For coordinators managing Ajo, Esusu, market thrift, or workplace cooperatives.</p></div>
            </div>
            <ul className={styles.featureList}>
              <li><FiCheck aria-hidden="true" />Create multiple contribution groups &amp; schedules</li>
              <li><FiCheck aria-hidden="true" />Confirm bank transfers &amp; cash entries manually</li>
              <li><FiCheck aria-hidden="true" />Assign payout rotations &amp; issue NGN receipts</li>
              <li><FiCheck aria-hidden="true" />Send WhatsApp &amp; SMS payment reminders</li>
            </ul>
            <div className={styles.choiceFooter}>
              <span>Takes about 2 minutes</span>
              <Link className={styles.primaryButton} href="/onboarding"><span>Start Organizing</span><FiArrowRight aria-hidden="true" /></Link>
            </div>
          </article>

          <article className={styles.choiceCard}>
            <div className={styles.choiceIntro}>
              <span className={`${styles.choiceIcon} ${styles.memberIcon}`}><FiUserPlus aria-hidden="true" /></span>
              <div><span className={styles.choiceEyebrow}>Member</span><h3>Join an Existing Circle</h3><p>For participants invited by a group coordinator via link or invite code.</p></div>
            </div>
            <ul className={styles.featureList}>
              <li><FiCheck aria-hidden="true" />Preview contribution amount &amp; rules first</li>
              <li><FiCheck aria-hidden="true" />Track your paid &amp; upcoming obligations</li>
              <li><FiCheck aria-hidden="true" />See your exact rotating payout position</li>
              <li><FiCheck aria-hidden="true" />Download verified payment receipts anytime</li>
            </ul>
            <form className={styles.inviteForm} onSubmit={submitInvite}>
              <label className={styles.visuallyHidden} htmlFor="invite-code">Invitation code</label>
              <input autoCapitalize="characters" autoComplete="off" id="invite-code" maxLength={32} onChange={(event) => { setInviteCode(event.currentTarget.value.toUpperCase()); setInviteNotice(false); }} placeholder="Paste invite code (e.g. AJF-DEC-8291)" spellCheck={false} value={inviteCode} />
              <button className={styles.joinButton} type="submit"><span>Join Circle</span><FiArrowRight aria-hidden="true" /></button>
            </form>
            {inviteNotice && <div className={styles.inviteNotice} role="status"><span>Invite-code lookup isn’t connected yet.</span><Link href="/member-portal">Open the member portal preview<FiArrowRight aria-hidden="true" /></Link></div>}
          </article>
        </div>
      </section>
    </main>
  );
}

export default Welcome;
