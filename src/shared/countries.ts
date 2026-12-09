import type { Continent, ContinentCode, CountryInfo } from './types';

export const CONTINENTS: Array<{ code: ContinentCode; name: Continent }> = [
  { code: 'AS', name: 'Asia' },
  { code: 'EU', name: 'Europe' },
  { code: 'NA', name: 'North America' },
  { code: 'SA', name: 'South America' },
  { code: 'AF', name: 'Africa' },
  { code: 'OC', name: 'Oceania' },
];

export const COUNTRIES: CountryInfo[] = [
  { code: 'IN', name: 'India', flag: '🇮🇳', continent: 'Asia', continentCode: 'AS' },
  { code: 'US', name: 'United States', flag: '🇺🇸', continent: 'North America', continentCode: 'NA' },
  { code: 'GB', name: 'United Kingdom', flag: '🇬🇧', continent: 'Europe', continentCode: 'EU' },
  { code: 'CA', name: 'Canada', flag: '🇨🇦', continent: 'North America', continentCode: 'NA' },
  { code: 'AU', name: 'Australia', flag: '🇦🇺', continent: 'Oceania', continentCode: 'OC' },
  { code: 'DE', name: 'Germany', flag: '🇩🇪', continent: 'Europe', continentCode: 'EU' },
  { code: 'FR', name: 'France', flag: '🇫🇷', continent: 'Europe', continentCode: 'EU' },
  { code: 'JP', name: 'Japan', flag: '🇯🇵', continent: 'Asia', continentCode: 'AS' },
  { code: 'KR', name: 'South Korea', flag: '🇰🇷', continent: 'Asia', continentCode: 'AS' },
  { code: 'BR', name: 'Brazil', flag: '🇧🇷', continent: 'South America', continentCode: 'SA' },
  { code: 'SG', name: 'Singapore', flag: '🇸🇬', continent: 'Asia', continentCode: 'AS' },
  { code: 'ID', name: 'Indonesia', flag: '🇮🇩', continent: 'Asia', continentCode: 'AS' },
  { code: 'PH', name: 'Philippines', flag: '🇵🇭', continent: 'Asia', continentCode: 'AS' },
  { code: 'PK', name: 'Pakistan', flag: '🇵🇰', continent: 'Asia', continentCode: 'AS' },
  { code: 'BD', name: 'Bangladesh', flag: '🇧🇩', continent: 'Asia', continentCode: 'AS' },
  { code: 'AE', name: 'United Arab Emirates', flag: '🇦🇪', continent: 'Asia', continentCode: 'AS' },
  { code: 'SA', name: 'Saudi Arabia', flag: '🇸🇦', continent: 'Asia', continentCode: 'AS' },
  { code: 'VN', name: 'Vietnam', flag: '🇻🇳', continent: 'Asia', continentCode: 'AS' },
  { code: 'TH', name: 'Thailand', flag: '🇹🇭', continent: 'Asia', continentCode: 'AS' },
  { code: 'MY', name: 'Malaysia', flag: '🇲🇾', continent: 'Asia', continentCode: 'AS' },
  { code: 'TW', name: 'Taiwan', flag: '🇹🇼', continent: 'Asia', continentCode: 'AS' },
  { code: 'HK', name: 'Hong Kong', flag: '🇭🇰', continent: 'Asia', continentCode: 'AS' },
  { code: 'IL', name: 'Israel', flag: '🇮🇱', continent: 'Asia', continentCode: 'AS' },
  { code: 'NL', name: 'Netherlands', flag: '🇳🇱', continent: 'Europe', continentCode: 'EU' },
  { code: 'SE', name: 'Sweden', flag: '🇸🇪', continent: 'Europe', continentCode: 'EU' },
  { code: 'NO', name: 'Norway', flag: '🇳🇴', continent: 'Europe', continentCode: 'EU' },
  { code: 'DK', name: 'Denmark', flag: '🇩🇰', continent: 'Europe', continentCode: 'EU' },
  { code: 'FI', name: 'Finland', flag: '🇫🇮', continent: 'Europe', continentCode: 'EU' },
  { code: 'PL', name: 'Poland', flag: '🇵🇱', continent: 'Europe', continentCode: 'EU' },
  { code: 'TR', name: 'Turkey', flag: '🇹🇷', continent: 'Europe', continentCode: 'EU' },
  { code: 'ES', name: 'Spain', flag: '🇪🇸', continent: 'Europe', continentCode: 'EU' },
  { code: 'IT', name: 'Italy', flag: '🇮🇹', continent: 'Europe', continentCode: 'EU' },
  { code: 'PT', name: 'Portugal', flag: '🇵🇹', continent: 'Europe', continentCode: 'EU' },
  { code: 'CH', name: 'Switzerland', flag: '🇨🇭', continent: 'Europe', continentCode: 'EU' },
  { code: 'IE', name: 'Ireland', flag: '🇮🇪', continent: 'Europe', continentCode: 'EU' },
  { code: 'UA', name: 'Ukraine', flag: '🇺🇦', continent: 'Europe', continentCode: 'EU' },
  { code: 'RO', name: 'Romania', flag: '🇷🇴', continent: 'Europe', continentCode: 'EU' },
  { code: 'MX', name: 'Mexico', flag: '🇲🇽', continent: 'North America', continentCode: 'NA' },
  { code: 'AR', name: 'Argentina', flag: '🇦🇷', continent: 'South America', continentCode: 'SA' },
  { code: 'CO', name: 'Colombia', flag: '🇨🇴', continent: 'South America', continentCode: 'SA' },
  { code: 'CL', name: 'Chile', flag: '🇨🇱', continent: 'South America', continentCode: 'SA' },
  { code: 'PE', name: 'Peru', flag: '🇵🇪', continent: 'South America', continentCode: 'SA' },
  { code: 'ZA', name: 'South Africa', flag: '🇿🇦', continent: 'Africa', continentCode: 'AF' },
  { code: 'NG', name: 'Nigeria', flag: '🇳🇬', continent: 'Africa', continentCode: 'AF' },
  { code: 'EG', name: 'Egypt', flag: '🇪🇬', continent: 'Africa', continentCode: 'AF' },
  { code: 'KE', name: 'Kenya', flag: '🇰🇪', continent: 'Africa', continentCode: 'AF' },
  { code: 'MA', name: 'Morocco', flag: '🇲🇦', continent: 'Africa', continentCode: 'AF' },
  { code: 'NZ', name: 'New Zealand', flag: '🇳🇿', continent: 'Oceania', continentCode: 'OC' },
];

