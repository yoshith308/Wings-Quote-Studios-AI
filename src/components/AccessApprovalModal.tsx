import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  ShieldCheck,
  ShieldAlert,
  Ban,
  CheckCircle2,
  XCircle,
  X,
  Crown,
  Users,
  Monitor,
  Globe,
  MapPin,
  Clock,
  Cpu,
  UserCheck,
  UserMinus,
  Trash2,
  Mail,
  Smartphone,
  PhoneCall,
  MessageCircle,
} from 'lucide-react';
import {
  canDemoteOwnerRole,
  formatVerificationChannelBadge,
  type AccessRequestRecord,
  type ApprovalRole,
  type ApprovedUserRecord,
  type BlockedUserRecord,
} from '../utils/accessApproval';
import {
  LIQUID_BACKDROP_VARIANTS,
  LIQUID_BUTTON_SPRING,
  LIQUID_MODAL_VARIANTS,
} from '../utils/liquidModalMotion';

export interface AccessApprovalModalProps {
  open: boolean;
  onClose: () => void;
  currentUserUid: string;
  isCurrentUserOwner: boolean;
  focusRequestUid?: string | null;
  pendingRequests: AccessRequestRecord[];
  approvedUsers: ApprovedUserRecord[];
  blockedUsers: BlockedUserRecord[];
  onApproveRequest: (request: AccessRequestRecord, grantRole?: ApprovalRole) => Promise<void>;
  onDeclineRequest: (request: AccessRequestRecord, reason?: string) => Promise<void>;
  onUpdateUserRole: (user: ApprovedUserRecord, nextRole: ApprovalRole) => Promise<void>;
  onRemoveApprovedUser: (user: ApprovedUserRecord) => Promise<void>;
  onBlockApprovedUser: (user: ApprovedUserRecord, reason?: string) => Promise<void>;
  onUnblockUser: (blocked: BlockedUserRecord) => Promise<void>;
}

type ModalTab = 'pending' | 'team' | 'blocked';

function formatTimestamp(iso?: string): string {
  if (!iso) return 'Just now';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString();
}

