import { doctorScheduleService, DoctorScheduleService } from '../../src/services/doctor-schedule.service';
import prisma from '../../src/lib/prisma';

jest.mock('../../src/lib/prisma', () => ({
  __esModule: true,
  default: {
    doctorProfile: {
      findFirst: jest.fn(),
      update: jest.fn(),
    },
    appointment: {
      findMany: jest.fn(),
    },
  },
}));

describe('DoctorScheduleService Tests', () => {
  const service = new DoctorScheduleService();

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('serializes and parses schedule config without losing clinical bio or payout metadata', () => {
    const existingBio =
      'Senior cardiologist with 12 years clinical experience.\n\n<!--CURALINK_PAYOUT_CONFIG:{"payoutUpiId":"clinic@ybl"}-->';
    const config = service.getDefaultConfig();
    config.slotDurationMinutes = 20;
    config.bufferMinutes = 10;
    config.blockedDates = ['2026-12-25'];
    config.customDateSlots = { '2026-12-01': ['10:00 AM', '03:30 PM'] };

    const serialized = service.serializeBioWithSchedule(existingBio, config);
    expect(serialized).toContain('CURALINK_PAYOUT_CONFIG');
    expect(serialized).toContain('CURALINK_SCHEDULE_CONFIG');

    const parsed = service.parseScheduleConfig(serialized);
    expect(parsed.slotDurationMinutes).toBe(20);
    expect(parsed.bufferMinutes).toBe(10);
    expect(parsed.blockedDates).toEqual(['2026-12-25']);
    expect(parsed.customDateSlots['2026-12-01']).toEqual(['10:00 AM', '03:30 PM']);

    const stripped = service.stripScheduleConfig(serialized);
    expect(stripped).not.toContain('CURALINK_SCHEDULE_CONFIG');
    expect(stripped).toContain('Senior cardiologist');
  });

  it('returns empty slots when vacationMode is true or date is blocked', () => {
    const config = service.getDefaultConfig();
    const openMonday = '2026-12-07'; // Monday

    expect(service.generateConfiguredSlotsForDate(config, openMonday).length).toBeGreaterThan(0);

    config.blockedDates = [openMonday];
    expect(service.generateConfiguredSlotsForDate(config, openMonday)).toEqual([]);

    config.blockedDates = [];
    config.vacationMode = true;
    expect(service.generateConfiguredSlotsForDate(config, openMonday)).toEqual([]);
  });

  it('prioritizes explicit customDateSlots over default weekly hours and sorts chronologically', () => {
    const config = service.getDefaultConfig();
    const targetDate = '2026-12-06'; // Sunday (closed by default)
    expect(service.generateConfiguredSlotsForDate(config, targetDate)).toEqual([]);

    config.customDateSlots[targetDate] = ['04:00 PM', '09:30 AM', '01:15 PM'];
    expect(service.generateConfiguredSlotsForDate(config, targetDate)).toEqual([
      '09:30 AM',
      '01:15 PM',
      '04:00 PM',
    ]);
  });

  it('subtracts active non-cancelled DB bookings in getAvailableSlotsForDate', async () => {
    const targetDate = '2099-05-10'; // Future date so no past-today filtering triggers
    const config = doctorScheduleService.getDefaultConfig();
    config.customDateSlots[targetDate] = ['10:00 AM', '11:00 AM', '02:00 PM'];
    const bio = doctorScheduleService.serializeBioWithSchedule('Practice bio', config);

    (prisma.doctorProfile.findFirst as jest.Mock).mockResolvedValue({
      id: 'prof-1',
      userId: 'doc-user-1',
      bio,
    });
    (prisma.appointment.findMany as jest.Mock).mockResolvedValue([
      { time: '11:00 AM', scheduledAt: null, endTime: null },
    ]);

    const result = await doctorScheduleService.getAvailableSlotsForDate(
      'doc-user-1',
      targetDate,
      'Asia/Kolkata'
    );

    expect(result.allSlots).toEqual(['10:00 AM', '11:00 AM', '02:00 PM']);
    expect(result.bookedSlots).toEqual(['11:00 AM']);
    expect(result.availableSlots).toEqual(['10:00 AM', '02:00 PM']);
    expect(result.vacationMode).toBe(false);
    expect(result.isBlockedOrClosed).toBe(false);
  });

  it('hides elapsed slots in IST (e.g. 9 AM, 10 AM, 11 AM at 12:00 PM IST) across summary & date queries', async () => {
    const targetDate = '2026-12-01';
    const noonIstMs = new Date('2026-12-01T12:00:00+05:30').getTime();

    const filtered = service.filterUpcomingSlots(
      targetDate,
      ['09:00 AM', '10:00 AM', '11:00 AM', '12:00 PM', '12:30 PM', '03:00 PM'],
      'Asia/Kolkata',
      noonIstMs,
      5
    );
    expect(filtered).toEqual(['12:30 PM', '03:00 PM']);

    // Yesterday's date must yield zero available slots via pure UTC comparison
    const yesterdayIst = new Date(Date.now() - 2 * 86400000).toLocaleDateString('en-CA', {
      timeZone: 'Asia/Kolkata',
    });
    const config = service.getDefaultConfig();
    config.customDateSlots[yesterdayIst] = ['09:00 AM', '10:00 AM', '04:00 PM'];
    const bio = service.serializeBioWithSchedule('Practice bio', config);

    (prisma.doctorProfile.findFirst as jest.Mock).mockResolvedValue({
      id: 'prof-1',
      userId: 'doc-user-1',
      bio,
    });
    (prisma.appointment.findMany as jest.Mock).mockResolvedValue([]);

    const pastResult = await service.getAvailableSlotsForDate('doc-user-1', yesterdayIst, 'Asia/Kolkata');
    expect(pastResult.availableSlots).toEqual([]);
  });
});
