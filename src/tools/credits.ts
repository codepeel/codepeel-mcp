import { handleApiError } from './shared.js';

export async function checkCredits(apiBase: string, token: string) {
  const response = await fetch(`${apiBase}/billing/balance`, {
    method: 'GET',
    headers: {
      'Authorization': `Bearer ${token}`,
    },
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ error: response.statusText }));
    return handleApiError(response.status, error);
  }

  const data = await response.json();
  const used = data.reviewsUsedThisPeriod || 0;
  const quota = data.monthlyQuota ?? 30;
  const remaining = data.reviewsRemainingThisPeriod;
  const tier = data.tier || 'free';
  const tierLabel = data.planLabel || ((data.orgName ? 'Team ' : '') + tier.charAt(0).toUpperCase() + tier.slice(1));
  const isMax = data.unlimited ?? (tier === 'max' && !data.orgName);

  let output = `## CodePeel Account\n\n`;

  // Plan + org header
  const account = data.displayName ? `**Account:** @${data.displayName}` : '';
  const org = data.orgName ? `**Organization:** @${data.orgName}` : '';
  if (account || org) {
    output += `${[account, org].filter(Boolean).join(' · ')}\n\n`;
  }

  // Usage with progress bar (Max shows unlimited, no bar)
  if (isMax) {
    output += `**Plan:** ${tierLabel} (Unlimited reviews)\n\n`;
    output += `| Metric | Value |\n|---|---|\n`;
    output += `| **Used** | ${used} reviews this period |\n`;
    output += `| **Limit** | ♾️ Unlimited |\n`;
  } else {
    const pct = quota > 0 ? Math.min(100, Math.round((used / quota) * 100)) : 0;
    const filled = Math.round((pct / 100) * 20);
    const bar = '█'.repeat(filled) + '░'.repeat(20 - filled);
    const status = remaining <= 0 ? '❌ Exhausted' : remaining <= 10 ? `⚠️ ${remaining} left` : `✅ ${remaining} available`;

    output += `**Plan:** ${tierLabel}\n\n`;
    output += `| Metric | Value |\n|---|---|\n`;
    output += `| **Usage** | ${used} / ${quota} reviews (${pct}%) |\n`;
    output += `| **Progress** | \`${bar}\` |\n`;
    output += `| **Remaining** | ${remaining} reviews — ${status} |\n`;
  }

  // Reset date
  const resetTs = data.usageResetAt || data.currentPeriodEnd;
  if (resetTs) {
    const d = new Date(resetTs);
    output += `| **Resets** | ${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })} |\n`;
  }

  // Subscription note
  if (data.cancelAtPeriodEnd && data.currentPeriodEnd) {
    output += `| **Subscription** | ⚠️ Cancels ${new Date(data.currentPeriodEnd).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })} |\n`;
  } else if (data.subscriptionStatus === 'trialing') {
    output += `| **Subscription** | 🎁 Free trial ends ${data.currentPeriodEnd ? new Date(data.currentPeriodEnd).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : 'soon'} |\n`;
  } else if (data.subscriptionStatus && data.subscriptionStatus !== 'active') {
    output += `| **Subscription** | ⚠️ ${data.subscriptionStatus} |\n`;
  }

  if (data.planSource) output += `| **Access via** | ${data.planSource === 'team' ? 'Team' : 'Personal'} — ${data.role || 'owner'} |\n`;
  if (data.personalPlan && Array.isArray(data.teamPlans)) {
    output += '\n### Your plans\n\n| Plan | Workspace | Role | Status | Remaining |\n|---|---|---|---|---|\n';
    for (const plan of [data.personalPlan, ...data.teamPlans]) {
      const status = plan.cancelAtPeriodEnd ? 'Cancels at period end'
        : plan.subscriptionStatus === 'trialing'
          ? `Trial ends ${plan.currentPeriodEnd ? new Date(plan.currentPeriodEnd).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : 'soon'}`
          : plan.subscriptionStatus || (plan.tier === 'free' ? 'Free' : 'Active');
      const availability = plan.eligible ? (plan.unlimited ? 'Unlimited' : String(plan.reviewsRemainingThisPeriod)) : plan.unavailableReason || 'Unavailable';
      output += `| ${plan.planLabel} | ${plan.orgName || 'Personal'} | ${plan.role} | ${status} | ${availability} |\n`;
    }
  }

  // Warnings
  if (!isMax && typeof remaining === 'number') {
    if (remaining <= 0) {
      // Keep the "7-day" in sync with PRO_TRIAL_DAYS in src/lib/billing/entitlements.ts
      output += tier === 'free'
        ? `\n❌ **No reviews remaining.** Start a 7-day free trial at https://codepeel.com/app/billing — nothing is charged until it ends — or wait for your next reset.`
        : `\n❌ **No reviews remaining.** Upgrade at https://codepeel.com/app/billing or wait for your next reset.`;
    } else if (remaining <= 10) {
      output += `\n⚠️ **Low reviews.** Only ${remaining} left this period — consider upgrading before the next reset.`;
    }
  }

  return {
    content: [{ type: 'text' as const, text: output }],
  };
}
