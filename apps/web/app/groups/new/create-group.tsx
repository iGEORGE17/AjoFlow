"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  FiArrowLeft,
  FiArrowRight,
  FiCalendar,
  FiCheckCircle,
  FiCopy,
  FiInfo,
  FiLayers,
  FiUsers,
} from "react-icons/fi";
import styles from "./create-group.module.css";
import { apiFetch } from "../../../lib/api-fetch";

type Business = { id: string; name: string; membershipRole: "owner" | "admin" | "staff" | "viewer" };
type ApiGroup = { id: string; name: string; inviteCode: string };
type ContributionPlan = { status: "active" | "paused" | "cancelled" };
type ApiEnvelope<T> = { success: boolean; data?: T; error?: { message?: string } };
type Frequency = "daily" | "weekly" | "biweekly" | "monthly" | "custom";
type PaymentMethod = "cash" | "bank_transfer" | "both";

async function requestApi<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await apiFetch(`/api/v1/${path}`, {
    ...init,
    headers: { ...(init?.body ? { "Content-Type": "application/json" } : {}), ...init?.headers },
    credentials: "same-origin",
    cache: "no-store",
  });
  const result = (await response.json()) as ApiEnvelope<T>;
  if (!response.ok || !result.success || result.data === undefined) {
    throw new Error(result.error?.message ?? `Request failed with HTTP ${response.status}`);
  }
  return result.data;
}

const now = new Date();
const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
const nigerianStates = [
  "Abia", "Adamawa", "Akwa Ibom", "Anambra", "Bauchi", "Bayelsa", "Benue", "Borno", "Cross River", "Delta", "Ebonyi", "Edo", "Ekiti", "Enugu", "Gombe", "Imo", "Jigawa", "Kaduna", "Kano", "Katsina", "Kebbi", "Kogi", "Kwara", "Lagos", "Nasarawa", "Niger", "Ogun", "Ondo", "Osun", "Oyo", "Plateau", "Rivers", "Sokoto", "Taraba", "Yobe", "Zamfara", "Federal Capital Territory",
];

