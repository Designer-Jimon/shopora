export const NIGERIA_DELIVERY_STATES = [
  { code: 'ABIA', name: 'Abia' },
  { code: 'ADAMAWA', name: 'Adamawa' },
  { code: 'AKWA_IBOM', name: 'Akwa Ibom' },
  { code: 'ANAMBRA', name: 'Anambra' },
  { code: 'BAUCHI', name: 'Bauchi' },
  { code: 'BAYELSA', name: 'Bayelsa' },
  { code: 'BENUE', name: 'Benue' },
  { code: 'BORNO', name: 'Borno' },
  { code: 'CROSS_RIVER', name: 'Cross River' },
  { code: 'DELTA', name: 'Delta' },
  { code: 'EBONYI', name: 'Ebonyi' },
  { code: 'EDO', name: 'Edo' },
  { code: 'EKITI', name: 'Ekiti' },
  { code: 'ENUGU', name: 'Enugu' },
  { code: 'GOMBE', name: 'Gombe' },
  { code: 'IMO', name: 'Imo' },
  { code: 'JIGAWA', name: 'Jigawa' },
  { code: 'KADUNA', name: 'Kaduna' },
  { code: 'KANO', name: 'Kano' },
  { code: 'KATSINA', name: 'Katsina' },
  { code: 'KEBBI', name: 'Kebbi' },
  { code: 'KOGI', name: 'Kogi' },
  { code: 'KWARA', name: 'Kwara' },
  { code: 'LAGOS', name: 'Lagos' },
  { code: 'NASARAWA', name: 'Nasarawa' },
  { code: 'NIGER', name: 'Niger' },
  { code: 'OGUN', name: 'Ogun' },
  { code: 'ONDO', name: 'Ondo' },
  { code: 'OSUN', name: 'Osun' },
  { code: 'OYO', name: 'Oyo' },
  { code: 'PLATEAU', name: 'Plateau' },
  { code: 'RIVERS', name: 'Rivers' },
  { code: 'SOKOTO', name: 'Sokoto' },
  { code: 'TARABA', name: 'Taraba' },
  { code: 'YOBE', name: 'Yobe' },
  { code: 'ZAMFARA', name: 'Zamfara' },
  { code: 'FCT', name: 'Federal Capital Territory' },
] as const;

export type NigeriaStateCode = (typeof NIGERIA_DELIVERY_STATES)[number]['code'];

export const NIGERIA_STATE_CODES = new Set<string>(NIGERIA_DELIVERY_STATES.map((s) => s.code));

export type DeliveryMode = 'flat' | 'per_state';

export type DeliveryMethodOption = {
  id: string;
  name: string;
  description: string;
  fee: number;
};

export type DeliveryQuote = {
  mode: DeliveryMode;
  methodId: string;
  methodName: string;
  stateCode: string | null;
  stateName: string | null;
  fee: number;
  minDays: number | null;
  maxDays: number | null;
  deliverable: boolean;
  reason?: string;
  source: 'flat' | 'per_state' | 'default';
};

export type DeliveryRateInput = {
  methodId: string;
  methodName: string;
  fee: number;
  minDays?: number | null;
  maxDays?: number | null;
  isActive?: boolean;
};

export type DeliveryZoneInput = {
  stateCode: string;
  name?: string;
  isActive?: boolean;
  rates: DeliveryRateInput[];
};

export type DeliveryRatesConfig = {
  mode: DeliveryMode;
  defaultFee: number | null;
  zones: DeliveryZoneInput[];
};

export function normalizeStateCode(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (!normalized) return null;
  return NIGERIA_STATE_CODES.has(normalized) ? normalized : null;
}

export function getStateName(stateCode: string): string | null {
  return NIGERIA_DELIVERY_STATES.find((s) => s.code === stateCode)?.name ?? null;
}
