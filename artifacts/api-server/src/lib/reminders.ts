// Expired booking photos are cleaned once per hour, rather than running
// recurring appointment-reminder and job-timer database checks.

import { purgeExpiredBookingPhotos } from "./booking-photos";

const PHOTO_CLEANUP_INTERVAL_MS = 60 * 60 * 1000;

let maintenanceTimer: NodeJS.Timeout | null = null;

async function runPhotoCleanup(): Promise<void> {
  try {
    await purgeExpiredBookingPhotos();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.emitWarning(message, { type: "PhotoCleanupWarning" });
  }
}

export function startMaintenanceSchedule(): void {
  if (maintenanceTimer) return;
  setTimeout(() => {
    void runPhotoCleanup();
  }, 30 * 1000);
  maintenanceTimer = setInterval(() => {
    void runPhotoCleanup();
  }, PHOTO_CLEANUP_INTERVAL_MS);
}
