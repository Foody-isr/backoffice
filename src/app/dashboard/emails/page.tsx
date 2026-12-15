'use client';

import { useAuth } from '@/lib/auth-context';
import Editor from '@/components/email-editor/Editor';
import { platformEmailAPI } from '@/lib/api';
import { useBrowserLocale } from '@/lib/use-mfa-copy';

/** Manage only Foody plans, onboarding, commercial enquiries and shared accounts. */
export default function PlatformEmails() {
  const { user } = useAuth();
  const locale = useBrowserLocale();
  return <Editor testAddress={user?.email} workspace="foody" call={platformEmailAPI} locale={locale} />;
}
