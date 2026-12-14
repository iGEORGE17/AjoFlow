"use client";

import { useState, type ChangeEvent } from "react";
import Link from "next/link";
import {
  FiArrowLeft,
  FiArrowRight,
  FiBriefcase,
  FiCalendar,
  FiCheck,
  FiCheckCircle,
  FiCreditCard,
  FiInfo,
  FiLayers,
  FiMapPin,
  FiPhone,
  FiPlus,
  FiRepeat,
  FiShield,
  FiShoppingBag,
  FiStar,
  FiTrash2,
  FiUsers,
  FiUser,
} from "react-icons/fi";
import styles from "./onboarding.module.css";

const stepLabels = [
  "Welcome",
  "Profile",
  "Category",
  "First group",
  "Members",
  "Plan",
  "Finish",
] as const;

type Step = 1 | 2 | 3 | 4 | 5 | 6 | 7;
type Member = { id: number; name: string; phone: string };
type SetupData = {
  businessName: string;
  phone: string;
  location: string;
  transferDetails: string;
  category: string;
  groupName: string;
  groupType: string;
  startDate: string;
  members: Member[];
  contributionAmount: string;
  frequency: string;
  gracePeriod: string;
};

const categoryOptions = [
  {
    value: "ajo",
    title: "Ajo / Esusu collector",
    description: "Daily, weekly, or monthly rotating thrift contributions.",
    icon: <FiRepeat aria-hidden="true" />,
  },
  {
    value: "market",
    title: "Market association",
    description: "Trader unions and market thrift circles.",
    icon: <FiShoppingBag aria-hidden="true" />,
  },
  {
    value: "workplace",
    title: "Workplace / office circle",
    description: "Colleague savings groups and workplace collections.",
    icon: <FiBriefcase aria-hidden="true" />,
  },
  {
    value: "cooperative",
    title: "Cooperative society",
    description: "Multi-member thrift and credit cooperatives.",
    icon: <FiUsers aria-hidden="true" />,
  },
];

const groupTypes = [
  { value: "rotating", label: "Rotating savings (Ajo / Esusu)" },
  { value: "target", label: "Fixed target thrift" },
  { value: "cooperative", label: "Cooperative contribution" },
];

const formatNaira = (amount: number) =>
  new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    maximumFractionDigits: 0,
  }).format(amount);