const COUNTRY_MAP = new Map<string, CountryInfo>(COUNTRIES.map((c) => [c.code, c]));
const CONTINENT_CODE_TO_NAME = new Map<ContinentCode, Continent>(
  CONTINENTS.map((c) => [c.code, c.name])
);

export function getCountryByCode(code: string | null | undefined): CountryInfo {
  const normalized = typeof code === 'string' ? code.trim().toUpperCase() : '';
  return COUNTRY_MAP.get(normalized) ?? COUNTRIES[1]!;
}

export function isValidCountryCode(code: string): boolean {
  return COUNTRY_MAP.has(code.trim().toUpperCase());
}

export function getContinentNameFromCode(code: string): Continent {
  return CONTINENT_CODE_TO_NAME.get(code.toUpperCase() as ContinentCode) ?? 'North America';
}

export function searchCountries(query: string): CountryInfo[] {
  const q = query.trim().toLowerCase();
  if (!q) return COUNTRIES;
  return COUNTRIES.filter(
    (c) =>
      c.name.toLowerCase().includes(q) ||
      c.code.toLowerCase().includes(q) ||
      c.continent.toLowerCase().includes(q)
  );
}

const TIMEZONE_TO_COUNTRY: Record<string, string> = {
  'Asia/Kolkata': 'IN',
  'Asia/Calcutta': 'IN',
  'Asia/Tokyo': 'JP',
  'Asia/Seoul': 'KR',
  'Asia/Singapore': 'SG',
  'Asia/Jakarta': 'ID',
  'Asia/Manila': 'PH',
  'Asia/Karachi': 'PK',
  'Asia/Dhaka': 'BD',
  'Asia/Dubai': 'AE',
  'Asia/Riyadh': 'SA',
  'Asia/Ho_Chi_Minh': 'VN',
  'Asia/Saigon': 'VN',
  'Asia/Bangkok': 'TH',
  'Asia/Kuala_Lumpur': 'MY',
  'Asia/Taipei': 'TW',
  'Asia/Hong_Kong': 'HK',
  'Asia/Jerusalem': 'IL',
  'Europe/London': 'GB',
  'Europe/Berlin': 'DE',
  'Europe/Paris': 'FR',
  'Europe/Amsterdam': 'NL',
  'Europe/Stockholm': 'SE',
  'Europe/Oslo': 'NO',
  'Europe/Copenhagen': 'DK',
  'Europe/Helsinki': 'FI',
  'Europe/Warsaw': 'PL',
  'Europe/Istanbul': 'TR',
  'Europe/Madrid': 'ES',
  'Europe/Rome': 'IT',
  'Europe/Lisbon': 'PT',
  'Europe/Zurich': 'CH',
  'Europe/Dublin': 'IE',
  'Europe/Kiev': 'UA',
  'Europe/Kyiv': 'UA',
  'Europe/Bucharest': 'RO',
  'America/New_York': 'US',
  'America/Chicago': 'US',
  'America/Denver': 'US',
  'America/Los_Angeles': 'US',
  'America/Phoenix': 'US',
  'America/Toronto': 'CA',
  'America/Vancouver': 'CA',
  'America/Montreal': 'CA',
  'America/Sao_Paulo': 'BR',
  'America/Mexico_City': 'MX',
  'America/Argentina/Buenos_Aires': 'AR',
  'America/Bogota': 'CO',
  'America/Santiago': 'CL',
  'America/Lima': 'PE',
  'Africa/Johannesburg': 'ZA',
  'Africa/Lagos': 'NG',
  'Africa/Cairo': 'EG',
  'Africa/Nairobi': 'KE',
  'Africa/Casablanca': 'MA',
  'Australia/Sydney': 'AU',
  'Australia/Melbourne': 'AU',
  'Australia/Brisbane': 'AU',
  'Australia/Perth': 'AU',
  'Pacific/Auckland': 'NZ',
};

export function detectDefaultCountryCode(): string {
  try {
    const lang = typeof navigator !== 'undefined' ? navigator.language : '';
    const region = lang.split(/[-_]/)[1]?.toUpperCase();
    if (region && COUNTRY_MAP.has(region)) {
      return region;
    }
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz && TIMEZONE_TO_COUNTRY[tz]) {
      return TIMEZONE_TO_COUNTRY[tz];
    }
  } catch {
    // Ignore Intl errors in restricted environments
  }
  return 'US';
}
