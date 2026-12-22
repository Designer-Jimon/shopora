import { getDeliveryMethods, type DeliveryMethod } from '@/lib/order';
import {
  getStateName,
  normalizeStateCode,
  type DeliveryMode,
  type DeliveryQuote,
} from './types';

export type DeliveryZoneRow = {
  stateCode: string;
  name: string;
  isActive: boolean;
  rates: DeliveryRateRow[];
};

export type DeliveryRateRow = {
  methodId: string;
  methodName: string;
  fee: number;
  minDays: number | null;
  maxDays: number | null;
  isActive: boolean;
};

export type DeliveryQuoteInput = {
  deliveryConfig: unknown;
  zones: DeliveryZoneRow[];
  methodId: string;
  stateCode?: string | null;
};

function toMode(config: unknown): DeliveryMode {
  const raw = (config as { mode?: unknown } | null)?.mode;
  return raw === 'per_state' ? 'per_state' : 'flat';
}

function toDefaultFee(config: unknown): number | null {
  const raw = (config as { defaultDeliveryFee?: unknown } | null)?.defaultDeliveryFee;
  if (raw === null || raw === undefined || raw === '') return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return null;
  return n;
}

function methodFromConfig(deliveryConfig: unknown, methodId: string): DeliveryMethod | null {
  const methods = getDeliveryMethods(deliveryConfig);
  return methods.find((m) => m.id === methodId) ?? null;
}

export function quoteDelivery(input: DeliveryQuoteInput): DeliveryQuote {
  const method = methodFromConfig(input.deliveryConfig, input.methodId);
  if (!method) {
    return {
      mode: toMode(input.deliveryConfig),
      methodId: input.methodId,
      methodName: input.methodId,
      stateCode: normalizeStateCode(input.stateCode),
      stateName: input.stateCode ? getStateName(normalizeStateCode(input.stateCode) ?? '') : null,
      fee: 0,
      minDays: null,
      maxDays: null,
      deliverable: false,
      reason: 'Unknown delivery method.',
      source: 'flat',
    };
  }

  if (method.id === 'pickup') {
    return {
      mode: toMode(input.deliveryConfig),
      methodId: method.id,
      methodName: method.name,
      stateCode: normalizeStateCode(input.stateCode),
      stateName: getStateName(normalizeStateCode(input.stateCode) ?? '') ,
      fee: 0,
      minDays: null,
      maxDays: null,
      deliverable: true,
      source: 'flat',
    };
  }

  const mode = toMode(input.deliveryConfig);
  if (mode !== 'per_state') {
    return {
      mode: 'flat',
      methodId: method.id,
      methodName: method.name,
      stateCode: normalizeStateCode(input.stateCode),
      stateName: getStateName(normalizeStateCode(input.stateCode) ?? ''),
      fee: method.fee,
      minDays: null,
      maxDays: null,
      deliverable: true,
      source: 'flat',
    };
  }

  const stateCode = normalizeStateCode(input.stateCode);
  if (!stateCode) {
    return {
      mode: 'per_state',
      methodId: method.id,
      methodName: method.name,
      stateCode: null,
      stateName: null,
      fee: 0,
      minDays: null,
      maxDays: null,
      deliverable: false,
      reason: 'Select a delivery state to see the delivery fee.',
      source: 'per_state',
    };
  }

  const zone = input.zones.find((z) => z.stateCode === stateCode);
  const rate = zone?.isActive ? zone.rates.find((r) => r.methodId === method.id && r.isActive) : undefined;
  if (rate) {
    return {
      mode: 'per_state',
      methodId: method.id,
      methodName: method.name,
      stateCode,
      stateName: getStateName(stateCode),
      fee: rate.fee,
      minDays: rate.minDays,
      maxDays: rate.maxDays,
      deliverable: true,
      source: 'per_state',
    };
  }

  const defaultFee = toDefaultFee(input.deliveryConfig);
  if (defaultFee !== null) {
    return {
      mode: 'per_state',
      methodId: method.id,
      methodName: method.name,
      stateCode,
      stateName: getStateName(stateCode),
      fee: defaultFee,
      minDays: null,
      maxDays: null,
      deliverable: true,
      source: 'default',
    };
  }

  return {
    mode: 'per_state',
    methodId: method.id,
    methodName: method.name,
    stateCode,
    stateName: getStateName(stateCode),
    fee: 0,
    minDays: null,
    maxDays: null,
    deliverable: false,
    reason: `${getStateName(stateCode) ?? stateCode} is not available for delivery by this store.`,
    source: 'per_state',
  };
}
