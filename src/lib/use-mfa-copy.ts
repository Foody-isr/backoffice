'use client';
import { useEffect, useState } from 'react';
import { mfaStrings } from './mfa-strings';

/** Selects the supported browser language after hydration. */
export function useBrowserLocale() {
  const [locale, setLocale] = useState<'en' | 'fr' | 'he'>('en');
  useEffect(() => {
    const language = navigator.language.split('-')[0];
    setLocale(language === 'fr' || language === 'he' ? language : 'en');
  }, []);
  return locale;
}

/** Returns the localized authenticator instructions. */
export function useMFACopy() {
  const locale = useBrowserLocale();
  return { locale, t: (key: string) => mfaStrings[locale][key as keyof typeof mfaStrings.en] ?? key };
}