export default function OnboardingWizard() {
  const [step, setStep] = useState<Step>(1);
  const [setup, setSetup] = useState<SetupData>({
    businessName: "",
    phone: "",
    location: "",
    transferDetails: "",
    category: "",
    groupName: "",
    groupType: "rotating",
    startDate: "",
    members: [],
    contributionAmount: "",
    frequency: "monthly",
    gracePeriod: "3",
  });
  const [nextMemberId, setNextMemberId] = useState(1);
  const [notice, setNotice] = useState("");
  const [completed, setCompleted] = useState(false);

  function updateField<K extends keyof SetupData>(
    key: K,
    value: SetupData[K],
  ) {
    setSetup((current) => ({ ...current, [key]: value }));
    setNotice("");
  }

  function updateMember(
    id: number,
    key: "name" | "phone",
    value: string,
  ) {
    setSetup((current) => ({
      ...current,
      members: current.members.map((member) =>
        member.id === id ? { ...member, [key]: value } : member,
      ),
    }));
  }

  function addMember() {
    setSetup((current) => ({
      ...current,
      members: [...current.members, { id: nextMemberId, name: "", phone: "" }],
    }));
    setNextMemberId((current) => current + 1);
    setNotice("");
  }

  function removeMember(id: number) {
    setSetup((current) => ({
      ...current,
      members: current.members.filter((member) => member.id !== id),
    }));
  }

  function goToStep(nextStep: Step) {
    setStep(nextStep);
    setNotice("");
    setCompleted(false);
  }

  function goBack() {
    if (step > 1) goToStep((step - 1) as Step);
  }

  function goForward() {
    if (step === 2 && (!setup.businessName.trim() || !setup.phone.trim())) {
      setNotice("Add your business name and contact phone to continue.");
      return;
    }

    if (step === 3 && !setup.category) {
      setNotice("Choose a business category to continue.");
      return;
    }

    if (step === 4 && !setup.groupName.trim()) {
      setNotice("Add a name for your first savings group to continue.");
      return;
    }

    if (step === 6 && Number(setup.contributionAmount) <= 0) {
      setNotice("Enter a contribution amount greater than zero.");
      return;
    }

    if (step < 7) goToStep((step + 1) as Step);
  }

  function finishSetup() {
    if (
      !setup.businessName.trim() ||
      !setup.phone.trim() ||
      !setup.category ||
      !setup.groupName.trim() ||
      Number(setup.contributionAmount) <= 0
    ) {
      setNotice(
        "Complete your profile, category, group, and contribution plan before finishing.",
      );
      return;
    }

    setCompleted(true);
    setNotice("Setup preview complete. Your details were not saved or sent.");
  }

  function handleAmountChange(event: ChangeEvent<HTMLInputElement>) {
    updateField("contributionAmount", event.currentTarget.value);
  }

  const selectedCategory = categoryOptions.find(
    (category) => category.value === setup.category,
  );
  const groupTypeLabel =
    groupTypes.find((groupType) => groupType.value === setup.groupType)?.label ??
    "Not selected";
  const membersWithDetails = setup.members.filter(
    (member) => member.name.trim() || member.phone.trim(),
  );
  const contributionAmount = Number(setup.contributionAmount) || 0;
  const cyclePool = contributionAmount * membersWithDetails.length;

  function renderActions(
    nextLabel = "Continue",
    showBack = true,
    onContinue: () => void = goForward,
  ) {
    return (
      <div className={styles.actions}>
        {showBack ? (
          <button className={styles.backButton} type="button" onClick={goBack}>
            <FiArrowLeft aria-hidden="true" />
            <span>Back</span>
          </button>
        ) : (
          <span />
        )}
        {completed && step === 7 ? (
          <Link className={styles.primaryButton} href="/dashboard">
            <span>Open sample dashboard</span>
            <FiArrowRight aria-hidden="true" />
          </Link>
        ) : (
          <button
            className={styles.primaryButton}
            type="button"
            onClick={onContinue}
          >
            <span>{nextLabel}</span>
            <FiArrowRight aria-hidden="true" />
          </button>
        )}
      </div>
    );
  }

  return (
    <div className={styles.onboarding}>
      <header className={styles.topBar}>
        <div className={styles.topBarInner}>
          <div className={styles.brand}>
            <span className={styles.brandMark}>
              <FiLayers aria-hidden="true" />
            </span>
            <span className={styles.brandCopy}>
              <strong>AjoFlow</strong>
              <span>Organizer setup</span>
            </span>
          </div>
          <div className={styles.topBarActions}>
            <span className={styles.stepCounter}>
              Step {step} of {stepLabels.length}
            </span>
            <Link className={styles.exitLink} href="/">
              Exit setup
            </Link>
          </div>
        </div>
      </header>

      <div className={styles.progressSection}>
        <div className={styles.progressInner}>
          <div
            className={styles.progressTrack}
            role="progressbar"
            aria-label="Organizer setup progress"
            aria-valuemin={1}
            aria-valuemax={stepLabels.length}
            aria-valuenow={step}
            aria-valuetext={`Step ${step} of ${stepLabels.length}`}
          >
            <span
              className={styles.progressFill}
              style={{ width: `${(step / stepLabels.length) * 100}%` }}
            />
          </div>
          <nav className={styles.stepNavigation} aria-label="Setup steps">
            {stepLabels.map((label, index) => {
              const stepNumber = (index + 1) as Step;
              const isCurrent = step === stepNumber;
              const isComplete = stepNumber < step;

              return (
                <button
                  key={label}
                  className={`${styles.stepButton} ${isCurrent ? styles.currentStep : ""} ${isComplete ? styles.completeStep : ""}`}
                  type="button"
                  onClick={() => goToStep(stepNumber)}
                  aria-current={isCurrent ? "step" : undefined}
                  aria-label={`Step ${stepNumber}: ${label}${isCurrent ? ", current step" : ""}`}
                >
                  <span className={styles.stepBadge}>
                    {isComplete ? <FiCheck aria-hidden="true" /> : stepNumber}
                  </span>
                  <span className={styles.stepLabel}>{label}</span>
                </button>
              );
            })}
          </nav>
        </div>
      </div>

      <main className={styles.mainContent}>
        <div className={styles.contentColumn}>
          {notice && (
            <p className={styles.notice} role="status" aria-live="polite">
              {notice}
            </p>
          )}

          <div className={styles.stepCard}>
            {step === 1 && (
              <section className={styles.stepContent} aria-labelledby="welcome-title">
                <div className={styles.welcomeIcon}>
                  <FiStar aria-hidden="true" />
                </div>
                <div className={styles.stepHeading}>
                  <h1 id="welcome-title">Welcome to AjoFlow</h1>
                  <p>
                    Set up your organizer workspace in seven quick steps. You’ll
                    be able to track contributions, manage rotating payouts, and
                    keep members up to date.
                  </p>
                </div>

                <div className={styles.featureGrid}>
                  <article className={styles.featureCard}>
                    <FiBriefcase aria-hidden="true" />
                    <strong>Your profile</strong>
                    <span>Set the organizer details members will see.</span>
                  </article>
                  <article className={styles.featureCard}>
                    <FiUsers aria-hidden="true" />
                    <strong>Your first group</strong>
                    <span>Create a group and add members when you’re ready.</span>
                  </article>
                  <article className={styles.featureCard}>
                    <FiCalendar aria-hidden="true" />
                    <strong>Contribution plan</strong>
                    <span>Choose an amount and collection frequency.</span>
                  </article>
                </div>

                <div className={styles.infoCallout}>
                  <FiInfo aria-hidden="true" />
                  <p>
                    Members pay you directly by bank transfer or cash. You
                    record and confirm payments in AjoFlow.
                  </p>
                </div>

                {renderActions("Start setup", false)}
              </section>
            )}

            {step === 2 && (
              <section className={styles.stepContent} aria-labelledby="profile-title">
                <div className={styles.stepHeading}>
                  <h1 id="profile-title">Create your business profile</h1>
                  <p>
                    These details appear on member receipts and payment reminders.
                  </p>
                </div>

                <div className={styles.fieldGrid}>
                  <label className={`${styles.field} ${styles.fullField}`}>
                    <span className={styles.fieldLabel}>
                      Business or cooperative name <span aria-hidden="true">*</span>
                    </span>
                    <span className={styles.inputWrap}>
                      <FiBriefcase aria-hidden="true" />
                      <input
                        autoComplete="organization"
                        onChange={(event) =>
                          updateField("businessName", event.currentTarget.value)
                        }
                        placeholder="e.g. Lagos Thrift Hub"
                        required
                        value={setup.businessName}
                      />
                    </span>
                  </label>

                  <label className={styles.field}>
                    <span className={styles.fieldLabel}>
                      Contact phone (Nigeria) <span aria-hidden="true">*</span>
                    </span>
                    <span className={styles.inputWrap}>
                      <FiPhone aria-hidden="true" />
                      <input
                        autoComplete="tel"
                        onChange={(event) =>
                          updateField("phone", event.currentTarget.value)
                        }
                        placeholder="+234 803 456 7890"
                        required
                        type="tel"
                        value={setup.phone}
                      />
                    </span>
                  </label>

                  <label className={styles.field}>
                    <span className={styles.fieldLabel}>City / State</span>
                    <span className={styles.inputWrap}>
                      <FiMapPin aria-hidden="true" />
                      <input
                        autoComplete="address-level2"
                        onChange={(event) =>
                          updateField("location", event.currentTarget.value)
                        }
                        placeholder="e.g. Ikeja, Lagos"
                        value={setup.location}
                      />
                    </span>
                  </label>

                  <label className={`${styles.field} ${styles.fullField}`}>
                    <span className={styles.fieldLabel}>
                      Bank details for member transfers <span className={styles.optionalLabel}>Optional</span>
                    </span>
                    <span className={styles.inputWrap}>
                      <FiCreditCard aria-hidden="true" />
                      <input
                        autoComplete="off"
                        onChange={(event) =>
                          updateField("transferDetails", event.currentTarget.value)
                        }
                        placeholder="Bank name · account number · account name"
                        value={setup.transferDetails}
                      />
                    </span>
                    <span className={styles.fieldHint}>
                      Members can use these details to pay you directly.
                    </span>
                  </label>
                </div>

                {renderActions()}
              </section>
            )}

            {step === 3 && (
              <section className={styles.stepContent} aria-labelledby="category-title">
                <div className={styles.stepHeading}>
                  <h1 id="category-title">Choose your business category</h1>
                  <p>
                    This helps tailor default schedules and receipt templates.
                  </p>
                </div>

                <div className={styles.categoryGrid}>
                  {categoryOptions.map((category) => (
                    <label
                      key={category.value}
                      className={`${styles.categoryCard} ${setup.category === category.value ? styles.selectedCategory : ""}`}
                    >
                      <input
                        checked={setup.category === category.value}
                        name="business-category"
                        onChange={() => updateField("category", category.value)}
                        type="radio"
                        value={category.value}
                      />
                      <span className={styles.categoryIcon}>{category.icon}</span>
                      <span className={styles.categoryText}>
                        <strong>{category.title}</strong>
                        <span>{category.description}</span>
                      </span>
                    </label>
                  ))}
                </div>

                {renderActions()}
              </section>
            )}

            {step === 4 && (
              <section className={styles.stepContent} aria-labelledby="group-title">
                <div className={styles.stepHeading}>
                  <h1 id="group-title">Create your first savings group</h1>
                  <p>Give your first Ajo or thrift circle a clear name.</p>
                </div>

                <div className={styles.fieldStack}>
                  <label className={styles.field}>
                    <span className={styles.fieldLabel}>
                      Group name <span aria-hidden="true">*</span>
                    </span>
                    <span className={styles.inputWrap}>
                      <FiUsers aria-hidden="true" />
                      <input
                        onChange={(event) =>
                          updateField("groupName", event.currentTarget.value)
                        }
                        placeholder="e.g. December Ajo"
                        required
                        value={setup.groupName}
                      />
                    </span>
                  </label>

                  <label className={styles.field}>
                    <span className={styles.fieldLabel}>Group type</span>
                    <span className={`${styles.inputWrap} ${styles.selectWrap}`}>
                      <FiRepeat aria-hidden="true" />
                      <select
                        onChange={(event) =>
                          updateField("groupType", event.currentTarget.value)
                        }
                        value={setup.groupType}
                      >
                        {groupTypes.map((groupType) => (
                          <option key={groupType.value} value={groupType.value}>
                            {groupType.label}
                          </option>
                        ))}
                      </select>
                    </span>
                  </label>

                  <label className={styles.field}>
                    <span className={styles.fieldLabel}>
                      Start date <span className={styles.optionalLabel}>Optional</span>
                    </span>
                    <span className={styles.inputWrap}>
                      <FiCalendar aria-hidden="true" />
                      <input
                        onChange={(event) =>
                          updateField("startDate", event.currentTarget.value)
                        }
                        type="date"
                        value={setup.startDate}
                      />
                    </span>
                  </label>
                </div>

                {renderActions()}
              </section>
            )}

            {step === 5 && (
              <section className={styles.stepContent} aria-labelledby="members-title">
                <div className={styles.stepHeading}>
                  <h1 id="members-title">Add initial members</h1>
                  <p>
                    Add a few members now. You can invite more people later.
                  </p>
                </div>

                {setup.members.length === 0 ? (
                  <div className={styles.emptyMembers}>
                    <FiUsers aria-hidden="true" />
                    <strong>No members added yet</strong>
                    <span>You can add members now or continue and do it later.</span>
                  </div>
                ) : (
                  <div className={styles.memberList}>
                    {setup.members.map((member, index) => (
                      <article className={styles.memberCard} key={member.id}>
                        <div className={styles.memberCardHeader}>
                          <span>Member {index + 1}</span>
                          <button
                            className={styles.removeButton}
                            onClick={() => removeMember(member.id)}
                            type="button"
                            aria-label={`Remove member ${index + 1}`}
                          >
                            <FiTrash2 aria-hidden="true" />
                          </button>
                        </div>
                        <div className={styles.memberFields}>
                          <label className={styles.field}>
                            <span className={styles.fieldLabel}>Full name</span>
                            <span className={styles.inputWrap}>
                              <FiUser aria-hidden="true" />
                              <input
                                autoComplete="name"
                                onChange={(event) =>
                                  updateMember(
                                    member.id,
                                    "name",
                                    event.currentTarget.value,
                                  )
                                }
                                placeholder="Member name"
                                value={member.name}
                              />
                            </span>
                          </label>
                          <label className={styles.field}>
                            <span className={styles.fieldLabel}>Phone number</span>
                            <span className={styles.inputWrap}>
                              <FiPhone aria-hidden="true" />
                              <input
                                autoComplete="tel"
                                onChange={(event) =>
                                  updateMember(
                                    member.id,
                                    "phone",
                                    event.currentTarget.value,
                                  )
                                }
                                placeholder="+234 803 456 7890"
                                type="tel"
                                value={member.phone}
                              />
                            </span>
                          </label>
                        </div>
                      </article>
                    ))}
                  </div>
                )}

                <button
                  className={styles.addMemberButton}
                  onClick={addMember}
                  type="button"
                >
                  <FiPlus aria-hidden="true" />
                  <span>Add another member</span>
                </button>

                {renderActions()}
              </section>
            )}

            {step === 6 && (
              <section className={styles.stepContent} aria-labelledby="plan-title">
                <div className={styles.stepHeading}>
                  <h1 id="plan-title">Configure contribution plan</h1>
                  <p>
                    Set the amount per slot and how often members contribute.
                  </p>
                </div>

                <div className={styles.fieldGrid}>
                  <label className={styles.field}>
                    <span className={styles.fieldLabel}>
                      Contribution amount (NGN) <span aria-hidden="true">*</span>
                    </span>
                    <span className={styles.inputWrap}>
                      <span className={styles.currencyPrefix}>₦</span>
                      <input
                        inputMode="numeric"
                        min="1"
                        onChange={handleAmountChange}
                        placeholder="50,000"
                        required
                        type="number"
                        value={setup.contributionAmount}
                      />
                    </span>
                  </label>

                  <label className={styles.field}>
                    <span className={styles.fieldLabel}>Frequency</span>
                    <span className={`${styles.inputWrap} ${styles.selectWrap}`}>
                      <FiCalendar aria-hidden="true" />
                      <select
                        onChange={(event) =>
                          updateField("frequency", event.currentTarget.value)
                        }
                        value={setup.frequency}
                      >
                        <option value="daily">Daily</option>
                        <option value="weekly">Weekly</option>
                        <option value="monthly">Monthly</option>
                      </select>
                    </span>
                  </label>

                  <label className={styles.field}>
                    <span className={styles.fieldLabel}>Grace period (days)</span>
                    <span className={styles.inputWrap}>
                      <FiCalendar aria-hidden="true" />
                      <input
                        min="0"
                        onChange={(event) =>
                          updateField("gracePeriod", event.currentTarget.value)
                        }
                        type="number"
                        value={setup.gracePeriod}
                      />
                    </span>
                  </label>

                  <div className={`${styles.poolSummary} ${styles.fullField}`}>
                    <span className={styles.fieldLabel}>
                      Estimated pool per cycle
                    </span>
                    <strong>
                      {membersWithDetails.length > 0
                        ? formatNaira(cyclePool)
                        : "Add members to estimate"}
                    </strong>
                    <span>
                      Based on {membersWithDetails.length} {membersWithDetails.length === 1 ? "member" : "members"} with details.
                    </span>
                  </div>
                </div>

                {renderActions("Review setup")}
              </section>
            )}

            {step === 7 && (
              <section className={styles.stepContent} aria-labelledby="finish-title">
                <div className={styles.finishIcon}>
                  {completed ? (
                    <FiCheckCircle aria-hidden="true" />
                  ) : (
                    <FiShield aria-hidden="true" />
                  )}
                </div>
                <div className={styles.stepHeading}>
                  <h1 id="finish-title">
                    {completed ? "Setup preview complete" : "Review your setup"}
                  </h1>
                  <p>
                    Check your workspace details before you finish this setup.
                  </p>
                </div>

                <dl className={styles.reviewList}>
                  <div className={styles.reviewRow}>
                    <dt>Business name</dt>
                    <dd>{setup.businessName || "Not added"}</dd>
                  </div>
                  <div className={styles.reviewRow}>
                    <dt>Contact phone</dt>
                    <dd>{setup.phone || "Not added"}</dd>
                  </div>
                  <div className={styles.reviewRow}>
                    <dt>Category</dt>
                    <dd>{selectedCategory?.title ?? "Not selected"}</dd>
                  </div>
                  <div className={styles.reviewRow}>
                    <dt>First savings group</dt>
                    <dd>{setup.groupName || "Not added"}</dd>
                  </div>
                  <div className={styles.reviewRow}>
                    <dt>Group type</dt>
                    <dd>{groupTypeLabel}</dd>
                  </div>
                  <div className={styles.reviewRow}>
                    <dt>Members</dt>
                    <dd>
                      {membersWithDetails.length} {membersWithDetails.length === 1 ? "member" : "members"}
                    </dd>
                  </div>
                  <div className={styles.reviewRow}>
                    <dt>Contribution plan</dt>
                    <dd>
                      {contributionAmount > 0
                        ? `${formatNaira(contributionAmount)} / ${setup.frequency}`
                        : "Not configured"}
                    </dd>
                  </div>
                  <div className={styles.reviewRow}>
                    <dt>Transfer details</dt>
                    <dd>{setup.transferDetails ? "Added" : "Not added"}</dd>
                  </div>
                </dl>

                <div className={styles.infoCallout}>
                  <FiInfo aria-hidden="true" />
                  <p>
                    This onboarding preview keeps your entries in the current
                    browser session. It does not save them to an account.
                  </p>
                </div>

                {renderActions(
                  completed ? "Preview complete" : "Finish setup",
                  true,
                  finishSetup,
                )}
              </section>
            )}
          </div>

          <p className={styles.securityNote}>
            <FiShield aria-hidden="true" />
            <span>You can return to any step to update these details.</span>
          </p>
        </div>
      </main>
    </div>
  );
}
