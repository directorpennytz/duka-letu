export type UnitKind =
  | 'weight_kg'
  | 'weight_g'
  | 'volume_l'
  | 'volume_ml'
  | 'currency'
  | 'discrete';

export interface UnitMeta {
  kind: UnitKind;
  label: string;
  allowDecimal: boolean;
  isBudgetUnit: boolean;
  defaultQty: number;
  step: number;
  minQty: number;
}

const KG_UNITS = new Set(['kg', 'kgs', 'kilogram', 'kilograms', 'kilogramu', 'kilo', 'kilos']);
const GRAM_UNITS = new Set(['g', 'gm', 'gms', 'gram', 'grams', 'gramu']);
const LITER_UNITS = new Set(['l', 'lt', 'ltr', 'ltrs', 'liter', 'liters', 'litre', 'litres', 'lita']);
const ML_UNITS = new Set(['ml', 'mls', 'milliliter', 'millilitre', 'mililita']);
const CURRENCY_UNITS = new Set([
  'tsh',
  'tzs',
  'sh',
  'tshs',
  'shilingi',
  'ksh',
  'kes',
  'usd',
  'pesa',
  'money',
]);

export function roundQty(value: number, allowDecimal: boolean): number {
  if (!Number.isFinite(value)) return 0;
  if (!allowDecimal) return Math.max(0, Math.round(value));
  return Math.max(0, Math.round(value * 1000) / 1000);
}

export function formatQuantity(value: number): string {
  const num = Number(value);
  if (!Number.isFinite(num)) return '0';
  const rounded = Math.round(num * 1000) / 1000;
  return rounded.toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 3,
  });
}

export function getUnitMeta(
  rawUnit: string | undefined,
  sellingPrice: number,
  stockQty: number
): UnitMeta {
  const label = (rawUnit || 'pcs').trim() || 'pcs';
  const lower = label.toLowerCase();
  const safePrice = Number(sellingPrice) || 0;
  const safeStock = Number(stockQty) || 0;

  if (KG_UNITS.has(lower)) {
    const baseDefault = safeStock > 0 && safeStock < 1 ? safeStock : 1;
    return {
      kind: 'weight_kg',
      label,
      allowDecimal: true,
      isBudgetUnit: false,
      defaultQty: roundQty(baseDefault, true),
      step: 0.5,
      minQty: 0.05,
    };
  }

  if (LITER_UNITS.has(lower)) {
    const baseDefault = safeStock > 0 && safeStock < 1 ? safeStock : 1;
    return {
      kind: 'volume_l',
      label,
      allowDecimal: true,
      isBudgetUnit: false,
      defaultQty: roundQty(baseDefault, true),
      step: 0.5,
      minQty: 0.05,
    };
  }

  if (GRAM_UNITS.has(lower)) {
    const perSingleGram = safePrice < 200;
    const rawDefault = perSingleGram ? (safeStock >= 100 ? 100 : safeStock || 100) : 1;
    return {
      kind: 'weight_g',
      label,
      allowDecimal: true,
      isBudgetUnit: false,
      defaultQty: roundQty(rawDefault, true),
      step: perSingleGram ? 50 : 1,
      minQty: 1,
    };
  }

  if (ML_UNITS.has(lower)) {
    const perSingleMl = safePrice < 200;
    const rawDefault = perSingleMl ? (safeStock >= 250 ? 250 : safeStock || 100) : 1;
    return {
      kind: 'volume_ml',
      label,
      allowDecimal: true,
      isBudgetUnit: false,
      defaultQty: roundQty(rawDefault, true),
      step: perSingleMl ? 50 : 1,
      minQty: 1,
    };
  }

  if (CURRENCY_UNITS.has(lower)) {
    const isPerShilling = safePrice > 0 && safePrice <= 10;
    const rawDefault = isPerShilling ? (safeStock >= 1000 ? 1000 : safeStock || 1000) : 1;
    return {
      kind: 'currency',
      label,
      allowDecimal: false,
      isBudgetUnit: true,
      defaultQty: Math.max(1, Math.round(rawDefault)),
      step: isPerShilling ? 500 : 1,
      minQty: isPerShilling ? Math.min(100, safeStock > 0 ? safeStock : 100) : 1,
    };
  }

  return {
    kind: 'discrete',
    label,
    allowDecimal: false,
    isBudgetUnit: false,
    defaultQty: 1,
    step: 1,
    minQty: 1,
  };
}

export function clampProductQty(
  rawQty: number,
  meta: UnitMeta,
  stockQty: number
): number {
  let next = roundQty(rawQty, meta.allowDecimal);
  if (next < meta.minQty) {
    next = meta.minQty;
  }
  if (stockQty > 0 && next > stockQty) {
    next = roundQty(stockQty, meta.allowDecimal);
  }
  return next;
}
