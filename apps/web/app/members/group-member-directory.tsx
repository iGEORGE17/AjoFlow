"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  FiCheckCircle,
  FiChevronDown,
  FiInfo,
  FiLayers,
  FiList,
  FiPlus,
  FiSearch,
  FiSend,
  FiSettings,
  FiUsers,
  FiX,
} from "react-icons/fi";
import WorkspaceShell from "../workspace-shell";
import { EmptyStateStage } from "../empty-state";
import { apiGet, formatDate, hasFallenDue, koboToNaira, type ApiContribution, type ApiDue, type ApiGroup, type ApiMember, type ApiPayoutSchedule } from "../../lib/workspace-data";
import styles from "./group-member-directory.module.css";

type GroupSummary = ApiGroup & { inviteCode?: string; maxMembers?: number };
type MemberStatus = "Paid" | "Partial" | "Pending" | "Overdue";
type DirectoryMember = {
  id: string;
  name: string;
  phone: string;
  contributed: number;
  outstanding: number;
  payoutSlot: string;
  status: MemberStatus;
};

const money = (amount: number) => new Intl.NumberFormat("en-NG", {
  style: "currency",
  currency: "NGN",
  maximumFractionDigits: 0,
}).format(amount);

const frequencyShort: Record<string, string> = { daily: "day", weekly: "wk", biweekly: "2 wks", monthly: "mo", quarterly: "qtr" };

type GroupStats = { members: number; amount: number | null; frequency: string | null };

function groupCode(group: GroupSummary) {
  return group.inviteCode ?? group.id.slice(0, 8).toUpperCase();
}

const groupTypeLabel: Record<ApiGroup["groupType"], string> = {
  rotational_ajo: "Rotating Ajo",
  fixed_savings: "Fixed savings",
  general_contribution: "General contribution",
  cooperative: "Cooperative contribution",
};

function MemberStatusBadge({ status }: { status: MemberStatus }) {
  const className = status === "Paid" ? styles.statusPaid : status === "Partial" ? styles.statusPartial : status === "Overdue" ? styles.statusOverdue : styles.statusPending;
  return <span className={`${styles.statusBadge} ${className}`}>{status === "Paid" ? <FiCheckCircle aria-hidden="true" /> : <FiInfo aria-hidden="true" />}{status}</span>;
}

