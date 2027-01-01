// Expired booking photos are cleaned only after real API traffic, so idle
// periods do not wake the database for background maintenance.

import { purgeExpiredBookingPhotos } from "./booking-photos";

const PHOTO_CLEANUP_COOLDOWN_MS = 24 * 60 * 60 * 1000;
const PHOTO_CLEANUP_RETRY_MS = 60 * 60 * 1000;

let nextPhotoCleanupAt = 0;
let photoCleanupInProgress = false;

export function cleanupExpiredPhotosAfterApiResponse(): void {
  const now = Date.now();
  if (photoCleanupInProgress || now < nextPhotoCleanupAt) return;

  photoCleanupInProgress = true;
  nextPhotoCleanupAt = now + PHOTO_CLEANUP_COOLDOWN_MS;

  void purgeExpiredBookingPhotos()
    .catch((error) => {
      const message = error instanceof Error ? error.message : String(error);
      process.emitWarning(message, { type: "PhotoCleanupWarning" });
      nextPhotoCleanupAt = Date.now() + PHOTO_CLEANUP_RETRY_MS;
    })
    .finally(() => {
      photoCleanupInProgress = false;
    });
}
