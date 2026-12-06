import { b2Storage } from './b2';
import type { ImageStorage } from './types';

// One-line swap point. New uploads go to the private B2 bucket; old Cloudinary images still display.
export const imageStorage: ImageStorage = b2Storage;

export type { ImageStorage, UploadContext } from './types';
export { compressImage, ALLOWED_MIME } from './compress';