export const AccessApprovalModal: React.FC<AccessApprovalModalProps> = ({
  open,
  onClose,
  currentUserUid,
  isCurrentUserOwner,
  focusRequestUid = null,
  pendingRequests,
  approvedUsers,
  blockedUsers,
  onApproveRequest,
  onDeclineRequest,
  onUpdateUserRole,
  onRemoveApprovedUser,
  onBlockApprovedUser,
  onUnblockUser,
}) => {
  const [activeTab, setActiveTab] = useState<ModalTab>('pending');
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [declineReasons, setDeclineReasons] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!open) return;
    if (focusRequestUid) {
      setActiveTab('pending');
    } else if (pendingRequests.length === 0 && activeTab === 'pending') {
      setActiveTab('team');
    }
  }, [open, focusRequestUid, pendingRequests.length]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busyUid) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busyUid, onClose]);

  if (typeof document === 'undefined') return null;

  const ownerCount = approvedUsers.filter((u) => u.approved && u.role === 'owner').length;

  const sortedPending = [...pendingRequests].sort((a, b) => {
    if (focusRequestUid) {
      if (a.uid === focusRequestUid) return -1;
      if (b.uid === focusRequestUid) return 1;
    }
    return b.requestedAt.localeCompare(a.requestedAt);
  });

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          key="access-approval-backdrop"
          variants={LIQUID_BACKDROP_VARIANTS}
          initial="hidden"
          animate="visible"
          exit="exit"
          role="dialog"
          aria-modal="true"
          aria-label="Multi-Owner Access Approval Center"
          data-testid="access-approval-modal"
          onClick={(e) => {
            if (e.target === e.currentTarget && !busyUid) {
              onClose();
            }
          }}
          className="fixed inset-0 z-[9996] flex items-center justify-center p-3 sm:p-5 bg-slate-950/50 backdrop-blur-md"
        >
          <motion.div
            key="access-approval-panel"
            variants={LIQUID_MODAL_VARIANTS}
            initial="hidden"
            animate="visible"
            exit="exit"
            className="liquid-glass-strong bg-white/88 dark:bg-slate-900/90 w-full max-w-3xl rounded-[34px] p-5 sm:p-6 flex flex-col max-h-[88vh] shadow-2xl overflow-hidden border border-sky-200/70 dark:border-sky-400/20"
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-900/10 dark:border-sky-200/15 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-11 h-11 rounded-2xl bg-sky-500/15 border border-sky-500/25 flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-5 h-5 text-sky-600 dark:text-sky-400" />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base sm:text-lg font-display font-bold text-slate-900 dark:text-white leading-tight">
                      Multi-Owner Access Approval Center
                    </h2>
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold bg-sky-500/12 text-sky-800 dark:text-sky-200 border border-sky-500/20">
                      <Crown className="w-3 h-3" />
                      {ownerCount} Active {ownerCount === 1 ? 'Owner' : 'Owners'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                    Review verified sign-in security telemetry, assign owner or member roles, or
                    auto-block unauthorized accounts.
                  </p>
                </div>
              </div>
              <motion.button
                type="button"
                whileHover={{ scale: 1.05 }}
                whileTap={{ scale: 0.94 }}
                transition={LIQUID_BUTTON_SPRING}
                onClick={onClose}
                disabled={Boolean(busyUid)}
                aria-label="Close Approval Center"
                className="liquid-btn-ghost w-9 h-9 rounded-full flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-50"
              >
                <X className="w-4 h-4" />
              </motion.button>
            </div>

            {/* Tab Navigation */}
            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-slate-900/5 dark:bg-white/5 mt-4 shrink-0">
              {(
                [
                  { id: 'pending', label: 'Pending', count: pendingRequests.length, icon: ShieldAlert },
                  { id: 'team', label: 'Owners & Team', count: approvedUsers.length, icon: Users },
                  { id: 'blocked', label: 'Blocked', count: blockedUsers.length, icon: Ban },
                ] as const
              ).map(({ id, label, count, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveTab(id)}
                  className={`py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    activeTab === id
                      ? 'liquid-jelly-pill text-slate-950 dark:text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{label}</span>
                  <span className="px-1.5 py-0.5 rounded-full text-[10px] font-mono-num bg-slate-900/8 dark:bg-white/10">
                    {count}
                  </span>
                </button>
              ))}
            </div>

            {!isCurrentUserOwner && (
              <div className="mt-3 rounded-2xl bg-amber-500/10 border border-amber-500/25 px-4 py-2.5 text-xs text-amber-800 dark:text-amber-200 flex items-center gap-2 shrink-0">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>
                  Read-only view: Only approved workspace owners can approve, promote, or block
                  accounts.
                </span>
              </div>
            )}

            {/* Scrollable Body */}
            <div className="mt-4 overflow-y-auto pr-1 space-y-3 flex-1 min-h-0">
              {/* TAB 1: PENDING REQUESTS */}
              {activeTab === 'pending' && (
                <>
                  {sortedPending.length === 0 ? (
                    <div className="rounded-3xl p-8 text-center bg-white/50 dark:bg-slate-950/35 border border-white/75 dark:border-sky-200/15 space-y-2">
                      <CheckCircle2 className="w-8 h-8 text-emerald-600 dark:text-emerald-400 mx-auto" />
                      <p className="text-sm font-semibold text-slate-900 dark:text-white">
                        All Clear — No Pending Access Requests
                      </p>
                      <p className="text-xs text-slate-600 dark:text-slate-300 max-w-md mx-auto">
                        When a new user verifies their email, their device, IP, browser, location,
                        and timestamp appear here immediately for any owner to review.
                      </p>
                    </div>
                  ) : (
                    sortedPending.map((req) => {
                      const isFocused = Boolean(focusRequestUid && req.uid === focusRequestUid);
                      const sec = req.securityDetails;
                      const isBusy = busyUid === req.uid;
                      return (
                        <div
                          key={req.uid}
                          className={`rounded-3xl p-4 sm:p-5 bg-white/65 dark:bg-slate-950/45 border transition-all space-y-4 ${
                            isFocused
                              ? 'border-sky-500/60 ring-2 ring-sky-400/25 shadow-lg'
                              : 'border-white/80 dark:border-sky-200/15'
                          }`}
                        >
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-sm font-display font-bold text-slate-900 dark:text-white truncate">
                                  {req.displayName}
                                </span>
                                {(() => {
                                  const badge = formatVerificationChannelBadge(
                                    req.verificationChannel,
                                    req.maskedDestination
                                  );
                                  const ChannelIcon =
                                    req.verificationChannel === 'sms'
                                      ? Smartphone
                                      : req.verificationChannel === 'phone_call'
                                        ? PhoneCall
                                        : req.verificationChannel === 'whatsapp'
                                          ? MessageCircle
                                          : Mail;
                                  return (
                                    <span
                                      title={badge.detail ? `Verified destination: ${badge.detail}` : undefined}
                                      className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20"
                                    >
                                      <ChannelIcon className="w-3 h-3" />
                                      <span>{badge.label}</span>
                                      {badge.detail && req.verificationChannel && req.verificationChannel !== 'email' && (
                                        <span className="font-mono-num opacity-80">· {badge.detail}</span>
                                      )}
                                    </span>
                                  );
                                })()}
                                {isFocused && (
                                  <span className="px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold bg-sky-500/15 text-sky-800 dark:text-sky-200 border border-sky-500/25">
                                    Opened via Security Alert Link
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 break-all">
                                {req.email}
                              </p>
                            </div>
                            <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num shrink-0">
                              {formatTimestamp(sec?.verifiedAt || req.requestedAt)}
                            </span>
                          </div>

                          {/* Security Telemetry Grid */}
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                            <div className="rounded-2xl px-3 py-2 bg-slate-900/[0.035] dark:bg-white/[0.04] border border-slate-900/8 dark:border-white/10">
                              <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                <Monitor className="w-3 h-3 text-sky-600 dark:text-sky-400" />
                                <span>Device</span>
                              </div>
                              <p className="text-xs font-medium text-slate-900 dark:text-white mt-0.5 truncate">
                                {sec?.device || 'Desktop / Web Client'}
                              </p>
                            </div>

                            <div className="rounded-2xl px-3 py-2 bg-slate-900/[0.035] dark:bg-white/[0.04] border border-slate-900/8 dark:border-white/10">
                              <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                <Globe className="w-3 h-3 text-sky-600 dark:text-sky-400" />
                                <span>Browser</span>
                              </div>
                              <p className="text-xs font-medium text-slate-900 dark:text-white mt-0.5 truncate">
                                {sec?.browser || 'Standard Browser'}
                              </p>
                            </div>

                            <div className="rounded-2xl px-3 py-2 bg-slate-900/[0.035] dark:bg-white/[0.04] border border-slate-900/8 dark:border-white/10">
                              <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                <Cpu className="w-3 h-3 text-sky-600 dark:text-sky-400" />
                                <span>IP Address</span>
                              </div>
                              <p className="text-xs font-mono-num font-medium text-slate-900 dark:text-white mt-0.5 truncate">
                                {sec?.ipAddress || 'Captured on verify'}
                              </p>
                            </div>

                            <div className="rounded-2xl px-3 py-2 bg-slate-900/[0.035] dark:bg-white/[0.04] border border-slate-900/8 dark:border-white/10 sm:col-span-2">
                              <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                <MapPin className="w-3 h-3 text-sky-600 dark:text-sky-400" />
                                <span>Location &amp; Timezone</span>
                              </div>
                              <p className="text-xs font-medium text-slate-900 dark:text-white mt-0.5 truncate">
                                {sec?.location || 'Location unavailable'}
                                {sec?.timezone && !sec?.location?.includes(sec.timezone)
                                  ? ` (${sec.timezone})`
                                  : ''}
                              </p>
                            </div>

                            <div className="rounded-2xl px-3 py-2 bg-slate-900/[0.035] dark:bg-white/[0.04] border border-slate-900/8 dark:border-white/10">
                              <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                <Clock className="w-3 h-3 text-sky-600 dark:text-sky-400" />
                                <span>Verified At</span>
                              </div>
                              <p className="text-xs font-mono-num font-medium text-slate-900 dark:text-white mt-0.5 truncate">
                                {formatTimestamp(sec?.verifiedAt || req.requestedAt)}
                              </p>
                            </div>
                          </div>

                          {isCurrentUserOwner && (
                            <div className="space-y-2.5 pt-1">
                              <input
                                type="text"
                                value={declineReasons[req.uid] || ''}
                                onChange={(e) =>
                                  setDeclineReasons((prev) => ({
                                    ...prev,
                                    [req.uid]: e.target.value,
                                  }))
                                }
                                placeholder="Optional decline & block note (recorded in security audit)…"
                                className="liquid-input w-full px-3.5 py-2 rounded-2xl text-xs"
                              />
                              <div className="flex flex-wrap items-center gap-2">
                                <motion.button
                                  type="button"
                                  whileHover={{ scale: 1.015 }}
                                  whileTap={{ scale: 0.97 }}
                                  transition={LIQUID_BUTTON_SPRING}
                                  disabled={isBusy}
                                  onClick={async () => {
                                    setBusyUid(req.uid);
                                    try {
                                      await onApproveRequest(req, 'member');
                                    } finally {
                                      setBusyUid(null);
                                    }
                                  }}
                                  className="liquid-btn-primary px-4 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                                >
                                  <UserCheck className="w-3.5 h-3.5" />
                                  <span>Approve Member</span>
                                </motion.button>

                                <motion.button
                                  type="button"
                                  whileHover={{ scale: 1.015 }}
                                  whileTap={{ scale: 0.97 }}
                                  transition={LIQUID_BUTTON_SPRING}
                                  disabled={isBusy}
                                  onClick={async () => {
                                    setBusyUid(req.uid);
                                    try {
                                      await onApproveRequest(req, 'owner');
                                    } finally {
                                      setBusyUid(null);
                                    }
                                  }}
                                  className="liquid-btn-ghost px-4 py-2 rounded-full text-xs font-semibold text-sky-700 dark:text-sky-300 border border-sky-500/25 flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                                >
                                  <Crown className="w-3.5 h-3.5" />
                                  <span>Approve as Owner</span>
                                </motion.button>

                                <motion.button
                                  type="button"
                                  whileHover={{ scale: 1.015 }}
                                  whileTap={{ scale: 0.97 }}
                                  transition={LIQUID_BUTTON_SPRING}
                                  disabled={isBusy}
                                  onClick={async () => {
                                    setBusyUid(req.uid);
                                    try {
                                      await onDeclineRequest(
                                        req,
                                        declineReasons[req.uid]?.trim() || undefined
                                      );
                                    } finally {
                                      setBusyUid(null);
                                    }
                                  }}
                                  className="liquid-btn-ghost ml-auto px-4 py-2 rounded-full text-xs font-semibold text-red-600 dark:text-red-300 border border-red-500/25 flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                                >
                                  <Ban className="w-3.5 h-3.5" />
                                  <span>Decline &amp; Block Account</span>
                                </motion.button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </>
              )}

              {/* TAB 2: APPROVED OWNERS & TEAM */}
              {activeTab === 'team' && (
                <div className="space-y-2.5">
                  {approvedUsers.length === 0 ? (
                    <div className="rounded-3xl p-6 text-center bg-white/50 dark:bg-slate-950/35 border border-white/75 dark:border-sky-200/15 text-xs text-slate-600 dark:text-slate-300">
                      Your owner account is active and automatically approved.
                    </div>
                  ) : (
                    approvedUsers.map((member) => {
                      const isSelf = member.uid === currentUserUid;
                      const isBusy = busyUid === member.uid;
                      const demoteCheck = canDemoteOwnerRole(approvedUsers, member.uid);
                      return (
                        <div
                          key={member.uid}
                          className="rounded-2xl p-4 bg-white/60 dark:bg-slate-950/45 border border-white/80 dark:border-sky-200/15 flex flex-wrap items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                                {member.displayName}
                              </span>
                              <span
                                className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold ${
                                  member.role === 'owner'
                                    ? 'bg-sky-500/15 text-sky-800 dark:text-sky-200 border border-sky-500/25'
                                    : 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-200 border border-emerald-500/20'
                                }`}
                              >
                                {member.role === 'owner' && <Crown className="w-3 h-3" />}
                                {member.role === 'owner' ? 'Workspace Owner' : 'Approved Member'}
                              </span>
                              {isSelf && (
                                <span className="text-[10.5px] font-medium text-slate-500 dark:text-slate-400">
                                  (You)
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-slate-600 dark:text-slate-300 truncate mt-0.5">
                              {member.email}
                            </p>
                            <p className="text-[10.5px] text-slate-500 dark:text-slate-400 mt-0.5">
                              Approved by {member.approvedBy || 'System'} ·{' '}
                              {formatTimestamp(member.approvedAt)}
                            </p>
                          </div>

                          {isCurrentUserOwner && !isSelf && (
                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                              {member.role === 'member' ? (
                                <motion.button
                                  type="button"
                                  whileHover={{ scale: 1.02 }}
                                  whileTap={{ scale: 0.97 }}
                                  transition={LIQUID_BUTTON_SPRING}
                                  disabled={isBusy}
                                  onClick={async () => {
                                    setBusyUid(member.uid);
                                    try {
                                      await onUpdateUserRole(member, 'owner');
                                    } finally {
                                      setBusyUid(null);
                                    }
                                  }}
                                  className="liquid-btn-ghost px-3 py-1.5 rounded-full text-xs font-semibold text-sky-700 dark:text-sky-300 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                                >
                                  <Crown className="w-3.5 h-3.5" />
                                  <span>Promote to Owner</span>
                                </motion.button>
                              ) : (
                                <motion.button
                                  type="button"
                                  whileHover={{ scale: 1.02 }}
                                  whileTap={{ scale: 0.97 }}
                                  transition={LIQUID_BUTTON_SPRING}
                                  disabled={isBusy || !demoteCheck.allowed}
                                  title={demoteCheck.reason}
                                  onClick={async () => {
                                    setBusyUid(member.uid);
                                    try {
                                      await onUpdateUserRole(member, 'member');
                                    } finally {
                                      setBusyUid(null);
                                    }
                                  }}
                                  className="liquid-btn-ghost px-3 py-1.5 rounded-full text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                                >
                                  <span>Set as Member</span>
                                </motion.button>
                              )}

                              <motion.button
                                type="button"
                                whileHover={{ scale: 1.02 }}
                                whileTap={{ scale: 0.97 }}
                                transition={LIQUID_BUTTON_SPRING}
                                disabled={isBusy || (member.role === 'owner' && !demoteCheck.allowed)}
                                title="Remove workspace access without blocking — user can verify and request access again"
                                onClick={async () => {
                                  setBusyUid(member.uid);
                                  try {
                                    await onRemoveApprovedUser(member);
                                  } finally {
                                    setBusyUid(null);
                                  }
                                }}
                                className="liquid-btn-ghost px-3 py-1.5 rounded-full text-xs font-semibold text-amber-700 dark:text-amber-300 border border-amber-500/25 flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                              >
                                <UserMinus className="w-3.5 h-3.5" />
                                <span>Remove</span>
                              </motion.button>

                              <motion.button
                                type="button"
                                whileHover={{ scale: 1.02 }}
                                whileTap={{ scale: 0.97 }}
                                transition={LIQUID_BUTTON_SPRING}
                                disabled={isBusy || (member.role === 'owner' && !demoteCheck.allowed)}
                                title="Revoke access and permanently block this account"
                                onClick={async () => {
                                  setBusyUid(member.uid);
                                  try {
                                    await onBlockApprovedUser(member);
                                  } finally {
                                    setBusyUid(null);
                                  }
                                }}
                                className="liquid-btn-ghost px-3 py-1.5 rounded-full text-xs font-semibold text-red-600 dark:text-red-300 flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                                <span>Revoke &amp; Block</span>
                              </motion.button>
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              )}

              {/* TAB 3: BLOCKED ACCOUNTS */}
              {activeTab === 'blocked' && (
                <div className="space-y-2.5">
                  {blockedUsers.length === 0 ? (
                    <div className="rounded-3xl p-8 text-center bg-white/50 dark:bg-slate-950/35 border border-white/75 dark:border-sky-200/15 space-y-1.5">
                      <ShieldCheck className="w-7 h-7 text-sky-600 dark:text-sky-400 mx-auto" />
                      <p className="text-sm font-semibold text-slate-900 dark:text-white">
                        No Blocked Accounts
                      </p>
                      <p className="text-xs text-slate-600 dark:text-slate-300 max-w-md mx-auto">
                        Declining any pending sign-in request automatically blocks that account and
                        revokes all pending or prior workspace access.
                      </p>
                    </div>
                  ) : (
                    blockedUsers.map((blocked) => {
                      const isBusy = busyUid === blocked.uid;
                      return (
                        <div
                          key={blocked.uid}
                          className="rounded-2xl p-4 bg-red-500/[0.06] dark:bg-red-950/25 border border-red-500/20 flex flex-wrap items-start justify-between gap-3"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                                {blocked.displayName}
                              </span>
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold bg-red-500/15 text-red-700 dark:text-red-300 border border-red-500/25">
                                <Ban className="w-3 h-3" />
                                Blocked · Access Revoked
                              </span>
                            </div>
                            <p className="text-xs text-slate-700 dark:text-slate-300 break-all">
                              {blocked.email}
                            </p>
                            <p className="text-[11.5px] text-red-700 dark:text-red-300">
                              Reason: {blocked.reason}
                            </p>
                            <p className="text-[10.5px] text-slate-500 dark:text-slate-400">
                              Blocked by {blocked.blockedBy} · {formatTimestamp(blocked.blockedAt)}
                              {blocked.securityDetails
                                ? ` · IP ${blocked.securityDetails.ipAddress} · ${blocked.securityDetails.device}`
                                : ''}
                            </p>
                          </div>

                          {isCurrentUserOwner && (
                            <motion.button
                              type="button"
                              whileHover={{ scale: 1.02 }}
                              whileTap={{ scale: 0.97 }}
                              transition={LIQUID_BUTTON_SPRING}
                              disabled={isBusy}
                              title="Remove this account from Blocked Accounts and allow fresh access requests"
                              onClick={async () => {
                                setBusyUid(blocked.uid);
                                try {
                                  await onUnblockUser(blocked);
                                } finally {
                                  setBusyUid(null);
                                }
                              }}
                              className="liquid-btn-ghost px-3.5 py-1.5 rounded-full text-xs font-semibold text-red-700 dark:text-red-200 border border-red-500/25 flex items-center gap-1.5 cursor-pointer shrink-0 disabled:opacity-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Remove Blocked</span>
                            </motion.button>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
};
