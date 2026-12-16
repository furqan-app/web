export declare const DEFAULT_LOCALE: "ar";

export declare const LOCALES: readonly ["ar", "en"];

export type SupportedLocale = (typeof LOCALES)[number];

export declare const RTL_LOCALES: readonly string[];

export declare const LOCALE_METADATA: ReadonlyArray<{
  readonly code: SupportedLocale;
  readonly label: string;
}>;