export default function CreateGroup() {
  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [businessId, setBusinessId] = useState("");
  const [loadingBusinesses, setLoadingBusinesses] = useState(true);
  const [businessError, setBusinessError] = useState("");
  const [workspaceName, setWorkspaceName] = useState("");
  const [workspaceType, setWorkspaceType] = useState("ajo_organizer");
  const [workspacePhone, setWorkspacePhone] = useState("");
  const [workspaceState, setWorkspaceState] = useState("");
  const [workspaceCity, setWorkspaceCity] = useState("");
  const [isCreatingWorkspace, setIsCreatingWorkspace] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [groupType, setGroupType] = useState("rotational_ajo");
  const [amountNaira, setAmountNaira] = useState("50000");
  const [frequency, setFrequency] = useState<Frequency>("monthly");
  const [startDate, setStartDate] = useState(today);
  const [maxMembers, setMaxMembers] = useState("12");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("both");
  const [createdGroup, setCreatedGroup] = useState<ApiGroup | null>(null);
  const [planSaved, setPlanSaved] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function loadBusinesses() {
      try {
        const results = await requestApi<Business[]>("businesses");
        if (cancelled) return;
        const allowed = results.filter((item) => ["owner", "admin", "staff"].includes(item.membershipRole));
        setBusinesses(allowed);
        setBusinessId(allowed[0]?.id ?? "");
      } catch (requestError) {
        if (!cancelled) setBusinessError(requestError instanceof Error ? requestError.message : "Unable to load your organizer workspaces.");
      } finally {
        if (!cancelled) setLoadingBusinesses(false);
      }
    }
    void loadBusinesses();
    return () => { cancelled = true; };
  }, []);

  async function createWorkspace(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isCreatingWorkspace || workspaceName.trim().length < 2) return;
    setIsCreatingWorkspace(true);
    setBusinessError("");
    try {
      const created = await requestApi<{ id: string; name: string }>("businesses", {
        method: "POST",
        body: JSON.stringify({
          name: workspaceName.trim(),
          businessType: workspaceType,
          phone: workspacePhone.trim() || undefined,
          location: [workspaceCity.trim(), workspaceState].filter(Boolean).join(", ") || undefined,
        }),
      });
      const workspace: Business = { ...created, membershipRole: "owner" };
      setBusinesses((current) => [...current, workspace]);
      setBusinessId(workspace.id);
      setWorkspaceName("");
    } catch (requestError) {
      setBusinessError(requestError instanceof Error ? requestError.message : "Unable to create your organizer workspace.");
    } finally {
      setIsCreatingWorkspace(false);
    }
  }

  async function savePlan(groupId: string) {
    const existingPlans = await requestApi<ContributionPlan[]>(`groups/${groupId}/contribution-plans`);
    if (existingPlans.some((plan) => plan.status === "active")) {
      setPlanSaved(true);
      setError("");
      return;
    }
    const parsedAmount = Number(amountNaira);
    const startDay = new Date(`${startDate}T00:00:00`).getDate();
    await requestApi(`groups/${groupId}/contribution-plans`, {
      method: "POST",
      body: JSON.stringify({
        amountKobo: Math.round(parsedAmount * 100),
        frequency,
        startDate,
        dueDay: Math.min(startDay, 28),
        gracePeriodDays: 2,
      }),
    });
    setPlanSaved(true);
    setError("");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) return;
    setError("");
    const amount = Number(amountNaira);
    const seats = Number(maxMembers);
    if (!businessId) {
      setError("An organizer workspace is required before you can create a group.");
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0 || !Number.isInteger(seats) || seats < 2 || seats > 500) {
      setError("Enter a contribution amount and a member limit between 2 and 500.");
      return;
    }

    setIsSubmitting(true);
    try {
      if (createdGroup) {
        await savePlan(createdGroup.id);
        return;
      }

      const group = await requestApi<ApiGroup>("groups", {
        method: "POST",
        body: JSON.stringify({
          businessId,
          name: name.trim(),
          description: description.trim() || undefined,
          groupType,
          status: "active",
          startDate,
          maxMembers: seats,
          paymentMethod,
        }),
      });
      setCreatedGroup(group);
      await savePlan(group.id);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to save your group. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function copyInviteCode() {
    if (!createdGroup) return;
    try {
      await navigator.clipboard.writeText(createdGroup.inviteCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setError("Select and copy the invitation code shown above.");
    }
  }

  async function retryPlan() {
    if (!createdGroup || isSubmitting) return;
    setIsSubmitting(true);
    setError("");
    try {
      await savePlan(createdGroup.id);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to save the contribution plan.");
    } finally {
      setIsSubmitting(false);
    }
  }

  const hasWorkspace = businesses.length > 0;

  return (
    <main className={styles.screen}>
      <header className={styles.topBar}>
        <Link className={styles.brand} href="/groups"><span className={styles.brandMark}><FiLayers aria-hidden="true" /></span><span><strong>AjoFlow</strong><small>Organizer onboarding</small></span></Link>
        <div className={styles.topActions}><span>Step {hasWorkspace ? 2 : 1} of 3</span><Link href="/groups">Exit setup</Link></div>
      </header>

      <div className={styles.progressWrap}>
        <div className={styles.progressTrack}><i style={{ width: hasWorkspace ? "67%" : "34%" }} /></div>
        <nav className={styles.steps} aria-label="Group setup progress">
          <span className={hasWorkspace ? styles.completeStep : styles.currentStep}>{hasWorkspace ? <FiCheckCircle aria-hidden="true" /> : <b>1</b>}Business Setup</span>
          <span className={hasWorkspace ? styles.currentStep : ""}><b>2</b>Create Group</span>
          <span><b>3</b>Invite Members</span>
        </nav>
      </div>

      <div className={styles.body}>
        {(loadingBusinesses || hasWorkspace) && <Link className={styles.backLink} href={hasWorkspace ? "/groups" : "/welcome"}><FiArrowLeft aria-hidden="true" />{hasWorkspace ? "Back to My Groups" : "Back to welcome"}</Link>}

        {createdGroup ? (
          <section className={styles.createdCard} aria-labelledby="created-title">
            <span className={styles.successIcon}><FiCheckCircle aria-hidden="true" /></span>
            <p className={styles.eyebrow}>Group created</p>
            <h1 id="created-title">{createdGroup.name} is ready</h1>
            <p className={styles.createdDescription}>{planSaved ? "Your contribution plan is saved. Share the invitation code with your members." : "The group is saved, but its contribution plan still needs to be saved."}</p>
            <div className={styles.inviteCode}><span>Invitation code</span><strong>{createdGroup.inviteCode}</strong><button aria-label="Copy invitation code" onClick={() => void copyInviteCode()} type="button"><FiCopy aria-hidden="true" />{copied ? "Copied" : "Copy"}</button></div>
            {!planSaved && <button className={styles.primaryButton} disabled={isSubmitting} onClick={() => void retryPlan()} type="button">{isSubmitting ? "Saving plan…" : "Retry contribution plan"}<FiArrowRight aria-hidden="true" /></button>}
            {error && <p className={styles.errorText} role="alert">{error}</p>}
            <div className={styles.createdActions}><Link className={styles.primaryButton} href="/groups">Go to My Groups<FiArrowRight aria-hidden="true" /></Link><Link className={styles.secondaryButton} href={`/join?code=${encodeURIComponent(createdGroup.inviteCode)}`}>Preview invite</Link></div>
          </section>
        ) : loadingBusinesses ? (
          <section className={styles.prerequisiteCard} role="status"><span className={styles.spinner} /><h1>Loading your workspaces</h1><p>We’re checking where this group should live.</p></section>
        ) : !hasWorkspace ? (
          <section className={styles.businessSetupCard} aria-labelledby="business-setup-title">
            <div className={styles.businessSetupHeading}>
              <h1 id="business-setup-title">Let’s set up your organization</h1>
              <p>Tell us a little about the business or group you manage.</p>
            </div>
            {businessError && <p className={styles.errorText} role="alert">{businessError}</p>}
            <form className={styles.businessSetupForm} onSubmit={createWorkspace}>
              <div className={styles.businessFields}>
                <label className={styles.businessWideField}>
                  <span>Business / Organization Name <b aria-hidden="true">*</b></span>
                  <input autoComplete="organization" id="workspace-name" maxLength={160} minLength={2} onChange={(event) => setWorkspaceName(event.currentTarget.value)} placeholder="e.g. Ikeja Traders Cooperative" required value={workspaceName} />
                </label>
                <label>
                  <span>Business Type</span>
                  <select onChange={(event) => setWorkspaceType(event.currentTarget.value)} value={workspaceType}>
                    <option value="ajo_organizer">Ajo Organizer</option>
                    <option value="cooperative">Cooperative</option>
                    <option value="thrift_group">Thrift Group</option>
                    <option value="community_savings">Community Savings</option>
                    <option value="other">Other</option>
                  </select>
                </label>
                <label>
                  <span>Phone Number <small>Optional</small></span>
                  <input autoComplete="tel" maxLength={32} onChange={(event) => setWorkspacePhone(event.currentTarget.value)} placeholder="+234 800 000 0000" type="tel" value={workspacePhone} />
                </label>
                <label>
                  <span>State</span>
                  <select onChange={(event) => setWorkspaceState(event.currentTarget.value)} value={workspaceState}>
                    <option value="">Choose a state</option>
                    {nigerianStates.map((state) => <option key={state} value={state}>{state === "Federal Capital Territory" ? "Abuja (FCT)" : state}</option>)}
                  </select>
                </label>
                <label>
                  <span>City / Location</span>
                  <input autoComplete="address-level2" maxLength={120} onChange={(event) => setWorkspaceCity(event.currentTarget.value)} placeholder="e.g. Surulere" value={workspaceCity} />
                </label>
              </div>
              <footer className={styles.businessSetupActions}>
                <Link className={styles.secondaryButton} href="/welcome">Back</Link>
                <button className={styles.primaryButton} disabled={isCreatingWorkspace || workspaceName.trim().length < 2} type="submit">
                  <span>{isCreatingWorkspace ? "Saving details…" : "Continue"}</span>
                  <FiArrowRight aria-hidden="true" />
                </button>
              </footer>
            </form>
          </section>
        ) : (
          <>
            <section className={styles.intro}>
              <p className={styles.eyebrow}>Your first circle</p>
              <h1>Create your first contribution group</h1>
              <p>Set the contribution amount and schedule. You can invite members as soon as the group is ready.</p>
            </section>

            <form className={styles.formCard} onSubmit={submit}>
              <div className={styles.formGrid}>
                <label className={styles.wideField}><span>Organizer workspace</span><select onChange={(event) => setBusinessId(event.currentTarget.value)} value={businessId}>{businesses.map((business) => <option key={business.id} value={business.id}>{business.name}</option>)}</select></label>
                <label className={styles.wideField}><span>Group name <b>*</b></span><input autoComplete="off" maxLength={160} onChange={(event) => setName(event.currentTarget.value)} placeholder="e.g. Wuse Market Thrift" required value={name} /></label>
                <label className={styles.wideField}><span>Group description <small>Optional</small></span><textarea maxLength={1000} onChange={(event) => setDescription(event.currentTarget.value)} placeholder="Briefly describe the group purpose or payout rules..." rows={3} value={description} /></label>
                <label><span>Contribution amount (₦) <b>*</b></span><span className={styles.amountField}><FiInfo aria-hidden="true" /><input inputMode="numeric" min="1" onChange={(event) => setAmountNaira(event.currentTarget.value)} required type="number" value={amountNaira} /></span><small>Amount each member pays per cycle.</small></label>
                <label><span>Contribution frequency <b>*</b></span><select onChange={(event) => setFrequency(event.currentTarget.value as Frequency)} value={frequency}><option value="daily">Daily</option><option value="weekly">Weekly</option><option value="biweekly">Biweekly</option><option value="monthly">Monthly</option><option value="custom">Custom</option></select></label>
                <label><span>Start date <b>*</b></span><span className={styles.dateField}><FiCalendar aria-hidden="true" /><input min={today} onChange={(event) => setStartDate(event.currentTarget.value)} required type="date" value={startDate} /></span></label>
                <label><span>Maximum members <b>*</b></span><input max="500" min="2" onChange={(event) => setMaxMembers(event.currentTarget.value)} required type="number" value={maxMembers} /></label>
                <fieldset className={styles.paymentField}><legend>How can members pay?</legend>{(["cash", "bank_transfer", "both"] as PaymentMethod[]).map((method) => <label key={method}><input checked={paymentMethod === method} onChange={() => setPaymentMethod(method)} type="radio" value={method} /><span>{method === "cash" ? "Cash" : method === "bank_transfer" ? "Bank transfer" : "Both"}</span></label>)}</fieldset>
              </div>
              {error && <p className={styles.errorText} role="alert">{error}</p>}
              <p className={styles.formNote}><FiInfo aria-hidden="true" />Members pay the organizer directly. AjoFlow records contributions and does not move funds.</p>
              <footer className={styles.formActions}><span><FiCheckCircle aria-hidden="true" />You can update group settings later.</span><button className={styles.primaryButton} disabled={isSubmitting} type="submit">{isSubmitting ? "Creating group…" : "Create Group"}<FiArrowRight aria-hidden="true" /></button></footer>
            </form>
          </>
        )}
      </div>
    </main>
  );
}
