"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  FiCheckCircle,
  FiFileText,
  FiInfo,
  FiSearch,
  FiUsers,
} from "react-icons/fi";
import WorkspaceShell from "../workspace-shell";
import { EmptyStateStage } from "../empty-state";
import styles from "./members.module.css";
import { formatDate, hasFallenDue, koboToNaira, loadWorkspaceData, type GroupData } from "../../lib/workspace-data";

type MemberStatus = "Paid" | "Partial" | "Pending" | "Overdue";
type MemberGroup = { name: string; contribution: number; frequency: string };
type Member = {
  id: string;
  name: string;
  phone: string;
  group: string;
  contributed: number;
  outstanding: number;
  status: MemberStatus;
  location: string;
  payoutPosition: string;
  groupsJoined: MemberGroup[];
  recentReceipt?: { id: string; date: string; amount: number };
};

const money = (amount: number) => new Intl.NumberFormat("en-NG", {
  style: "currency",
  currency: "NGN",
  maximumFractionDigits: 0,
}).format(amount);

function MemberStatusBadge({ status }: { status: MemberStatus }) {
  const className = status === "Paid" ? styles.statusPaid : status === "Partial" ? styles.statusPartial : status === "Pending" ? styles.statusPending : styles.statusOverdue;
  return <span className={`${styles.statusBadge} ${className}`}>{status === "Paid" ? <FiCheckCircle aria-hidden="true" /> : <FiInfo aria-hidden="true" />}{status}</span>;
}

