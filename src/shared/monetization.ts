/**
 * StampStack monetization strategy flag (Section 1.2 of the Portfolio
 * Monetization Specification).
 *
 * Switch between Option A ('funnel') and Option B ('bundle') with a single
 * one-line change to `STAMPSTACK_MONETIZATION_MODE`:
 * - 'funnel' (default): Disables the US$2 paywall, unlocks Smart Dark Mode for
 *   every user, and shows a clean Settings/popup callout linking to Pryglass
 *   (Safari/iOS/Mac).
 * - 'bundle': Gates Smart Dark Mode + Custom Schedule + Settings Backup Export
 *   behind a single one-time US$4.99 unlock (existing paid users stay unlocked).
 *
 * Do not switch back without changing the store texts first: since December 2026 every listing
 * promises that dark mode is free and stays free, and the privacy policy says nothing is sold.
 */

export type StampStackMonetizationMode = 'funnel' | 'bundle';

export const STAMPSTACK_MONETIZATION_MODE: StampStackMonetizationMode = 'funnel';

export const BUNDLE_PRICE_LABEL = 'US$4.99';
export const PRYGLASS_APP_STORE_URL = 'https://apps.apple.com/app/id6761009625';

export function isFunnelMode(
  mode: StampStackMonetizationMode = STAMPSTACK_MONETIZATION_MODE,
): boolean {
  return mode === 'funnel';
}

export function isBundleMode(
  mode: StampStackMonetizationMode = STAMPSTACK_MONETIZATION_MODE,
): boolean {
  return mode === 'bundle';
}

export function isDarkModeUnlocked(
  licensePaid: boolean,
  mode: StampStackMonetizationMode = STAMPSTACK_MONETIZATION_MODE,
): boolean {
  return mode === 'funnel' || licensePaid;
}

export function isBackupExportLocked(
  _licensePaid: boolean,
  _mode: StampStackMonetizationMode = STAMPSTACK_MONETIZATION_MODE,
): boolean {
  // Never regress free settings export in any mode.
  return false;
}

export function isCustomScheduleLocked(
  licensePaid: boolean,
  mode: StampStackMonetizationMode = STAMPSTACK_MONETIZATION_MODE,
): boolean {
  return mode === 'bundle' && !licensePaid;
}

export function effectivePriceLabel(
  mode: StampStackMonetizationMode = STAMPSTACK_MONETIZATION_MODE,
): string {
  return mode === 'bundle' ? BUNDLE_PRICE_LABEL : '';
}
