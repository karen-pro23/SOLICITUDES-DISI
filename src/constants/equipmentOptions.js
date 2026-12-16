export const EQUIPMENT_OTHER_VALUE = 'Otro';
export const MAX_EQUIPMENT_LENGTH = 200;

export const EQUIPMENT_OPTIONS = [
  'Computadora / PC',
  'Laptop',
  'Impresora',
  'Monitor',
  'UPS / Regulador',
  'Teléfono',
  'Red / Internet',
  'Escáner',
  EQUIPMENT_OTHER_VALUE,
];

/**
 * Formats the selected equipment category and optional detail into a single
 * value persisted on requests.equipment (max 200 chars).
 */
export function formatEquipmentValue(type, detail = '') {
  const cleanType = typeof type === 'string' ? type.trim() : '';
  const cleanDetail = typeof detail === 'string' ? detail.trim() : '';

  if (!cleanType) return '';
  if (cleanType.toUpperCase() === EQUIPMENT_OTHER_VALUE.toUpperCase()) {
    return cleanDetail.slice(0, MAX_EQUIPMENT_LENGTH);
  }
  if (cleanDetail) {
    return `${cleanType} - ${cleanDetail}`.slice(0, MAX_EQUIPMENT_LENGTH);
  }
  return cleanType.slice(0, MAX_EQUIPMENT_LENGTH);
}
