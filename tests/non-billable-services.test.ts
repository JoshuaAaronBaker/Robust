import { describe, expect, it } from 'vitest';
import { NON_BILLABLE_SERVICE_CATEGORIES, isNonBillableReason, nonBillableReasonLabel, nonBillableServiceDetails, nonBillableServices } from '@/lib/jobs/non-billable';

describe('Non-billable service taxonomy', () => {
  it('merges the repeated TV heading and preserves the three service groups', () => {
    expect(NON_BILLABLE_SERVICE_CATEGORIES.map(category => category.label)).toEqual(['Patient & Staff TV', 'Conference Rooms', 'TV channels']);
    expect(nonBillableServices('patient_staff_tv').map(service => service.label)).toEqual(expect.arrayContaining(['Room TVs Repairs', 'Room Dispatch calls', 'Operation', 'Hardware maintenance', 'Infrastructure Maintenance', 'Tunnel infrastructure']));
  });
  it('keeps Chapel and Special Events under TV channels', () => {
    expect(nonBillableServiceDetails('tv_channels/university_chapel')).toEqual({category: 'TV channels', service: 'University Chapel'});
    expect(nonBillableServiceDetails('tv_channels/special_events')).toEqual({category: 'TV channels', service: 'Special Events'});
  });
  it.each(NON_BILLABLE_SERVICE_CATEGORIES)('makes shared options available once in $label', category => {
    const services = nonBillableServices(category.value);
    for (const key of ['customer_support', 'user_error', 'not_rave_related']) {
      expect(services.filter(service => service.value === `${category.value}/${key}`)).toHaveLength(1);
    }
    for (const service of services) {
      expect(isNonBillableReason(service.value)).toBe(true);
      expect(nonBillableReasonLabel(service.value)).toBe(`${category.label} — ${service.label}`);
    }
  });
  it('rejects unknown categories and mismatched services', () => {
    expect(nonBillableServices('unknown')).toEqual([]);
    for (const value of [null, '', 'unknown/user_error', 'conference_rooms/antenna_farm', 'tv_channels/room_tv_repairs']) expect(isNonBillableReason(value)).toBe(false);
  });
  it('retains historical labels without reclassifying old tickets', () => {
    expect(nonBillableReasonLabel('maintenance')).toBe('Maintenance');
    expect(nonBillableReasonLabel('contract')).toBe('Included in contract');
    expect(nonBillableReasonLabel('user_error')).toBe('User error');
    expect(nonBillableServiceDetails('maintenance')).toBeNull();
    expect(nonBillableReasonLabel(null)).toBe('Not recorded');
  });
});
