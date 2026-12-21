type NameLanguage = 'en' | 'ar';
export const MAX_FULL_NAME: number;
export function normalizeFullName(value: string): string;
export const fullNamePatterns: Readonly<Record<NameLanguage, RegExp>>;
export function validFullName(value: unknown, language: NameLanguage): boolean;
export function nameForLocale(person: { name?: string; nameAr?: string; nameEn?: string } | null | undefined, language?: string): string;