export default function GroupMemberDirectory() {
  const [groups, setGroups] = useState<GroupSummary[]>([]);
  const [selectedGroupId, setSelectedGroupId] = useState("");
  const [recentGroupIds, setRecentGroupIds] = useState<string[]>([]);
  const [isLoadingGroups, setIsLoadingGroups] = useState(true);
  const [groupsError, setGroupsError] = useState("");
  const [groupData, setGroupData] = useState<{ members: ApiMember[]; dues: ApiDue[]; contributions: ApiContribution[]; payoutSchedules: ApiPayoutSchedule[] } | null>(null);
  const [isLoadingGroup, setIsLoadingGroup] = useState(false);
  const [groupError, setGroupError] = useState("");
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const [groupSearch, setGroupSearch] = useState("");
  const [memberSearch, setMemberSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("All statuses");
  const [page, setPage] = useState(1);
  const [profileMemberId, setProfileMemberId] = useState("");
  const [notice, setNotice] = useState("");
  const [groupStats, setGroupStats] = useState<Record<string, GroupStats>>({});
  const pickerRef = useRef<HTMLDivElement>(null);
  const pageSize = 8;

  useEffect(() => {
    let active = true;
    async function loadGroups() {
      setIsLoadingGroups(true);
      setGroupsError("");
      try {
        const results = await apiGet<GroupSummary[]>("groups");
        if (!active) return;
        setGroups(results);
        const requestedId = new URLSearchParams(window.location.search).get("groupId");
        const initialId = results.find((group) => group.id === requestedId)?.id ?? results[0]?.id ?? "";
        setSelectedGroupId(initialId);
        setRecentGroupIds(results.slice(0, 3).map((group) => group.id));
      } catch (error) {
        if (active) setGroupsError(error instanceof Error ? error.message : "Unable to load your groups.");
      } finally {
        if (active) setIsLoadingGroups(false);
      }
    }
    void loadGroups();
    return () => { active = false; };
  }, []);

  const selectedGroup = groups.find((group) => group.id === selectedGroupId) ?? null;

  useEffect(() => {
    if (!selectedGroup) {
      setGroupData(null);
      return;
    }
    let active = true;
    const groupId = encodeURIComponent(selectedGroup.id);
    setGroupData(null);
    setGroupError("");
    setIsLoadingGroup(true);
    Promise.all([
      apiGet<ApiMember[]>(`groups/${groupId}/members`),
      apiGet<ApiDue[]>(`groups/${groupId}/dues`),
      apiGet<ApiContribution[]>(`contributions?groupId=${groupId}`),
      apiGet<ApiPayoutSchedule[]>(`groups/${groupId}/payout-schedules`),
    ]).then(([members, dues, contributions, payoutSchedules]) => {
      if (!active) return;
      setGroupData({ members, dues, contributions, payoutSchedules });
      const plan = dues[0]?.plan;
      setGroupStats((current) => ({
        ...current,
        [selectedGroup.id]: {
          members: members.filter((member) => member.status === "active" && member.role === "member").length,
          amount: plan ? koboToNaira(plan.amountKobo) : null,
          frequency: plan?.frequency ?? null,
        },
      }));
    }).catch((error: unknown) => {
      if (active) setGroupError(error instanceof Error ? error.message : "Unable to load this group’s member directory.");
    }).finally(() => {
      if (active) setIsLoadingGroup(false);
    });
    return () => { active = false; };
  }, [selectedGroup]);

  const members = useMemo<DirectoryMember[]>(() => {
    if (!groupData) return [];
    return groupData.members.filter((membership) => membership.status === "active" && membership.role === "member").map((membership) => {
      const memberId = membership.user.id;
      const dues = groupData.dues.filter((due) => due.member.id === memberId);
      const contributions = groupData.contributions.filter((record) => record.member.id === memberId && record.status === "confirmed");
      const paidByDue = new Map<string, number>();
      for (const contribution of contributions) {
        if (!contribution.due?.id) continue;
        paidByDue.set(contribution.due.id, (paidByDue.get(contribution.due.id) ?? 0) + koboToNaira(contribution.amountKobo));
      }
      const outstanding = dues.filter((due) => hasFallenDue(due)).reduce((sum, due) => sum + Math.max(koboToNaira(due.expectedAmountKobo) - (paidByDue.get(due.id) ?? 0), 0), 0);
      const contributed = contributions.reduce((sum, record) => sum + koboToNaira(record.amountKobo), 0);
      const memberPayouts = groupData.payoutSchedules
        .filter((schedule) => schedule.member.id === memberId && schedule.status !== "cancelled")
        .sort((left, right) => left.payoutPosition - right.payoutPosition);
      const nextPayout = memberPayouts.find((schedule) => ["scheduled", "due", "delayed"].includes(schedule.status)) ?? memberPayouts[0];
      const hasOverdueDue = dues.some((due) => due.status === "overdue");
      const status: MemberStatus = outstanding === 0 ? dues.length > 0 || contributed > 0 ? "Paid" : "Pending" : hasOverdueDue ? "Overdue" : contributed > 0 ? "Partial" : "Pending";
      return {
        id: memberId,
        name: membership.user.fullName,
        phone: membership.user.phone ?? membership.user.email ?? "—",
        contributed,
        outstanding,
        payoutSlot: nextPayout ? `#${nextPayout.payoutPosition} · ${nextPayout.status === "paid" ? "Paid" : formatDate(nextPayout.scheduledDate)}` : "Not scheduled",
        status,
      };
    });
  }, [groupData]);

  const filteredGroups = useMemo(() => {
    const query = groupSearch.trim().toLocaleLowerCase();
    return groups.filter((group) => `${group.name} ${group.id} ${group.inviteCode ?? ""}`.toLocaleLowerCase().includes(query));
  }, [groups, groupSearch]);
  const filteredMembers = useMemo(() => {
    const query = memberSearch.trim().toLocaleLowerCase();
    return members.filter((member) => {
      const matchesQuery = !query || `${member.name} ${member.phone}`.toLocaleLowerCase().includes(query);
      return matchesQuery && (statusFilter === "All statuses" || member.status === statusFilter);
    });
  }, [members, memberSearch, statusFilter]);
  const pageCount = Math.max(1, Math.ceil(filteredMembers.length / pageSize));
  const visibleMembers = filteredMembers.slice((page - 1) * pageSize, page * pageSize);
  const profileMember = members.find((member) => member.id === profileMemberId) ?? null;
  const activeCount = groupData?.members.filter((member) => member.status === "active" && member.role === "member").length ?? 0;
  const plan = groupData?.dues[0]?.plan;
  const amount = plan ? koboToNaira(plan.amountKobo) : 0;
  const nextPayout = groupData?.payoutSchedules
    .filter((schedule) => ["scheduled", "due", "delayed"].includes(schedule.status))
    .sort((left, right) => left.scheduledDate.localeCompare(right.scheduledDate))[0];
  const recentGroups = recentGroupIds.map((id) => groups.find((group) => group.id === id)).filter((group): group is GroupSummary => Boolean(group));

  function selectGroup(groupId: string) {
    setSelectedGroupId(groupId);
    setRecentGroupIds((current) => [groupId, ...current.filter((id) => id !== groupId)].slice(0, 3));
    setIsPickerOpen(false);
    setGroupSearch("");
    setPage(1);
  }

  async function copyReminder(member: DirectoryMember) {
    if (!selectedGroup) return;
    const message = `Hi ${member.name.split(" ")[0]}, this is a reminder that your ${selectedGroup.name} contribution has ${money(member.outstanding)} outstanding. Please pay as soon as you can. Thank you.`;
    try {
      await navigator.clipboard.writeText(message);
      setNotice(`Reminder for ${member.name} copied. Paste it into WhatsApp or SMS.`);
    } catch {
      setNotice(`Send ${member.name} this reminder: ${message}`);
    }
  }

  async function copyInviteLink() {
    if (!selectedGroup?.inviteCode) {
      setNotice("This group does not have an invitation code yet.");
      return;
    }
    const inviteUrl = `${window.location.origin}/join?code=${encodeURIComponent(selectedGroup.inviteCode)}`;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setNotice("Group invitation link copied.");
    } catch {
      setNotice(`Share this invitation link: ${inviteUrl}`);
    }
  }

  useEffect(() => {
    setPage(1);
  }, [memberSearch, statusFilter]);

  useEffect(() => {
    if (!isPickerOpen) return;
    function onPointerDown(event: PointerEvent) {
      if (pickerRef.current && !pickerRef.current.contains(event.target as Node)) setIsPickerOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [isPickerOpen]);

  useEffect(() => {
    if (!profileMember) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setProfileMemberId("");
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [profileMember]);

  return (
    <WorkspaceShell
      activeSection="My Groups"
      breadcrumbDetail={selectedGroup ? groupCode(selectedGroup) : undefined}
      headerAction={<Link className={styles.headerAction} href={selectedGroup ? `/contributions?record=1&groupId=${encodeURIComponent(selectedGroup.id)}` : "/contributions?record=1"}><FiPlus aria-hidden="true" />Record contribution</Link>}
    >
      {notice && <div className={styles.notice} role="status"><span>{notice}</span><button aria-label="Dismiss message" onClick={() => setNotice("")} type="button"><FiX aria-hidden="true" /></button></div>}
      {isLoadingGroups ? (
        <EmptyStateStage><section className={styles.stateCard} role="status"><span className={styles.stateIcon}><FiUsers aria-hidden="true" /></span><h1>Loading groups</h1><p>Fetching your group list and member rosters.</p></section></EmptyStateStage>
      ) : groupsError ? (
        <EmptyStateStage><section className={styles.stateCard} role="alert"><span className={styles.stateIcon}><FiInfo aria-hidden="true" /></span><h1>Groups could not be loaded</h1><p>{groupsError}</p><button className={styles.primaryButton} onClick={() => window.location.reload()} type="button">Try again</button></section></EmptyStateStage>
      ) : groups.length === 0 ? (
        <EmptyStateStage><section className={styles.stateCard} aria-labelledby="no-groups-title"><span className={styles.stateIcon}><FiLayers aria-hidden="true" /></span><h1 id="no-groups-title">Create a group to view its members</h1><p>Once members join your savings group, their roster and payment status will appear here.</p><Link className={styles.primaryButton} href="/groups/new">Create a group</Link></section></EmptyStateStage>
      ) : (
        <>
          <section className={styles.pageHeading}>
            <div><h1>Member Directory by Group</h1><p>Select a savings circle to view its member roster, payout slots, and payment status.</p></div>
            <Link className={styles.secondaryButton} href="/members"><FiList aria-hidden="true" />View all members</Link>
          </section>

          <section className={styles.groupPicker} aria-label="Find and select a savings group">
            <div className={styles.pickerRow}>
              <div className={styles.pickerField} ref={pickerRef}>
                <span className={styles.pickerLabel}>Active group <small>({groups.length.toLocaleString("en-NG")} total {groups.length === 1 ? "group" : "groups"})</small></span>
                <button aria-expanded={isPickerOpen} aria-haspopup="listbox" className={styles.pickerButton} onClick={() => setIsPickerOpen((open) => !open)} type="button">
                  {selectedGroup && <><span className={styles.groupCode}>{groupCode(selectedGroup)}</span><strong>{selectedGroup.name}</strong><span className={styles.pickerCount}>{activeCount} members</span></>}
                  <FiChevronDown aria-hidden="true" />
                </button>
                {isPickerOpen && <div className={styles.groupDropdown}>
                  <label className={styles.groupSearch}><FiSearch aria-hidden="true" /><input aria-label="Search groups by name or ID" autoFocus onChange={(event) => setGroupSearch(event.currentTarget.value)} onKeyDown={(event) => { if (event.key === "Escape") setIsPickerOpen(false); }} placeholder={`Search ${groups.length.toLocaleString("en-NG")} ${groups.length === 1 ? "group" : "groups"} by name or group ID...`} value={groupSearch} /></label>
                  <div className={styles.groupOptions} role="listbox" aria-label="Matching groups">
                    {filteredGroups.map((group) => {
                      const stats = groupStats[group.id];
                      const detail = stats
                        ? `${stats.members} ${stats.members === 1 ? "member" : "members"}${stats.amount !== null ? ` · ${money(stats.amount)}/${frequencyShort[stats.frequency ?? ""] ?? stats.frequency}` : ""}`
                        : groupTypeLabel[group.groupType];
                      return <button aria-selected={group.id === selectedGroupId} className={group.id === selectedGroupId ? styles.groupOptionSelected : ""} key={group.id} onClick={() => selectGroup(group.id)} role="option" type="button"><span><small>{groupCode(group)}</small><strong>{group.name}</strong></span><span>{detail}</span></button>;
                    })}
                    {filteredGroups.length === 0 && <p className={styles.noGroupMatches}>No groups match that search.</p>}
                  </div>
                </div>}
              </div>
              <div className={styles.recentGroups}><span>Recent groups</span><div>{recentGroups.map((group) => <button aria-pressed={group.id === selectedGroupId} className={group.id === selectedGroupId ? styles.recentSelected : ""} key={group.id} onClick={() => selectGroup(group.id)} type="button">{groupCode(group)}</button>)}</div></div>
            </div>
          </section>

          {selectedGroup && <>
            <section className={styles.groupContext} aria-labelledby="selected-group-title">
              <div className={styles.groupContextCopy}>
                <div className={styles.groupContextTitle}><h2 id="selected-group-title">{selectedGroup.name}</h2><span className={styles.groupId}>ID: {groupCode(selectedGroup)}</span><span className={styles.groupType}>{groupTypeLabel[selectedGroup.groupType]} · {activeCount} members</span></div>
                <p>{plan ? `Contribution: ${money(amount)} / ${plan.frequency} · Cycle pool: ${money(amount * activeCount)} · ` : "Contribution plan not set · "}{nextPayout ? `Next payout: ${formatDate(nextPayout.scheduledDate)} (${nextPayout.member.fullName})` : "No upcoming payout scheduled"}</p>
              </div>
              <div className={styles.groupContextActions}>
                <button className={styles.secondaryButton} onClick={() => void copyInviteLink()} type="button"><FiSend aria-hidden="true" />Invite to group</button>
                <Link className={styles.primaryButton} href={`/groups/manage?groupId=${encodeURIComponent(selectedGroup.id)}`}><FiSettings aria-hidden="true" />Manage circle</Link>
              </div>
            </section>

            {groupError ? <section className={styles.inlineError} role="alert"><FiInfo aria-hidden="true" /><span>{groupError}</span></section> : isLoadingGroup ? <section className={styles.loadingRoster} role="status"><span className={styles.spinner} />Loading {selectedGroup.name} members…</section> : <>
              <section className={styles.filters} aria-label="Group member search and status filter">
                <label className={styles.memberSearch}><FiSearch aria-hidden="true" /><input aria-label="Search members by name or phone" onChange={(event) => setMemberSearch(event.currentTarget.value)} placeholder="Search members by name or +234 phone..." value={memberSearch} /></label>
                <label className={styles.statusSelect}><span className={styles.visuallyHidden}>Filter by payment status</span><select onChange={(event) => setStatusFilter(event.currentTarget.value)} value={statusFilter}><option>All statuses</option><option>Paid</option><option>Partial</option><option>Pending</option><option>Overdue</option></select><FiChevronDown aria-hidden="true" /></label>
              </section>

              <section className={styles.tableCard} aria-label={`${selectedGroup.name} member directory`}>
                <div className={styles.tableScroll}>
                  {visibleMembers.length > 0 ? <table className={styles.memberTable}>
                    <thead><tr><th scope="col">Payout slot</th><th scope="col">Member name</th><th scope="col">Phone</th><th className={styles.numeric} scope="col">Contributed</th><th className={styles.numeric} scope="col">Outstanding</th><th scope="col">Status</th><th scope="col">Action</th></tr></thead>
                    <tbody>{visibleMembers.map((member) => <tr key={member.id}>
                      <td className={styles.payoutSlot}>{member.payoutSlot}</td><td className={styles.memberName}>{member.name}</td><td className={styles.phone}>{member.phone}</td><td className={styles.numeric}>{money(member.contributed)}</td><td className={styles.numeric}>{money(member.outstanding)}</td><td><MemberStatusBadge status={member.status} /></td><td>{member.status === "Partial"
                        ? <Link aria-label={`Record a payment from ${member.name}`} className={styles.profileButton} href={`/contributions?record=1&groupId=${encodeURIComponent(selectedGroup.id)}&memberId=${encodeURIComponent(member.id)}`}>Record payment</Link>
                        : member.status === "Overdue"
                          ? <button className={styles.profileButton} onClick={() => void copyReminder(member)} type="button">Send reminder</button>
                          : <button className={styles.profileButton} onClick={() => setProfileMemberId(member.id)} type="button">View profile</button>}</td>
                    </tr>)}</tbody>
                  </table> : <div className={styles.noMembers}><span><FiUsers aria-hidden="true" /></span><h2>{members.length ? "No members match these filters" : "No members in this group yet"}</h2><p>{members.length ? "Try another name, phone number, or status." : "Share the group invitation link to add the first member."}</p></div>}
                </div>
                <footer className={styles.tableFooter}><span>Showing {filteredMembers.length ? (page - 1) * pageSize + 1 : 0}–{Math.min(page * pageSize, filteredMembers.length)} of {filteredMembers.length} members</span><div><button disabled={page <= 1} onClick={() => setPage((current) => current - 1)} type="button">Previous</button><button disabled={page >= pageCount} onClick={() => setPage((current) => current + 1)} type="button">Next</button></div></footer>
              </section>
            </>}
          </>}
        </>
      )}
      {profileMember && <div className={styles.modalBackdrop} onMouseDown={(event) => { if (event.target === event.currentTarget) setProfileMemberId(""); }}>
        <section aria-labelledby="member-profile-title" aria-modal="true" className={styles.profileDialog} role="dialog">
          <header><div><span className={styles.profileAvatar}>{profileMember.name.split(" ").map((part) => part[0]).join("").slice(0, 2).toUpperCase()}</span><div><h2 id="member-profile-title">{profileMember.name}</h2><p>{profileMember.phone}</p></div></div><button aria-label="Close profile" onClick={() => setProfileMemberId("")} type="button"><FiX aria-hidden="true" /></button></header>
          <dl><div><dt>Payment status</dt><dd><MemberStatusBadge status={profileMember.status} /></dd></div><div><dt>Total contributed</dt><dd>{money(profileMember.contributed)}</dd></div><div><dt>Outstanding</dt><dd>{money(profileMember.outstanding)}</dd></div><div><dt>Payout slot</dt><dd>{profileMember.payoutSlot}</dd></div></dl>
          <Link className={styles.secondaryButton} href="/contributions">View contributions</Link>
        </section>
      </div>}
    </WorkspaceShell>
  );
}