function Members() {
  const [workspaceData, setWorkspaceData] = useState<GroupData[] | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [selectedMemberId, setSelectedMemberId] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [groupFilter, setGroupFilter] = useState("All Groups");
  const [statusFilter, setStatusFilter] = useState("All Statuses");

  const refreshWorkspaceData = useCallback(async () => {
    setIsLoading(true);
    setLoadError("");
    try {
      setWorkspaceData(await loadWorkspaceData());
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Unable to load members.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshWorkspaceData();
  }, [refreshWorkspaceData]);

  const groupOptions = useMemo(
    () => (workspaceData ?? []).map((item) => item.group.name),
    [workspaceData],
  );
  const members = useMemo(() => {
    const groupsByMember = new Map<string, Member>();
    for (const data of workspaceData ?? []) {
      const activeMembers = data.members.filter((membership) => membership.status === "active");
      for (const membership of activeMembers) {
        const id = membership.user.id;
        const existing = groupsByMember.get(id);
        const memberDues = (workspaceData ?? []).flatMap((item) =>
          item.dues.filter((due) => due.member.id === id),
        );
        const memberContributions = (workspaceData ?? []).flatMap((item) =>
          item.contributions.filter((record) => record.member.id === id && record.status === "confirmed"),
        );
        const memberPayouts = (workspaceData ?? []).flatMap((item) =>
          item.payoutSchedules.filter((schedule) => schedule.member.id === id),
        );
        const contributed = memberContributions.reduce(
          (sum, record) => sum + koboToNaira(record.amountKobo),
          0,
        );
        const outstanding = memberDues.filter((due) => hasFallenDue(due)).reduce((sum, due) => {
          const paid = memberContributions
            .filter((record) => record.due?.id === due.id)
            .reduce((amount, record) => amount + koboToNaira(record.amountKobo), 0);
          return sum + Math.max(koboToNaira(due.expectedAmountKobo) - paid, 0);
        }, 0);
        const latestContribution = memberContributions
          .slice()
          .sort((left, right) => right.recordedAt.localeCompare(left.recordedAt))[0];
        const nextPayout = memberPayouts
          .filter((schedule) => ["scheduled", "due", "delayed"].includes(schedule.status))
          .sort((left, right) => left.scheduledDate.localeCompare(right.scheduledDate))[0];
        const groupEntry: MemberGroup = {
          name: data.group.name,
          contribution: koboToNaira(
            data.dues.find((due) => due.member.id === id)?.plan.amountKobo ?? 0,
          ),
          frequency: data.dues.find((due) => due.member.id === id)?.plan.frequency ?? "—",
        };
        const groupsJoined = existing
          ? [...existing.groupsJoined.filter((group) => group.name !== groupEntry.name), groupEntry]
          : [groupEntry];
        groupsByMember.set(id, {
          id,
          name: membership.user.fullName,
          phone: membership.user.phone ?? membership.user.email ?? "—",
          group: groupsJoined.map((group) => group.name).join(", "),
          contributed,
          outstanding,
          status: memberDues.some((due) => due.status === "overdue") && outstanding > 0
            ? "Overdue"
            : outstanding === 0
              ? "Paid"
              : contributed > 0
                ? "Partial"
                : "Pending",
          location: "Not provided",
          payoutPosition: nextPayout
            ? `#${nextPayout.payoutPosition} · ${formatDate(nextPayout.scheduledDate)}`
            : "Not scheduled",
          groupsJoined,
          recentReceipt: latestContribution
            ? {
                id: latestContribution.reference ?? latestContribution.id,
                date: formatDate(latestContribution.recordedAt),
                amount: koboToNaira(latestContribution.amountKobo),
              }
            : undefined,
        });
      }
    }
    return [...groupsByMember.values()];
  }, [workspaceData]);
  const showEmptyState = !isLoading && !loadError && members.length === 0;

  const filteredMembers = useMemo(() => {
    const query = searchQuery.trim().toLocaleLowerCase();
    return members.filter((member) => {
      const matchesSearch = !query || `${member.name} ${member.phone} ${member.group}`.toLocaleLowerCase().includes(query);
      const matchesGroup =
        groupFilter === "All Groups" ||
        member.groupsJoined.some((group) => group.name === groupFilter);
      const matchesStatus = statusFilter === "All Statuses" || (statusFilter === "Up to date" ? member.outstanding === 0 : member.outstanding > 0);
      return matchesSearch && matchesGroup && matchesStatus;
    });
  }, [members, searchQuery, groupFilter, statusFilter]);
  const selectedMember = filteredMembers.find((member) => member.id === selectedMemberId) ?? filteredMembers[0] ?? null;

  return (
    <WorkspaceShell activeSection="Members" onSearchChange={showEmptyState ? undefined : setSearchQuery} searchPlaceholder="Search members, groups..." searchValue={searchQuery}>
      {isLoading ? (
        <EmptyStateStage><section className={styles.membersEmptyState} aria-live="polite">
          <div className={styles.membersEmptyCopy}><h1>Loading members</h1><p>Fetching member records from your groups.</p></div>
        </section></EmptyStateStage>
      ) : loadError ? (
        <EmptyStateStage><section className={styles.membersEmptyState} role="alert">
          <div className={styles.membersEmptyCopy}><h1>Members could not be loaded</h1><p>{loadError}</p></div>
          <button className={styles.primaryButton} onClick={() => void refreshWorkspaceData()} type="button">Try again</button>
        </section></EmptyStateStage>
      ) : showEmptyState ? (
        <EmptyStateStage><section className={styles.membersEmptyState} aria-labelledby="members-empty-title">
          <span className={styles.membersEmptyIcon}><FiUsers aria-hidden="true" /></span>
          <div className={styles.membersEmptyCopy}>
            <h1 id="members-empty-title">No members in your directory yet</h1>
            <p>Member records will appear here when users join one of your groups.</p>
          </div>
          <div className={styles.membersEmptyActions}>
            <Link className={styles.primaryButton} href="/groups">View groups</Link>
          </div>
        </section></EmptyStateStage>
      ) : (
      <>
      <section className={styles.pageHeading}>
        <div>
          <h1>Member Directory</h1>
          <p>{members.length} active members across {groupOptions.length} savings groups.</p>
        </div>
        <Link className={styles.secondaryButton} href="/members/directory">Browse by group</Link>
      </section>

      <section className={styles.filters} aria-label="Member search and filters">
        <label className={styles.searchField}><FiSearch aria-hidden="true" /><input aria-label="Search by member name, phone, or group" onChange={(event) => setSearchQuery(event.currentTarget.value)} placeholder="Search by name, phone number (+234), or group..." value={searchQuery} /></label>
        <label className={styles.selectField}><span className={styles.visuallyHidden}>Filter by group</span><select onChange={(event) => setGroupFilter(event.currentTarget.value)} value={groupFilter}><option>All Groups</option>{groupOptions.map((group) => <option key={group}>{group}</option>)}</select></label>
        <label className={styles.selectField}><span className={styles.visuallyHidden}>Filter by contribution status</span><select onChange={(event) => setStatusFilter(event.currentTarget.value)} value={statusFilter}><option>All Statuses</option><option>Up to date</option><option>Outstanding</option></select></label>
      </section>

      <section className={styles.directoryLayout} aria-label="Member directory and selected profile">
        <div className={styles.tableCard}>
          <div className={styles.tableHeading}><div><h2>All members</h2><p>{filteredMembers.length} shown</p></div><span><FiUsers aria-hidden="true" />{members.length} members</span></div>
          {filteredMembers.length ? (
            <div className={styles.tableScroll}>
              <table className={styles.memberTable}>
                <thead><tr><th scope="col">Name</th><th scope="col">Phone</th><th scope="col">Group</th><th className={styles.numeric} scope="col">Total Contributed</th><th className={styles.numeric} scope="col">Outstanding</th><th scope="col">Status</th><th scope="col">Actions</th></tr></thead>
                <tbody>
                  {filteredMembers.map((member) => (
                    <tr className={selectedMember?.id === member.id ? styles.selectedRow : ""} key={member.id}>
                      <td className={styles.nameCell}>{member.name}</td>
                      <td className={styles.phoneCell}>{member.phone}</td>
                      <td>{member.group}</td>
                      <td className={styles.numeric}>{money(member.contributed)}</td>
                      <td className={styles.numeric}>{money(member.outstanding)}</td>
                      <td><MemberStatusBadge status={member.status} /></td>
                      <td><button className={styles.profileButton} onClick={() => setSelectedMemberId(member.id)} type="button">View profile</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className={styles.emptyState}><span><FiUsers aria-hidden="true" /></span><h3>No members found</h3><p>Try another search or filter to see member records.</p></div>
          )}
        </div>

        {selectedMember && (
          <aside className={styles.profileCard} aria-labelledby="member-profile-title">
            <div className={styles.profileTop}>
              <span className={styles.largeAvatar}>{selectedMember.name.split(" ").map((part) => part[0]).join("").slice(0, 2).toUpperCase()}</span>
              <div><h2 id="member-profile-title">{selectedMember.name}</h2><p>{selectedMember.phone}</p><small>{selectedMember.location}</small></div>
            </div>
            <div className={styles.profileStats}>
              <div><span>Total Contributed</span><strong>{money(selectedMember.contributed)}</strong></div>
              <div><span>Payout Position</span><strong>{selectedMember.payoutPosition}</strong></div>
            </div>
            <section className={styles.profileSection}>
              <header><h3>Groups Joined</h3><span>{selectedMember.groupsJoined.length}</span></header>
              <ul>{selectedMember.groupsJoined.map((group) => <li key={group.name}><span><strong>{group.name}</strong><small>{money(group.contribution)}/{group.frequency}</small></span><FiUsers aria-hidden="true" /></li>)}</ul>
            </section>
            <section className={styles.profileSection}>
              <header><h3>Recent Receipts</h3></header>
              {selectedMember.recentReceipt ? (
                <div className={styles.receiptRow}><span className={styles.receiptIcon}><FiFileText aria-hidden="true" /></span><span><strong>#{selectedMember.recentReceipt.id}</strong><small>{selectedMember.recentReceipt.date} · {money(selectedMember.recentReceipt.amount)}</small></span></div>
              ) : <p className={styles.noReceipts}>No receipts recorded yet.</p>}
            </section>
          </aside>
        )}
      </section>
      </>
      )}
    </WorkspaceShell>
  );
}

export default Members;
