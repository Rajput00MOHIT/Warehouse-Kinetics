/**
 * Pure timezone-aware shift scheduling and attendance calculation helpers.
 * All persisted timestamps are UTC; display and attendance date/day derivation
 * use the warehouse's configured IANA timezone.
 */

const WEEKDAY_MAP: Record<string, string> = {
  mon: 'mon',
  tue: 'tue',
  wed: 'wed',
  thu: 'thu',
  fri: 'fri',
  sat: 'sat',
  sun: 'sun',
};

export function isValidIanaTimeZone(timeZone: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone });
    return true;
  } catch {
    return false;
  }
}

export function parseTimeMinutes(timeStr: string): number {
  const [hh, mm] = timeStr.split(':').map((part) => parseInt(part, 10));
  return (hh || 0) * 60 + (mm || 0);
}

export function isOvernightShift(startTime: string, endTime: string): boolean {
  return parseTimeMinutes(endTime) < parseTimeMinutes(startTime);
}

export function computeShiftDurationMinutes(startTime: string, endTime: string): number {
  const diff = parseTimeMinutes(endTime) - parseTimeMinutes(startTime);
  return diff < 0 ? diff + 1440 : diff;
}

export function addDaysToIsoDate(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map((part) => parseInt(part, 10));
  const dt = new Date(Date.UTC(y!, m! - 1, d! + days));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function getZonedWallParts(utcDate: Date, timeZone: string): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekday: string;
} {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const parts = fmt.formatToParts(utcDate);
  const lookup: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') {
      lookup[p.type] = p.value;
    }
  }
  const rawHour = parseInt(lookup.hour ?? '0', 10);
  return {
    year: parseInt(lookup.year ?? '1970', 10),
    month: parseInt(lookup.month ?? '1', 10),
    day: parseInt(lookup.day ?? '1', 10),
    hour: rawHour === 24 ? 0 : rawHour,
    minute: parseInt(lookup.minute ?? '0', 10),
    second: parseInt(lookup.second ?? '0', 10),
    weekday: (lookup.weekday ?? 'mon').slice(0, 3).toLowerCase(),
  };
}

/**
 * Converts a warehouse-local date (YYYY-MM-DD) and 24h time (HH:MM) in `timeZone`
 * into the exact UTC Date instant.
 */
export function zonedDateTimeToUtc(dateStr: string, timeStr: string, timeZone: string): Date {
  const tz = isValidIanaTimeZone(timeZone) ? timeZone : 'UTC';
  const [y, m, d] = dateStr.split('-').map((part) => parseInt(part, 10));
  const [hh, mm] = timeStr.split(':').map((part) => parseInt(part, 10));
  const targetUtcMs = Date.UTC(y!, m! - 1, d!, hh!, mm!, 0, 0);

  const firstWall = getZonedWallParts(new Date(targetUtcMs), tz);
  const firstWallMs = Date.UTC(
    firstWall.year,
    firstWall.month - 1,
    firstWall.day,
    firstWall.hour,
    firstWall.minute,
    firstWall.second,
    0,
  );
  let candidateMs = targetUtcMs - (firstWallMs - targetUtcMs);

  // Second pass handles DST transitions accurately
  const secondWall = getZonedWallParts(new Date(candidateMs), tz);
  const secondWallMs = Date.UTC(
    secondWall.year,
    secondWall.month - 1,
    secondWall.day,
    secondWall.hour,
    secondWall.minute,
    secondWall.second,
    0,
  );
  candidateMs += targetUtcMs - secondWallMs;

  return new Date(candidateMs);
}

/**
 * Derives local date (YYYY-MM-DD), short weekday ('mon'..'sun'), and 24h time (HH:MM)
 * from a UTC Date in the warehouse's configured IANA timezone.
 */
export function formatUtcInTimeZone(
  utcDate: Date,
  timeZone: string,
): { date: string; day: string; time: string } {
  const tz = isValidIanaTimeZone(timeZone) ? timeZone : 'UTC';
  const parts = getZonedWallParts(utcDate, tz);
  const date = `${parts.year}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;
  const time = `${String(parts.hour).padStart(2, '0')}:${String(parts.minute).padStart(2, '0')}`;
  const day = WEEKDAY_MAP[parts.weekday] ?? parts.weekday;
  return { date, day, time };
}

export function computeShiftWindowUtc(
  scheduleDate: string,
  startTime: string,
  endTime: string,
  timeZone: string,
): {
  plannedStartAt: Date;
  plannedEndAt: Date;
  isOvernight: boolean;
  durationMinutes: number;
  scheduleDay: string;
  timezone: string;
} {
  const tz = isValidIanaTimeZone(timeZone) ? timeZone : 'UTC';
  const overnight = isOvernightShift(startTime, endTime);
  const durationMinutes = computeShiftDurationMinutes(startTime, endTime);
  const endDate = overnight ? addDaysToIsoDate(scheduleDate, 1) : scheduleDate;
  const plannedStartAt = zonedDateTimeToUtc(scheduleDate, startTime, tz);
  const plannedEndAt = zonedDateTimeToUtc(endDate, endTime, tz);
  const { day: scheduleDay } = formatUtcInTimeZone(plannedStartAt, tz);

  return {
    plannedStartAt,
    plannedEndAt,
    isOvernight: overnight,
    durationMinutes,
    scheduleDay,
    timezone: tz,
  };
}

export function calculateAttendanceMetrics(params: {
  clockInAt: Date;
  clockOutAt?: Date | null;
  plannedStartAt?: Date | null;
  plannedEndAt?: Date | null;
  breakMinutes?: number;
}): {
  lateArrivalMinutes: number;
  earlyDepartureMinutes: number | null;
  workedMinutes: number | null;
} {
  const { clockInAt, clockOutAt, plannedStartAt, plannedEndAt, breakMinutes = 0 } = params;

  const lateArrivalMinutes =
    plannedStartAt && clockInAt.getTime() > plannedStartAt.getTime()
      ? Math.floor((clockInAt.getTime() - plannedStartAt.getTime()) / 60000)
      : 0;

  let earlyDepartureMinutes: number | null = null;
  let workedMinutes: number | null = null;

  if (clockOutAt) {
    earlyDepartureMinutes =
      plannedEndAt && clockOutAt.getTime() < plannedEndAt.getTime()
        ? Math.floor((plannedEndAt.getTime() - clockOutAt.getTime()) / 60000)
        : 0;

    const totalElapsed = Math.max(0, Math.round((clockOutAt.getTime() - clockInAt.getTime()) / 60000));
    workedMinutes = Math.max(0, totalElapsed - breakMinutes);
  }

  return {
    lateArrivalMinutes,
    earlyDepartureMinutes,
    workedMinutes,
  };
}
