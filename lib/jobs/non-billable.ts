/** Legacy values remain readable and valid for existing/stale intake forms. */
export const NON_BILLABLE_REASONS = [
  { value: 'maintenance', label: 'Maintenance' },
  { value: 'contract', label: 'Included in contract' },
  { value: 'user_error', label: 'User error' },
] as const;

const SHARED_SERVICES = [
  { value: 'customer_support', label: 'Customer service support' },
  { value: 'user_error', label: 'User error' },
  { value: 'not_rave_related', label: 'Incidents not RAVE related' },
] as const;

/** Service classification is separate from Client Category (billing) and Project Category (technical). */
export const NON_BILLABLE_SERVICE_CATEGORIES = [
  { value: 'patient_staff_tv', label: 'Patient & Staff TV', services: [
    { value: 'room_tv_repairs', label: 'Room TVs Repairs' },
    { value: 'room_dispatch_calls', label: 'Room Dispatch calls' },
    { value: 'operation', label: 'Operation' },
    { value: 'hardware_maintenance', label: 'Hardware maintenance' },
    { value: 'infrastructure_maintenance', label: 'Infrastructure Maintenance' },
    { value: 'tunnel_infrastructure', label: 'Tunnel infrastructure' },
  ] },
  { value: 'conference_rooms', label: 'Conference Rooms', services: [
    { value: 'customer_support', label: 'Customer support' },
    { value: 'dispatch_calls', label: 'Dispatch Calls' },
    { value: 'hardware_maintenance', label: 'Hardware maintenance' },
    { value: 'infrastructure_maintenance', label: 'Infrastructure maintenance' },
  ] },
  { value: 'tv_channels', label: 'TV channels', services: [
    { value: 'in_house_operation', label: 'In-house channels operation' },
    { value: 'in_house_maintenance', label: 'In-house channels maintenance' },
    { value: 'off_air_maintenance', label: 'Off-Air channels maintenance' },
    { value: 'direct_tv', label: 'Direct TV managing & maintenance' },
    { value: 'radio_channels', label: 'Radio Channels maintenance' },
    { value: 'streaming_channels', label: 'Streaming channels maintenance' },
    { value: 'headend', label: 'Headend for all distributions' },
    { value: 'antenna_farm', label: 'Antenna Farm maintenance' },
    { value: 'university_chapel', label: 'University Chapel' },
    { value: 'special_events', label: 'Special Events' },
  ] },
] as const;

export function nonBillableServices(categoryValue: string) {
  const category = NON_BILLABLE_SERVICE_CATEGORIES.find(item => item.value === categoryValue);
  if (!category) return [];
  // Conference Rooms already lists Customer support; don't duplicate it.
  return [...category.services, ...SHARED_SERVICES.filter(shared => !category.services.some(service => service.value === shared.value))]
    .map(service => ({ value: `${category.value}/${service.value}`, label: service.label }));
}

export function nonBillableServiceDetails(value: string | null) {
  if (!value) return null;
  for (const category of NON_BILLABLE_SERVICE_CATEGORIES) {
    const service = nonBillableServices(category.value).find(item => item.value === value);
    if (service) return { category: category.label, service: service.label };
  }
  return null;
}

export function isNonBillableReason(value: string | null) {
  return !!nonBillableServiceDetails(value) || NON_BILLABLE_REASONS.some(reason => reason.value === value);
}

export function nonBillableReasonLabel(value: string | null) {
  const detail = nonBillableServiceDetails(value);
  if (detail) return `${detail.category} — ${detail.service}`;
  return NON_BILLABLE_REASONS.find((reason) => reason.value === value)?.label ?? 'Not recorded';
}
