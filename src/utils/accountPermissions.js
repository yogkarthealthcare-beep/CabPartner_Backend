const ALL_ACCOUNT_STATUSES = [
  'PENDING_REVIEW',
  'APPROVED',
  'REJECTED',
  'SUSPENDED',
  'INACTIVE',
  'DELETED',
];

function getAccountPermissions(user) {
  if (!user) {
    return {
      can_view_marketplace: false,
      can_post_booking: false,
      can_accept_booking: false,
      can_submit_kyc: false,
      can_use_wallet: false,
      can_go_online: false,
      can_chat: false,
    };
  }

  const effectiveStatus = user.isDeleted
    ? 'DELETED'
    : user.isInactive
      ? 'INACTIVE'
      : user.accountStatus || 'PENDING_REVIEW';

  const isDriver = user.role === 'driver';
  const isAgent = user.role === 'travelAgent';
  const isApproved = effectiveStatus === 'APPROVED';
  const isDeletedOrSuspended = ['DELETED', 'SUSPENDED', 'INACTIVE'].includes(effectiveStatus);

  return {
    effective_account_status: effectiveStatus,
    can_view_marketplace: !isDeletedOrSuspended,
    can_post_booking: isAgent && !isDeletedOrSuspended,
    can_accept_booking: isDriver && isApproved,
    can_submit_kyc: !['DELETED', 'SUSPENDED'].includes(effectiveStatus),
    can_use_wallet: !['DELETED', 'SUSPENDED'].includes(effectiveStatus),
    can_go_online: isDriver && isApproved,
    can_chat: !isDeletedOrSuspended,
  };
}

function parseJwtExpirySeconds(expiryStr, fallbackSeconds = 1800) {
  const s = String(expiryStr || '').trim().toLowerCase();
  const match = /^(\d+)([smhd]?)$/.exec(s);
  if (!match) return fallbackSeconds;
  const val = parseInt(match[1], 10);
  const unit = match[2] || 's';
  if (unit === 's') return val;
  if (unit === 'm') return val * 60;
  if (unit === 'h') return val * 3600;
  if (unit === 'd') return val * 86400;
  return fallbackSeconds;
}

module.exports = {
  ALL_ACCOUNT_STATUSES,
  getAccountPermissions,
  parseJwtExpirySeconds,
};
