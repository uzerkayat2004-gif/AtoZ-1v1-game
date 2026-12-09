import { getCountryByCode } from '../../shared/countries';
import { BUNDLED_FLAGS } from './flagSvgMap';

export function getFlagRawSvg(code?: string | null | undefined): string | null {
  const country = getCountryByCode(code);
  return BUNDLED_FLAGS[country.code]?.svg ?? BUNDLED_FLAGS['US']?.svg ?? null;
}
